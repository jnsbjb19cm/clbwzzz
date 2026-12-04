import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const cacheDir = await mkdtemp(path.join(os.tmpdir(), 'battle-download-check-'));
const vite = await createServer({ cacheDir, server: { host: '127.0.0.1', port: 0, open: false, hmr: false }, logLevel: 'error' });
let browser;
try {
  await vite.listen();
  browser = await chromium.launch({ channel: 'msedge' });
  const page = await browser.newPage();
  const root = 'http://127.0.0.1:' + vite.httpServer.address().port;
  await page.route('**/room-download-check', route => route.fulfill({contentType: 'text/html', body: '<main></main>'}));
  await page.goto(root + '/room-download-check');
  const result = await page.evaluate(async () => {
    performance.setResourceTimingBufferSize(30000);
    const { LOGIN_IMAGE_URLS } = await import('/src/core/LoginImagePreload.js');
    const { RoomView } = await import('/src/ui/RoomView.js');
    const { installAssetPreloadUi20261010 } = await import('/src/ui/AssetPreloadUi20261010.js');
    RoomView.prototype.enterRoom = function(room) { this.room = room; };
    installAssetPreloadUi20261010();
    const view = Object.assign(Object.create(RoomView.prototype), {
      cardInventory: { getSlots: () => [{ cardId: 1 }] },
      db: { getById: () => ({ spriteRes: '1' }) },
      deckSelect: { _selected: [0] },
      heroSkills: {getLoadout: () => []},
    });
    view.enterRoom({id: 1, members: []});
    const animations = () => performance.getEntriesByType('resource').map(r => new URL(r.name).pathname)
      .filter(p => /^\/sprites\/(unit_anim|skill_anim)\//.test(p));
    const wait = ms => new Promise(r => setTimeout(r, ms));
    for (let i = 0; i < 120 && !animations().some(p => p.endsWith('/1.png')); i++) await wait(100);
    await wait(450);
    const before = animations();
    view.enterRoom(view.room);
    await wait(200);
    return { login: LOGIN_IMAGE_URLS.length, assets: before, after: animations().length };
  });
  console.log(JSON.stringify({ loginImages: result.login, roomAnimationRequests: result.assets.length, sample: result.assets.slice(0, 10) }));
  assert.ok(result.login <= 2, 'Login warmup must not enqueue the collection or off-screen activities');
  assert.ok(result.assets.some(p => p.endsWith('/1.png')), 'Selected unit must be warmed through its real animation player');
  assert.ok(result.assets.every(p => /^\/sprites\/unit_anim\/(manifest\.json|1\.(png|json))$/.test(p)), 'Room must only download its deployed deck');
  assert.equal(result.after, result.assets.length, 'Re-entering with the same deck should reuse downloaded animations');
} finally {
  await browser?.close();
  await vite.close();
  await rm(cacheDir, { recursive: true, force: true });
}
