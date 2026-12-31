import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const server=await createServer({logLevel:'error',server:{host:'127.0.0.1',port:0,open:false,hmr:false}});
let browser;
try {
  await server.listen();
  browser=await chromium.launch({channel:'msedge'});
  const page=await browser.newPage({viewport:{width:1280,height:720},reducedMotion:'reduce'});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.setDefaultTimeout(10000);
  await page.route('**/api/**',r=>r.fulfill({status:401,contentType:'application/json',body:'{}'}));
  await page.goto('http://127.0.0.1:'+server.httpServer.address().port+'/',{waitUntil:'domcontentloaded',timeout:90000});
  await page.waitForFunction(()=>window.__clbwzAppInstance?.db,null,{timeout:60000});
  await page.evaluate(async()=>{
    const {SettingsView}=await import('/src/ui/SettingsView.js');
    const {BattleView}=await import('/src/ui/BattleView.js');
    const {db,heroSkills,cardInventory,player}=window.__clbwzAppInstance;
    const settings=document.createElement('div');
    await new SettingsView().render(settings);
    window.motion=settings.querySelector('#setting-loot-motion');
    window.changeMotion=value=>{
      window.motion.value=value;
      window.motion.dispatchEvent(new Event('change'));
    };
    document.body.classList.add('battle-immersive');
    const root=document.createElement('div');
    root.id='lobby-battle';
    document.body.replaceChildren(root);
    const view=window.testBattle=new BattleView(db,{heroSkills,cardInventory,player,stageId:10001});
    view.viewRoot=root;
    await view.enterBattle(view.deckSlots,10001);
    window.drop=id=>view.engine.lootDrops.push({id,itemId:10001,col:5,lane:2,count:1,createdAt:view.engine.time});
    window.drop(701);
  });
  assert.equal(await page.evaluate(()=>window.motion.value),'play');
  const token=page.locator('.field-loot-token');
  await token.waitFor();
  const animations=()=>token.evaluate(t=>t.getAnimations({subtree:true}).map(a=>a.animationName));
  assert.deepEqual(await animations(),['field-loot-burst','loot-bob']);
  const arc=await token.evaluate(t=>{
    const drop=t.getAnimations()[0];
    drop.pause();
    const top=time=>{drop.currentTime=time;return t.getBoundingClientRect().top};
    const height=top(580)-top(260);
    drop.play();
    return height;
  });
  assert.ok(arc>20, 'Drop did not rise: '+arc);
  await token.evaluate(t=>t.click());
  await page.locator('.field-loot-token.is-collected').waitFor({state:'attached'});
  await token.waitFor({state:'detached'});
  await page.evaluate(()=>{window.changeMotion('system'); window.drop(702)});
  await token.waitFor();
  assert.deepEqual(await animations(),[]);
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.waitForFunction(()=>document.querySelector('.field-loot-token')?.getAnimations().length);
  await page.evaluate(()=>window.changeMotion('still'));
  assert.deepEqual(await animations(),[]);
  await token.click();
  await token.waitFor({state:'detached'});
  const result=await page.evaluate(async()=>{
    const {GameSettingsStore}=await import('/src/core/GameSettingsStore20260910.js');
    const picked=window.testBattle.engine.lootDrops.filter(d=>d.collected).map(d=>d.id);
    window.testBattle.destroy();
    return {picked,setting:new GameSettingsStore().get('lootMotion')};
  });
  assert.deepEqual(result,{picked:[701,702],setting:'still'});
  assert.deepEqual(errors,[]);
  console.log('PASS loot motion, rise in px:',arc,result);
} finally {
  await browser?.close();
  await server.close();
}
