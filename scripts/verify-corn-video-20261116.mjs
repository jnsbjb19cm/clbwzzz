import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createServer } from 'vite';
import { chromium } from '@playwright/test';
import { CORN_VIDEO_ANIMATION as timing } from '../src/battle/CornVideoAnimation.js';
import { getParabolaReleaseDelaySec } from '../src/battle/ParabolaReleaseCalibration.js';

const meta=JSON.parse(fs.readFileSync('assets/sprites/unit_anim/70.json','utf8'));
assert.equal(meta.animations.default.frames.length,timing.idleFrames);
assert.equal(meta.animations.attacking.frames.length,timing.attackFrames);
assert.equal(meta.animations.attacking.releaseFrame/timing.fps,getParabolaReleaseDelaySec(70));
assert.equal(meta.drawFootY.default,meta.drawFootY.attacking);
const server=await createServer({server:{host:'127.0.0.1',port:5196,strictPort:true,open:false,hmr:false}});
await server.listen();
let browser;
try{
 browser=await chromium.launch({channel:'msedge',headless:true});
 const page=await browser.newPage({viewport:{width:1040,height:620}});
 await page.route('**/__corn_test',r=>r.fulfill({contentType:'text/html',body:'<body><canvas id="scene" width="1040" height="620"></canvas></body>'}));
 const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 page.on('requestfailed',r=>console.log('REQUEST FAILED',r.url(),r.failure()?.errorText));
 page.on('response',r=>{if(r.status()>=400)console.log('HTTP',r.status(),r.url());});
 await page.goto('http://127.0.0.1:5196/__corn_test');
 const result=await page.evaluate(async()=>{
  const {unitAnimPlayer:p}=await import('/src/battle/UnitAnimPlayer.js');
  await p.preload(new Set(['70']));
  const pack=p.ready.get('70');if(!pack){
   const m=await(await fetch('/sprites/unit_anim/70.json?v=20261116-corn-video-clean-v2')).json();
   const {loadSharedImage}=await import('/src/core/SharedImageAssets20261013.js');
   const sheets=await Promise.all(Object.values(m.stateSheets??{}).map(async f=>({file:f,loaded:Boolean(await loadSharedImage('/sprites/unit_anim/'+f+'?v=20261116-corn-video-clean-v2',{retry:true}))})));
   throw new Error('Animation pack did not load '+JSON.stringify({ready:[...p.ready.keys()],source:m.source,sheets}));
  }
  const make=uid=>({uid,res:70,cardId:70,alive:true,team:'player',lane:0,col:1,hp:100,maxHp:100,isMovable:()=>false});
  const e={time:10,animationTime:10};
  const opening=make(1);opening._cornOpeningShotPending=true;p.triggerAttack(opening,e);
  const openingClock=p.clocks.get('1:attacking');
  const regular=make(2);p.triggerAttack(regular,e);
  const regularClock=p.clocks.get('2:attacking');
  const idle=make(3);
  const canvas=document.getElementById('scene'),ctx=canvas.getContext('2d');
  ctx.fillStyle='#365839';ctx.fillRect(0,0,1040,620);ctx.fillStyle='white';ctx.font='20px sans-serif';
  const draw=(unit,x,label)=>{ctx.fillText(label,x,60);return p.draw(ctx,unit,e,x,100,260,350,{advanceClock:false,footY:510});};
  const drawn=[draw(idle,40,'Idle'),draw(opening,390,'Immediate opening shot'),draw(regular,730,'Normal attack')];
  // All 204 source frames must draw through the real runtime path.
  let checked=0;
  const scratch=document.createElement('canvas');scratch.width=400;scratch.height=500;const c=scratch.getContext('2d');
  for(const [state,a] of Object.entries(pack.meta.animations))for(let i=0;i<a.frames.length;i++){
   const u=make(100);if(state==='attacking')u._attackAnimUntil=20;
   p.clocks.set('100:'+state,i/a.frameRate);c.clearRect(0,0,400,500);
   if(!p.draw(c,u,e,20,20,300,400,{advanceClock:false,footY:460}))throw new Error('Missing frame '+state+' '+i);
   const pixels=c.getImageData(0,0,400,500).data;let count=0;for(let n=3;n<pixels.length;n+=4)if(pixels[n]>20)count++;
   if(count<1000)throw new Error('Blank sprite '+state+' '+i);checked++;
  }
  return {source:pack.meta.source,checked,drawn,openingClock,regularClock,openingDuration:opening._attackAnimUntil-e.time,regularDuration:regular._attackAnimUntil-e.time,release:p.resolveAttackReleaseDelay(regular)};
 });
 assert.deepEqual(errors,[]);assert.equal(result.checked,204);assert.ok(result.drawn.every(Boolean));
 assert.equal(result.openingClock,.7);assert.equal(result.regularClock,0);assert.equal(result.release,.7);
 assert.ok(Math.abs(result.regularDuration-timing.attackFrames/timing.fps)<1e-9);
 assert.ok(Math.abs(result.openingDuration-(timing.attackFrames-timing.releaseFrame)/timing.fps)<1e-9);
 await page.screenshot({path:'output/corn-video-20261116/runtime-check.png'});
 console.log('PASS',JSON.stringify(result));
}finally{await browser?.close();await server.close();}
