import {chromium} from '@playwright/test';
import {createServer} from 'vite';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const server=await createServer({server:{port:5212,host:'127.0.0.1',open:false,hmr:false}});
await server.listen();
let browser;
try{
  browser=await chromium.launch({channel:'msedge',headless:true});
  const page=await browser.newPage({viewport:{width:1240,height:720}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(pathToFileURL('artifacts/card-lab/preview.html').href);
  await page.waitForFunction(()=>pack.every(a=>a.img.naturalWidth===3840),null,{polling:100});
  for(const label of ['待机','移动','受击','倒地','攻击','出手']){
    await page.getByRole('button',{name:label,exact:true}).click();
    await page.waitForTimeout(80);
  }
  assert.deepEqual(await page.locator('output').allTextContents(),['11 / 24','13 / 24','17 / 32']);
  await page.screenshot({path:'artifacts/card-lab/preview.png'});
  await page.locator('#next').click();
  await page.locator('#mirror').click();
  await page.goto(server.resolvedUrls.local[0]+'scripts/card-lab/motion.mjs');
  const test=await page.evaluate(async()=>{
    const {UnitAnimPlayer}=await import('/src/battle/UnitAnimPlayer.js');
    const player=new UnitAnimPlayer(),ids=[129,130,131],c=document.createElement('canvas');
    c.width=300;c.height=260;
    const ctx=c.getContext('2d');
    await player.preload(ids);
    const clips={
      129:['default','moving','attacking','hit','death'],
      130:['default','attacking','hit','death'],
      131:['default','moving','attacking','hit','death'],
    };
    return ids.map(res=>{
      if(!player.hasAnim(res))throw new Error('Missing '+res);
      const states=clips[res];
      if(!states.every(s=>player.hasAnimState(res,s)))throw new Error('State '+res);
      if(res===130&&player.hasAnimState(res,'moving'))throw new Error('Unexpected moving '+res);
      if(!player.drawPreview(ctx,res,50,50,160,160,.33))throw new Error('Draw '+res);
      const pixels=ctx.getImageData(50,50,160,160).data.filter((v,i)=>i%4===3&&v>30).length;
      if(pixels<2000)throw new Error('Empty '+res);
      return {res,states:states.length,pixels,release:Math.round(player.resolveAttackReleaseDelay({res,hp:100,maxHp:100})*24)};
    });
  });
  console.log(test);
  assert.deepEqual(test.map(r=>r.release),[10,12,16]);
  assert.deepEqual(errors,[]);
}finally{await browser?.close();await server.close();}
