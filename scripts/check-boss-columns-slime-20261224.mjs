import { CardDatabase } from '../src/core/CardDatabase.js';
import { CoopBossBattle } from '../server/battle/CoopBossBattle.js';
import { installPvpGameplayFinal } from '../server/battle/PvpGameplayInstall.js';
import { installBossEncounterScriptsFinal } from '../server/battle/BossEncounterScriptsFinal.js';
installPvpGameplayFinal();installBossEncounterScriptsFinal();
const db=new CardDatabase();
import { BattleUnit } from '../src/battle/BattleUnit.js';import { installAuthorityRuleConvergence20260830 } from '../server/battle/AuthorityRuleConvergence20260830.js';installAuthorityRuleConvergence20260830();
const make=(bossId='boss_dot',difficulty='简单',size=1)=>new CoopBossBattle({roomId:1,members:Array.from({length:size},(_,i)=>({userId:i+1,level:30})),db,bossId,difficulty,mode:'boss'});
import assert from 'node:assert/strict';
import test from 'node:test';
import { SCRIPTS } from '../server/battle/BossEncounterScriptsFinal.js';
function fire(b,index){
  Object.assign(b._bossEncounterState,{index,timer:0});
  b.tickBossMinions(0);
}
test('首轮整列不因参战人数削减，五路分别落地',()=>{
  for (const id of Object.keys(SCRIPTS)) for (const [i,step] of SCRIPTS[id].steps.entries()) {
    const column=step.spawns.find(s=>s.layout==='column');
    if(!column || Array.isArray(column.id)) continue;
    for (const n of [1,2,3]) {
      const b=make(id,'普通',n);
      fire(b,i);
      const lanes=b.activeBossMinions().filter(u=>u.cardId===column.id).map(u=>u.lane);
      assert.deepEqual([...new Set(lanes)].sort(),[0,1,2,3,4],id+' '+column.id+' '+n+'人');
    }
  }
});
test('两路被占，下一列到达后仍按原顺序补齐，已出兵不重复',()=>{
  const b=make();
  const blocked=[0,1].flatMap(lane=>[9,10,11].map(col=>b.spawnDefenseMinion(1,db.getById(18),{lane,col})));
  fire(b,6);
  const count=id=>b.activeBossMinions().filter(u=>u.cardId===id).length;
  assert.equal(count(12),3);
  fire(b,7);
  for(const u of blocked) u.alive=false;
  for(let i=0;i<4;i++){b.engine.time+=.5;b.tickBossMinions(.5);}
  assert.equal(count(12),5);
  assert.equal(count(28),5);
  assert.equal(b._bossEncounterState.pendingColumns.size,0);
});
for (const state of ['减速','正常','冰冻','解冻后减速']) test(state+'时投射物击杀软泥忍者怪',()=>{
  for (const id of ['boss_dot','boss_ice','boss_shark']) for(const team of ['enemy','player']){
    const b=make(id), e=b.engine;
    e.time=2;
    const ninja=new BattleUnit({card:db.getById(28),lane:1,col:7,team});
    ninja.pvpBossMinion=team==='enemy';
    ninja.pvpOwnerUserId=team==='player'?1:null;
    const attacker=new BattleUnit({card:db.getById(18),lane:1,col:team==='enemy'?3:10,team:team==='enemy'?'player':'enemy'});
    e.units.push(ninja,attacker);
    if(state.includes('减速')) ninja.slowedUntil=20;
    if(state==='冰冻') ninja.frozenUntil=20;
    if(state==='解冻后减速') ninja.frozenUntil=1;
    const hp=b.bossUnit.hp;
    e.fireProjectile(attacker,ninja,5000,{targetUid:ninja.uid});
    for(let i=0;i<160&&ninja.alive;i++){e.time+=.05;e.updateProjectiles(.05);}
    assert.equal(ninja.alive,false);
    e.resolveSlimeNinjaSplits();
    const children=e.units.filter(u=>u.cardId===29&&u.alive);
    assert.equal(children.length,state==='冰冻'?0:2,id+' '+team);
    assert.ok(children.every(u=>u.team===team&&u.lane===1&&(team==='enemy'?u.pvpBossMinion:u.pvpOwnerUserId===1)));
    assert.ok(e.units.includes(b.bossUnit));
    assert.equal(b.bossUnit.hp,hp);
  }
});
