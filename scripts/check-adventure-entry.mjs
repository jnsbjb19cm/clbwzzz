import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import express from 'express';
import { Server } from 'socket.io';
import { io } from 'socket.io-client';
import { campaignStageId } from '../src/data/AdventureCampaign.js';
import { assertAdventureAccess } from '../server/domain/AdventureAccess.js';

for (const route of [0,1]) {
  for (const difficulty of [0,1,2,3]) {
    const stageId = campaignStageId(route,1,difficulty);
    const check = (db,id) => assertAdventureAccess(db,1,{mode:'pve',stageId:id});
    await check({all:async()=>assert.fail('首关不应读取通关记录')},stageId);
    await assert.rejects(check({all:async()=>[]},stageId+1),/前置关卡/);
    await check({all:async()=>[{stageId}]},stageId+1);
  }
}
await assert.rejects(assertAdventureAccess({},1,{mode:'pve',stageId:99999}),/关卡不存在/);

// Server battle simulation replaces global fetch to suppress browser asset loads.
const httpFetch = globalThis.fetch;
process.env.DB_CLIENT = 'sqlite';
process.env.DATABASE_PATH = ':memory:';
const { config } = await import('../server/config.js');
assert.equal(config.databasePath, ':memory:');
const { ensureDatabaseReady } = await import('../server/database.js');
await ensureDatabaseReady();
const { authRouter } = await import('../server/routes/auth.js');
const { registerSocketHandlers } = await import('../server/socket/registerSocketHandlers.js');
const app = express();
app.use(express.json());
app.use('/auth',authRouter);
const server = createServer(app);
const sockets = new Server(server);
registerSocketHandlers(sockets);
const clients = [];
try {
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const url = 'http://127.0.0.1:' + server.address().port;
  for (let n=1;n<=4;n++) {
    const res = await httpFetch(url+'/auth/register',{method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify({username:'entry'+n,nickname:'新手'+n,password:'local-entry-test'})});
    const data = await res.json();
    assert.ok(data.token,data.message);
    const socket = io(url,{transports:['websocket'],reconnection:false,auth:{token:data.token}});
    clients.push(socket);
    await Promise.race([once(socket,'connect'),once(socket,'connect_error').then(([e])=>{throw e;})]);
  }
  async function emit(socket,event,payload={}) {
    const result = await socket.timeout(4000).emitWithAck(event,payload);
    assert.ok(result.ok,event+' '+result.message);
    return result.room;
  }
  for (const [route,party] of [[0,clients.slice(0,1)],[1,clients.slice(1)]]) {
    const [host,...others] = party;
    const stageId = campaignStageId(route,1);
    const locked = await host.timeout(4000).emitWithAck('room:create',{mode:'pve',stageId:stageId+1});
    assert.match(locked.message,/前置关卡/);
    const room = await emit(host,'room:create',{mode:'pve',stageId,mapId:route?5:1});
    for (const guest of others) await emit(guest,'room:join',{roomId:room.id});
    for (const guest of others) await emit(guest,'room:ready',{ready:true});
    const started = await emit(host,'room:start');
    assert.equal(Number(started.stageId),stageId);
    assert.equal(started.members.length,party.length);
    console.log('1-1',stageId,party.length,started.status);
  }
} finally {
  clients.forEach(client=>client.disconnect());
  await new Promise(resolve=>sockets.close(resolve));
}
