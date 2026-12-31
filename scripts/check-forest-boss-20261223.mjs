import assert from 'node:assert/strict';
import { CardDatabase } from '../src/core/CardDatabase.js';
import { CoopBossBattle } from '../server/battle/CoopBossBattle.js';
import { installBossSummonRules20260819 } from '../server/battle/BossSummonRules20260819.js';
import { installBossEncounterScriptsFinal, SCRIPTS, PHASE_SKILLS } from '../server/battle/BossEncounterScriptsFinal.js';
import { getSkillEffect } from '../src/core/SkillRegistry.js';

installBossSummonRules20260819();
installBossEncounterScriptsFinal();
const { BattleUnit } = await import('../src/battle/BattleUnit.js');
const db = new CardDatabase();
const make = (bossId, difficulty = '简单') => new CoopBossBattle({
  roomId: 1, members: [{ userId: 1, level: 50 }], db, bossId, difficulty, mode: 'boss',
});
function ally(battle, lane, col) {
  const unit = new BattleUnit({ card: db.getById(1), team: 'player', lane, col });
  unit.hp = unit.maxHp = 500;
  unit.uid = ++battle.uidSeq;
  battle.engine.units.push(unit);
  return unit;
}
for (const difficulty of ['简单', '普通', '困难']) {
  const battle = make('boss_ice', difficulty);
  const units = [[0,0],[3,4],[2,2],[4,6],[0,1]].map(([r,c]) => ally(battle,r,c));
  battle.castBossSpecial(530);
  assert.ok(units.every(u => u.hp === 500));
  units[4].col = 7;
  battle.engine.time += 3;
  battle.tickPendingBossSkills();
  assert.deepEqual(units.map(u => 500 - u.hp), [50, 50, 50, 0, 0]);
  console.log('PASS 安娜', difficulty, 500 - units[0].hp);
}
assert.equal(getSkillEffect(530).damage, 15);
assert.ok(SCRIPTS.boss_ice.steps.some(step => step.skills.includes(530)));
for (const group of Object.values(PHASE_SKILLS.boss_ice)) assert.ok(group.includes(530));
{
  const b = make('boss_gravo');
  const units = [ally(b,2,1), ally(b,2,6), ally(b,0,1)];
  b.castBossSpecial(533);
  b.engine.time += 3;
  b.tickPendingBossSkills();
  assert.ok(units[0].hp < 500 && units[0].hp === units[1].hp && units[2].hp === 500);
  console.log('PASS 沃里尔', units.map(u => u.hp));
}
for (const difficulty of ['简单','普通','困难']) {
  const b = make('boss_ice', difficulty);
  const state = b._bossEncounterState;
  assert.equal(state.timer, ({简单:1.5,普通:1.3,困难:1.1})[difficulty]);
  const wave = () => {
    state.timer = 0;
    state.pendingStepSkills.length = 0;
    const start = b.engine.units.length;
    b.tickBossMinions(0);
    return b.engine.units.slice(start);
  };
  const first = wave();
  assert.equal(first.length,5);
  assert.ok(first.every(u => u.cardId===21 && u.col===7));
  assert.ok(Math.abs(state.timer-({简单:12,普通:11,困难:9.5})[difficulty]) < .01);
  const back = wave();
  assert.equal(back.length,5);
  assert.ok(back.every(u => u.cardId===18 && u.col===11));
  wave();
  const spellEscort = wave();
  assert.equal(spellEscort.length,3);
  for (const unit of spellEscort) unit.alive=false;
  const melons = wave();
  assert.equal(melons.length,5);
  assert.ok(melons.every(u=>u.cardId===30));
  assert.equal(state.timer,({简单:12,普通:11,困难:9.5})[difficulty]);
  const firstGiants = wave();
  assert.equal(firstGiants.length,4);
  assert.ok(firstGiants.every(u=>u.cardId===35));
  assert.ok(melons.every(u=>u.alive));
  melons.find(u=>u.lane===2).alive=false;
  b.engine.time += 1;
  b.tickBossMinions(.1);
  const giants=b.activeBossMinions().filter(u=>u.cardId===35);
  assert.equal(giants.length,5);
  assert.equal(new Set(giants.map(u=>u.col)).size,2);
  assert.equal(new Set(giants.map(u=>u.lane)).size,5);
  console.log('PASS 安娜连续阵列',difficulty);
}
for (const [id, script] of Object.entries(SCRIPTS)) {
  const b = make(id);
  const state = b._bossEncounterState;
  let sawLast = false;
  for (let i = 0; i < script.steps.length * 2; i++) {
    state.timer = 0;
    state.pendingStepSkills.length = 0;
    b.tickBossMinions(0);
    const group = b.activeBossMinions();
    const cells = new Set(group.map(u => [u.lane, u.col].join(',')));
    assert.equal(cells.size, group.length, id + ' 重叠 ' + i);
    assert.ok(group.every(u => db.getById(u.cardId).viewType === 3 ? [7,8].includes(u.col) : [9,10,11].includes(u.col)));
    if (id === 'boss_ice' && (i === 5 || i === 16)) {
      assert.deepEqual(group.slice(0,5).map(u => u.cardId), [35,35,35,35,35]);
    }
    sawLast ||= group.some(u => u.col === 11);
    if (i >= script.steps.length) {
      if (id==='boss_dot' && script.steps[state.index-1]?.spawns[0]?.layout==='randomChoice') {
        assert.ok([4,8].includes(group.length));
        assert.ok([20,70].includes(group[0].cardId));
      } else {
        assert.equal(group.length, 5, id + ' 第二轮 ' + i);
        assert.equal(new Set(group.slice(0,5).map(u=>u.lane)).size,5);
        if (group.slice(0,5).every(u=>u.cardId===group[0].cardId))
          assert.equal(new Set(group.slice(0,5).map(u => u.col)).size, 1);
      }
      assert.ok(state.looping);
    }
    for (const u of group) u.alive = false;
  }
  assert.ok(sawLast);
  const blocks = [7,8,9,10,11].map(col => ally(b, 0, col));
  state.pendingStepSkills.length = 0;
  state.index = script.steps.findIndex(step => step.skills.length);
  state.timer = 0;
  b.tickBossMinions(0);
  assert.ok(state.pendingColumns.size && state.pendingStepSkills.length);
  assert.equal(b.activeBossMinions().length,4);
  assert.ok(b.activeBossMinions().every(u=>u.lane!==0));
  b.engine.time += 2;
  b.tickBossMinions(.1);
  assert.ok(b.visualEvents.some(e => e.kind === 'boss-skill'));
  for (const u of blocks) u.alive = false;
  state.pendingStepSkills.length = 0;
  b.engine.time += 2;
  b.tickBossMinions(.1);
  assert.equal(b.activeBossMinions().length,5);
  for (const u of b.activeBossMinions()) u.alive = false;
  b.tickBossMinions(.1);
  assert.equal(b.activeBossMinions().length,0, '波间不能补兵');
  assert.equal(state.pendingColumns.size,0);
  console.log('PASS 两轮出兵', id);
}
for (const [id, cardId] of [['boss_dot',36],['boss_ice',32]]) {
  for (const difficulty of ['简单','普通','困难']) {
    const b = make(id, difficulty);
    const state = b._bossEncounterState;
    state.index = SCRIPTS[id].steps.findIndex(s => s.spawns.length === 1 && s.spawns[0].id === cardId);
    state.timer = 0;
    b.tickBossMinions(0);
    const group = b.activeBossMinions().filter(u => u.cardId === cardId);
    assert.equal(group.length, difficulty === '困难' ? 3 : 1);
    assert.equal(new Set(group.map(u=>u.lane)).size,group.length);
  }
  console.log('PASS 困难单卡增至三只',cardId);
}
