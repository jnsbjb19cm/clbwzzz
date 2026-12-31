import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const dir = 'artifacts/wardrobe';
await mkdir(dir,{recursive:true});
const cacheDir = await mkdtemp(path.join(os.tmpdir(),'wardrobe-'));
const server = await createServer({cacheDir,server:{host:'127.0.0.1',port:0,hmr:false,open:false},logLevel:'error'});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({channel:'msedge'});
  const page = await browser.newPage({viewport:{width:1280,height:720}});
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on('pageerror',e=>{errors.push(e.message);console.warn(e.message);});
  page.on('response',r=>{if (r.url().includes('/wardrobe/') && r.status()>=400) errors.push(r.url());});
  await page.route(/\/api\//,r=>r.fulfill({status:401,contentType:'application/json',body:'{}'}));
  await page.goto('http://127.0.0.1:'+server.httpServer.address().port,{waitUntil:'domcontentloaded',timeout:90000});
  await page.waitForFunction(()=>typeof window.__renderPvpWildernessBattleFixture==='function',null,{timeout:90000});
  await page.evaluate(async ()=>{
    const {CardDatabase}=await import('/src/core/CardDatabase.js');
    const {ItemDatabase,InventoryStore}=await import('/src/core/ItemDatabase.js');
    const {CardInventoryStore}=await import('/src/core/CardInventoryStore.js');
    const {ShopView}=await import('/src/ui/ShopView.js');
    const {BagView}=await import('/src/ui/BagView.js');
    const {setPlayerStorageUser}=await import('/src/core/PlayerStorage20261010.js');
    setPlayerStorageUser(77);
    const looks=await import('/src/ui/wardrobe/Looks.js');
    const root=document.createElement('div');
    root.style.cssText='position:fixed;inset:0;background:#304625;z-index:2147483646;overflow:auto';
    document.body.append(root);
    const db=new CardDatabase(), items=new ItemDatabase();
    const args=[items,new InventoryStore(items),db,new CardInventoryStore(db),{nickname:'小树',level:5,gold:300,diamond:0}];
    window.wd={root,db,looks,setPlayerStorageUser,bag:()=>new BagView(...args).render(root)};
    new ShopView(...args).render(root);
  });
  const shot=async name=>{
    await page.waitForTimeout(350);
    await page.screenshot({path:dir+'/'+name+'.png'});
  };
  const click=selector=>page.locator(selector).click();
  await click('[data-shop-category=fashion]');
  await click('[data-shop-subcategory=衣服]');
  await shot('catalog');
  await click('[data-shop-item-id="21001"] .wd-try');
  await page.locator('.wd-preview .wd-clothes.wd-nature').waitFor();
  await page.keyboard.press('Escape');
  await page.waitForSelector('.wd-window',{state:'detached'});
  await click('[data-pane-tab=fitting]');
  const goToItem=async id=>{
    const option=page.locator('.wd-pages option[data-items~="'+id+'"]');
    await page.locator('.wd-pages').selectOption(await option.getAttribute('value'));
  };
  const choose=id=>click('.wd-window[open] [data-choice='+id+']');
  await click('.wd-window nav [data-slot=shoulder]');
  const next=page.locator('.wd-window [data-step="1"]');
  const pages=page.locator('.wd-pages');
  const pageCount=await pages.locator('option').count();
  await pages.selectOption(String(pageCount-2));
  assert.match(await next.innerText(),/下一页\s*▶/);
  assert.equal(await next.evaluate(el=>getComputedStyle(el).userSelect),'none');
  const box=await next.boundingBox();
  const x=box.x+box.width/2, y=box.y+box.height/2;
  await page.mouse.move(x-22,y);
  await page.mouse.down();
  await page.mouse.move(x+22,y,{steps:8});
  const selection=()=>page.evaluate(()=>window.getSelection().toString());
  assert.equal(await selection(),'');
  await page.mouse.up();
  await page.mouse.dblclick(x,y);
  assert.equal(await selection(),'');
  await next.focus();
  const before=Number(await pages.inputValue());
  await page.keyboard.press('Enter');
  assert.equal(await pages.inputValue(),String((before+1)%pageCount));
  await click('.wd-window nav [data-slot=suit]');
  await click('[data-step="1"]');
  await choose('peach');
  await click('[data-model=female]');
  await click('.wd-window nav [data-slot=wings]');
  await choose('sail');
  await page.locator('.wd-preview .wd-hat.wd-peach').waitFor();
  await page.locator('.wd-preview .wd-wings.wd-sail').waitFor();
  await click('[data-revert]');
  await click('.wd-window nav [data-slot=suit]');
  await choose('leaf');
  assert.equal(await page.locator('.wd-preview .wd-clothes').evaluate(el=>getComputedStyle(el,'::after').content),'""');
  await shot('ranger');
  await goToItem('pirate');
  await choose('pirate');
  await page.locator('.wd-preview .wd-weapon.wd-pirate').waitFor();
  await page.locator('.wd-pages').selectOption('0');
  await click('[data-model=female]');
  await choose('ice');
  await shot('mage');
  for(const key of ['hat','glass','face','eye','hair','clothes','neck','ring','wings']) {
    await click('.wd-window nav [data-slot='+key+']');
    for (const id of ['base','leaf','ice']) await choose(id);
  }
  await shot('all');
  await click('.wd-window [data-revert]');
  await click('.wd-window [data-model=female]');
  await click('.wd-window nav [data-slot=clothes]');
  await choose('leaf');
  await click('.wd-window nav [data-slot=wings]');
  await choose('ice');
  await page.setViewportSize({width:854,height:480});
  await shot('small');
  await click('.wd-window [data-save]');
  await page.waitForSelector('.wd-window',{state:'detached'});
  await shot('shop');
  await page.setViewportSize({width:1280,height:720});
  await page.evaluate(()=>window.wd.bag());
  for (const [width,height] of [[854,480],[1920,1080],[1280,720]]) {
    await page.setViewportSize({width,height});
    const result=await page.evaluate(()=>{
      const frame=document.querySelector('.bag-role-frame');
      const portrait=frame.querySelector('.reference-character');
      const bounds=frame.getBoundingClientRect();
      const {looks}=window.wd;
      const saved=portrait.innerHTML;
      const buttons=[...frame.querySelectorAll('.bag-equip-slot')].map(node=>node.getBoundingClientRect());
      const problems=[];
      for (const model of ['male','female']) {
        for(const id of looks.choices('suit')) {
          portrait.innerHTML=looks.doll(looks.tryPiece(looks.outfit({model}),'suit',id));
          for (const part of portrait.querySelectorAll('.wd-head,.wd-wings,.wd-hat,.wd-body')) {
            const r=part.getBoundingClientRect();
            if(r.top<bounds.top-1 || buttons.some(b=>r.left<b.right && r.right>b.left && r.top<b.bottom && r.bottom>b.top))
              problems.push([model,id,part.className]);
          }
        }
      }
      portrait.innerHTML=saved;
      return {ratio:portrait.getBoundingClientRect().width/bounds.width,problems};
    });
    assert.ok(result.ratio>.8);
    assert.deepEqual(result.problems,[]);
  }
  await shot('bag');
  await click('.bag-equip-suit');
  await goToItem('koi');
  await choose('koi');
  await page.locator('.wd-preview .wd-hat.wd-koi').waitFor();
  await click('[data-save]');
  await page.waitForSelector('.wd-window',{state:'detached'});
  await shot('bag-koi');
  for (const [width,height] of [[854,480],[1920,1080]]) {
    await page.setViewportSize({width,height});
    const hits=await page.locator('.bag-role-frame .bag-equip-slot').evaluateAll(slots=>
      slots.filter(slot=>{
        const r=slot.getBoundingClientRect();
        return !slot.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
      }).map(slot=>slot.className));
    assert.deepEqual(hits,[]);
  }
  await page.setViewportSize({width:1280,height:720});
  await click('.bag-equip-ring');
  await page.locator('[data-choice=koi][aria-pressed=true]').waitFor();
  await shot('jewelry');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.wd-window',{state:'detached'});
  await page.evaluate(()=>{
    const {looks,bag}=window.wd;
    looks.saveOutfit('77',looks.outfit({model:'female',clothes:'leaf',wings:'ice'}));
    bag();
  });
  await click('.bag-equip-ring');
  await choose('ice');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.wd-window',{state:'detached'});
  await page.evaluate(async () => {
    const {root}=window.wd;
    const {DeckSelectView}=await import('/src/ui/DeckSelectView.js');
    const {openCardAlbum}=await import('/src/ui/FriendAlbum.js');
    const seat=document.createElement('div');
    const room={_roomState:{},_myId:77};
    DeckSelectView.prototype._renderSeat.call(room,root,seat,{id:77,name:'本人',lv:1},true);
    if(!seat.querySelector('.wd-female .wd-wings.wd-ice')) throw Error('Missing local player outfit');
    DeckSelectView.prototype._renderSeat.call(room,root,seat,{id:78,name:'队友',lv:1},false);
    if(seat.querySelector('.wd-doll')) throw Error('Other player inherited outfit');
    openCardAlbum(root,{profile:{nickname:'本人',level:1}},window.wd.db,77);
    if(!root.querySelector('.album-top .wd-female .wd-wings.wd-ice')) throw Error('Missing album portrait');
    root.querySelector('.player-album').close();
  });
  await click('.bag-equip-ring');
  await goToItem('ruby');
  await choose('ruby');
  await shot('rings');
  await click('[data-reset-slot]');
  await choose('ice');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.wd-window',{state:'detached'});
  const values=await page.evaluate(()=>{
    const {root,looks,setPlayerStorageUser}=window.wd;
    const saved=looks.readOutfit();
    setPlayerStorageUser(78);
    const second=looks.readOutfit();
    const foreign=looks.readOutfit({},77);
    setPlayerStorageUser(77);
    const restored=looks.readOutfit();
    const all=[];
    for (const model of ['male','female']) {
      for (const id of ['base','leaf','ice']) {
        all.push(looks.doll(looks.tryPiece(looks.outfit({model}),'suit',id)));
      }
      for (const id of ['leaf','ice']) {
        const look=looks.outfit({...Object.fromEntries(Object.keys(looks.slots).map(k=>[k,id])),model});
        all.push(looks.doll(look));
      }
    }
    root.style.cssText+=';display:grid;grid-template-columns:repeat(5,1fr);align-items:center;background:#a5c6ac';
    root.innerHTML=all.join('');
    return {saved,second,foreign,restored};
  });
  await page.setViewportSize({width:1400,height:560});
  await shot('looks');
  assert.equal(values.saved.model,'female');
  assert.equal(values.saved.clothes,'leaf');
  assert.equal(values.saved.wings,'ice');
  assert.equal(values.saved.ring,'base');
  assert.deepEqual(values.restored,values.saved);
  assert.equal(values.second.clothes,'base');
  assert.deepEqual(values.second,values.foreign);
  await page.evaluate(()=>{
    const {root,looks}=window.wd;
    const all=[];
    for (const model of ['male','female']) {
      for(const id of ['nature','sea','mystic','sun','divine','night']) {
        const look=looks.tryPiece(looks.outfit({model}),'suit',id);
        const wings={nature:'elf',divine:'angel',night:'demon'}[id] || 'base';
        all.push(looks.doll({...look,ring:'ruby',neck:'royal',wings}));
      }
    }
    root.style.gridTemplateColumns='repeat(6,1fr)';
    root.innerHTML=all.join('');
  });
  await page.setViewportSize({width:1680,height:560});
  await shot('legacy');
  await page.evaluate(()=>{
    const {root,looks}=window.wd;
    const all=[];
    for(const model of ['male','female']) {
      for(const id of ['blaze','sail','peach','panda','lunar','dune']) {
        all.push(looks.doll(looks.tryPiece(looks.outfit({model}),'suit',id)));
      }
    }
    root.innerHTML=all.join('');
  });
  await shot('festival');
  await page.evaluate(()=>{
    const {root,looks}=window.wd;
    const all=[];
    for(const model of ['male','female']) {
      for(const [i,id] of ['base','leaf','ice','sea','night','blaze','sail','peach','panda','lunar','dune','divine'].entries()) {
        all.push(looks.doll(looks.outfit({model,clothes:id,neck:['royal','leaf','ice'][i%3],
          hair:['base','leaf','ice','night'][i%4],ring:'ruby',shoulder:'sun',weapon:'mystic',
          glass:'leaf',face:'ice'})));
      }
    }
    root.innerHTML=all.join('');
  });
  await page.setViewportSize({width:1680,height:1120});
  await shot('mix');
  const galleries={parade:["fox","shark","bee","lotus","raven","lemon","frost","puff","tiger","orchid","astro","chess"],carnival:["koi","sprout","bat","plum","corgi","dj","crane","moth","pumpkin","bamboo","orca","clock"]};
  for (const [name,themes] of Object.entries(galleries)) for (const model of ['male','female']) {
    await page.evaluate(({model,themes})=>{
      const {root,looks}=window.wd;
      const combinations=themes.map(id=>looks.tryPiece(looks.outfit({model}),'suit',id));
      root.innerHTML=combinations.map(looks.doll).join('');
    },{model,themes});
    await page.setViewportSize({width:1560,height:520});
    await shot(name+'-'+model);
    await page.evaluate(({model,themes})=>{
      const {root,looks}=window.wd;
      root.innerHTML=themes.map(id=>looks.doll(looks.outfit({model,hair:id,clothes:id,
        hat:id,glass:id,neck:id,shoulder:id,ring:id,eye:id,face:id}))).join('');
    },{model,themes});
    await shot(name+'-jewels-'+model);
    const drifting=await page.locator('.wd-body').evaluateAll(bodies=>bodies.filter(body=>{
      const rect=body.getBoundingClientRect();
      return ['ring','neck'].some(slot=>{
        const item=body.querySelector('.wd-'+slot);
        const style=getComputedStyle(body);
        const anchor=slot==='ring'?'hand':'neck';
        const at=axis=>parseFloat(style.getPropertyValue('--'+anchor+'-'+axis))/100;
        const box=item.getBoundingClientRect();
        return getComputedStyle(item).position!=='absolute' ||
          Math.abs((box.left+box.width/2-rect.left)/rect.width-(body.closest('.wd-female') ? 1-at('x') : at('x')))>.04 ||
          Math.abs((box.top+box.height/2-rect.top)/rect.height-at('y'))>.04;
      });
    }).map(node=>node.className));
    assert.deepEqual(drifting,[]);
  }
  const overflow=await page.evaluate(()=>{
    const {root,looks}=window.wd;
    const failures=[];
    const samples=[];
    const anchors=new Map();
    for (const model of ['male','female']) {
      for(const hair of looks.choices('hair')) {
        for(const hat of looks.choices('hat')) samples.push(looks.outfit({model,hair,hat}));
      }
      if(model==='male') {
        for(const clothes of ['leaf','bunny']) for(const hair of ['base','leaf','spark']) {
          for(const hat of looks.choices('hat')) samples.push(looks.outfit({model,clothes,hair,hat}));
        }
      }
      for(const wings of looks.choices('wings')) samples.push(looks.outfit({model,wings}));
    }
    root.innerHTML=samples.map(looks.doll).join('');
    for (const [i,node] of [...root.children].entries()) {
      const box=node.getBoundingClientRect();
      const body=node.querySelector('.wd-body').getBoundingClientRect();
      const head=node.querySelector('.wd-head').getBoundingClientRect();
      const {model,hair}=samples[i];
      const key=model+'-'+samples[i].clothes+'-'+hair;
      const anchor=[body.bottom-box.top,body.height,head.bottom-box.top,head.width];
      if(!anchors.has(key)) anchors.set(key,anchor);
      if(anchor.some((v,j)=>Math.abs(v-anchors.get(key)[j])>0.2)) failures.push(['anchor',samples[i]]);
      const part=node.querySelector('.wd-hat,.wd-wings');
      if(!part) continue;
      const r=part.getBoundingClientRect();
      if(r.top<box.top-1 || r.bottom>box.bottom+1 || r.left<box.left-1 || r.right>box.right+1)
        failures.push([Math.round(r.top-box.top),samples[i].model,samples[i].hair,samples[i].hat,samples[i].wings]);
    }
    return failures;
  });
  assert.deepEqual(overflow,[]);
  assert.deepEqual(errors,[]);
  console.log('Wardrobe PASS',values.saved);
} finally {
  await browser?.close();
  await server.close();
  await rm(cacheDir,{recursive:true,force:true});
}
