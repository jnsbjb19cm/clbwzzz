import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const cacheDir = await mkdtemp(path.join(os.tmpdir(), 'battle-frames-'));
const vite = await createServer({cacheDir, server: {host:'127.0.0.1',port:0,open:false,hmr:false},logLevel:'error'});
let browser;
try {
  await vite.listen();
  browser = await chromium.launch({channel:'msedge'});
  const page = await browser.newPage({viewport:{width:1280,height:720}});
  await page.route('**/api/**', route => route.fulfill({status:401,contentType:'application/json',body:'{}'}));
  await page.goto('http://127.0.0.1:' + vite.httpServer.address().port, {waitUntil:'domcontentloaded'});
  await page.waitForFunction(() => typeof window.__renderPvpWildernessBattleFixture === 'function', null, {timeout:90000});
  const result = await page.evaluate(async () => {
    await window.__renderPvpWildernessBattleFixture();
    const view = window.__pvpFixtureBattle, socket = window.__pvpFixtureSocket;
    const {attackTargetInRange} = await import('/src/ui/PvpClientPredictionFinal.js');
    const base = socket.getSnapshot();
    const units = Array.from({length:150}, (_, i) => ({
      uid:1000+i, cardId:1,res:1,team:i%2?'enemy':'player',lane:i%5,col:i%2?5.2:4.8,
      hp:100,maxHp:100,atk:10,alive:true,state:'default',animState:'default',attackReadyAt:0.05,
    }));
    let seq = base.seq + 100;
    const start = performance.now();
    const send = () => socket.emitFixture('pvp:authority:snapshot',
      {...base,seq:++seq,t:(performance.now()-start)/1000+1,units});
    send();
    const timer = setInterval(send, 80);
    const quantile = (values, q) => values.slice().sort((a,b)=>a-b)[Math.floor(values.length*q)];
    try {
      await new Promise(r=>setTimeout(r,1000));
      const times = [];
      let last;
      await new Promise(resolve => {
        function frame(t) {
          if (last != null) times.push(t-last);
          last=t;
          if (times.length>=120) resolve();
          else requestAnimationFrame(frame);
        }
        requestAnimationFrame(frame);
      });
      let layerQueries = 0;
      const copies = units.map(u => ({
        ...u, range:2, isMovable:()=>true, isRanged:()=>true,
        isLowTarget: () => { layerQueries++; return false; },
      }));
      const model = {engine:{units:copies,canUnitHitTargetLayer:()=>true}};
      const work=[];
      for(let frame=0;frame<80;frame++){
        const t=performance.now();
        for (const u of copies) assertTarget(attackTargetInRange(model,u));
        work.push(performance.now()-t);
      }
      function assertTarget(target){if(!target) throw new Error('Expected a reachable opposing unit');}
      return {units:view.engine.units.length,medianFrameMs:quantile(times,.5),p95FrameMs:quantile(times,.95),
        medianQueryMs:quantile(work,.5),layerQueriesPerPass:layerQueries/80};
    } finally {clearInterval(timer);window.__destroyPvpWildernessFixture();}
  });
  console.log(JSON.stringify(result));
  assert.ok(result.units >= 150, 'All deployed units are present alongside map obstacles');
  assert.ok(result.layerQueriesPerPass < 4000,'Avoid visual target checks against enemies in unrelated lanes');
} finally {
  await browser?.close();
  await vite.close();
  await rm(cacheDir,{recursive:true,force:true});
}
