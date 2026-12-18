import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { createServer } from 'vite';
import { chromium } from '@playwright/test';

const baseline = process.argv.includes('--baseline');
const server = await createServer({ server: { host: '127.0.0.1', port: 5194, strictPort: true, open: false, hmr: false } });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.route('**/api/**', route => {
    const request = route.request();
    if (request.method() === 'PUT' && /\/player\/decks\/\d+/.test(request.url())) {
      return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({cards:request.postDataJSON()?.cards ?? []})});
    }
    return route.fulfill({ status: 401, contentType: 'application/json', body: '{}' });
  });
  await page.goto('http://127.0.0.1:5194', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => globalThis.__clbwzAppInstance?.db && window.__renderPvpWildernessRoomFixture, null, { timeout: 120000 });
  await page.evaluate(() => {
    window.__renderPvpWildernessRoomFixture();
    // The real socket pushes room snapshots; this legacy stub only returns them.
    const roomView = window.__pvpFixtureView;
    const setReady = roomView.socket.setReady.bind(roomView.socket);
    roomView.socket.setReady = async ready => {
      const room = await setReady(ready);
      roomView.refreshRoom(room);
      return room;
    };
    // Production gives the room host a full-height panel; the legacy fixture omits it.
    document.querySelector('#lobby-room-inside').style.cssText = 'position:absolute;inset:0;width:100%;height:100%';
    document.querySelector('.login-screen')?.remove();
  });
  await page.waitForSelector('.game-room.room-reference-authority');
  await page.waitForTimeout(1800);
  await page.evaluate(() => {
    const deck = window.__pvpFixtureView.deckSelect;
    deck._selected = deck._bagSlots.map((s,i) => s ? i : -1).filter(i => i >= 0).slice(0,10);
    deck._renderDeckSlots(document.querySelector('#lobby-room-inside'));
  });
  if (baseline) await page.evaluate(() => document.querySelector('style[data-vite-dev-id$="BattleRoomDetails20261029.css"]')?.remove());
  await mkdir('scripts/output', { recursive: true });
  for (const [width, height] of [[1280, 800], [1600, 900], [1024, 768]]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(400);
    const audit = await page.evaluate(() => window.__verifyBattleRoomReference1536Authority());
    assert.equal(audit.ok, true, JSON.stringify(audit.errors));
    await page.screenshot({ path: `scripts/output/room-details-${baseline ? 'before' : 'after'}-${width}.png` });
    console.log('geometry', width, height, 'passed');
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForTimeout(400);
  assert.equal(await page.locator('#room-ready-btn').innerText(), '开始');
  if (!baseline) {
    const skin = await page.evaluate(() => {
      const q = document.querySelector('.enemy-slot.pvp-vacant');
      const filled = document.querySelector('.enemy-slot:not(.pvp-vacant)');
      return { glyph: q.querySelector('.pvp-waiting').textContent, occupied: !!filled.querySelector('.pvp-waiting'),
        input: getComputedStyle(document.querySelector('.exact-room-chat-form input')).backgroundColor,
        references: [...document.querySelectorAll('.game-room, .game-room *')].some(el =>
          [null, '::before', '::after'].some(p => /gameroom|jmck|rwbj/.test(getComputedStyle(el,p).backgroundImage))) };
    });
    assert.equal(skin.glyph, '等待中');
    assert.equal(skin.occupied, false);
    assert.equal(skin.input, 'rgb(16, 21, 10)');
    assert.equal(skin.references, false, 'No reference screenshots in room backgrounds');
  }
  const chat = page.locator('.game-room .exact-room-chat');
  await page.evaluate(() => window.addEventListener('clbwz:room-chat-send', e => { window.__testChatSent = e.detail; }));
  await chat.locator('input').fill('房间外观验收');
  assert.equal(await chat.locator('input').inputValue(), '房间外观验收');
  await chat.locator('input').press('Enter');
  assert.equal(await page.evaluate(() => window.__testChatSent?.message), '房间外观验收');
  await chat.getByRole('button', { name: '私聊', exact: true }).click();
  assert.equal(await chat.locator('.exact-room-chat-private').isVisible(), true);
  await chat.getByRole('button', { name: '当前', exact: true }).click();
  await page.locator('#swap-card-btn').click({ timeout: 10000 });
  await page.getByRole('button', { name: '取消', exact: true }).click();
  assert.equal(await page.locator('#swap-card-btn').isVisible(), true);
  await page.evaluate(() => {
    const view = window.__pvpFixtureView;
    view.currentUserId = () => 2;
    view.myTeam = 'red';
    view.renderRoomInside();
    view.deckSelect._selected = [view.deckSelect._bagSlots.findIndex(Boolean)];
    view.deckSelect._renderDeckSlots(document.querySelector('#lobby-room-inside'));
  });
  await page.waitForFunction(() => document.querySelector('#room-ready-btn')?.textContent.trim() === '取消准备');
  for (const [width, height] of [[1280,800],[1600,900],[1024,768]]) {
    await page.setViewportSize({width,height});
    await page.waitForTimeout(200);
    const fits = await page.locator('#room-ready-btn .ready-text').evaluate(el => {
      const range = document.createRange(); range.selectNodeContents(el);
      const text = range.getBoundingClientRect(); const box = el.closest('button').getBoundingClientRect();
      const style = getComputedStyle(el);
      return {ok: text.left >= box.left + 2 && text.right <= box.right - 2 && text.top >= box.top && text.bottom <= box.bottom,
        text:text.toJSON(), box:box.toJSON(), font:style.font, spacing:style.letterSpacing, transform:style.transform};
    });
    await page.screenshot({path:`scripts/output/room-details-guest-${width}.png`});
    if (!baseline) assert.equal(fits.ok, true, `Ready text must fit at ${width}: ${JSON.stringify(fits)}`);
  }
  await page.setViewportSize({width:1280,height:800});
  await page.screenshot({path:'scripts/output/room-details-guest-1280.png'});
  await page.locator('#room-ready-btn').click();
  await page.waitForFunction(() => document.querySelector('#room-ready-btn')?.textContent.trim() === '准备');
  await page.evaluate(() => {
    const deck = window.__pvpFixtureView.deckSelect;
    deck._selected = [deck._bagSlots.findIndex(Boolean)];
    deck._renderDeckSlots(document.querySelector('#lobby-room-inside'));
  });
  await page.locator('#room-ready-btn').click();
  await page.waitForFunction(() => document.querySelector('#room-ready-btn')?.textContent.trim() === '取消准备');
  await page.evaluate(() => {
    const view=window.__pvpFixtureView;
    const me=view.room.members.find(m=>String(m.userId)==='2');
    view.refreshRoom({...view.room, members:[{...me,isHost:true,team:'red',ready:false}]});
  });
  await page.waitForFunction(()=>document.querySelector('#room-ready-btn .ready-text')?.textContent==='开始');
  assert.equal(await page.locator('.game-room .member-name').count(),1);
  assert.equal(await page.locator('#owner-slot .member-avatar').count(),0);
  assert.equal(await page.locator('#room-right-side .owner-tag').count(),1);
  await page.locator('.room-rule-btn').first().click();
  assert.match(await page.locator('.room-rule-modal-box').textContent(),/真人匹配.*20 秒/);
  await page.screenshot({path:'node_modules/forest-host.png'});
  console.log('room detail checks passed');
} finally {
  await browser?.close();
  await server.close();
}
