import { CardDatabase } from '../src/core/CardDatabase.js';
import { CoopBossBattle } from '../server/battle/CoopBossBattle.js';
import { installPvpGameplayFinal } from '../server/battle/PvpGameplayInstall.js';
import { installBossEncounterScriptsFinal } from '../server/battle/BossEncounterScriptsFinal.js';
installPvpGameplayFinal();installBossEncounterScriptsFinal();
const db=new CardDatabase();
import assert from 'node:assert/strict';
const make = () => new CoopBossBattle({roomId:1,members:[{userId:1,level:50}],db,bossId:'boss_ice',difficulty:'简单',mode:'boss'});
const b=make();
const s=b._bossEncounterState;
function step(index) {
  const before=b.bossMinionCount;
  s.index=index;
  s.timer=0;
  b.tickBossMinions(0);
  return b.bossMinionCount-before;
}
// 三个仍存活的远程单位分别占一列，后排还有十二个空格。
for (let lane=0;lane<3;lane++) b.spawnDefenseMinion(1, db.getById(18), {lane,col:9+lane});
assert.equal(step(4),5,'三个残敌不应挡住真·西瓜大郎整波');
assert.equal(step(5),5,'残敌和西瓜都未死，石巨人仍应增援');
assert.equal(new Set(b.activeBossMinions().map(u=>u.lane+':'+u.col)).size,13);
console.log('PASS 安娜有残敌时继续增援');
{
  const battle = make();
  for (let i=0; i<28; i++) battle.spawnDefenseMinion(1,db.getById(16),{lane:i%5,col:Math.floor(i/5)});
  const state = battle._bossEncounterState;
  state.index=4;
  state.timer=0;
  battle.tickBossMinions(0);
  assert.equal(battle.activeBossMinions().length,33,'已经推进到前场的敌军不应让后方停兵');
  battle.engine.time+=11.9;
  battle.tickBossMinions(11.9);
  assert.equal(battle.activeBossMinions().length,33);
  battle.engine.time+=.1;
  battle.tickBossMinions(.1);
  assert.equal(battle.activeBossMinions().length,38);
  console.log('PASS 大量存活敌军不阻塞出兵');
}
{
  const battle = make();
  const blockers = Array.from({length:15}, (_,i) => battle.spawnDefenseMinion(1,db.getById(18),{lane:i%5,col:9+Math.floor(i/5)}));
  const state = battle._bossEncounterState;
  state.index=4;
  state.timer=0;
  battle.tickBossMinions(0);
  battle.engine.time+=12;
  battle.tickBossMinions(12);
  assert.equal(state.index,6,'没有空位也必须继续下一波');
  blockers[0].alive=false;
  battle.engine.time+=.6;
  battle.tickBossMinions(.6);
  assert.equal(battle.activeBossMinions().filter(u=>u.cardId===30).length,1);
  blockers[5].alive=false;
  battle.engine.time+=.6;
  battle.tickBossMinions(.6);
  assert.equal(battle.activeBossMinions().filter(u=>u.cardId===35).length,1);
  assert.ok(Math.abs(state.timer-10.8)<1e-6,'重试不能重置出兵时钟');
  console.log('PASS 满场不暂停，逐格解堵按顺序补位');
}
