import { io } from 'socket.io-client';
import { decodeUnitColumns } from './AuthorityUnitColumns.js';
import { notifySessionReplaced } from '../core/SessionReplaced.js';
import { trackSocketConnection, untrackSocketConnection } from './SocketRegistry.js';

// 2026-09-11 跨机：开发模式用当前主机名（局域网 IP 访问时自动连同一台机器的 3001）。
const DEV_SOCKET_HOST = (() => {
  try { return globalThis.location?.hostname || 'localhost'; } catch { return 'localhost'; }
})();
// 2026-10-11：Node 里（服务端/验证脚本）没有 import.meta.env，直接取会 TypeError。
// 与 ApiClient 同一处理：先兜底成空对象，浏览器行为不变。
const VITE_ENV = import.meta.env ?? {};
const DEFAULT_SOCKET_URL = VITE_ENV.VITE_SOCKET_URL || (
  VITE_ENV.DEV ? `http://${DEV_SOCKET_HOST}:3001` : (globalThis.location?.origin || '')
);

export class SocketClient {
  constructor({ url = DEFAULT_SOCKET_URL, getToken = () => '' } = {}) {
    this.url = url;
    this.getToken = getToken;
    this.socket = null;
    this._socketAuthToken = '';
  }

  connect() {
    const token = this.getToken();
    if (this.socket?.connected) {
      // Reuse only when the live transport still belongs to the current login token.
      if (!this._socketAuthToken || this._socketAuthToken === token) return this.socket;
      try { this.socket.disconnect(); } catch { /* ignore */ }
    }
    if (!this.socket) {
      this.socket = io(this.url, {
        autoConnect: false,
        auth: { token, unitColumns: 1, projectileBatches: 1 },
        transports: ['websocket', 'polling'],
      });
      this.socket.on('session:kicked', (payload) => this.handleSessionKicked(payload));
      this.socket.on('connect_error', (error) => this.handleConnectError(error));
      this.socket.prependAny((event, snapshot) => {
        if (event === 'pvp:authority:snapshot' && snapshot?.unitColumns) {
          snapshot.units = decodeUnitColumns(snapshot.unitColumns);
          delete snapshot.unitColumns;
        }
      });
    }
    this._socketAuthToken = token;
    this.socket.auth = { token, unitColumns: 1, projectileBatches: 1 };
    trackSocketConnection(this.socket);
    this.socket.connect();
    return this.socket;
  }

  handleSessionKicked(payload = {}) {
    const tokenStillSame = !this._socketAuthToken || this.getToken() === this._socketAuthToken;
    untrackSocketConnection(this.socket);
    try { this.socket?.disconnect(); } catch { /* ignore */ }
    if (tokenStillSame) notifySessionReplaced(payload);
  }

  handleConnectError(error) {
    const code = error?.data?.code || error?.code;
    const rawMessage = String(error?.description || error?.message || '');
    if (code !== 'SESSION_REPLACED' && !/^SESSION_REPLACED\b/.test(rawMessage)) return;
    const tokenStillSame = !this._socketAuthToken || this.getToken() === this._socketAuthToken;
    untrackSocketConnection(this.socket);
    try { this.socket?.disconnect(); } catch { /* ignore */ }
    if (!tokenStillSame) return;
    const message = error?.data?.message || rawMessage.replace(/^SESSION_REPLACED:\s*/i, '');
    notifySessionReplaced(message);
  }

  disconnect() {
    untrackSocketConnection(this.socket);
    this.socket?.disconnect();
  }

  emitAck(event, payload = {}) {
    const CHAT_EVENTS = new Set(['lobby:chat', 'room:chat', 'room:chat:v2', 'battle:chat:current']);
    if (CHAT_EVENTS.has(String(event))) {
      const now = Date.now();
      const last = Number(this._lastChatAt) || 0;
      if (now - last < 1000) {
        return Promise.reject(new Error('发言太频繁，请稍后再试'));
      }
      this._lastChatAt = now;
    }
    const socket = this.connect();
    return new Promise((resolve, reject) => {
      socket.timeout(8000).emit(event, payload, (error, response) => {
        if (error) return reject(new Error('服务器响应超时'));
        if (!response?.ok) return reject(new Error(response?.message || '操作失败'));
        return resolve(response);
      });
    });
  }

  // ---------- 房间 ----------
  listRooms() {
    return this.emitAck('rooms:list').then((r) => r.rooms);
  }

  createRoom({ mode = 'pvp', size = '3v3', stageId, mapId, bossId, difficulty, name, endless } = {}) {
    return this.emitAck('room:create', {
        mode,
        endless,
      size,
      stageId,
      mapId,
      bossId,
      difficulty,
      name,
    }).then((r) => r.room);
  }

  joinRoom(roomId, team = 'blue') {
    return this.emitAck('room:join', { roomId, team }).then((r) => r.room);
  }

  /** 显式同步当前所在界面，供“邀请大厅玩家”服务做服务端候选人校验。 */
  setLobbyPresence(state) {
    return this.emitAck('lobby:presence', { state }).then((r) => r.state);
  }

  listRoomInviteCandidates() {
    return this.emitAck('room:invite:list').then((r) => r.players ?? []);
  }

  sendRoomInvite(targetUserId) {
    return this.emitAck('room:invite:send', { targetUserId }).then((r) => ({
      invite: r.invite,
      target: r.target,
      duplicated: Boolean(r.duplicated),
    }));
  }

  respondRoomInvite(inviteId, accept) {
    return this.emitAck('room:invite:respond', { inviteId, accept: Boolean(accept) }).then((r) => ({
      accepted: Boolean(r.accepted),
      room: r.room ?? null,
    }));
  }

  /** 观战：订阅房间快照/开始事件（不入成员、不可部署） */
  watchRoom(roomId) {
    return this.emitAck('room:watch', { roomId }).then((r) => r.room);
  }

  leaveWatch() {
    return this.emitAck('room:leave-watch').then((r) => r);
  }

  /** 观战：订阅服务端权威战斗快照 */
  spectateRoom(roomId) {
    return this.emitAck('pvp:authority:spectate', { roomId }).then((r) => r);
  }

  leaveSpectate(roomId) {
    return this.emitAck('pvp:authority:leave-spectate', { roomId });
  }

  leaveRoom() {
    return this.emitAck('room:leave').then((r) => r.room);
  }

  setReady(ready) {
    return this.emitAck('room:ready', { ready }).then((r) => r.room);
  }

  setDeck(deckNo) {
    return this.emitAck('room:set-deck', { deckNo }).then((r) => r.room);
  }

  switchTeam() {
    return this.emitAck('room:switch-team').then((r) => r.room);
  }

  changeMap(mapId) {
    return this.emitAck('room:change-map', { mapId }).then((r) => r.room);
  }

  setRule(allowUnbalanced) {
    return this.emitAck('room:set-rule', { allowUnbalanced }).then((r) => r.room);
  }

  setRandomMatch(enabled) {
    return this.emitAck('room:random-match', { enabled }).then((r) => r.room);
  }

  sendPvpDeploy(payload) {
    return this.emitAck('pvp:deploy', payload);
  }

  sendLobbyChat(text, channel = 'current', targetId = null) {
    return this.emitAck('lobby:chat', { text, channel, targetId });
  }

  sendChat(text) {
    return this.emitAck('room:chat', { text }).then((r) => r.message);
  }

  kick(userId) {
    return this.emitAck('room:kick', { userId }).then((r) => r.room);
  }

  startGame() {
    return this.emitAck('room:start').then((r) => r.room);
  }

  // ---------- 服务端权威战斗(PVP / 多人 BOSS) ----------
  pvpDeploy(cardId, lane, col) {
    return this.emitAck('pvp:deploy', { cardId, lane, col }).then((r) => r.result);
  }

  // ---------- 事件订阅 ----------
  on(event, handler) {
    const socket = this.connect();
    socket.on(event, handler);
    return () => socket.off(event, handler);
  }
}
