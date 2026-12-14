import assert from 'node:assert/strict';
import {getPvpCardDb} from '../server/battle/PvpCardDb.js';
import {PvpBattle} from '../server/battle/PvpBattle.js';
import {CoopBossBattle} from '../server/battle/CoopBossBattle.js';
import {BattleUnit} from '../src/battle/BattleUnit.js';
import {getSkillEffect} from '../src/core/SkillRegistry.js';
import {installPvpGameplayFinal} from '../server/battle/PvpGameplayInstall.js';
import {getElementArrowImpactTime,getSkillVisualDuration,getSkillAnimationDuration,getSkillResolutionDelay} from '../src/battle/SkillAnimationConfig.js';

installPvpGameplayFinal();
const db=getPvpCardDb();
for(const mode of ['blue','red','pve'])for(const skillId of [500,506,517,523,527,528,530,531,533,534,535,536,537,560]){
 const b=mode==='pve'?new CoopBossBattle({roomId:9901,db,members:[{userId:1}],mode:'pve',stageId:10001})
  :new PvpBattle({roomId:9901,mapId:'2',db,teamBlue:[{userId:1}],teamRed:[{userId:2}]});
 const user=mode==='red'?2:1;
 const state=b.skillStateOf(user);state.loadout=[skillId];state.mp=999;
 const enemy=new BattleUnit({card:db.getById(2),lane:2,col:6,team:mode==='red'?'player':'enemy'});
 enemy.maxHp=enemy.hp=10000;b.engine.units=[enemy];b.engine.time=10;
 const tick=dt=>mode==='pve'?b.tickPlayerStates(dt):b.tickPlayerSkills(dt);
 const result=b.castSkill(user,{skillId,target:{lane:2,col:6}});
 const hasGroundTrail = skillId === 535 || skillId === 537;
 const duration=getElementArrowImpactTime(skillId) ?? (hasGroundTrail?getSkillAnimationDuration(skillId):getSkillVisualDuration(skillId));
 const delay=getSkillResolutionDelay(skillId);
 assert.ok(delay>=duration,`${skillId} resolves before playback finishes`);
 b.engine.time=10+duration-.001;tick(0);
 assert.equal(enemy.hp,10000,`${mode}/${skillId} damaged before end`);
 b.engine.time=10+delay+.001;tick(0);const hp=enemy.hp;
 assert.ok(hp<10000,`${mode}/${skillId} did not resolve after playback`);
 tick(0);assert.equal(enemy.hp,hp,`${mode}/${skillId} resolved twice`);
 assert.equal(state.pending.length,0);
 assert.deepEqual(result.target,getSkillEffect(skillId).needsTarget?{lane:2,col:6}:null);
}
assert.equal(getSkillResolutionDelay(526),0);
for (const id of [527,528]) {
 assert.equal(getSkillResolutionDelay(id),getElementArrowImpactTime(id));
 assert.ok(getSkillVisualDuration(id)>getSkillResolutionDelay(id),'impact particles linger after the hit');
}
assert.equal(getSkillResolutionDelay(518),1);assert.equal(getSkillResolutionDelay(547),0);
for(const id of [48,92])for(const team of ['player','enemy']){
 const b=new PvpBattle({roomId:9902,mapId:'2',db,teamBlue:[{userId:1}],teamRed:[{userId:2}]});
 const e=b.engine,dir=team==='player'?1:-1,start=dir===1?1:10;
 const attacker=new BattleUnit({card:db.getById(id),team,lane:2,col:start});
 const targets=[1,3].map(offset=>new BattleUnit({card:db.getById(2),team:team==='player'?'enemy':'player',lane:2,col:start+dir*offset}));
 for(const t of targets)t.hp=t.maxHp=10000;e.units=[attacker,...targets];e.projectiles=[];
 e.fireProjectile(attacker,targets[0],10,{trajectory:'straight'});
 const p=e.projectiles[0];assert.ok(p?.pierce);assert.equal(p.targetUid,null);
 p.delay=0;p.launched=true;e.updateProjectiles(.2);
 assert.ok(targets.every(t=>t.hp===10000),'range wave must not damage on its first crossed target');
 e.updateProjectiles(3);assert.ok(targets.every(t=>t.hp<10000),'range wave resolves all victims at far end');
}
assert.equal(getSkillResolutionDelay(527),2);
assert.ok(getSkillResolutionDelay(535)<getSkillVisualDuration(535),'ice trail is not extra wind-up');
assert.equal(getSkillResolutionDelay(537),1.65/0.72,'firebird keeps its original hit time');
assert.ok(getSkillResolutionDelay(537)<getSkillVisualDuration(537),'firebird ground embers persist after impact');
assert.equal(globalThis.__testDatabaseCalls??0,0,'must not touch real account database');
console.log('PASS 42 non-instant authoritative casts: blue/red/PVE, no early damage or duplicate hit; instant, 2s and ice-trail exceptions');
console.log('PASS skunk 48/92 on both teams: penetrating wave resolves only at far end');
