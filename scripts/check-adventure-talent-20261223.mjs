import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 5207, strictPort: true, open: false, hmr: false } });
await server.listen();
let browser;
try {
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage();
  await page.route('**/api/**', route => route.fulfill({ status: 401, contentType: 'application/json', body: '{}' }));
  await page.goto('http://127.0.0.1:5207/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => globalThis.__clbwzAppInstance?.db);
  await page.waitForTimeout(600);
  const portraits = await page.evaluate(async () => {
    const { TalentView } = await import('/src/ui/TalentView.js');
    const { updateAdventurePillar } = await import('/src/ui/AdventurePillar.js');
    const { createAdventureStages } = await import('/src/data/AdventureCampaign.js');
    const { db, heroSkills } = globalThis.__clbwzAppInstance;
    const col = document.createElement('div');
    const ids = [];
    const sprites = new Map();
    for (const stage of createAdventureStages([{ hp: 100 }])) {
      updateAdventurePillar({ db, engine: { stage }, pvp: { mode: 'pve' } }, col);
      if (col.children.length !== 1) throw Error(stage.stage_name);
      const node = col.firstChild;
      ids.push(+node.dataset.adventurePortrait);
      sprites.set(node.src, node);
    }
    await Promise.all([...sprites.values()].map(img => img.decode()));
    updateAdventurePillar({ db, engine: {}, boss: true }, col);
    if (col.children.length) throw Error('残留');
    const root = document.createElement('div');
    root.style.cssText = 'position:fixed;inset:0;z-index:99999';
    document.body.append(root);
    const skills = Object.create(heroSkills);
    skills.isSkillUnlocked = () => true;
    skills.getLoadout = () => [530, 540, 517, 506, 537, 561];
    new TalentView(db, skills, { level: 50 }).render(root);
    if (!root.querySelector('[data-node="ice_blast"]') || !root.querySelector('[data-talent-link="ice_arrow:ice_blast"]')) throw Error('冰爆术天赋连接错误');
    return ids;
  });
  assert.equal(portraits.length, 132);
  for (let i = 0; i < 132; i += 33) {
    assert.deepEqual(portraits.slice(i,i+16),[7,7,7,30,17,17,17,54,18,18,40,25,70,102,106,58]);
    assert.deepEqual([19,23,27,31,32].map(off => portraits[i+off]),[5,27,45,56,58]);
  }
  console.log('PASS 冒险关卡', portraits.length);
  for (const [width,height] of [[1366,768],[1920,1080],[2533,1231],[1280,720]]) {
    await page.setViewportSize({ width,height });
    await page.waitForFunction(() => {
      const vp = document.querySelector('#talent-tree-viewport');
      const camera = document.querySelector('#talent-camera');
      return Math.abs(camera.getBoundingClientRect().height - Math.min(vp.clientHeight, vp.clientWidth) * 1.04) < 2;
    }, null, { timeout: 5000 });
    const info = await page.evaluate(() => {
      const rect = sel => document.querySelector(sel).getBoundingClientRect();
      const vp = rect('#talent-tree-viewport');
      const tree = rect('#talent-camera');
      const pool = rect('.talent-pool');
      const slots = rect('#talent-slots');
      const nodes = [...document.querySelectorAll('#talent-camera [data-node]')].map(n => n.getBoundingClientRect());
      return { view:vp.height, tree:tree.height, pool:pool.height, slots:slots.height, overlap:slots.bottom-pool.top,
        offscreen:nodes.filter(n => n.top < vp.top || n.bottom > vp.bottom || n.left < vp.left || n.right > vp.right).length };
    });
    console.log(width, info);
    assert.ok(info.tree >= info.view * .95 && info.pool > height * .3 && info.overlap <= 0 && info.offscreen === 0);
  }
  await page.setViewportSize({width:1920, height:1080});
  for (const coop of [false, true]) {
    await page.evaluate(async coop => {
      const { BattleView } = await import('/src/ui/BattleView.js');
      const { skillAnimPlayer } = await import('/src/battle/SkillAnimPlayer.js');
      const pack = await skillAnimPlayer.request(530);
      await skillAnimPlayer.request(529);
      const icePack = await skillAnimPlayer.request(561);
      const aim = await skillAnimPlayer.requestIdle(561);
      if (icePack?.meta.skillId !== 561 || icePack.meta.frames.length !== 96 || aim?.meta.skillId !== 561)
        throw Error('冰爆术独立冰晶动画未加载');
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 420;
      const ctx = canvas.getContext('2d', {willReadFrequently:true});
      const color = id => {
        ctx.clearRect(0,0,420,420);
        skillAnimPlayer.draw(ctx,id,210,210,400,.38);
        const pixels = ctx.getImageData(0,0,420,420).data;
        let blue = 0, red = 0;
        for(let i=0;i<pixels.length;i+=4) if(pixels[i+3] > 100) {
          blue += pixels[i+2]; red += pixels[i];
        }
        return blue-red;
      };
      const heightAt = seconds => {
        ctx.clearRect(0,0,420,420);
        skillAnimPlayer.draw(ctx,561,210,210,384,seconds);
        const data = ctx.getImageData(0,0,420,420).data;
        let top = 420, bottom = -1;
        for (let i=3;i<data.length;i+=4) if(data[i]>165) {
          const y = Math.floor(i/1680);
          top = Math.min(top,y);
          bottom = Math.max(bottom,y);
        }
        return bottom-top;
      };
      const heights = [.12,.38,.73,1.2,3.65].map(heightAt);
      if (!(heights[0]>0 && heights[1]>heights[0] && heights[2]>heights[1] && heights[3]>heights[2] && heights[3]===heights[4])) throw Error('冰山生长或停留异常 '+heights);
      const rock = color(529), ice = color(561);
      if (!(ice > 0 && rock < 0 && color(529) < 0)) throw Error('冰爆调色异常 '+[rock,ice]);
      if (pack?.meta.frames.length !== 24 || pack.sheet.naturalWidth !== 2880) throw Error('波涛动画未加载');
      const { db, heroSkills, cardInventory, player } = globalThis.__clbwzAppInstance;
      window.testBattle?.destroy();
      document.body.classList.add('battle-immersive');
      document.body.classList.toggle('pvp-battle-active', coop);
      document.body.classList.toggle('coop-pve-active', coop);
      const root = document.createElement('div');
      root.id = 'lobby-battle';
      document.body.replaceChildren(root);
      const stageId = coop ? 10004 : 10001;
      const socket = { on:()=>()=>{}, off(){}, send(){}, socket:{readyState:0} };
      const pvp = coop ? { mode:'pve', stageId, team:'blue', roomId:1, room:{id:1,mode:'pve',stageId,members:[]}, mapScene:'grass', socket } : null;
      const view = window.testBattle = new BattleView(db, { heroSkills, cardInventory, player, stageId, pvp });
      view.viewRoot = root;
      await view.enterBattle(view.deckSlots,stageId);
      const draw = ctx.drawImage.bind(ctx);
      const tidal = [];
      ctx.drawImage = (source, ...args) => {
        if (source === pack.sheet) tidal.push(args.slice(2,4));
        draw(source,...args);
      };
      view.renderer.drawSkillFx(ctx, { time: 1, skillFx: [{skillId:530,kind:'aoe_rect',t:.45,duration:1.18,target:{lane:0,col:0},lane:0,col:0}] });
      if (!tidal.length || tidal.some(([w,h]) => w<479.99 || h<383.99)) throw Error('波涛裁切 '+JSON.stringify(tidal));
    }, coop);
    const portrait = page.locator('[data-adventure-portrait]:visible');
    await portrait.first().waitFor({ timeout: 5000 });
    await page.waitForTimeout(750);
    assert.equal(await portrait.count(), 1);
    assert.equal(await portrait.getAttribute('data-adventure-portrait'), coop ? '30' : '7');
    const box = await portrait.boundingBox();
    console.log('PASS 实战右柱', { coop, box });
    assert.ok(box.width > 60 && box.x > 1600 && box.x + box.width <= 1920);
    if (process.env.TALENT_SCREENSHOT_DIR) await page.screenshot({path:process.env.TALENT_SCREENSHOT_DIR+'/pillar-'+coop+'.png',clip:{x:1580,y:0,width:340,height:660}});
  }
} finally {
  await browser?.close();
  await server.close();
}
