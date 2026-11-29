import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {chromium} from '@playwright/test';
import {readFileSync} from 'node:fs';
import sharp from 'sharp';

// Isolated page: no account, server or database mutations. Exercise installed production patches.
const meta=JSON.parse(readFileSync('assets/sprites/skill_anim/500.json','utf8'));
const frame=meta.frames[55];
const {data,info}=await sharp('assets/sprites/skill_anim/500.png').extract({left:frame.x,top:frame.y,width:frame.w,height:frame.h}).ensureAlpha().raw().toBuffer({resolveWithObject:true});
let left=info.width,top=info.height,right=0,bottom=0;
for(let y=0;y<info.height;y++)for(let x=0;x<info.width;x++)if(data[(y*info.width+x)*4+3]>80){left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);}
const impactAnchor={x:(left+right+1)/2,y:(top+bottom+1)/2};
const vite=await createServer({server:{host:'127.0.0.1',port:5194,strictPort:true,open:false,hmr:false}});await vite.listen();
const browser=await chromium.launch({channel:'msedge',headless:true});
const page=await browser.newPage({viewport:{width:1280,height:720}});
await page.route('**/api/**',r=>r.fulfill({status:401,contentType:'application/json',body:'{}'}));
try{
 await page.goto('http://127.0.0.1:5194');
 await page.waitForFunction(()=>globalThis.__clbwzAppInstance?.db,null,{timeout:120000});
 const result=await page.evaluate(async({impactAnchor})=>{
  const {BattleEngine}=await import('/src/battle/BattleEngine.js');
  const {BattleUnit}=await import('/src/battle/BattleUnit.js');
  const {BattleRenderer}=await import('/src/battle/BattleRenderer.js');
  const {BattleView}=await import('/src/ui/BattleView.js');
  const {Projectile}=await import('/src/battle/Projectile.js');
  const {projectileVisualSize}=await import('/src/battle/ProjectileVisualSize.js');
  const {skillAnimPlayer}=await import('/src/battle/SkillAnimPlayer.js');
  const {getSkillVisualDuration}=await import('/src/battle/SkillAnimationConfig.js');
  const db=globalThis.__clbwzAppInstance.db;
  const engine=new BattleEngine(db,1,[],null,{trainingMode:true,skillLoadout:[500]});
  engine.status='playing';engine.units=[];engine.skillFx=[];engine.time=0;
  const victim=new BattleUnit({card:{id:1,name:'Target',atk:1,hp:1000},lane:2,col:6,team:'enemy'});engine.units.push(victim);
  const cast=engine.skills.resolveCast(500,{lane:2,col:6});
  const visualDuration=getSkillVisualDuration(500);
  const resolutionAt=engine.skills.pendingCasts[0]?.at;
  engine.time=visualDuration*.75;engine.skills.tick(0);
  const hpBeforeEnd=victim.hp;
  engine.time=visualDuration+.001;engine.skills.tick(0);
  const hpAfterEnd=victim.hp;
  await skillAnimPlayer.request(500);
  const canvas=document.createElement('canvas');canvas.width=1000;canvas.height=650;
  document.body.replaceChildren(canvas);
  const ctx=canvas.getContext('2d');const original=ctx.drawImage.bind(ctx);const draws=[];
  ctx.drawImage=(...args)=>{draws.push(args.slice(1));original(...args);};
  const g={x0:60,y0:140,stepX:77,stepY:100,cellW:77,cellH:100};
  const renderer=Object.create(BattleRenderer.prototype);Object.assign(renderer,{canvas,battleVisualGrid:g,fieldScale:1,fieldOffsetX:0,fieldOffsetY:0});
  const samples=[];
  for(const scale of [.65,1,1.4])for(const target of [{lane:0,col:0},{lane:2,col:6},{lane:4,col:11}]){
   g.cellW=77*scale;g.cellH=100*scale;
   const rect=canvas.getBoundingClientRect();
   const clicked=BattleView.prototype.pointerToCell.call({renderer},{clientX:rect.left+(g.x0+target.col*g.stepX)*rect.width/canvas.width,clientY:rect.top+(g.y0+target.lane*g.stepY)*rect.height/canvas.height});
   if(clicked.lane!==target.lane||clicked.col!==target.col)throw Error('Pointer mapped to wrong target cell');
   engine.skillFx=[];engine.skills.showEffect(500,{kind:'aoe_damage',radius:1},clicked);
   engine.skillFx[0].t=55/49.4/.72;draws.length=0;
   renderer.drawSkillFx(ctx,engine);
   const d=draws.at(-1);if(!d)throw Error('No tomato frame drawn by installed renderer');
   const [sx,sy,sw,sh,dx,dy,dw,dh]=d;
   const bounds=skillAnimPlayer.metaFor(500).drawBounds;
   const actual={x:dx+(impactAnchor.x-bounds.left)*dw/sw,y:dy+(impactAnchor.y-bounds.top)*dh/sh};
   const expected={x:g.x0+target.col*g.stepX,y:g.y0+target.lane*g.stepY};
   samples.push({scale,target,actual,expected,delta:Math.hypot(actual.x-expected.x,actual.y-expected.y)});
   ctx.strokeStyle='#ff0000';ctx.beginPath();ctx.moveTo(expected.x-12,expected.y);ctx.lineTo(expected.x+12,expected.y);ctx.moveTo(expected.x,expected.y-12);ctx.lineTo(expected.x,expected.y+12);ctx.stroke();
  }
  const bulletSizes=[];renderer.bulletAnims=new Map();renderer.bulletCache=new Map();
  renderer.drawBulletAnimFrame=(...args)=>bulletSizes.push({actual:args[5]});
  for(const [res,trajectory] of [[118,'straight'],[14,'straight'],[54,'parabola']]){
   renderer.bulletAnims.set(String(res),{meta:{animations:{yidong:{frames:[{}]}}}});
   const p=new Projectile({owner:'player',lane:2,startCol:1,hitLane:2,hitCol:8,sourceRes:res,trajectory});p.update(.2);
   renderer.drawProjectiles(ctx,{units:[],projectiles:[p]});
   Object.assign(bulletSizes.at(-1),{res,trajectory,expected:projectileVisualSize(p,true)});
  }
  document.body.replaceChildren(canvas);document.body.style.background='#324527';
  return{cast,visualDuration,resolutionAt,hpBeforeEnd,hpAfterEnd,samples,impactAnchor,bulletSizes};
 },{impactAnchor});
 await page.screenshot({path:'scripts/output/skill-target-timing-20261025.png'});
 console.log(JSON.stringify(result,null,2));
 const errors=[];
 if(result.hpBeforeEnd!==1000)errors.push('Damage happened before animation completed');
 if(result.hpAfterEnd!==975)errors.push('Expected exactly one 25 damage hit after playback');
 for(const s of result.samples)if(s.delta>2)errors.push(`Tomato explosion misses clicked cell ${s.target.lane}:${s.target.col} by ${s.delta.toFixed(2)}px`);
 for(const b of result.bulletSizes)if(b.actual!==b.expected)errors.push(`Projectile ${b.res} size ${b.actual}, expected ${b.expected}`);
 assert.deepEqual(errors,[]);
 console.log('PASS actual cast -> queued damage -> installed renderer target/animation');
}finally{await browser.close();await vite.close();}
