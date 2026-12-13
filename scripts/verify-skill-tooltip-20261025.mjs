import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {chromium} from '@playwright/test';

const vite = await createServer({server:{host:'127.0.0.1',port:5194,strictPort:true,open:false,hmr:false}});
await vite.listen();
const browser = await chromium.launch({channel:'msedge',headless:true});
const page = await browser.newPage({viewport:{width:1280,height:720}});
page.setDefaultTimeout(15000);
const errors = []; page.on('pageerror', e => errors.push(e.message));
// The battle fixture creates its own temporary deck. Echo that save locally;
// never send account operations to a server. All other APIs remain blocked.
await page.route('**/api/**', r => {
  if (r.request().method() === 'PUT' && /\/player\/decks\/\d+$/.test(r.request().url())) {
    return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({cards:r.request().postDataJSON()?.cards || []})});
  }
  return r.fulfill({status:401,contentType:'application/json',body:'{}'});
});
const tip = page.locator('#readable-skill-tooltip');
async function visible(text) {
  await tip.waitFor({state:'visible'});
  assert.match(await tip.innerText(), text);
  const geometry = await tip.evaluate(el => {
    const r = el.getBoundingClientRect(), s = getComputedStyle(el);
    return {x:r.x,y:r.y,right:r.right,bottom:r.bottom,width:innerWidth,height:innerHeight,font:s.fontFamily,size:s.fontSize,bg:s.backgroundColor,opacity:s.opacity};
  });
  assert.ok(geometry.x >= 0 && geometry.y >= 0 && geometry.right <= geometry.width && geometry.bottom <= geometry.height, JSON.stringify(geometry));
  assert.match(geometry.font,/SimSun/i); assert.equal(geometry.size,'14px');
  assert.equal(geometry.bg,'rgb(16, 26, 24)'); assert.equal(geometry.opacity,'1');
}
try {
  await page.goto('http://127.0.0.1:5194', {waitUntil:'domcontentloaded', timeout:120000});
  await page.waitForFunction(() => globalThis.__clbwzAppInstance?.db, null, {timeout:120000});
  await page.evaluate(async () => {
    const {authStore} = await import('/src/core/AuthStore.js'); authStore.user = {id:987657,nickname:'技能说明隔离验证'}; authStore.isLoggedIn = () => true;
    const {setPlayerStorageUser} = await import('/src/core/PlayerStorage20261010.js'); setPlayerStorageUser('987657');
    const {gameSettings} = await import('/src/core/GameSettingsStore20260910.js'); gameSettings.set('lobbyMusicIntroSeen',true);
    const app = globalThis.__clbwzAppInstance;
    app.root.replaceChildren(app.renderShell()); app.bindGlobalNotices(); app.navigate('talent');
  });
  const details = page.locator('#talent-hover-card');
  for (const id of ['medical', 'sacred_revival', 'fatal_curse']) {
    await page.locator(`button[data-node="${id}"]`).focus();
    assert.equal(await details.getAttribute('data-node'), id);
    assert.equal(await details.isVisible(), true);
    assert.ok((await details.locator('p').innerText()).length > 0);
    assert.equal(await tip.isVisible(), false);
  }
  await page.locator('.talent-slot.filled').first().hover(); await visible(/冷却/);
  await page.locator('.talent-pool-card').first().hover(); await visible(/消耗/);
  await page.evaluate(async () => {
    await globalThis.__renderPvpWildernessBattleFixture({mapId:1});
    const v = globalThis.__pvpFixtureBattle; v.stopLoop();
    v.engine.status = 'playing'; v.engine.skillLoadout = [503,559,500,null,null,null];
    v.engine.heroMp = 999; v.engine.skills.cooldowns = {}; v.lastSkillKey = '';
    v.renderSkillPanel(v.viewRoot);
  });
  const first = page.locator('#skill-slots [data-skill-slot="0"]');
  await first.hover(); await visible(/瞬间冻结/);
  assert.match(await tip.innerText(),/可释放/);
  assert.equal(await first.getAttribute('title'),null);
  async function assertClearOfSlot() {
    const slot = await first.boundingBox(), box = await tip.boundingBox();
    assert.ok(box.x + box.width <= slot.x || slot.x + slot.width <= box.x ||
      box.y + box.height <= slot.y || slot.y + slot.height <= box.y, JSON.stringify({slot, box}));
  }
  await assertClearOfSlot();
  if (process.env.SAVE_SKILL_SCREENSHOTS) await page.screenshot({path:'scripts/output/skill-tooltip-battle-20261025.png'});
  await page.evaluate(() => { globalThis.__pvpFixtureBattle.engine.heroMp = 0; });
  await page.waitForFunction(() => document.querySelector('#readable-skill-tooltip')?.textContent.includes('魔力不足'));
  await page.evaluate(() => { globalThis.__pvpFixtureBattle.engine.skills.cooldowns[503] = 3; });
  await page.waitForFunction(() => document.querySelector('#readable-skill-tooltip')?.textContent.includes('冷却中'));
  await page.setViewportSize({width:800,height:600}); await first.focus(); await visible(/暴风雪/);
  if (process.env.SAVE_SKILL_SCREENSHOTS) await page.screenshot({path:'scripts/output/skill-tooltip-small-20261025.png'});
  await assertClearOfSlot();
  await page.setViewportSize({width:390,height:700});
  await first.hover(); await visible(/MP/); await assertClearOfSlot();
  await page.keyboard.press('Escape'); await tip.waitFor({state:'hidden'});
  await page.evaluate(() => { globalThis.__destroyPvpWildernessFixture(); });
  await tip.waitFor({state:'hidden'});
  assert.deepEqual(errors,[]);
  console.log('PASS real talent/dock hover+focus, instant/non-instant text, native title suppression, live MP/CD, viewport clamp, teardown');
} finally { if (errors.length) console.log('PAGE ERRORS', errors); await browser.close(); await vite.close(); }
