import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { createServer } from 'vite';
import { chromium } from '@playwright/test';

const baseline = process.argv.includes('--baseline');
const server = await createServer({server:{host:'127.0.0.1',port:5195,strictPort:true,open:false,hmr:false}});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({channel:'msedge',headless:true});
  const page = await browser.newPage({viewport:{width:1280,height:800}});
  await page.route('**/api/**',r=>r.fulfill({status:401,contentType:'application/json',body:'{}'}));
  await page.goto('http://127.0.0.1:5195',{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>globalThis.__clbwzAppInstance?.db,null,{timeout:120000});
  await page.evaluate(async()=>{
    const {MainCityView}=await import('/src/ui/MainCityView.js');
    const {QuestView}=await import('/src/ui/QuestView.js');
    document.querySelector('.login-screen')?.remove();
    const root=document.createElement('div');root.id='city-quest-test';document.body.append(root);
    window.__showTestCity=()=>new MainCityView(route=>{window.__testRoute=route;}).render(root);
    window.__showTestQuest=()=>{
      root.innerHTML='<div class="city-modal-window"><button class="city-modal-close">关闭</button><div id="quest-test-body"></div></div>';
      root.querySelector('.city-modal-close').onclick=window.__showTestCity;
      const app=globalThis.__clbwzAppInstance;
      const view=new QuestView(app.db,app.cardInventory,{...app.player,level:30,nickname:'测试勇士'},{itemDb:app.itemDb,inventory:app.inventory});
      window.__testQuest=view;view.render(root.querySelector('#quest-test-body'));
    };
    window.__showTestCity();
  });
  if(baseline)await page.evaluate(()=>document.querySelectorAll('style[data-vite-dev-id$="ReferenceDetails20261030.css"]').forEach(s=>s.remove()));
  await page.locator('.classic-city-background').evaluate(img=>img.decode());
  const bulletin=page.getByRole('button',{name:'收起公告板',exact:true});
  if(await bulletin.count())await bulletin.click();
  await mkdir('scripts/output',{recursive:true});
  for(const [width,height] of [[1280,800],[1600,900],[1024,768]]){
    await page.setViewportSize({width,height});await page.waitForTimeout(400);
    if(!baseline){
      // Assert the intended city face, not just parity with another overridden cascade.
      await page.evaluate(()=>document.fonts.load('900 34px CityAlibabaPuHuiTi','游戏大厅'));
      const cityFont=await page.locator('.city-btn > span').first().evaluate(el=>getComputedStyle(el).fontFamily);
      assert.match(cityFont,/^"?CityAlibabaPuHuiTi"?\s*,/,'City labels must use the bundled Alibaba PuHuiTi face');
      if(width===1280){
        const session=await page.context().newCDPSession(page);
        await session.send('DOM.enable');await session.send('CSS.enable');
        const {root}=await session.send('DOM.getDocument');
        const {nodeId}=await session.send('DOM.querySelector',{nodeId:root.nodeId,selector:'.city-btn > span'});
        const {fonts}=await session.send('CSS.getPlatformFontsForNode',{nodeId});
        console.log('city rendered fonts',fonts.map(f=>f.familyName));
        assert.ok(fonts.some(f=>/Alibaba|普惠/i.test(f.familyName)&&f.isCustomFont&&f.glyphCount>0),'Verify the bundled font actually renders the glyphs');
        await session.detach();
      }
      const typography=await page.evaluate(async()=>{
        const properties=['fontFamily','fontSize','fontWeight','letterSpacing','color','textShadow','webkitTextStrokeWidth','webkitTextStrokeColor'];
        const read=()=>[...document.querySelectorAll('.city-btn')].map(el=>Object.fromEntries(properties.map(k=>[k,getComputedStyle(el)[k]])));
        const sheet=document.querySelector('style[data-vite-dev-id$="CityReferenceDetails20261030.css"]').sheet;
        const actual=read();sheet.disabled=true;
        await new Promise(resolve=>setTimeout(resolve,200));
        const original=read();sheet.disabled=false;
        await new Promise(resolve=>setTimeout(resolve,200));
        return {actual,original};
      });
      console.log('city typography parity',width,JSON.stringify(typography.actual[0])===JSON.stringify(typography.original[0]));
      assert.deepEqual(typography.actual,typography.original,'City labels must retain their original typography');
      const channelColors=await page.evaluate(async()=>{
        const {appendChatLine}=await import('/src/ui/ClassicCityChrome.js');
        const root=document.querySelector('.classic-city-screen');
        root.querySelector('.classic-chat-log').innerHTML='';
        for(const [tone,label] of [['normal','当前'],['world','世界'],['guild','公会'],['private','私聊']])appendChatLine(root,`[${label}] 频道颜色验收`,tone);
        return {messages:[...root.querySelectorAll('.classic-chat-log p')].map(el=>getComputedStyle(el).color),tabs:[...root.querySelectorAll('.classic-chat-channel-menu button')].map(el=>getComputedStyle(el).color)};
      });
      assert.equal(new Set(channelColors.messages).size,4,'Four message channels need distinct colors');
      assert.equal(new Set(channelColors.tabs).size,4,'Channel tabs need matching distinct colors');
      assert.deepEqual(channelColors.tabs,channelColors.messages,'Tabs must match their message channel colors');
      for(const [index,channel] of ['current','world','guild'].entries()){
        await page.locator(`[data-classic-chat-channel="${channel}"]`).click();
        assert.equal(await page.locator('.classic-chat-compose input').getAttribute('data-channel'),channel);
        assert.equal(await page.locator('.classic-chat-compose input').evaluate(el=>getComputedStyle(el).color),channelColors.messages[index]);
      }
      await page.locator('[data-classic-chat-channel="current"]').click();
    }
    await page.screenshot({path:`scripts/output/city-details-${baseline?'before':'after'}-${width}.png`});
  }
  for(const route of ['hall','room','worldmap','quest','smithy','shop','auction','guild','training']){
    await page.locator(`.city-btn[data-route="${route}"]`).click();
    assert.equal(await page.evaluate(()=>window.__testRoute),route);
  }
  await page.locator('.classic-chat input').fill('主城聊天样式验收');
  assert.equal(await page.locator('.classic-chat input').inputValue(),'主城聊天样式验收');
  if(!baseline)assert.equal(await page.locator('.classic-chat input').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(12, 24, 12)');
  await page.evaluate(()=>window.__showTestQuest());
  for(const [width,height] of [[1280,800],[1600,900],[1024,768]]){
    await page.setViewportSize({width,height});await page.waitForTimeout(400);
    await page.screenshot({path:`scripts/output/quest-details-${baseline?'before':'after'}-${width}.png`});
    const inside=await page.evaluate(()=>['.quest-window','.quest-category-rail','.quest-list-panel','#quest-detail'].every(s=>{
      const r=document.querySelector(s).getBoundingClientRect();return r.x>=0&&r.y>=0&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1;
    }));assert.equal(inside,true,`Quest panels fit ${width}`);
  }
  for(const category of ['main','side','daily','weekly','achievement','challenge','level']){
    await page.locator(`[data-category="${category}"]`).click();
    assert.equal(await page.locator(`[data-category="${category}"]`).evaluate(el=>el.classList.contains('active')),true);
    const item=page.locator('.quest-list-item').first();
    if(await item.count()){
      await item.click();
      assert.equal(await page.locator('.quest-parchment-inner h2').innerText(),await item.locator('strong').innerText());
    }
  }
  await page.locator('[data-category="daily"]').click();
  await page.screenshot({path:'scripts/output/quest-details-daily.png'});
  // Long descriptions must scroll without clipping the reward/claim controls.
  await page.evaluate(()=>{
    const view=window.__testQuest; view.category='daily';
    const entry={id:'ui-long-test',name:'长描述验收',desc:'完成一次挑战',story:'这是一段用于检查滚动和奖励按钮可达性的任务描述。'.repeat(45),goal:1,gold:100};
    view.state.dailyProgress[entry.id]=1;
    view.renderDetail(document.querySelector('#quest-test-body'),entry);
  });
  await page.getByRole('button',{name:'领取奖励',exact:true}).click({trial:true});
  const claim = page.getByRole('button',{name:'领取奖励',exact:true});
  const initial = await claim.boundingBox();
  const paper = page.locator('#quest-detail .quest-parchment-inner');
  assert.ok(await paper.evaluate(el => {
    el.scrollTop = el.scrollHeight;
    const rewards = el.querySelector('.quest-detail-rewards').getBoundingClientRect();
    const bounds = el.getBoundingClientRect();
    return el.scrollTop > 0 && rewards.top >= bounds.top && rewards.bottom <= bounds.bottom + 1;
  }), 'Long quest text scrolls through the final reward');
  const after = await claim.boundingBox();
  // Hover scales the circular button about its center.
  assert.ok(Math.abs(after.x + after.width / 2 - initial.x - initial.width / 2) < 1 &&
    Math.abs(after.y + after.height / 2 - initial.y - initial.height / 2) < 1,
    'Claim center stays fixed while the story scrolls');
  await claim.click({trial:true});
  if(!baseline)assert.match(await page.locator('#quest-detail').evaluate(el=>getComputedStyle(el,'::before').backgroundImage),/radial-gradient/);
  assert.equal(await page.locator('.quest-list-icon svg[data-atlas-crop]').count()>0,true);
  const referenceSkin=await page.evaluate(()=>[...document.querySelectorAll('#city-quest-test *')].some(el=>[null,'::before','::after'].some(p=>/rwbj|jmck|gameroom/.test(getComputedStyle(el,p).backgroundImage))));
  assert.equal(referenceSkin,false,'Reference screenshots must not become UI skins');
  await page.getByRole('button',{name:'关闭任务',exact:true}).click();
  assert.equal(await page.locator('.classic-city-screen').isVisible(),true);
  console.log('City routes, seven quest categories, details, close and three viewport sizes passed');
} finally {await browser?.close();await server.close();}
