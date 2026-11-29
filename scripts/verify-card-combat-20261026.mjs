import assert from 'node:assert/strict';
import {getPvpCardDb} from '../server/battle/PvpCardDb.js';
import {PvpBattle} from '../server/battle/PvpBattle.js';
import {BattleUnit} from '../src/battle/BattleUnit.js';
import {CoopBossBattle} from '../server/battle/CoopBossBattle.js';
import {readFileSync} from 'node:fs';
import {installPvpGameplayFinal} from '../server/battle/PvpGameplayInstall.js';
import {installPvpNeutralDamageOwnership20260903} from '../server/battle/PvpNeutralDamageOwnership20260903.js';
installPvpGameplayFinal(); installPvpNeutralDamageOwnership20260903();
const db=getPvpCardDb(); let failed=0;
function check(name,fn){try{fn(); console.log('PASS',name);}catch(e){failed++; console.error('FAIL',name,e.message);}}
function setup(){const b=new PvpBattle({roomId:9906,mapId:'2',db,teamBlue:[{userId:1}],teamRed:[{userId:2}]}); b.engine.units=[];b.engine.time=10;return b;}
function unit(e,id,team,lane,col){const u=new BattleUnit({card:db.getById(id),team,lane,col});u.hp=u.maxHp=1000;e.units.push(u);return u;}
check('61 only targets its own grid cell',()=>{const e=setup().engine,m=unit(e,61,'player',2,4),v=unit(e,2,'enemy',2,4.55);assert.equal(e.findSuicideVictims(m).length,0);v.col=4.45;assert.deepEqual(e.findSuicideVictims(m),[v]);});
check('88 freezes each target once, new targets remain eligible',()=>{const e=setup().engine,s=unit(e,88,'player',2,4),v=unit(e,2,'enemy',2,4.2);e.tryIceShield(s);const frozen=v.frozenUntil;assert.ok(frozen>10);e.time=13;e.tryIceShield(s);assert.equal(v.frozenUntil,frozen);const next=unit(e,2,'enemy',2,4.1);e.tryIceShield(s);assert.ok(next.frozenUntil>13);});
check('75 poison covers forward 3x3',()=>{const e=setup().engine,a=unit(e,75,'player',2,2),v=unit(e,2,'enemy',2,3),edge=unit(e,2,'enemy',3,5),outside=unit(e,2,'enemy',4,5);const random=Math.random;Math.random=()=>0;try{e.applyCardHit(a,v,1);}finally{Math.random=random;}assert.ok(v.dots?.some(d=>d.kind==='poison'));assert.ok(edge.dots?.some(d=>d.kind==='poison'));assert.ok(!outside.dots?.some(d=>d.kind==='poison'));});
check('76 white slash emits original visual',()=>{const e=setup().engine,a=unit(e,76,'player',2,2);unit(e,2,'enemy',2,4);e.whiteSlashStrike(a,5);assert.ok(e.impactFx.some(f=>Number(f.res)===76));});
for(const fps of [30,60,120]) check('PVP fire wall is discrete seconds at '+fps+'Hz',()=>{const b=setup(),e=b.engine,v=unit(e,2,'enemy',2,4),hits=[];b.applySkillCast({skillId:507,userId:1,team:'blue',target:{lane:2,col:4},effect:{kind:'fire_wall',dps:10,duration:3}});e.skills.applyContinuousDamage=(u,n)=>{if(u===v)hits.push(n);};for(let frame=1;frame<=fps*3+1;frame++){e.time=10+frame/fps;b.tickSkillFields(1/fps);if(frame<fps)assert.equal(hits.length,0);}assert.deepEqual(hits,[10,10,10]);});
assert.equal(globalThis.__testDatabaseCalls??0,0);
for (const mode of ['local','pve','red']) check(mode+' fire wall full lifetime and catch-up',()=>{
 const b=mode==='pve'?new CoopBossBattle({roomId:9906,db,members:[{userId:1}],mode:'pve',stageId:10001}):setup();
 const e=b.engine;e.units=[];e.time=10;const v=unit(e,2,mode==='red'?'player':'enemy',2,4),hits=[];
 const effect={kind:'fire_wall',dps:10,duration:3};
 if(mode==='red')b.applySkillCast({skillId:507,userId:2,team:'red',target:{lane:2,col:4},effect});
 else e.skills.applyEffect(507,effect,{lane:2,col:4});
 e.skills.applyContinuousDamage=(u,n)=>{if(u===v)hits.push(n);};
 for(const t of [10.5,11,11.2,13.1]){e.time=t;if(mode==='red')b.tickSkillFields(.1);else e.skills.tickFields(.1);}
 assert.deepEqual(hits,[10,10,10]);
});
check('red poison mirrors 3x3, excludes allies and commander, rolls once per swing',()=>{
 const e=setup().engine,a=unit(e,75,'enemy',2,6),v=unit(e,2,'player',2,5),edge=unit(e,2,'player',1,3),ally=unit(e,2,'enemy',2,5),boss=unit(e,2,'player',1,4);boss.bossCommanderOnly=true;
 const random=Math.random;Math.random=()=>0;try{e.applyCardHit(a,v,1);e.applyCardHit(a,edge,1);}finally{Math.random=random;}
 assert.equal(edge.dots.filter(d=>d.kind==='poison').length,1);assert.equal(ally.dots.length,0);assert.equal(boss.dots.length,0);
 assert.equal(a._forcedAnimState,'secondAttackStatus');
});
check('ice shield source animation is death, not attack',()=>{
 const a=JSON.parse(readFileSync('assets/sprites/unit_anim/88.json')).animations;
 assert.equal(a.death.frames.length,17);assert.equal(a.attacking,undefined);
});
if(failed)process.exitCode=1;
