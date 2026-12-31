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
  const report = await page.evaluate(async () => {
    const { renderAdventureMap } = await import('/src/ui/AdventureMapReset.js');
    const { RoomView } = await import('/src/ui/RoomView.js');
    const { CardDatabase } = await import('/src/core/CardDatabase.js');
    const { authStore } = await import('/src/core/AuthStore.js');
    const root = document.createElement('div');
    document.body.append(root);
    root.innerHTML = '<div id="worldmap-content"></div>';
    const db = new CardDatabase(), routes = [];
    renderAdventureMap({cardDb:db,state:{stageClaimed:[]},onNavigate:(to,payload)=>{
      if (to==='room') routes.push(payload);
    }},root);
    for (const id of [10001,10021]) {
      root.querySelector('[data-stage="'+id+'"]').click();
      root.querySelector('[data-difficulty="简单"]').click();
    }
    const error = new Error('账号信息获取失败，请稍后重试');
    authStore.setToken('fixture');
    authStore.user = null;
    let reads = 0, requests = 0, entered = 0;
    authStore.restore = async () => {
      if (++reads === 1) throw error;
      authStore.user = {id:1,nickname:'新手'};
      return {user:authStore.user};
    };
    const view = new RoomView(db,routes[0]);
    view.renderShell = view.bindEvents = view.refreshRooms = () => {};
    view.socket.createRoom = async payload => {
      if (!authStore.user) throw new Error('Missing player');
      if (++requests === 1) throw error;
      return payload;
    };
    view.enterRoom = room => {entered = room.stageId;};
    view.render(root);
    const sleep = ms => new Promise(resolve => setTimeout(resolve,ms));
    for (let i=0;i<60 && !entered;i++) await sleep(50);
    const leaving = new RoomView(db,routes[1]);
    leaving.root = root;
    leaving.socket.createRoom = async () => {requests++;throw error;};
    leaving.autoCreateRoom();
    await sleep(10);
    leaving.destroy();
    await sleep(550);
    return {routes:routes.map(r=>r.stageId),reads,requests,entered};
  });
  console.log(report);
  assert.deepEqual(report,{routes:[10001,10021],reads:2,requests:3,entered:10001});
} finally {
  await browser?.close();
  await vite.close();
  await rm(cacheDir,{recursive:true,force:true});
}
