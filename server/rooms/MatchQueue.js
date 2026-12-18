// Queue entries belong to a live room object, never to its reusable number.
const LIMIT = 20_000;
const members = room => [...room.members.values()];
export function singleTeam(room) {
  return room?.mode === 'pvp' && !room.randomMatch && new Set(members(room).map(m => m.team)).size === 1;
}

function roster(room) {
  return JSON.stringify(members(room).map(m => [m.userId,m.team,m.selectedDeckNo,m.ready,m.connected,m.isHost]));
}

export async function deckStrength(db, player, cards) {
  const rows = await db.all(`SELECT c.card_id AS cardId, c.craft_quality AS quality, c.strength_lv AS stars
    FROM player_decks d JOIN deck_cards c ON c.deck_id=d.id
    WHERE d.user_id=? AND d.deck_no=? ORDER BY c.slot_index LIMIT 10`, [player.userId, player.selectedDeckNo]);
  if (!rows.length) throw new Error(player.nickname + '的战团还没有卡牌');
  // Reward a full lineup, card tier, crafted quality and enhancement separately.
  return rows.reduce((sum,c) => sum + 10 + 3 * (cards.getById(c.cardId)?.quality || 1)
    + 2 * Number(c.quality) + 2 * Number(c.stars), 0);
}

export function createMatchQueue({manager, io, score, start, now = Date.now, schedule = setTimeout}) {
  const queue = new Map();
  let sequence = 0;
  function sync(room) {
    io.to('room:'+room.id).emit('room:snapshot',manager.snapshot(room.id));
    io.emit('rooms:list',manager.listRooms());
  }
  function drop(room) {
    const entry = queue.get(room);
    if (!entry) return;
    clearTimeout(entry.timer);
    queue.delete(room);
    room.match = null;
  }
  function live(entry) {
    const {room} = entry;
    return manager.getRoom(room.id) === room && room.status === 'waiting' && room.match === entry.state
      && roster(room) === entry.roster && members(room).every(m => io.sockets.sockets.get(m.socketId)?.connected);
  }
  function merge(a,b) {
    const home = a.room, away = b.room;
    const otherSide = home.members.get(a.host).team === 'blue' ? 'red' : 'blue';
    drop(home); drop(away);
    // Lock both rosters before emitting a single starting snapshot.
    for (const m of members(away)) {
      const socket = io.sockets.sockets.get(m.socketId);
      socket.leave('room:'+away.id);
      socket.join('room:'+home.id);
      m.team = otherSide;
      m.isHost = false;
      m.ready = true;
      m.joinOrder = ++manager.joinSequence;
      home.members.set(m.userId,m);
      manager.userRoom.set(m.userId,home.id);
    }
    away.members.clear();
    manager.destroyRoom(away.id);
    home.chat = [];
    home.allowUnbalanced = false;
    start(a.host);
  }
  function tick(entry) {
    const {room,state} = entry;
    if (!live(entry)) {
      drop(room);
      if (manager.getRoom(room.id) === room && room.status === 'waiting') sync(room);
      return;
    }
    const time = now();
    if (state.phase === 'bots') {
      drop(room);
      room.randomMatch = true;
      start(entry.host);
      return;
    }
    if (time >= state.deadline) {
      state.phase = 'bots';
      sync(room);
      entry.timer = schedule(()=>tick(entry),1800);
      return;
    }
    let best = null, distance = Infinity;
    for (const candidate of queue.values()) {
      if (candidate === entry || candidate.state.phase !== 'searching' || candidate.state.deadline <= time
          || candidate.room.members.size !== room.members.size || !live(candidate)) continue;
      const diff = Math.abs(entry.power-candidate.power)/Math.max(entry.power,candidate.power,1);
      const waited = LIMIT - (Math.min(state.deadline,candidate.state.deadline)-time);
      if (diff <= .12 + .38 * waited / LIMIT && diff < distance) { best=candidate; distance=diff; }
    }
    if (best) {
      // Request order is stable even if the second team's database reads finish first.
      if (best.order < entry.order) merge(best,entry);
      else merge(entry,best);
      return;
    }
    entry.timer = schedule(()=>tick(entry),Math.min(400,state.deadline-time));
  }
  async function enter(room,host) {
    if (!singleTeam(room) || !room.members.get(host)?.isHost || room.status !== 'waiting') throw new Error('仅单方有人的房间可由房主匹配');
    if (room.match || queue.has(room)) throw new Error('正在匹配中');
    if (members(room).some(m=>!m.connected || m.isBot || (!m.isHost && !m.ready))) throw new Error('请等待全员准备');
    const order = ++sequence;
    const mapId = room.mapId;
    const before = roster(room);
    const scores = await Promise.all(members(room).map(score));
    if (manager.getRoom(room.id)!==room || room.match || queue.has(room) || room.status!=='waiting' || before!==roster(room) || !singleTeam(room)) {
      throw new Error('房间状态已变化，请重新匹配');
    }
    if (mapId !== room.mapId) throw new Error('地图已变更，请重新匹配');
    const state = {phase:'searching',deadline:now()+LIMIT};
    const entry = {room,host,state,order,roster:before,power:scores.reduce((sum,n)=>sum+n,0)};
    room.match=state;
    queue.set(room,entry);
    sync(room);
    tick(entry);
  }
  function cancel(userId) {
    const room=manager.getRoomByUser(userId);
    if (!room?.match) throw new Error('匹配已结束');
    if (!room.members.get(userId).isHost) manager.setReady(userId,false);
    drop(room);
    sync(room);
  }
  return {enter,cancel};
}
