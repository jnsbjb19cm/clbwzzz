import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {chromium} from 'playwright';
process.env.PW_TEST_SCREENSHOT_NO_FONTS_READY='1';
const server=await createServer({server:{open:false,host:'127.0.0.1',port:5241,hmr:false},logLevel:'error'});
await server.listen();
const b=await chromium.launch({channel:'msedge',headless:true});
try{
 const p=await b.newPage({viewport:{width:1280,height:772}});
 const errors=[];
 p.on('pageerror',e=>{errors.push(e.message);console.log(e.message)});
 await p.route('**/api/**',r=>r.fulfill({json:{}}));
 await p.goto(server.resolvedUrls.local[0],{waitUntil:'domcontentloaded'});
 await p.waitForFunction(()=>window.__clbwzAppInstance?.db,null,{timeout:50000});
 await p.waitForTimeout(500);

 for (const team of ['blue','red']) {
   if(team==='red'){await p.reload({waitUntil:'domcontentloaded'}); await p.waitForFunction(()=>window.__clbwzAppInstance?.db)}
   await p.evaluate(team=>window.__renderPvpWildernessBattleFixture({mapId:'7',team}),team);
   const result=await p.evaluate(async team=>{
     document.body.classList.add('battle-immersive','pvp-battle-active');
     window.__battleThrowRuntimeErrors=true;
     const v=window.__pvpFixtureBattle,s=window.__pvpFixtureSocket,e=v.engine,r=v.renderer;
     const {skillAnimPlayer}=await import('/src/battle/SkillAnimPlayer.js');
     await skillAnimPlayer.preload([507,506,523,530]);
     v.fitBattleScale(v.viewRoot);
     const target={lane:1,col:3}, now=20;
     const wall={id:801,skillId:507,team:'blue',kind:'skill',startedAt:now,duration:10.5,target};
     const events=[wall,...[506,523,530].map(id=>({...wall,id,skillId:id,duration:1.2}))];
     const send=async(t,events,col)=>{
       const snap=s.getSnapshot();
       const mover={...snap.units[0],uid:5000,cardId:1,team:'enemy',lane:1,col,neutral:false};
       s.deliverAuthorityEvent('pvp:authority:snapshot',{...snap,t,units:[mover],visualEvents:events});
       await Promise.resolve();
     };
     await send(now,[],3.18);
     for (const ev of events) s.deliverAuthorityEvent('pvp:authority:skill-cast',ev);
     await send(now+.25,events,3.42);
     await send(now+.35,events,3.7);
     e.updateFx(.35);
     r._summonVisuals=null;
     const order=[];
     for(const key of ['drawUnitSprite','drawUnitUi','drawSkillFx','drawFloats']){
       const prev=r[key];r[key]=function(...args){order.push(key);return prev.apply(this,args)};
     }
     r.draw(e);
     const first=r._runtimeCoordinateSkillAudit.map(f=>({...f})),g=r.battleVisualGrid;
     // Draw the same pile twice in reverse insertion order. Only its depth should matter.
     const pile=[{uid:11,lane:2,isMovable:()=>true},{uid:30,lane:2,isLowTarget:()=>true},
       {uid:12,lane:2},{uid:2,lane:1},{uid:10,lane:0,viewType:6,hp:100,maxHp:100}];
     const layers=[];
     const probe=Object.create(r);
     Object.assign(probe,{_unitDrawBatch:null,computeUnitLayout:()=>({}),drawUnitHalo(){},drawUnitUi(){},
       drawUnitSprite:(_ctx,_engine,u)=>layers.push(u.uid),drawProjectiles(){layers.push('projectile')}});
     for(const u of pile)u.alive=true;
     for(let i=0;i<2;i++)probe.drawUnits(r.ctx,{units:pile.reverse()});
     const second={...wall,id:802,target:{lane:2,col:8}};
     await send(now+9.92,[wall,second],4.3);
     e.updateFx(9.57);
     const flames=()=>e.skillFx.filter(f=>f.skillId===507);
     const frames=[];
     const draw=r.ctx.drawImage;
     r.ctx.drawImage=function(img,...args){if(img.width===376 && img.height===324)frames.push([args[0],args[1],this.globalAlpha]);return draw.call(this,img,...args)};
     r.drawSkillFx(r.ctx,e);
     const late=flames().map(f=>[f.col,f.lane,f.t,f.loop]);
     e.time=now+10.39;e.updateFx(.47);r.drawSkillFx(r.ctx,e);
     e.time=now+10.51;e.updateFx(.12);
     return {first,g,late,frames,order,layers,remaining:flames().length};
   },team);
   const {first,g,late,frames,order,layers,remaining}=result;
   console.log(team,'wall frames',frames.length,'expired',remaining,'order',Array.from(new Set(order)));
   const col=team==='red'?8:3;
   assert.deepEqual(first.filter(f=>f.skillId===507).map(f=>[f.targetLane,f.targetCol]),[0,1,2,3,4].map(n=>[n,col]));
   for(const f of first.filter(f=>[506,523,530].includes(f.skillId))) {
     assert.equal(f.targetLane,1);assert.equal(f.targetCol,col);
     if(f.skillId===506)assert.ok(Math.abs(f.drawX-(g.x0+g.stepX*col))<.001);
     if(f.skillId===523)assert.ok(Math.abs(f.drawY-(g.y0+g.stepY))<.001);
     if(f.skillId===530)assert.ok(Math.abs(f.drawY-(g.y0+g.stepY*1.5))<.001);
   }
   assert.equal(first.length,8);
   assert.ok(order.indexOf('drawUnitSprite')>=0&&order.indexOf('drawUnitUi')>order.indexOf('drawSkillFx'));
   const sequence=[2,30,12,11,'projectile',10];
   assert.deepEqual(layers,[...sequence,...sequence]);
   assert.equal(late.length,10);assert.ok(late.every(f=>f[3]&&Math.abs(f[2]-9.92)<.001));
   assert.equal(frames.length,20);assert.ok(frames.every(f=>f[2]>.99));assert.notDeepEqual(frames[0],frames.at(-1));
   assert.equal(remaining,0);
   console.log('PASS',team,'fixed cells, row, rectangle, layered UI, wall replay and expiry');
 }
 assert.deepEqual(errors,[]);
}finally{await b.close();await server.close()}

const {getPvpCardDb}=await import('../server/battle/PvpCardDb.js');
const {PvpBattle}=await import('../server/battle/PvpBattle.js');
const {installPvpGameplayFinal}=await import('../server/battle/PvpGameplayInstall.js');
const {installPvpNeutralDamageOwnership20260903}=await import('../server/battle/PvpNeutralDamageOwnership20260903.js');
const {installPvpCombatPolishFinal}=await import('../server/battle/PvpCombatPolishFinal.js');
installPvpGameplayFinal();installPvpNeutralDamageOwnership20260903();installPvpCombatPolishFinal();
const battle=new PvpBattle({roomId:9906,mapId:'2',db:getPvpCardDb(),teamBlue:[{userId:1}],teamRed:[{userId:2}]});
Object.assign(battle.skillStateOf(2),{loadout:[507],mp:500});
const cast=battle.castSkill(2,{skillId:507,target:{lane:1,col:3}});
battle.engine.time=cast.applyAt;
battle.tickPlayerSkills(.01);
assert.ok(Math.abs(battle.skillFields[0].until-cast.startedAt-cast.duration)<.02);
battle.engine.time=10.2;
assert.ok(cast.duration>10 && battle.snapshot().visualEvents.some(f=>f.id===cast.id));
console.log('PASS server snapshot lifetime includes ignition and damage');
