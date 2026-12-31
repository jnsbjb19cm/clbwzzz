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
  for (const [mode, size, count] of [['boss',3,90], ['2v2',4,100], ['3v3',6,150]]) {
    const result = await page.evaluate(async ({mode, size, count}) => {
      const boss = mode === 'boss';
      await window.__renderPvpWildernessBattleFixture(boss ? {bossId:'boss_ice',roomId:17} : {});
      const view = window.__pvpFixtureBattle, socket = window.__pvpFixtureSocket;
      const base = socket.getSnapshot();
      const players = Array.from({length:size}, (_,i)=>({
        userId:i+1, nickname:'Test'+i, team:boss || i<size/2 ? 'blue':'red',
      }));
      const cards = Array.from({length:16}, (_,i)=>view.db.getById(i+1)).filter(Boolean);
      const units = Array.from({length:count}, (_, i) => {
        const card = cards[i % cards.length];
        return {uid:1000+i,cardId:card.id,res:card.spriteRes,team:i%2?'enemy':'player',
          lane:i%5,col:i%2?6+i%4:1+i%5,craftQuality:4,strengthLv:8,
          hp:100,maxHp:100,atk:10,alive:true,state:'default',animState:'default',attackReadyAt:.05};
      });
      let seq = base.seq + 100;
      const start = performance.now(), snapshots = [], draws = [], frames = [];
      const send = () => {
        const now = performance.now();
        socket.emitFixture('pvp:authority:snapshot',{...base,players,seq:++seq,t:(now-start)/1000+1,units});
        snapshots.push(performance.now()-now);
      };
      send();
      const timer = setInterval(send,80);
      const proto = CanvasRenderingContext2D.prototype;
      const original = proto.drawImage;
      let blits = 0;
      try {
        await new Promise(r=>setTimeout(r,1400));
        snapshots.length = 0;
        proto.drawImage = function(...args) {blits++; return original.apply(this,args);};
        const draw = view.renderer.draw;
        view.renderer.draw = function(...args) {
          const now = performance.now();
          const result = draw.apply(this,args);
          draws.push(performance.now()-now);
          return result;
        };
        let last;
        while (frames.length < 120) {
          const t = await new Promise(requestAnimationFrame);
          if (last != null) frames.push(t-last);
          last = t;
        }
        function p(list,q) {
          const sorted = list.slice().sort((a,b)=>a-b);
          return +sorted[Math.floor(list.length*q)].toFixed(2);
        }
        return {mode, units:view.engine.units.length, draws:draws.length, images:Math.round(blits/draws.length),
          frameMedian:p(frames,.5), frameP95:p(frames,.95), drawMedian:p(draws,.5),
          drawP95:p(draws,.95), syncP95:p(snapshots,.95)};
      } finally {
        proto.drawImage = original;
        clearInterval(timer);
        window.__destroyPvpWildernessFixture();
      }
    }, {mode, size, count});
    console.log(result);
    assert.ok(result.units >= count && result.draws > 0);
    assert.ok(result.images < 8 * count, 'Star groups must share one draw per unit');
  }
} finally {
  await browser?.close();
  await vite.close();
  await rm(cacheDir,{recursive:true,force:true});
}
