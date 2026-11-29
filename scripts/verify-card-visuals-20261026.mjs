import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {chromium} from '@playwright/test';
const vite=await createServer({server:{host:'127.0.0.1',port:5194,strictPort:true,open:false,hmr:false}});
await vite.listen();
const browser=await chromium.launch({channel:'msedge',headless:true});
try {
 const page=await browser.newPage({viewport:{width:1280,height:720}});
 await page.route('**/api/**',r=>r.fulfill({status:401,contentType:'application/json',body:'{}'}));
 await page.goto('http://127.0.0.1:5194',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>globalThis.__clbwzAppInstance?.db,null,{timeout:120000});
 const result=await page.evaluate(async()=>{
  const {BattleRenderer}=await import('/src/battle/BattleRenderer.js');
  const {BattleEngine}=await import('/src/battle/BattleEngine.js');
  const {BattleUnit}=await import('/src/battle/BattleUnit.js');
  const {Projectile}=await import('/src/battle/Projectile.js');
  const {unitAnimPlayer}=await import('/src/battle/UnitAnimPlayer.js');
  const {RES_DRAW_SCALE}=await import('/src/battle/unitDisplayTuning.js');
  const db=globalThis.__clbwzAppInstance.db;
  const e=new BattleEngine(db,1,[],null,{trainingMode:true});e.units=[];e.time=10;
  const canvas=document.createElement('canvas');canvas.width=1200;canvas.height=680;
  document.body.replaceChildren(canvas);const ctx=canvas.getContext('2d');
  ctx.fillStyle='#263d3d';ctx.fillRect(0,0,1200,680);ctx.fillStyle='white';ctx.font='18px SimSun';
  const renderer=Object.create(BattleRenderer.prototype);
  Object.assign(renderer,{canvas,battleVisualGrid:{x0:50,y0:190,stepX:95,stepY:70,cellW:95,cellH:70},fieldScale:1,fieldOffsetX:0,fieldOffsetY:0,
   bulletAnims:new Map(),bulletCache:new Map(),bulletAnimLoading:new Map(),spriteCache:new Map()});
  const ids=[20,17,54,70,106,82];const sizes=[];const labels=[];
  const draw=renderer.drawBulletAnimFrame;
  renderer.drawBulletAnimFrame=function(...args){sizes.push(args[5]);return draw.apply(this,args);};
  for(let i=0;i<ids.length;i++){
   const id=ids[i],res=String(db.getById(id).res);
   await renderer.requestBulletAnim(res);
   const image=await import('/src/core/SharedImageAssets20261013.js').then(m=>m.loadSharedImage('/sprites/bullets/'+res+'.png'));
   if(image)renderer.bulletCache.set(res,image);
   const p=new Projectile({owner:'player',lane:0,startCol:i*2,hitLane:0,hitCol:i*2+1,sourceRes:Number(res),trajectory:'parabola'});
   p.update(.12);renderer.drawProjectiles(ctx,{units:[],projectiles:[p]});
   ctx.fillText(db.getById(id).name,10+i*195,28);labels.push({id,res,loaded:!!image||renderer.bulletAnims.has(res)});
  }
  await renderer.requestBulletAnim(76);
  const slashResults=[];
  for(const [team,col,t] of [['player',1,.20],['enemy',10,.20]]){
   renderer.drawImpactFx(ctx,{impactFx:[{kind:'white_slash',res:'76',team,lane:1,col,t,life:.65}]});
   slashResults.push(renderer._impactSafetyAudit?.[0]);
  }
  await unitAnimPlayer.preload(new Set(['75','76','88']));
  const states=[], modelRatios=[];
  for(const [id,x] of [[75,70],[76,320],[88,580]]){
   const u=new BattleUnit({card:db.getById(id),team:'player',lane:2,col:2});
   if(id!==88){
    const normal=renderer.computeUnitLayout(e,u).portraitW;
    u.isBoss=true;
    const boss=renderer.computeUnitLayout(e,u).portraitW;
    u.isBoss=false;modelRatios.push({id,ratio:normal/boss});
   }
   if(id===88){u.alive=false;unitAnimPlayer.markDeath(u,e);unitAnimPlayer.clocks.set(u.uid+':death',.6);}
   const pack=unitAnimPlayer.ready.get(String(id));
   const state=unitAnimPlayer.pickDrawState(pack,u,e).state;states.push({id,state});
   unitAnimPlayer.draw(ctx,u,e,x,310,160*(RES_DRAW_SCALE[id]||1),220*(RES_DRAW_SCALE[id]||1),{advanceClock:false,footY:580});
   ctx.fillText(db.getById(id).name+(id===88?'：死亡帧':'：体积 +22%'),x,620);
  }
  const a=new BattleUnit({card:db.getById(75),team:'player',lane:2,col:2});
  const v=new BattleUnit({card:db.getById(2),team:'enemy',lane:2,col:3});e.units=[a,v];
  const random=Math.random;Math.random=()=>0;try{e.applyCardHit(a,v,1);}finally{Math.random=random;}
  unitAnimPlayer.clocks.set(a.uid+':secondAttackStatus',.65);
  unitAnimPlayer.draw(ctx,a,e,860,310,190,268,{advanceClock:false,footY:580});
  ctx.fillText('剧毒巫师：特殊攻击',860,620);
  return{labels,sizes,slashResults,states,modelRatios,poisonState:a._forcedAnimState};
 });
 await page.screenshot({path:'scripts/output/card-visuals-20261026.png'});
 console.log(JSON.stringify(result,null,2));
 assert.ok(result.labels.every(x=>x.loaded));
 assert.ok(result.sizes.every(x=>x===44));assert.ok(result.sizes.length>=3);
 assert.ok(result.slashResults.every(x=>x?.usedSourceAnimation));
 assert.equal(result.states.find(x=>x.id===88).state,'death');
 assert.equal(result.poisonState,'secondAttackStatus');
 assert.ok(result.modelRatios.every(x=>Math.abs(x.ratio-1.22)<.001));
 console.log('PASS installed renderer: projectile sizes, original white slash, shield death, poison special');
} finally {await browser.close();await vite.close();}
