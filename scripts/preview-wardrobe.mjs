import { build } from 'esbuild';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const url = async (name,type) => `data:image/${type};base64,${(await readFile('assets/'+name)).toString('base64')}`;
const art={};
for(const file of await readdir('assets/wardrobe')) {
  if(file.endsWith('.webp')) art[file.slice(0,-5)] = await url('wardrobe/'+file,'webp');
}
const entry = `
import {setPlayerStorageUser} from './src/core/PlayerStorage20261010.js';
import {openWardrobe} from './src/ui/wardrobe/Wardrobe.js';
import {doll,readOutfit} from './src/ui/wardrobe/Looks.js';
setPlayerStorageUser('offline-preview');
const main=document.querySelector('main');
const show=()=>main.querySelector('article').innerHTML=doll(readOutfit());
const edit=()=>openWardrobe(main,{});
main.addEventListener('close',show,true);
main.querySelector('button').onclick=edit;
show();
edit();`;
const result=await build({stdin:{contents:entry,resolveDir:process.cwd()},bundle:true,write:false,loader:{'.css':'empty'},plugins:[{
  name:'preview',
  setup(b) {
    b.onLoad({filter:/(Looks|Wardrobe)\.js$/},async ({path})=>({
      contents:(await readFile(path,'utf8')).replace('免费试穿 · 保存后下场战斗可见','免费试穿 · 仅在本机显示').replace('/wardrobe/\${asset}.webp','\${art[asset]}'),
    }));
  }
}]});
const bg=await url('adventure-reset/forest-background.png','png');
const css=(await readFile('src/ui/wardrobe/Wardrobe.css','utf8')).replace('/adventure-reset/forest-background.png',bg);
const html=`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>丛林试衣间</title>
<style>body{margin:0;background:radial-gradient(ellipse at 50% 50%,#6e9a49,#123327);font:bold 16px SimSun,serif;color:#fbefbc}
main{height:100dvh;display:grid;justify-items:center;align-content:center}article{width:min(68vh,84vw)}
main>button{background:linear-gradient(#fff3a2,#ff9f00);border:2px solid #854511;box-shadow:0 4px #5e3506;border-radius:12px;padding:10px 42px;font:bold 24px SimSun,serif;color:#663700;cursor:pointer}
${css}</style><main><article></article><button>进入试衣间</button><p>独立预览 · 搭配仅保存在本机</p></main>
<script>const art=${JSON.stringify(art)};${result.outputFiles[0].text}</script></html>`;
const dir='artifacts/wardrobe';
await mkdir(dir,{recursive:true});
const dest=path.join(dir,'wardrobe.html');
await writeFile(dest,html);
const browser=await chromium.launch({channel:'msedge'});
try{
  const page=await browser.newPage({viewport:{width:1100,height:650}});
  page.setDefaultTimeout(5000);
  await page.goto(pathToFileURL(path.resolve(dest)).href);
  const goToItem=async id=>{
    const option=page.locator('.wd-pages option[data-items~="'+id+'"]');
    await page.locator('.wd-pages').selectOption(await option.getAttribute('value'));
  };
  await goToItem('koi');
  await page.locator('[data-choice=koi]').click();
  await page.waitForTimeout(300);
  await page.screenshot({path:dir+'/preview.png'});
  await page.locator('[data-save]').click();
  await page.reload();
  await page.locator('[data-choice=koi][aria-pressed=true]').waitFor();
  console.log('Standalone wardrobe OK',html.length);
} finally {await browser.close();}
