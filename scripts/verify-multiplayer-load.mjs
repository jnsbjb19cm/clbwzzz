import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { Server } from 'socket.io';
import { io as connectLegacy } from 'socket.io-client';
import { SocketClient } from '../src/network/SocketClient.js';

process.env.DB_CLIENT = 'sqlite';
process.env.DATABASE_PATH = ':memory:';
const { PvpBattle } = await import('../server/battle/PvpBattle.js');
const { BattleUnit } = await import('../src/battle/BattleUnit.js');
const { getPvpCardDb } = await import('../server/battle/PvpCardDb.js');
const { roomManager } = await import('../server/rooms/RoomManager.js');
const { installPvpGameplayFinal } = await import('../server/battle/PvpGameplayInstall.js');
const { installAuthorityPerformance20260905 } = await import('../server/battle/AuthorityPerformance20260905.js');
const { registerPvpAuthorityHandlers, stopAllPvpAuthorityBattles, emitNewProjectileLaunchEvents, emitRemovedProjectileEvents } = await import('../server/socket/registerPvpAuthorityHandlers.js');
installPvpGameplayFinal();
installAuthorityPerformance20260905();
const db = getPvpCardDb();
let liveBattle;
const originalTick = PvpBattle.prototype.tick;
PvpBattle.prototype.tick = function(dt) {
  liveBattle = this;
  if (!this.testUnitsAdded) {
    this.testUnitsAdded = true;
    for (let i = 0; i < 150; i++) this.engine.units.push(new BattleUnit({
      card: db.getById([1, 4, 11][i % 3]), lane: i % 5, col: i % 2 ? 9 : 2,
      team: i % 2 ? 'enemy' : 'player', instance: {strengthLv: i % 3},
    }));
  }
  return originalTick.call(this, dt);
};
const http = createServer();
const io = new Server(http);
io.use((socket, next) => { socket.user = {id: Number(socket.handshake.auth.token)}; next(); });
registerPvpAuthorityHandlers(io, {cardDb: db});
const clients = [];
try {
  http.listen(0, '127.0.0.1');
  await once(http, 'listening');
  const url = 'http://127.0.0.1:' + http.address().port;
  for (let id = 1; id <= 4; id++) {
    const socket = id === 4
      ? connectLegacy(url, {auth: {token: id}, transports: ['websocket']})
      : new SocketClient({url, getToken: () => String(id)}).connect();
    clients.push(socket);
    await once(socket, 'connect');
    const user = {id, nickname: 'fixture-' + id, level: 1, socketId: socket.id};
    if (id === 1) roomManager.createRoom({user, mode: 'pvp', size: '2v2', mapId: 2});
    else roomManager.joinRoom({roomId: roomManager.getRoomByUser(1).id, user, preferredTeam: id % 2 ? 'blue' : 'red'});
  }
  for (let id = 2; id <= 4; id++) roomManager.setReady(id, true);
  roomManager.markStarted(1);
  const samples = clients.map(() => new Map());
  const lengths = clients.map(() => new Map());
  for (const [i, socket] of clients.entries()) {
    socket.io.engine.on('packet', packet => {
      if (packet.type !== 'message' || typeof packet.data !== 'string' || !packet.data.startsWith('2["pvp:authority:snapshot",')) return;
      const [, snap] = JSON.parse(packet.data.slice(1));
      lengths[i].set(snap.seq, Buffer.byteLength(packet.data));
    });
    socket.on('pvp:authority:snapshot', snap => { if (snap.units?.length >= 150) samples[i].set(snap.seq, snap); });
  }
  await Promise.all(clients.map(s => s.timeout(5000).emitWithAck('pvp:authority:join', {})));
  const end = Date.now() + 4000;
  let seq;
  while (seq == null && Date.now() < end) {
    await new Promise(r => setTimeout(r, 20));
    seq = [...samples[0].keys()].find(key => samples.every(list => list.has(key)));
  }
  assert.ok(seq != null, 'Every player must receive the same live full-roster view');
  for (const [i, list] of samples.entries()) {
    assert.equal(list.get(seq).viewerUserId, i + 1);
    assert.deepEqual(list.get(seq).units, samples[3].get(seq).units);
    assert.ok(!('resourcesByUser' in list.get(seq)));
  }
  const [compact,,,legacy] = lengths.map(list => list.get(seq));
  console.log(JSON.stringify({players: clients.length, units: samples[0].get(seq).units.length, compactBytes: compact, legacyBytes: legacy}));
  assert.ok(compact < legacy * 0.5, 'Dense multiplayer updates should use less than half the old bytes');
  for (const client of clients) {
    // In the game, the lobby handler subscribes members to the room before starting.
    await io.sockets.sockets.get(client.id).join('room:' + roomManager.getRoomByUser(1).id);
  }
  const equip = await clients[0].timeout(5000).emitWithAck('pvp:authority:set-loadout', {loadout:[503], personalStateOnly:true});
  const seen = clients.map(() => []);
  clients.forEach((socket,i) => socket.on('pvp:authority:skill-cast', e => seen[i].push(e)));
  const cast = await clients[0].timeout(5000).emitWithAck('pvp:authority:cast-skill', {skillId:503, personalStateOnly:true});
  assert.ok(cast.ok, cast.message);
  const oldEquip = await clients[3].timeout(5000).emitWithAck('pvp:authority:set-loadout', {loadout:[503]});
  const legacyCast = await clients[3].timeout(5000).emitWithAck('pvp:authority:cast-skill', {skillId:503});
  assert.ok(legacyCast.ok, legacyCast.message);
  console.log(JSON.stringify({castReplyBytes:Buffer.byteLength(JSON.stringify(cast)),legacyCastReplyBytes:Buffer.byteLength(JSON.stringify(legacyCast))}));
  assert.ok(cast.personal && !cast.snapshot, 'a personal-only action receipt must omit the full battlefield');
  assert.equal(cast.personal.viewerUserId,1);
  assert.ok(cast.personal.skill.mp < equip.personal.skill.mp && cast.personal.skill.cooldowns[503] > 0);
  assert.ok(oldEquip.snapshot.units.length >= 150 && legacyCast.snapshot.units.length >= 150);
  const endCast = Date.now() + 2000;
  while (Date.now() < endCast && !samples.every(list => [...list.keys()].some(seq => seq > legacyCast.snapshot.seq))) {
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  assert.ok(samples.every(list => [...list.keys()].some(seq => seq > legacyCast.snapshot.seq)));
  assert.ok(seen.every(events => events.filter(e => e.userId === 1 && e.skillId === 503).length === 1));
  // Stall one transport while the real room and the other three clients run.
  const conn = io.sockets.sockets.get(clients[1].id).conn;
  const transport = conn.transport;
  const healthyCount = samples[0].size;
  transport.writable = false;
  try {
    await clients[2].timeout(5000).emitWithAck('pvp:authority:set-loadout', {loadout:[503], personalStateOnly:true});
    const peerCast = await clients[2].timeout(5000).emitWithAck('pvp:authority:cast-skill', {skillId:503, personalStateOnly:true});
    assert.ok(peerCast.ok, peerCast.message);
    await new Promise(resolve => setTimeout(resolve, 640));
    const queued = conn.writeBuffer.filter(p => typeof p.data === 'string' && p.data.startsWith('2["pvp:authority:snapshot",')).length;
    console.log({ queuedWorldsForSlowPeer:queued, healthyUpdates:samples[0].size - healthyCount });
    assert.ok(samples[0].size > healthyCount + 2, 'A blocked peer must not throttle the room');
    assert.ok(queued <= 1, 'A blocked peer should not accumulate a replay queue of stale periodic snapshots');
  } finally {
    transport.writable = true;
    conn.flush();
  }
  const latest = Math.max(...samples[0].keys());
  const deadline = Date.now() + 2000;
  while (Math.max(...samples[1].keys()) <= latest && Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  assert.ok(Math.max(...samples[1].keys()) > latest, 'The delayed peer must catch up');
  assert.equal(seen[1].filter(e => e.userId === 3 && e.skillId === 503).length, 1);
  const volley = Array.from({length:12}, (_,i) => ({ id:500000+i, launched:true, done:false, trajectory:'straight',
    x:2, y:2, flightStartCol:2, flightEndCol:8, lane:2, _flightDuration:1 }));
  const entry = {battle:{engine:{time:1, projectiles:volley}}};
  const received = clients.map(() => ({ launches:[], removals:[], packets:0 }));
  for (const [i,socket] of clients.entries()) {
    const record = (kind, rows) => {
      const ids = rows.map(row => Number(row.projectile?.id ?? row.id)).filter(id => id >= 500000);
      if (ids.length) { received[i].packets++; received[i][kind].push(...ids); }
    };
    socket.on('pvp:authority:projectile-spawn', p => record('launches',[p]));
    socket.on('pvp:authority:projectile-despawn', p => record('removals',[p]));
    socket.on('pvp:authority:projectiles', p => record(p.kind === 'spawn' ? 'launches' : 'removals',p.events));
  }
  const room = roomManager.getRoomByUser(1);
  emitNewProjectileLaunchEvents(io, room, entry);
  entry.battle.engine.projectiles = [];
  emitRemovedProjectileEvents(io, room, entry, new Map(volley.map(p => [p.id,p])));
  const volleyEnd = Date.now() + 2000;
  while (received.some(r => r.removals.length < volley.length) && Date.now() < volleyEnd) await new Promise(r => setTimeout(r, 10));
  for (const peer of received) {
    assert.deepEqual(peer.launches, volley.map(p => p.id));
    assert.deepEqual(peer.removals, peer.launches);
  }
  console.log({volleyPackets:received.map(peer => peer.packets)});
  assert.deepEqual(received.map(peer => peer.packets), [2,2,2,24]);
  const finished = clients.map(() => []);
  clients.forEach((s,i) => s.on('pvp:authority:finished', state => finished[i].push(state.battleReport.status)));
  liveBattle.battleReport.rewardsEnabled = false; // This fixture uses ephemeral players without account profiles.
  liveBattle.engine.enemyHeroHp = 0;
  const finishDeadline = Date.now() + 2500;
  while (!finished.every(states => states.includes('settled')) && Date.now() < finishDeadline) {
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  await new Promise(resolve=>setTimeout(resolve, 300));
  console.log({finishNotifications:finished.map(states => states.length)});
  for (const states of finished) assert.deepEqual(states, ['pending','settled']);
  const recovered = once(clients[0], 'pvp:authority:snapshot');
  await clients[0].timeout(2000).emitWithAck('pvp:authority:join',{});
  assert.equal((await recovered)[0].battleReport.status, 'settled');

  // The lobby reuses the lowest free room number while the finished battle is retained.
  for (const id of [4, 3, 2, 1]) roomManager.leave(id);
  const players = clients.slice(0,2).map((socket,i) => ({id:i+1, nickname:'next-'+i, level:1, socketId:socket.id}));
  roomManager.createRoom({user:players[0], mode:'pvp', size:'1v1', mapId:2});
  const nextRoom = roomManager.getRoomByUser(1);
  assert.equal(nextRoom.id, room.id);
  roomManager.joinRoom({roomId:nextRoom.id, user:players[1], preferredTeam:'red'});
  roomManager.setReady(2,true);
  roomManager.markStarted(1);
  for (const [i, socket] of clients.slice(0, 2).entries()) {
    const firstWorld = once(socket, 'pvp:authority:snapshot');
    await socket.timeout(2000).emitWithAck('pvp:authority:join',{});
    const [fresh] = await firstWorld;
    assert.equal(fresh.viewerTeam, i === 0 ? 'blue' : 'red');
    assert.equal(fresh.status, 'playing');
    assert.equal(fresh.battleReport, null);
  }
} finally {
  clients.forEach(socket => socket.disconnect());
  stopAllPvpAuthorityBattles();
  await io.close();
  PvpBattle.prototype.tick = originalTick;
}
