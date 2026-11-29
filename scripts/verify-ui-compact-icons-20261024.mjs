import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {chromium} from '@playwright/test';
import {readFileSync} from 'node:fs';
import {XMLParser} from 'fast-xml-parser';
const atlas=new XMLParser({ignoreAttributes:false,attributeNamePrefix:''}).parse(readFileSync('assets/assets/atlasXML/preload/modulesUI.xml','utf8')).TextureAtlas.SubTexture;
const vite=await createServer({server:{host:'127.0.0.1',port:5194,strictPort:true,open:false,hmr:false}});await vite.listen();
const browser=await chromium.launch({channel:'msedge',headless:true});const page=await browser.newPage({viewport:{width:1280,height:720}});
const failures=[];
await page.route('**/api/**',r=>r.fulfill({status:401,contentType:'application/json',body:'{}'}));
try{
 await page.goto('http://127.0.0.1:5194');await page.waitForFunction(()=>globalThis.__clbwzAppInstance?.db,null,{timeout:120000});
 await page.evaluate(async()=>{const {authStore}=await import('/src/core/AuthStore.js');authStore.user={id:987657,nickname:'UI隔离测试'};authStore.isLoggedIn=()=>true;const {setPlayerStorageUser}=await import('/src/core/PlayerStorage20261010.js');setPlayerStorageUser('987657');const {gameSettings}=await import('/src/core/GameSettingsStore20260910.js');gameSettings.set('lobbyMusicIntroSeen',true);const a=globalThis.__clbwzAppInstance;a.root.replaceChildren(a.renderShell());a.navigate('endless',{mode:'trial'});const v=a.views.endless;v.start('balanced');v.render(v.root);});
 const layout=await page.evaluate(()=>({header:document.querySelector('.endless-header').getBoundingClientRect().height,journey:document.querySelector('.endless-journey').getBoundingClientRect().height,action:document.querySelector('[data-battle]').getBoundingClientRect().bottom,swap:!!document.querySelector('[data-room-swap]')}));
 await page.screenshot({path:'scripts/output/endless-compact-trial.png'});
 try{assert.ok(layout.header<=76&&layout.journey<=64&&layout.action<=620&&layout.swap,JSON.stringify(layout));console.log('PASS compact first-screen action and direct room swap');}catch(e){failures.push('COMPACT: '+e.message);}
 await page.evaluate(()=>globalThis.__clbwzAppInstance.navigate('quest'));
 await page.waitForSelector('.quest-list-icon');await page.screenshot({path:'scripts/output/quest-icons-20261024.png'});
 const samples=await page.locator('.quest-list-icon,.quest-reward-icon.exp').evaluateAll(nodes=>nodes.map(el=>{const svg=el.querySelector('[data-atlas-crop]');if(svg)return{frame:svg.dataset.atlasCrop,rect:svg.getAttribute('viewBox')?.split(/\s+/).map(Number)};const c=getComputedStyle(el),p=c.backgroundPosition.split(' ').map(parseFloat),s=parseFloat(c.backgroundSize)/1024;return{frame:el.classList.contains('exp')?'coin-exp':'routine_type_2',rect:[-p[0]/s,-p[1]/s,(el.clientWidth)/s,(el.clientHeight)/s]};}));
 try{for(const sample of samples){const f=atlas.find(f=>f.name===sample.frame);assert.ok(f,sample.frame);assert.deepEqual(sample.rect,[+f.x,+f.y,+f.width,+f.height],'Task icon must sample exactly one original atlas region, not neighboring graphics');}console.log('PASS task icons use exact original source regions');}catch(e){failures.push('QUEST CROP: '+e.message);}
 console.log(JSON.stringify({layout,failures},null,2));assert.equal(failures.length,0);
}finally{await browser.close();await vite.close();}
