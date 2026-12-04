import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { once } from 'node:events';
import { chromium } from '@playwright/test';
import { Server } from 'socket.io';
import { encodeUnitColumns } from '../src/network/AuthorityUnitColumns.js';
import { io as connect } from 'socket.io-client';
import { createServer } from 'vite';

const cacheDir = await mkdtemp(path.join(os.tmpdir(), 'mixed-party-'));
const vite = await createServer({cacheDir,server:{host:'127.0.0.1',port:0,open:false,hmr:false},logLevel:'error'});
const relay = new Server(vite.httpServer);
relay.on('connection', socket => {
  socket.on('state', ({units, ...world}) => {
    socket.broadcast.emit('pvp:authority:snapshot', {...world, unitColumns:encodeUnitColumns(units)});
  });
  socket.on('cast', (cast) => socket.broadcast.emit('pvp:authority:skill-cast',cast));
});
let browser, peer, timer;
try {
  await vite.listen();
  const url = 'http://127.0.0.1:' + vite.httpServer.address().port;
  peer = connect(url, {transports:['websocket']});
  await once(peer,'connect');
  browser = await chromium.launch({channel:'msedge'});
  const page = await browser.newPage({viewport:{width:1440,height:900}});
  await page.route('**/api/**', r=>r.fulfill({status:401,contentType:'application/json',body:'{}'}));
  await page.goto(url, {waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.__renderPvpWildernessBattleFixture,null,{timeout:90000});
  const base = await page.evaluate(async () => {
    await window.__renderPvpWildernessBattleFixture();
    const {SocketClient}=await import('/src/network/SocketClient.js');
    const socket=new SocketClient({url:location.origin}).connect();
    await new Promise(resolve=>socket.connected ? resolve() : socket.once('connect',resolve));
    const view=window.__pvpFixtureBattle, fixture=window.__pvpFixtureSocket;
    const timing=window.sampleMixedParty={draw:[],sync:[],gaps:[],casts:0,active:0,castTimes:[],slow:[],rosterLoss:0,tracking:false};
    for(const event of ['pvp:authority:snapshot','pvp:authority:skill-cast']) socket.on(event, data=>{
      const start=performance.now();
      fixture.deliverAuthorityEvent(event,data);
      if (timing.tracking && view.engine.units.filter(u=>u.alive!==false).length!==17) timing.rosterLoss++;
      if(event.endsWith('snapshot'))timing.sync.push(performance.now()-start);
      else {timing.casts++;timing.castTimes.push(performance.now());}
    });
    const {skillAnimPlayer} = await import('/src/battle/SkillAnimPlayer.js');
    const cover=skillAnimPlayer.drawCover;
    skillAnimPlayer.drawCover=function(ctx,id,x,y,w,h,...rest){
      timing.cover=[ctx.canvas.width,ctx.canvas.height,Math.round(w),Math.round(h),ctx.filter,ctx.globalCompositeOperation];
      return cover.call(this,ctx,id,x,y,w,h,...rest);
    };
    const draw=view.renderer.draw;
    view.renderer.draw=function(engine){
      const start=performance.now();
      const result=draw.call(this,engine);
      timing.draw.push(performance.now()-start);
      if(engine.skillFx?.length) timing.active++;
      return result;
    };
    let last;
    timing.begin=()=>{last=undefined;timing.phaseStart=performance.now();};
    const sample=t=>{if(last) {timing.gaps.push(t-last);timing.slow.push([t,t-last]);}last=t;requestAnimationFrame(sample);};
    requestAnimationFrame(sample);
    return fixture.getSnapshot();
  });
  const ids=[58,58,...Array(5).fill(2),66,66,...Array(5).fill(45),67,67,67];
  const units=ids.map((id,i)=>({
    uid:200+i,cardId:id,res:id,lane:i%5,col:i<9?4:6,team:i<9?'player':'enemy',
    state:i<9?'attacking':'moving',animState:i<9?'attacking':'moving',
    hp:200,maxHp:200,alive:true,atk:8,craftQuality:3,attackToken:1,attackReadyAt:1,
  }));
  let seq=1000, frozenUntil=0;const start=performance.now();
  const time=()=>1+(performance.now()-start)/1000;
  const send=()=>peer.emit('state',{...base,seq:++seq,t:time(),units:units.map(u=>({...u,
    frozenUntil:u.team==='enemy'?frozenUntil:0,attackToken:Math.floor(time()),attackReadyAt:time()+.025}))});
  timer=setInterval(send,50);
  const cdp=await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate',{rate:3});
  await page.waitForFunction(()=>window.__pvpFixtureBattle.engine.units.some(u=>u.cardId===45));
  await page.waitForTimeout(1500);
  const samples={};
  for(const phase of ['combat','skills']){
    await page.evaluate(()=>{const t=sampleMixedParty;t.begin();t.draw.length=t.sync.length=t.gaps.length=0;t.active=0;t.slow.length=0;t.tracking=true;});
    if(process.env.PROFILE_BATTLE && phase==='skills'){
      await cdp.send('Profiler.enable');await cdp.send('Profiler.start');
    }
    for(let i=0;i<4;i++){
      if(phase==='skills'){
        const id=i%2?517:503;
        if(id===503)frozenUntil=time()+2;
        for (const unit of units) if (unit.team==='enemy') unit.hp-=8;
        peer.emit('cast',{id:10000+i,kind:'skill',skillId:id,userId:2,team:'red',startedAt:time(),duration:1.7,
          target:{lane:2,col:5},direction:-1});
      }
      await page.waitForTimeout(650);
    }
    if(process.env.PROFILE_BATTLE && phase==='skills'){
      const {profile}=await cdp.send('Profiler.stop');const nodes=new Map(profile.nodes.map(n=>[n.id,n]));
      const parents=new Map();
      for(const node of profile.nodes) for(const child of node.children??[]) parents.set(child,node.id);
      const cost=new Map();profile.samples.forEach((id,i)=>{const f=nodes.get(id).callFrame;
        const parent=nodes.get(parents.get(id))?.callFrame;const grand=nodes.get(parents.get(parents.get(id)))?.callFrame;const key=f.functionName+' < '+parent?.functionName+' < '+grand?.functionName+' '+(parent?.url??'').split('?')[0].split('/').pop();cost.set(key,(cost.get(key)||0)+profile.timeDeltas[i]);});
      console.log('CPU samples (ms)', [...cost].sort((a,b)=>b[1]-a[1]).slice(0,32).map(([s,n])=>[s,Math.round(n/1000)]));
    }
    samples[phase]=await page.evaluate(()=>{
      const p95=a=>a.slice().sort((a,b)=>a-b)[Math.floor(a.length*.95)];
      const t=sampleMixedParty;
      const finishedAssets=performance.getEntriesByType('resource').filter(r=>r.responseEnd>=t.phaseStart &&
        /\.png|\.webp|\.mp3/.test(r.name)).map(r=>[r.name.split('/').at(-1).split('?')[0],Math.round(r.responseEnd-t.phaseStart)]);
      return {finishedAssets:finishedAssets.slice(-15),drawP95:p95(t.draw),syncP95:p95(t.sync),frameP95:p95(t.gaps),
        firstCastP95:p95(t.slow.filter(([at])=>at>=t.castTimes[0]&&at<t.castTimes[1]).map(([,ms])=>ms)),
        laterCastsP95:p95(t.slow.filter(([at])=>at>=t.castTimes[1]).map(([,ms])=>ms)),
        worstMs:Math.max(...t.gaps),over50:t.gaps.filter(ms=>ms>50).length,rosterLoss:t.rosterLoss,
        cover:t.cover,casts:t.casts,activeFrames:t.active,updates:t.sync.length,frames:t.draw.length};
    });
  }
  console.log(JSON.stringify(samples));
  assert.equal(samples.skills.casts,4);
  assert.equal(samples.skills.rosterLoss,0);
  assert.ok(samples.skills.activeFrames>10&&samples.skills.updates>10);
} finally {
  clearInterval(timer);peer?.disconnect();await browser?.close();await relay.close();await vite.close();
  await rm(cacheDir,{recursive:true,force:true});
}
