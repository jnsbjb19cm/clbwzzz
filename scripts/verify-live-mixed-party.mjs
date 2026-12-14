import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import { once } from 'node:events';
import { SocketClient } from '../src/network/SocketClient.js';
import { chromium } from '@playwright/test';
import { Server } from 'socket.io';
import { createServer } from 'vite';

process.env.DB_CLIENT = 'sqlite';
process.env.DATABASE_PATH = ':memory:';
const { PvpBattle } = await import('../server/battle/PvpBattle.js');
const { BattleUnit } = await import('../src/battle/BattleUnit.js');
const { getPvpCardDb } = await import('../server/battle/PvpCardDb.js');
const { roomManager } = await import('../server/rooms/RoomManager.js');
const { installPvpGameplayFinal } = await import('../server/battle/PvpGameplayInstall.js');
const { installAuthorityPerformance20260905 } = await import('../server/battle/AuthorityPerformance20260905.js');
const { registerPvpAuthorityHandlers, stopAllPvpAuthorityBattles } = await import('../server/socket/registerPvpAuthorityHandlers.js');
installPvpGameplayFinal();
installAuthorityPerformance20260905();
const db = getPvpCardDb();
const threeVsThree = process.env.PARTY_3V3 === '1';
const extraClients = [];
const playerCount = threeVsThree ? 6 : 2;
const bossCount = Number(process.env.BOSS_UNITS) || 0;
const { CoopBossBattle } = await import('../server/battle/CoopBossBattle.js');
const battleClass = bossCount ? CoopBossBattle : PvpBattle;
const tick = battleClass.prototype.tick;
const serverTicks = [];
const mixedParty = [58,58,2,2,2,2,2,66,66,45,45,45,45,45,67,67,67];
const bossParty = [21,21,21,21,21,25,25,20,20,70,70,32,32,36,51,2,2,28,28,45,45,45,41,41,20,32];
const ids = bossCount ? Array.from({length:bossCount-1}, (_,i)=>bossParty[i%bossParty.length]) : threeVsThree ? [...mixedParty,...bossParty,...mixedParty] : mixedParty;
let battle, cpuSession, running = false;
battleClass.prototype.tick = function(dt) {
  battle = this;
  if (!running) return;
  const started = performance.now();
  try { return tick.call(this, dt); } finally { serverTicks.push(performance.now()-started); }
};

const cacheDir = await mkdtemp(path.join(os.tmpdir(), 'live-party-'));
const vite = await createServer({cacheDir, server:{host:'127.0.0.1', port:0, open:false, hmr:false}, logLevel:'error'});
const io = new Server(vite.httpServer);
io.use((s,next) => {s.user = {id:Number(s.handshake.auth.token)}; next();});
registerPvpAuthorityHandlers(io, {cardDb:db});
// Only the red player's battle connection passes through this loopback proxy.
// Delay bytes in both directions without reordering them or delaying asset loads.
const connections = new Set();
function forward(source, destination) {
  let nextAt = 0, count = 0;
  const timers = new Set();
  function schedule(write) {
    const jitter = (++count % 12 === 0) ? 70 : 0;
    const now = performance.now();
    nextAt = Math.max(nextAt, now + 60 + jitter);
    const timer = setTimeout(() => {
      timers.delete(timer);
      if (!destination.destroyed) write();
    }, nextAt - now);
    timers.add(timer);
  }
  source.on('data', chunk => schedule(() => {
    if (!destination.write(chunk)) source.pause();
  }));
  destination.on('drain', () => source.resume());
  source.on('end', () => schedule(() => destination.end()));
  source.on('close', () => {for (const timer of timers) clearTimeout(timer);});
}
const delayed = net.createServer(incoming => {
  const upstream = net.connect(vite.httpServer.address().port, '127.0.0.1');
  for (const socket of [incoming, upstream]) {
    connections.add(socket);
    socket.on('error', () => {incoming.destroy();upstream.destroy();});
    socket.on('close', () => connections.delete(socket));
  }
  forward(incoming, upstream);
  forward(upstream, incoming);
});
const browsers = [], pages = [];
try {
  await vite.listen();
  delayed.listen(0,'127.0.0.1');
  await once(delayed,'listening');
  const url = 'http://127.0.0.1:' + vite.httpServer.address().port;
  const errors = [];
  for (let id = 1; id <= 2; id++) {
    const browser = await chromium.launch({channel:'msedge'});
    browsers.push(browser);
    const page = await browser.newPage({viewport:bossCount ? {width:2540,height:1250} : {width:1440,height:900}});
    pages.push(page);
    if (id === 2 && process.env.REMOTE_CPU_RATE) {
      const session = await page.context().newCDPSession(page);
      await session.send('Emulation.setCPUThrottlingRate', {rate:Number(process.env.REMOTE_CPU_RATE)});
    }
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/api/**', r=>r.fulfill({status:401,contentType:'application/json',body:'{}'}));
    await page.goto(url, {waitUntil:'domcontentloaded',timeout:120000});
    await page.waitForFunction(()=>window.__renderPvpWildernessBattleFixture);
    const sid = await page.evaluate(async ({id,serverUrl}) => {
      const {SocketClient} = await import('/src/network/SocketClient.js');
      const client = window.liveBattleSocket = new SocketClient({url:serverUrl,getToken:()=>String(id)});
      const socket = client.connect();
      if (!socket.connected) await new Promise(r=>socket.once('connect', r));
      return socket.id;
    }, {id,serverUrl:id === 1 ? url : "http://127.0.0.1:" + delayed.address().port});
    const user = {id, nickname:'peer-' + id, level:1, socketId:sid};
    if (id === 1) roomManager.createRoom(bossCount ? {user, mode:'boss', bossId:'boss_dot', difficulty:'简单',size:'3v3',mapId:2} : {user, mode:'pvp',size:threeVsThree ? '3v3' : '1v1',mapId:2});
    else roomManager.joinRoom({user, roomId:roomManager.getRoomByUser(1).id, preferredTeam:bossCount ? 'blue' : 'red'});
    await io.sockets.sockets.get(sid).join('room:' + roomManager.getRoomByUser(1).id);
  }
  // Two independent foreground browsers measure the frame cost. Four real
  // socket clients fill the other seats without competing for the same GPU.
  for (let id=3; id<=playerCount; id++) {
    const client = new SocketClient({url,getToken:()=>String(id)});
    const socket = client.connect();
    extraClients.push(client);
    await once(socket,'connect');
    const roomId = roomManager.getRoomByUser(1).id;
    roomManager.joinRoom({user:{id,nickname:'peer-'+id,level:1,socketId:socket.id},roomId,
      preferredTeam:id%2 ? 'blue' : 'red'});
    await io.sockets.sockets.get(socket.id).join('room:'+roomId);
  }
  for (let id=2; id<=playerCount; id++) roomManager.setReady(id,true);
  roomManager.markStarted(1);
  const roomId = roomManager.getRoomByUser(1).id;
  const extraCasts = extraClients.map(()=>[]);
  for (const [i,client] of extraClients.entries()) {
    client.on('pvp:authority:skill-cast',e=>extraCasts[i].push([e.userId,e.skillId]));
    await client.emitAck('pvp:authority:join',{});
    await client.emitAck('pvp:authority:set-loadout',{loadout:[i%2 ? 517 : 503],personalStateOnly:true});
  }
  for (const [i,page] of pages.entries()) {
    await page.evaluate(async options => {
      await window.__renderPvpWildernessBattleFixture({...options,socket:liveBattleSocket});
      window.liveStats = {casts:[], frames:[], worlds:0, active:0, track:false,steady:[]};
      liveBattleSocket.on('pvp:authority:skill-cast', e => liveStats.casts.push([e.userId,e.skillId]));
      liveBattleSocket.on('pvp:authority:snapshot', () => liveStats.worlds++);
      if (PerformanceObserver.supportedEntryTypes.includes('long-animation-frame')) {
        liveStats.longFrames = [];
        new PerformanceObserver(list => {
          for (const f of list.getEntries()) {
            liveStats.longFrames.push({at:Math.round(f.startTime), ms:Math.round(f.duration),
              layout:Math.round(f.styleAndLayoutStart ? f.startTime+f.duration-f.styleAndLayoutStart : 0),
              scripts:f.scripts.slice().sort((a,b)=>b.duration-a.duration).slice(0,3).map(s=>[
                s.invoker || s.invokerType, s.sourceURL.split('?')[0].split('/').at(-1),
                s.sourceFunctionName,Math.round(s.duration),Math.round(s.forcedStyleAndLayoutDuration)])});
          }
        }).observe({type:'long-animation-frame'});
      }
      if (options.panel) {
        const {perfOverlay} = await import('/src/ui/PerfOverlay20260911.js');
        perfOverlay.start();
      }
      const draw = __pvpFixtureBattle.renderer.draw;
      let previous;
      if (options.trace) {
        liveStats.costs=[];
        const record=(obj,name)=>{
          const original=obj[name];
          if (!original) return;
          obj[name]=function(...args){
            const t=performance.now();
            const result=original.apply(this,args);
            const ms=performance.now()-t;
            if(ms>10 && liveStats.track) {
              const unit = name === 'drawUnitSprite' ? args[2] : null;
              const source = name === 'drawImage' ? args[0] : null;
              const detail = unit ? [unit.cardId,unit.res,unit.__pvpAuthorityAnimState,unit.frozenUntil>args[1].time]
                : source ? [source.currentSrc?.split('/').at(-1),source.width,source.height] : undefined;
              liveStats.costs.push([Math.round(t),name,Math.round(ms),detail]);
            }
            return result;
          };
        };
        for (const key of ['drawImage','restore']) record(__pvpFixtureBattle.renderer.ctx,key);
        for(const key of ['drawUnits','drawUnitSprite','drawUnitHalo','drawUnitUi','drawUnitCardFace','drawImpactFx','drawGlobalFxPack','drawSkillFx','drawFloats','drawProjectiles']) record(__pvpFixtureBattle.renderer,key);
        for(const key of ['syncHud','renderHand','syncCooldownOverlay','syncPlaceGridOverlay']) record(__pvpFixtureBattle,key);
      }
      __pvpFixtureBattle.renderer.draw = function(engine) {
        const now = performance.now();
        if (liveStats.track && previous >= liveStats.started) {
          liveStats.frames.push(now - previous);
          if (previous >= liveStats.started+2000) liveStats.steady.push(now-previous);
          if (engine.skillFx?.length) liveStats.active++;
        }
        previous = now;
        return draw.call(this,engine);
      };
    },{roomId,team:bossCount || i === 0 ? 'blue' : 'red',bossId:bossCount ? 'boss_dot' : undefined,mapId:2,trace:i===1 && !!process.env.TRACE_BATTLE,panel:i===1 && !!process.env.TEST_PEAK_PANEL});
  }
  assert.ok(battle);
  const split = threeVsThree ? Math.floor(ids.length/2) : 9;
  for (const [i,id] of ids.entries()) {
    const unit = new BattleUnit({card:db.getById(id), lane:i%5, col:bossCount ? (i<15 ? 4-Math.floor(i/5) : 7+Math.floor((i-15)/5)%3) : i<split ? 3 : 8,
      team:i<(bossCount ? 15 : split) ? 'player':'enemy', instance:{craftQuality:3}});
    if (threeVsThree) unit.pvpOwnerUserId = unit.team === 'player' ? 1 + 2*(i%3) : 2 + 2*(i%3);
    battle.engine.units.push(unit);
  }
  running = true;
  await Promise.all(pages.map(p => p.waitForFunction(expected=> {
    const ids = new Set(__pvpFixtureBattle.engine.units.map(u=>u.cardId));
    return expected.every(id=>ids.has(id));
  },bossCount ? [75,21,25,20,70,45] : [58,2,66,45,67])));
  if (bossCount) {
    await Promise.all(pages.map(p=>p.evaluate(()=>{
      liveStats.started = performance.now();
      liveStats.track = true;
    })));
  } else {
    await Promise.all(pages.map((p,i) => p.evaluate(async id => {
      await liveBattleSocket.emitAck('pvp:authority:set-loadout', {loadout:[id],personalStateOnly:true});
    },i===0 ? 503 : 517)));
    await Promise.all(pages.map((p,i) => p.waitForFunction(id=>__pvpFixtureBattle.engine.skillLoadout[0]===id,i===0?503:517)));
    if (threeVsThree) {
      await Promise.all(pages.map(p=>p.evaluate(()=>{liveStats.started=performance.now();liveStats.track=true;})));
      await new Promise(resolve=>setTimeout(resolve,4000));
      await Promise.all(pages.map(p=>p.evaluate(()=>{
        const frames=liveStats.frames.slice().sort((a,b)=>a-b);
        liveStats.ordinary={frames:frames.length,p95:frames[Math.floor(.95*frames.length)],worst:frames.at(-1)};
        liveStats.frames.length=liveStats.steady.length=0;
      })));
    }
    await Promise.all([...extraClients.map((client,i)=>client.emitAck('pvp:authority:cast-skill',
      {skillId:i%2 ? 517 : 503, personalStateOnly:true})),...pages.map(page => page.evaluate(()=>{
      liveStats.started = performance.now();
      liveStats.track = true;
      liveStats.startMp = __pvpFixtureBattle.engine.heroMp;
      __pvpFixtureBattle.tryCastSkillBySlot(0);
    }))]);
    await Promise.all(pages.map(page=>page.waitForFunction(count=>liveStats.casts.length===count && liveStats.active>=12
      && __pvpFixtureBattle.engine.heroMp<liveStats.startMp, playerCount, {timeout:45000})));
  }
  if (process.env.PROFILE_REMOTE) {
    cpuSession = await pages[1].context().newCDPSession(pages[1]);
    await cpuSession.send('Profiler.enable');
    await cpuSession.send('Profiler.start');
  }
  const observeMs = Number(process.env.LIVE_OBSERVE_MS) || 2000;
  await new Promise(r=>setTimeout(r,observeMs));
  if (cpuSession) {
    const {profile} = await cpuSession.send('Profiler.stop');
    const costs = new Map();
    const nodes = new Map(profile.nodes.map(n => [n.id,n.callFrame]));
    for (const [i,id] of profile.samples.entries()) {
      const frame = nodes.get(id);
      const key = (frame.url || '').split('?')[0].split('/').at(-1) + '#' + frame.functionName;
      costs.set(key,(costs.get(key)||0) + profile.timeDeltas[i]/1000);
    }
    console.log('Remote CPU samples (ms)',JSON.stringify([...costs].sort((a,b)=>b[1]-a[1]).slice(0,24)));
  }
  for (const p of pages) await p.evaluate(async () => {
    liveStats.track = false;
    const start = performance.now();
    await liveBattleSocket.emitAck('pvp:authority:clock-sync', {clientSendMs:start});
    liveStats.rttMs = Math.round(performance.now() - start);
  });
  const result = await Promise.all(pages.map(p=>p.evaluate(()=>{
    const s = liveStats, sorted = s.frames.slice().sort((a,b)=>a-b);
    const steady=s.steady.sort((a,b)=>a-b);
    return {ordinary:s.ordinary,steadyP95:steady[Math.floor(steady.length*.95)],steadyWorst:steady.at(-1),team:__pvpFixtureBattle.pvp.team,units:__pvpFixtureBattle.engine.units.length,
      panel:document.querySelector('.clbwz-perf-panel')?.textContent, peak:globalThis.__clbwzPerf?.().慢帧?.[0],
      costs:s.costs?.sort((a,b)=>b[2]-a[2]).slice(0,15),
      lateAssets:s.costs && performance.getEntriesByType('resource').filter(r=>r.responseEnd>=s.started-200 && /\.png|\.webp/.test(r.name)).slice(-15).map(r=>[Math.round(r.responseEnd),r.name.split('/').at(-1).split('?')[0]]),
      longFrames:s.longFrames?.filter(f=>f.at+f.ms>s.started).sort((a,b)=>b.ms-a.ms).slice(0,3),
      rttMs:s.rttMs,snapshots:s.worlds,casts:s.casts,mpBefore:s.startMp,mpAfter:__pvpFixtureBattle.engine.heroMp,
      activeFrames:s.active,frames:sorted.length,medianMs:sorted[Math.floor(sorted.length*.5)],p95Ms:sorted[Math.floor(sorted.length*.95)],worstMs:sorted.at(-1),over50:sorted.filter(ms=>ms>50).length};
  })));
  const expectedCasts=Array.from({length:playerCount},(_,i)=>[i+1,i%2 ? 517 : 503]);
  for(const casts of extraCasts) assert.deepEqual(casts.sort((a,b)=>a[0]-b[0]),expectedCasts);
  console.log(JSON.stringify({players:playerCount,peers:result, serverMaxMs:Math.max(...serverTicks)}));
  assert.deepEqual(errors,[]);
  if (process.env.TEST_PEAK_PANEL) {
    assert.ok(result[1].peak?.ms >= 33 && result[1].peak.phases);
    assert.match(result[1].panel,/近10秒峰值/);
  }
  for (const peer of result) {
    if (bossCount) { assert.deepEqual(peer.casts,[]); assert.ok(peer.snapshots>5 && peer.frames>5); continue; }
    assert.deepEqual(peer.casts.sort((a,b)=>a[0]-b[0]),expectedCasts);
    assert.ok(peer.snapshots>5 && peer.mpAfter<peer.mpBefore);
  }
} finally {
  for (const client of extraClients) client.disconnect();
  stopAllPvpAuthorityBattles();
  battleClass.prototype.tick = tick;
  await Promise.all(browsers.map(b=>b.close()));
  for (const connection of connections) connection.destroy();
  if (delayed.listening) await new Promise(resolve=>delayed.close(resolve));
  await io.close();
  await vite.close();
  await rm(cacheDir,{recursive:true,force:true});
}
