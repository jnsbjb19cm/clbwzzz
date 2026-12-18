import { getSocketUser, db } from '../database.js';
import { assertAdventureAccess } from '../domain/AdventureAccess.js';
import { normalizeEndlessRoomRun, updateEndlessRoomDeck } from '../domain/EndlessRoomRun.js';
import { readCardInventory } from '../routes/cardInventoryPersistence20260906.js';
import { buildEndlessEncounter } from '../../src/data/EndlessAdventureRules.js';
import { verifyToken } from '../middleware/auth.js';
import { isAccountSessionCurrent, SESSION_REPLACED_MESSAGE } from '../accountSessions.js';
import { roomManager } from '../rooms/RoomManager.js';
import { createMatchQueue, deckStrength, singleTeam } from '../rooms/MatchQueue.js';
// 2026-10-11: 暴露给战斗模块，让它能取到**活房间**（避免用建战斗时的旧副本 mapId ✗）
globalThis.__clbwzRoomManager = roomManager;
import { registerSocket, unregisterSocket, socketsForUser, setSocketServer } from '../online.js';
import { stopAuthorityBattleByRoom } from './registerPvpAuthorityHandlers.js';
import { containsBlockedWord } from '../../src/core/ContentFilter.js';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { Card } = await import('../../src/core/Card.js');
const cardJson = require('../../src/data/card.json');

// 服务端 PVP 卡牌库(仅 getById + stages，无渲染依赖)
let pvpCardDb = null;
function getPvpCardDb() {
  if (!pvpCardDb) {
    const cards = cardJson.map((raw) => new Card(raw));
    pvpCardDb = {
      getById: (id) => cards.find((c) => c.id === Number(id)) ?? null,
      stages: [{ stage_id: 1, stage_name: 'pvp', hp: 3000, enemy_res: 5 }],
    };
  }
  return pvpCardDb;
}

const { PvpBattle } = await import('../battle/PvpBattle.js');

// roomId -> { battle, timer }
const pvpBattles = new Map();

// 大厅观战订阅：userId -> { roomId, socketId }，只加入 Socket.IO room 接收房间快照/开始事件，
// 不算房间成员，也不能参与准备/部署/踢人。
const watchRooms = new Map();

function ackOk(ack, data = {}) {
  if (typeof ack === 'function') ack({ ok: true, ...data });
}

function ackError(ack, error) {
  if (typeof ack === 'function') ack({ ok: false, message: error instanceof Error ? error.message : String(error) });
}

function loadSocketUser(userId) {
  return getSocketUser(userId);
}

/** 启动服务端权威 PVP 对战(每 100ms tick + 广播快照) */
function startPvpBattle(roomId, io) {
  const teams = roomManager.getTeams(roomId);
  if (!teams) return;
  const { room } = teams;
  // PVP 采用「本地引擎 + 部署转发」：双方客户端各自在房间容器内运行野外战斗(BattleView 完整实现)，
  // 服务端只校验并转发部署事件，不再跑权威快照。
  room.status = 'battling';
}

export function registerSocketHandlers(io) {
  setSocketServer(io);
  const start = userId => {
    const room = roomManager.markStarted(userId);
    if (room.mode === 'pvp') startPvpBattle(room.id,io);
    io.to('room:'+room.id).emit('room:starting',{room,countdownMs:3000,battleProtocol:'server-authoritative-v1'});
    io.emit('rooms:list',roomManager.listRooms());
    return room;
  };
  const matches = createMatchQueue({
    manager:roomManager, io, start,
    score:member=>deckStrength(db,member,getPvpCardDb()),
  });
  // 2026-09-12：把"这条 socketId 是否还活着"交给 RoomManager 判定，
  // 用于"刷新/重连后接回原房间，而不是报'你已经在其他房间中'"（见 resumeMembershipForUser）。
  roomManager._hasLiveSocket = (socketId) => Boolean(io.sockets.sockets.get(String(socketId))?.connected);
  io.use(async (socket, next) => {
    try {
      const raw = socket.handshake.auth?.token || socket.handshake.headers.authorization || '';
      const token = String(raw).replace(/^Bearer\s+/i, '').trim();
      const payload = verifyToken(token);
      if (!isAccountSessionCurrent(payload.id, payload.sid)) {
        const error = new Error('SESSION_REPLACED: ' + SESSION_REPLACED_MESSAGE);
        error.data = { code: 'SESSION_REPLACED', message: SESSION_REPLACED_MESSAGE };
        return next(error);
      }
      const user = await loadSocketUser(Number(payload.id));
      if (!user) return next(new Error('玩家不存在'));
      socket.user = user;
      return next();
    } catch {
      return next(new Error('未登录或登录状态失效'));
    }
  });

  io.on('connection', (socket) => {
    const userId = socket.user.id;
    registerSocket(userId, socket.id);
    const restored = roomManager.reconnect(userId, socket.id);
    if (restored) {
      socket.join(`room:${restored.id}`);
      socket.emit('room:snapshot', restored);
      socket.to(`room:${restored.id}`).emit('room:snapshot', restored);
    }

    socket.emit('rooms:list', roomManager.listRooms());

    socket.on('rooms:list', (_payload, ack) => ackOk(ack, { rooms: roomManager.listRooms() }));

    socket.on('room:create', async (payload = {}, ack) => {
      try {
        const endless = payload.endless ? normalizeEndlessRoomRun(payload.endless, getPvpCardDb(),
          (await readCardInventory(userId))?.cards ?? []) : null;
        const encounter = endless ? buildEndlessEncounter(endless, getPvpCardDb()) : null;
        await assertAdventureAccess(db, userId, payload);
        const previousWatch = watchRooms.get(userId);
        if (previousWatch) {
          socket.leave(`room:${previousWatch.roomId}`);
          watchRooms.delete(userId);
        }
        const room = roomManager.createRoom({
          user: { ...socket.user, socketId: socket.id },
          mode: payload.mode,
          stageId: payload.stageId,
          mapId: payload.mapId,
          size: payload.size,
          name: payload.name,
          bossId: payload.bossId,
          difficulty: payload.difficulty,
          ...(endless ? { endless, mode: 'pve', size: '1v1', stageId: endless.mode === 'trial' ? -20001 : -20002,
            mapId: encounter.mapId, name: encounter.title } : {}),
        });
        socket.join(`room:${room.id}`);
        io.emit('rooms:list', roomManager.listRooms());
        io.to(`room:${room.id}`).emit('room:snapshot', room);
        ackOk(ack, { room });
      } catch (error) { ackError(ack, error); }
    });

    socket.on('room:endless-deck', async (payload = {}, ack) => {
      try {
        const room = roomManager.getRoomByUser(userId);
        if (!room?.endless || room.status !== 'waiting' || room.endless.attempt !== payload.attempt) throw new Error('当前不能调整无尽战团');
        const cards = (await readCardInventory(userId))?.cards ?? [];
        // Recheck after asynchronous inventory access: start/leave may have happened meanwhile.
        if (roomManager.getRoomByUser(userId) !== room || room.status !== 'waiting') throw new Error('房间状态已变化');
        room.endless = updateEndlessRoomDeck(room.endless, payload.entries, getPvpCardDb(), cards);
        ackOk(ack, { endless: room.endless });
      } catch (error) { ackError(ack, error); }
    });

    socket.on('room:join', (payload = {}, ack) => {
      try {
        const previousWatch = watchRooms.get(userId);
        if (previousWatch) {
          socket.leave(`room:${previousWatch.roomId}`);
          watchRooms.delete(userId);
        }
        const room = roomManager.joinRoom({
          roomId: payload.roomId,
          preferredTeam: payload.team,
          user: { ...socket.user, socketId: socket.id },
        });
        socket.join(`room:${room.id}`);
        io.emit('rooms:list', roomManager.listRooms());
        io.to(`room:${room.id}`).emit('room:snapshot', room);
        ackOk(ack, { room });
      } catch (error) { ackError(ack, error); }
    });

    socket.on('room:watch', (payload = {}, ack) => {
      try {
        const roomId = Number(payload.roomId);
        const room = roomManager.getRoom(roomId);
        if (!room) throw new Error('房间不存在');
        if (room.endless) throw new Error('单人无尽房间暂不开放观战');
        if (roomManager.getRoomByUser(userId)) throw new Error('不能边玩边观战');
        const previousWatch = watchRooms.get(userId);
        if (previousWatch) socket.leave(`room:${previousWatch.roomId}`);
        watchRooms.set(userId, { roomId, socketId: socket.id });
        socket.join(`room:${roomId}`);
        ackOk(ack, { room: roomManager.snapshot(roomId) });
      } catch (error) { ackError(ack, error); }
    });

    socket.on('room:leave-watch', (_payload, ack) => {
      const previousWatch = watchRooms.get(userId);
      if (previousWatch) {
        socket.leave(`room:${previousWatch.roomId}`);
        watchRooms.delete(userId);
      }
      ackOk(ack, { ok: true });
    });

    socket.on('room:leave', (_payload, ack) => {
      try {
        const oldRoom = roomManager.getRoomByUser(userId);
        const roomId = oldRoom?.id;
        const snapshot = roomManager.leave(userId);
        if (roomId) socket.leave(`room:${roomId}`);
        const afterRoom = roomId ? roomManager.getRoom(roomId) : null;
        if (afterRoom && [...afterRoom.members.values()].every((m) => m.isBot)) {
          // 真人全退的人机对局：停止权威战斗并销毁房间
          stopAuthorityBattleByRoom(roomId);
          roomManager.destroyRoom(roomId);
        } else if (roomId && snapshot) {
          io.to(`room:${roomId}`).emit('room:snapshot', snapshot);
        }
        io.emit('rooms:list', roomManager.listRooms());
        ackOk(ack, { room: snapshot });
      } catch (error) { ackError(ack, error); }
    });

    socket.on('room:ready', (payload = {}, ack) => {
      try {
        const room = roomManager.setReady(userId, payload.ready);
        io.to(`room:${room.id}`).emit('room:snapshot', room);
        ackOk(ack, { room });
      } catch (error) { ackError(ack, error); }
    });

    socket.on('room:set-deck', (payload = {}, ack) => {
      try {
        if (roomManager.getRoomByUser(userId)?.match) throw new Error('请先取消匹配');
        const room = roomManager.setDeck(userId, payload.deckNo);
        io.to(`room:${room.id}`).emit('room:snapshot', room);
        ackOk(ack, { room });
      } catch (error) { ackError(ack, error); }
    });

    socket.on('room:switch-team', (_payload, ack) => {
      try {
        const room = roomManager.switchTeam(userId);
        io.to(`room:${room.id}`).emit('room:snapshot', room);
        ackOk(ack, { room });
      } catch (error) { ackError(ack, error); }
    });

    socket.on('room:change-map', (payload = {}, ack) => {
      try {
        const room = roomManager.changeMap(userId, payload.mapId);
        io.to(`room:${room.id}`).emit('room:snapshot', room);
        ackOk(ack, { room });
      } catch (error) { ackError(ack, error); }
    });

    socket.on('room:set-rule', (payload = {}, ack) => {
      try {
        const room = roomManager.setRule(userId, { allowUnbalanced: payload.allowUnbalanced });
        io.to(`room:${room.id}`).emit('room:snapshot', room);
        ackOk(ack, { room });
      } catch (error) { ackError(ack, error); }
    });

    socket.on('room:random-match', (payload = {}, ack) => {
      try {
        const room = roomManager.setRandomMatch(userId, payload.enabled);
        console.log('[clbwzzz][random-match]', { userId, enabled: payload.enabled, randomMatch: room.randomMatch, roomId: room.id });
        io.to(`room:${room.id}`).emit('room:snapshot', room);
        ackOk(ack, { room });
      } catch (error) { ackError(ack, error); }
    });

    
const CHAT_COOLDOWN_MS = 1000;
function chatCooldownBlocked(socket, ack) {
  const now = Date.now();
  const last = Number(socket.__lastChatAt) || 0;
  if (now - last < CHAT_COOLDOWN_MS) {
    ackError(ack, new Error('发言太频繁，请稍后再试'));
    return true;
  }
  socket.__lastChatAt = now;
  return false;
}

    socket.on('lobby:chat', async (payload = {}, ack) => {
      const text = String(payload.text || '').trim().slice(0, 200);
      const channel = ['current', 'world', 'guild', 'private'].includes(payload.channel)
        ? payload.channel
        : 'current';
      if (!text) return ackError(ack, new Error('消息不能为空'));
      // 2026-09-11：服务端权威过滤（大厅/世界/公会/私聊共用）。
      if (containsBlockedWord(text)) return ackError(ack, new Error('消息包含违规词汇，已拦截'));
      if (chatCooldownBlocked(socket, ack)) return;
      const senderId = Number(socket.user.id);
      const message = {
        nickname: socket.user.nickname || socket.user.username,
        text,
        channel,
        at: Date.now(),
        senderId,
      };

      if (channel === 'private') {
        const targetId = Number(payload.targetId);
        if (!Number.isFinite(targetId) || targetId <= 0) {
          return ackError(ack, new Error('缺少私聊目标'));
        }
        const targetSockets = socketsForUser(targetId);
        if (!targetSockets.length) return ackError(ack, new Error('对方不在线'));
        for (const sid of targetSockets) io.to(sid).emit('lobby:chat', message);
        for (const sid of socketsForUser(senderId)) io.to(sid).emit('lobby:chat', message);
        return ackOk(ack, { ok: true });
      }

      if (channel === 'guild') {
        const membership = await db.get('SELECT guild_id FROM guild_members WHERE user_id=?', [senderId]);
        if (!membership) return ackError(ack, new Error('你不在公会中'));
        const members = await db.all('SELECT user_id AS userId FROM guild_members WHERE guild_id=?', [membership.guild_id]);
        const socketIds = new Set();
        for (const member of members) {
          for (const sid of socketsForUser(member.userId)) socketIds.add(sid);
        }
        for (const sid of socketIds) io.to(sid).emit('lobby:chat', message);
        return ackOk(ack, { ok: true });
      }

      io.emit('lobby:chat', message);
      ackOk(ack, { ok: true });
    });

    socket.on('room:chat', (payload = {}, ack) => {
      try {
        // 2026-09-11：服务端权威过滤（旧版房间聊天通道）。
        if (containsBlockedWord(String(payload.text || ''))) {
          return ackError(ack, new Error('消息包含违规词汇，已拦截'));
        }
        if (chatCooldownBlocked(socket, ack)) return;
        const result = roomManager.addChat(userId, payload.text);
        io.to(`room:${result.room.id}`).emit('room:chat', result.message);
        ackOk(ack, { message: result.message });
      } catch (error) { ackError(ack, error); }
    });

    socket.on('room:kick', (payload = {}, ack) => {
      try {
        const targetId = Number(payload.userId);
        const targetMember = roomManager.getRoomByUser(targetId)?.members.get(targetId);
        const targetSocket = targetMember?.socketId ? io.sockets.sockets.get(targetMember.socketId) : null;
        const room = roomManager.kick(userId, targetId);
        targetSocket?.leave(`room:${room.id}`);
        targetSocket?.emit('room:kicked', { roomId: room.id });
        io.to(`room:${room.id}`).emit('room:snapshot', room);
        io.emit('rooms:list', roomManager.listRooms());
        ackOk(ack, { room });
      } catch (error) { ackError(ack, error); }
    });

    socket.on('room:cancel-match', (_payload,ack) => {
      try { matches.cancel(userId); ackOk(ack); }
      catch(error) { ackError(ack,error); }
    });

    socket.on('room:start', async (_payload, ack) => {
      try {
        const room = roomManager.getRoomByUser(userId);
        if (!room || !room.members.get(userId)?.isHost) throw new Error('只有房主可以开始');
        if (room.match) throw new Error('正在匹配中');
        if (singleTeam(room)) {
          await matches.enter(room,userId);
          return ackOk(ack,{room:roomManager.snapshot(roomManager.getRoomByUser(userId)?.id)});
        }
        for (const member of room.members.values()) {
          if (!member.isBot) await assertAdventureAccess(db, member.userId, room);
        }
        if (room !== roomManager.getRoomByUser(userId) || room.match || singleTeam(room)) throw new Error('房间状态已变化');
        ackOk(ack,{room:start(userId)});
      } catch (error) { ackError(ack, error); }
    });

    // 服务端权威 PVP：玩家部署卡牌
    socket.on('pvp:deploy', (payload = {}, ack) => {
      try {
        const room = roomManager.getRoomByUser(userId);
        if (!room) throw new Error('你不在房间中');
        if (room.status !== 'battling') throw new Error('对战未开始');
        const member = room.members.get(Number(userId));
        if (!member) throw new Error('你不在房间中');
        // 转发部署给房间其他成员(各自本地引擎渲染，col 由接收方按视角镜像)
        socket.to(`room:${room.id}`).emit('pvp:deploy', {
          cardId: payload.cardId,
          lane: payload.lane,
          col: payload.col,
          team: member.team,
          nickname: member.nickname,
        });
        ackOk(ack, { ok: true });
      } catch (error) { ackError(ack, error); }
    });

    socket.on('disconnect', () => {
      unregisterSocket(userId, socket.id);
      const previousWatch = watchRooms.get(userId);
      if (previousWatch) {
        socket.leave(`room:${previousWatch.roomId}`);
        watchRooms.delete(userId);
      }
      const snapshot = roomManager.disconnect(userId, (roomId, roomAfterExpiry) => {
        if (roomAfterExpiry) io.to(`room:${roomId}`).emit('room:snapshot', roomAfterExpiry);
        io.emit('rooms:list', roomManager.listRooms());
      });
      if (snapshot) io.to(`room:${snapshot.id}`).emit('room:snapshot', snapshot);
    });
  });
}
