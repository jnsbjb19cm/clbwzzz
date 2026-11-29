import {createServer} from 'vite';
import {chromium} from '@playwright/test';
import fs from 'node:fs';
const server=await createServer({server:{host:'127.0.0.1',port:5197,strictPort:true,open:false,hmr:false}});
await server.listen();let browser;
try{
 browser=await chromium.launch({channel:'msedge',headless:true});
 const page=await browser.newPage({viewport:{width:1440,height:900}});
 await page.route('**/api/**',r=>r.fulfill({status:401,contentType:'application/json',body:'{}'}));
 await page.goto('http://127.0.0.1:5197/',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>globalThis.__clbwzAppInstance?.db,null,{timeout:120000});
 await page.evaluate(()=>{const app=globalThis.__clbwzAppInstance;app.root.replaceChildren(app.renderShell());app.navigate('battle',{training:true,trainingFreeRes:true,trainingMap:'ice'});});
 await page.waitForFunction(()=>globalThis.__clbwzAppInstance?.views?.battle?.engine&&document.querySelector('#battle-canvas'),null,{timeout:120000});
 const results=await page.evaluate(async()=>{
  const app=globalThis.__clbwzAppInstance,view=app.views.battle;
  const {unitAnimPlayer:p}=await import('/src/battle/UnitAnimPlayer.js');
  const {BattleUnit}=await import('/src/battle/BattleUnit.js');
  const ids=[2,7,12,17,19,30,32,45,58,70,75,76];
  await p.preload(new Set(ids.map(id=>String(app.db.getById(id).res))));
  const canvas=document.createElement('canvas');canvas.width=2000;canvas.height=1600;const ctx=canvas.getContext('2d');
  // Exclude the ground shadow: its opaque ellipse is not a sprite foot.
  ctx.fill=()=>{};
  const renderer=Object.assign(Object.create(Object.getPrototypeOf(view.renderer)),view.renderer,{ctx});
  const results=[];
  for(const id of ids){
   const u=new BattleUnit({card:app.db.getById(id),team:'player',lane:2,col:3});u._spawnFadeDur=0;
   if(id===12||id===45)u._aerialLanded=true;
   const e=Object.assign(Object.create(view.engine),{units:[u],time:10});
   const pack=p.ready.get(String(u.res)),state=p.pickDrawState(pack,u,e).state;
   p.resolveFrameSource(pack,state,0,u.res);
   await Promise.all(Object.values(pack.compactStatePromises??{}));
   const layout=renderer.computeUnitLayout(e,u);if(!layout)throw Error('No layout '+id);
   ctx.clearRect(0,0,2000,1600);ctx.save();ctx.translate(800-layout.cx,800-layout.footY);
   renderer.drawUnitSprite(ctx,e,u,layout,{advanceClock:false});ctx.restore();
   const image=ctx.getImageData(0,0,2000,1600).data;let bottom=-1,left=2000,right=0;
   for(let y=0;y<1600;y++)for(let x=0;x<2000;x++)if(image[(y*2000+x)*4+3]>100){bottom=y;left=Math.min(left,x);right=Math.max(right,x);}
   results.push({id,name:u.name,res:u.res,gap:800-bottom,centerOffset:(left+right)/2-800,footY:layout.footY,cx:layout.cx,drawFoot:p.ready.get(String(u.res))?.meta.drawFootY,portraitH:layout.portraitH});
  }
  const pillars=[...document.querySelectorAll('.pvp-authority-column,.battle-viewport-column')].map(el=>{const c=getComputedStyle(el),r=el.getBoundingClientRect();return {class:el.className,width:r.width,height:r.height,x:r.x,y:r.y,image:c.backgroundImage,size:c.backgroundSize,position:c.backgroundPosition};});
  const {skillAnimPlayer}=await import('/src/battle/SkillAnimPlayer.js');
  const originalDraw=skillAnimPlayer.draw, skills=[];
  skillAnimPlayer.draw=(ctx,id,x,y)=>{skills.push({id,x,y});return true;};
  try{renderer.drawSkillFx(ctx,{time:10,skillFx:[{skillId:500,targetCol:3.25,targetLane:2,t:.3,duration:2}]});}
  finally{skillAnimPlayer.draw=originalDraw;}
  const shots=[];
  for(const team of ['player','enemy']){
   const u=new BattleUnit({card:app.db.getById(70),team,lane:2,col:3});
   const layout=renderer.computeUnitLayout(view.engine,u),scale=renderer.unitVisualScale(u,layout);
   renderer._lastProjectileAuditAt=-Infinity;
   renderer.drawProjectiles(ctx,{units:[u],projectiles:[{id:team,launched:true,sourceUid:u.uid,sourceRes:70,owner:team,trajectory:'parabola',lane:2,startCol:3,hitCol:8,hitLane:2,x:3,y:2,progress:0}]});
   shots.push({...renderer._runtimeStabilityProjectileAudit[0],expectedX:layout.cx+(team==='enemy'?-1:1)*layout.portraitW*.02*scale.x,expectedY:layout.footY+(layout.portraitY+layout.portraitH*.10-layout.footY)*scale.y});
  }
  const cornPack=p.ready.get('70');let cornFrames=0;
  for(const [state,anim] of Object.entries(cornPack.meta.animations))for(let i=0;i<anim.frames.length;i++){
   const u=new BattleUnit({card:app.db.getById(70),team:'player',lane:2,col:3});u._spawnFadeDur=0;u._cornOpeningShotPending=false;
   if(state==='attacking')u._attackAnimUntil=20;
   p.clocks.set(u.uid+':'+state,i/anim.frameRate);
   if(!p.draw(ctx,u,{time:10},100,100,160,200,{footY:300,advanceClock:false}))throw Error('Missing corn frame '+state+' '+i);
   cornFrames++;
  }
  view.engine.units=[12,70,17,75,76].map((id,i)=>{const u=new BattleUnit({card:app.db.getById(id),team:'player',lane:2,col:2+i*2});u._spawnFadeDur=0;u._aerialLanded=true;u.craftQuality=5;return u;});
  view.renderer.draw(view.engine);
  return {units:results,pillars,skills,shots,cornFrames,expectedSkillX:renderer.battleGridX(3.25)};
 });
 fs.mkdirSync('output/battle-anchors-20261116',{recursive:true});
 fs.writeFileSync('output/battle-anchors-20261116/probe.json',JSON.stringify(results,null,2));
 console.log(JSON.stringify(results,null,2));
 await page.screenshot({path:'output/battle-anchors-20261116/battle-after.png'});
 results.pvpPillars=[];
 for(const viewport of [{width:1440,height:900},{width:1920,height:1080}]){
  await page.setViewportSize(viewport);
  const columns=await page.evaluate(()=>{
   const view=globalThis.__clbwzAppInstance.views.battle;
   view.pvp={mode:'pvp',mapId:4,mapScene:'ice',team:'blue'};
   document.body.classList.add('pvp-battle-active');
   document.querySelectorAll('[data-battle-viewport-portal]').forEach(el=>el.remove());
   const wrap=view.viewRoot.querySelector('.battle-game-wrap');
   for(const side of ['left','right'])if(!wrap.querySelector('.pvp-authority-column.'+side)){
    const el=document.createElement('div');el.className='pvp-authority-column '+side;wrap.append(el);
   }
   view.fitBattleScale(view.viewRoot);
   return [...wrap.querySelectorAll('.pvp-authority-column')].map(el=>{const r=el.getBoundingClientRect(),s=getComputedStyle(el);return {side:el.classList.contains('right')?'right':'left',width:r.width,height:r.height,x:r.x,y:r.y,image:s.backgroundImage};});
  });
  results.pvpPillars.push({viewport,columns});
 }
 fs.writeFileSync('output/battle-anchors-20261116/probe.json',JSON.stringify(results,null,2));
 if(results.units.some(u=>u.gap>8||u.gap < -8))throw Error('FAIL ground sprite feet differ from pedestal anchor by more than 8 pixels');
 if(Math.abs(results.skills[0].x-results.expectedSkillX)>.01)throw Error('FAIL fractional skill target snapped to adjacent cell');
 if(results.shots.some(s=>Math.abs(s.drawX-s.expectedX)>.01||Math.abs(s.drawY-s.expectedY)>.01))throw Error('FAIL projectile muzzle ignores unit visual transform');
 for(const p of results.pillars){const nativeWidth=p.image.includes('rightice')?564:766;if(!p.image.includes('ice-column')||Math.abs(p.width/p.height-nativeWidth/1536)>.001)throw Error('FAIL ice pillar aspect ratio');}
 for(const sample of results.pvpPillars)for(const p of sample.columns){if(Math.abs(p.width/p.height-(p.side==='right'?564:766)/1536)>.001)throw Error('FAIL room ice pillar aspect ratio');}
 if(results.cornFrames!==204)throw Error('FAIL corn animation frame count');
 console.log('PASS ground feet, landed ninjas, fractional skill target, mirrored corn muzzle and ice pillar ratios');
}finally{await browser?.close();await server.close();}
