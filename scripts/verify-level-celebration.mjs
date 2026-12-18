import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {chromium} from 'playwright';
process.env.PW_TEST_SCREENSHOT_NO_FONTS_READY='1';
const server=await createServer({server:{open:false,host:'127.0.0.1',port:5256,hmr:false},logLevel:'error'});
await server.listen();
const b=await chromium.launch({channel:'msedge',headless:true});
try{
 const p=await b.newPage({viewport:{width:1280,height:772}});
 const errors=[];
 p.on('pageerror',e=>{errors.push(e.message);console.log(e.message)});
 await p.route('**/api/**',r=>r.fulfill({json:r.request().url().includes('claim-reward')?{ok:true,profile:{userId:85,level:10,exp:22}}:{}}));
 await p.goto(server.resolvedUrls.local[0],{waitUntil:'domcontentloaded'});
 await p.waitForFunction(()=>window.__clbwzAppInstance?.db,null,{timeout:50000});
 await p.evaluate(async()=>{
   const app=window.__clbwzAppInstance;
   const {authStore:t}=await import('/src/core/AuthStore.js');
   t.user={id:85,username:'player',nickname:'青松'};t.isLoggedIn=()=>true;t.token='isolated-preview';
   t.snapshot={profile:{nickname:'青松',userId:85,level:7,exp:2,gold:68720,diamond:9126,coupon:1075}};
   app.resetPlayerState();app.bootstrap();app.navigate('quest');
 });
 await p.waitForSelector('.quest-page',{timeout:5000});
 await p.waitForTimeout(450);
 await p.evaluate(()=>document.querySelector('[data-music-confirm]')?.click());
 const crest=p.locator('.level-up-celebration');
 assert.equal(await crest.count(),0);
 const res=await p.evaluate(async()=>{
   const app=window.__clbwzAppInstance;
   const {authStore:t}=await import('/src/core/AuthStore.js');
   const before=app.player.level;
   await t.api.post('/player/quests/claim-reward',{});
   const node=document.querySelector('.level-up-celebration');
   if(!node)return {before,after:app.player.level};
   for(const a of node.getAnimations({subtree:true})){a.pause();a.currentTime=620}
   const r=node.getBoundingClientRect();
   return {before,after:app.player.level,box:r.toJSON(),label:node.ariaLabel,hit:node.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))};
 });
 console.log(res);assert.equal(res.after,10);assert.equal(res.hit,false);assert.equal(await crest.count(),1);
 if(process.env.LEVEL_PREVIEW) await p.screenshot({path:'node_modules/lu-quest.png'});
 await p.evaluate(()=>{for(const a of document.querySelector('.level-up-celebration').getAnimations({subtree:true})){a.play()}});
 await p.waitForTimeout(1250);
 assert.equal(await crest.count(),0);
 await p.evaluate(()=>{const a=window.__clbwzAppInstance;a.updatePlayerDisplay();a.player.level=8;a.updatePlayerDisplay();a.player.level=10;a.updatePlayerDisplay()});
 assert.equal(await crest.count(),0);
 await p.evaluate(()=>{const a=window.__clbwzAppInstance;a.player.level=11;a.updatePlayerDisplay();a.player.level=12;a.updatePlayerDisplay()});
 assert.equal(await crest.count(),1);assert.ok((await crest.getAttribute('aria-label')).includes('12'));
 await p.evaluate(()=>window.__clbwzAppInstance.resetPlayerState());
 assert.equal(await crest.count(),0);
 await p.emulateMedia({reducedMotion:'reduce'});
 await p.evaluate(async()=>{
   const a=window.__clbwzAppInstance;
   const {authStore:t}=await import('/src/core/AuthStore.js');
   t.user={id:86};t.snapshot={profile:{userId:86,level:32}};a.bootstrap();
 });
 assert.equal(await crest.count(),0);
 await p.evaluate(()=>{const a=window.__clbwzAppInstance;a.player.level=33;a.updatePlayerDisplay()});
 assert.equal(await crest.count(),1);
 const frames=await crest.evaluate(node=>{
   const wing=node.querySelector('.lu-flap'),word=node.querySelector('.lu-letters'),spark=node.querySelector('i');
   const sample=ms=>{
     for(const a of node.getAnimations({subtree:true})){a.pause();a.currentTime=ms}
     const css=getComputedStyle(wing), shine=getComputedStyle(spark);
     return [css.transform,css.opacity,getComputedStyle(word).opacity,shine.display,shine.opacity];
   };
   return [sample(60),sample(280),sample(520)];
 });
 console.log('reduced motion',frames);
 assert.notDeepEqual(frames[0].slice(0,2),frames[1].slice(0,2),'wing should open or fade in');
 assert.notEqual(frames[0][2],frames[2][2],'title should appear gradually');
 assert.notEqual(frames[1][3],'none','keep the soft highlights');
 assert.notEqual(frames[0][4],frames[1][4]);
 await crest.evaluate(node=>node.getAnimations({subtree:true}).forEach(a=>a.play()));
 await crest.waitFor({state:'detached',timeout:3000});
 await p.evaluate(()=>window.__clbwzAppInstance.navigate('settings'));
 const setting=p.locator('#setting-level-up');
 assert.equal(await setting.inputValue(),'system');
 await setting.selectOption('full');
 await p.locator('#preview-level-up').click();
 assert.equal(await crest.locator('.lu-flap').first().evaluate(el=>getComputedStyle(el).animationName),'lu-open');
 assert.equal(await crest.locator('.lu-letters').evaluate(el=>getComputedStyle(el).animationName),'lu-bounce');
 assert.equal(await p.evaluate(()=>window.__clbwzAppInstance.player.level),33);
 await p.evaluate(()=>{const app=window.__clbwzAppInstance;app.player.level++;app.updatePlayerDisplay()});
 assert.equal(await crest.getAttribute('aria-label'),'恭喜升到 34 级');
 assert.equal(await crest.locator('.lu-flap').first().evaluate(el=>getComputedStyle(el).animationName),'lu-open');
 await p.emulateMedia({reducedMotion:'no-preference'});
 await setting.selectOption('soft');
 await p.locator('#preview-level-up').click();
 assert.equal(await crest.locator('.lu-flap').first().evaluate(el=>getComputedStyle(el).animationName),'lu-reveal');
 assert.deepEqual(errors,[]);
 console.log('PASS upgrade preview, login, quest reward, duplicates, level skip, removal, reset');
}finally{await b.close();await server.close()}
