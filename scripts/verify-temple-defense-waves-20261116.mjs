/**
 * 2026-11-16 海底神殿 BOSS「成功抵御 13 波」回归。
 *
 * 覆盖：
 *  ① 5 只海底神殿 BOSS 都是 defenseWaves=13 的防御关；
 *  ② 波次调度：按时逐列出怪、前后波可以重叠、第 13 波清完 = 胜利（12 波时还继续）；
 *  ③ BOSS 受神殿结界保护：打不死，防止跳过 13 波；
 *  ④ 森林 BOSS（非防御关）行为不变：BOSS 被打死即胜利，snapshot 没有 defense；
 *  ⑤ snapshot 暴露 defense 进度供客户端 HUD 使用。
 *
 * 用法： node --experimental-loader ./scripts/verify-node-json-loader-20261007.mjs scripts/verify-temple-defense-waves-20261116.mjs
 */
import assert from 'node:assert/strict';
import { CardDatabase } from '../src/core/CardDatabase.js';
import { CoopBossBattle } from '../server/battle/CoopBossBattle.js';
import { TEMPLE_BOSSES } from '../src/data/TempleBosses.js';

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log('PASS', name);
}

const db = new CardDatabase();
const members = [{ userId: 1, nickname: '测试', level: 50 }];
function makeBattle(bossId, difficulty = '简单') {
  return new CoopBossBattle({ roomId: 1, members, db, bossId, difficulty, mode: 'boss' });
}
function killActiveWave(battle) {
  for (const unit of battle.defense?.units ?? []) unit.alive = false;
}

test('5 只海底神殿 BOSS 都是抵御 13 波的防御关', () => {
  assert.equal(TEMPLE_BOSSES.length, 5);
  for (const boss of TEMPLE_BOSSES) {
    assert.equal(boss.region, 'temple', `${boss.id} region`);
    assert.equal(boss.winMode, 'defense', `${boss.id} winMode`);
    assert.equal(boss.defenseWaves, 13, `${boss.id} 波数`);
    const battle = makeBattle(boss.id);
    assert.equal(battle.defenseMode, true, `${boss.id} defenseMode`);
    assert.equal(battle.defense.total, 13);
  }
});

test('波次从第 1 波开始，逐波推进，第 13 波清完才胜利', () => {
  const battle = makeBattle('boss_shark');
  assert.equal(battle.defense.cleared, 0);
  // 第一波：首波延迟 10 秒后出现，简单难度 6 只小怪（波间 6 秒）。
  battle.tickDefenseWaves(10.01);
  assert.equal(battle.defense.wave, 1, '应生成第 1 波');
  assert.equal(battle.defense.active, true);
  assert.equal(battle.defense.units.length, 6, '第 1 波应为 6 只');
  assert.ok(battle.defense.units.every((unit) => unit.pvpBossMinion && unit.__defenseWave === 1));
  killActiveWave(battle);
  battle.tickDefenseWaves(0);
  assert.equal(battle.defense.cleared, 1, '清完第 1 波后应 +1');

  for (let wave = 2; wave <= 13; wave += 1) {
    battle.tickDefenseWaves(battle.defense.nextGap + 0.05);
    assert.equal(battle.defense.wave, wave, `应生成第 ${wave} 波`);
    assert.equal(battle.defense.active, true, `第 ${wave} 波应处于战斗状态`);
    assert.ok(battle.defense.units.length >= battle.defenseWaveSize(wave), `第 ${wave} 波数量不足`);
    killActiveWave(battle);
    battle.tickDefenseWaves(0);
    assert.equal(battle.defense.cleared, wave, `第 ${wave} 波清完后 cleared=${wave}`);
    if (wave < 13) {
      assert.equal(battle.status, 'playing', `第 ${wave} 波后不应提前胜利`);
    }
  }
  assert.equal(battle.status, 'finished', '13 波后应结算');
  assert.equal(battle.winner, 'blue', '抵御 13 波应判玩家胜利');
  assert.equal(battle.engine.status, 'win');
});

test('BOSS 受神殿结界保护：一直打不死（不能跳过 13 波）', () => {
  const battle = makeBattle('boss_turtle', '困难');
  const hpBefore = battle.bossUnit.hp;
  const dealt = battle.engine.damageBase('enemy', 999999);
  assert.equal(dealt, 0, '防御关里 BOSS 不应掉血');
  assert.equal(battle.bossUnit.hp, hpBefore, 'BOSS 血量应保持不变');
  assert.equal(battle.bossUnit.alive, true);
  assert.equal(battle.status, 'playing');
});

test('BOSS 受神殿结界保护：技能伤害（517 陨石雨）也不能打死/扣血', () => {
  const battle = makeBattle('boss_shark');
  const hpBefore = battle.bossUnit.hp;
  battle.setSkillLoadout(1, [517, null, null, null, null, null], 100);
  const cast = battle.castSkill(1, { skillId: 517 });
  assert.equal(cast.skillId, 517);
  for (let index = 0; index < 80; index += 1) battle.tick(0.05);
  assert.equal(battle.bossUnit.hp, hpBefore, '技能不能扣防御关 BOSS 的血');
  assert.equal(battle.bossUnit.alive, true);
  assert.equal(battle.status, 'playing', '技能击杀 BOSS 不能提前结算');
  // 直接调用 takeDamage 也被结界拦截（技能链路兜底）。
  assert.equal(battle.bossUnit.takeDamage(999999, battle.engine.time), 0);
  assert.equal(battle.bossUnit.hp, hpBefore);
});

test('森林 BOSS 行为不变：打死 BOSS 即胜利，snapshot 没有 defense', () => {
  const battle = makeBattle('boss_dot');
  assert.equal(battle.defenseMode, false);
  assert.equal(battle.snapshot().defense, null);
  const dealt = battle.engine.damageBase('enemy', 999999);
  assert.ok(dealt > 0, '非防御关 BOSS 应正常掉血');
  battle.tick(0.2);
  assert.equal(battle.status, 'finished');
  assert.equal(battle.winner, 'blue');
});

test('snapshot 暴露 defense 进度（客户端 HUD 用）', () => {
  const battle = makeBattle('boss_princess');
  battle.tickDefenseWaves(10.01);
  const defense = battle.snapshot().defense;
  assert.equal(defense.mode, 'waves');
  assert.equal(defense.total, 13);
  assert.equal(defense.wave, 1);
  assert.equal(defense.cleared, 0);
  assert.equal(defense.active, true);
  assert.equal(defense.remaining, 6);
  assert.equal(defense.waveTotal, 6);
  assert.equal(defense.shielded, true);
  assert.ok(String(battle.snapshot().title).includes('抵御13波'));
});

test('神殿每波按四列布阵，前波存活仍出下一波，最后清场才结算', () => {
  for (const boss of TEMPLE_BOSSES) {
    for (const difficulty of ['简单','普通','困难']) {
      const battle = makeBattle(boss.id, difficulty);
      battle.tickDefenseWaves(10.01);
      for (let wave = 1; wave <= 13; wave++) {
        if (wave > 1) battle.tickDefenseWaves(battle.defense.nextGap);
        const batch = battle.defense.units;
        assert.equal(battle.defense.wave, wave);
        assert.ok(batch.length >= battle.defenseWaveSize(wave), '波次数量不足');
        assert.ok(batch.every(u => [8,9,10,11].includes(Math.round(u.col))), '小怪必须落在四列布阵中');
        if (wave === 2 || wave === 7) assert.ok(batch.filter(u => u.cardId === 20).length >= 5, '面包机应至少 5 只');
        if (wave === 4) assert.ok(batch.filter(u => u.cardId === 28).length >= 5, '软泥忍者应至少 5 只');
        if (wave === 6) assert.ok(batch.filter(u => u.cardId === 16).length >= 5, '菠萝勇士应至少 5 只');
        if (wave === 12) assert.ok(batch.filter(u => u.cardId === 45).length >= 5, '幻飞行忍者应至少 5 只');
        assert.equal(battle.status, 'playing');
      }
      for (const unit of battle.engine.units) if (unit.__defenseWave) unit.alive = false;
      const extra = battle.spawnBossMinion();
      assert.ok(extra);
      battle.tickDefenseWaves(0);
      assert.equal(battle.status, 'playing');
      extra.alive = false;
      battle.tickDefenseWaves(0);
      assert.equal(battle.winner, 'blue');
    }
  }
});

test('难度影响波间隔：困难 4 秒 < 简单 6 秒', () => {
  const easy = makeBattle('boss_bluebaby', '简单');
  const hard = makeBattle('boss_bluebaby', '困难');
  assert.equal(easy.defense.nextGap, 6);
  assert.equal(hard.defense.nextGap, 4);
});

test('真实 tick 集成：tick 会自动生成波次并推进；基地归零判负', () => {
  const battle = makeBattle('boss_shark');
  for (let index = 0; index < 65; index += 1) battle.tick(0.2); // 约 13 秒
  assert.equal(battle.defense.wave, 1, 'tick 到首波延迟后应自动生成第 1 波');
  assert.equal(battle.defense.active, true);
  assert.ok(battle.engine.units.some((unit) => unit.pvpBossMinion && unit.alive), '引擎里应有本波小怪');
  killActiveWave(battle);
  battle.tick(0.2);
  assert.equal(battle.defense.cleared, 1, '清完波次后 tick 应推进进度');
  assert.equal(battle.status, 'playing');

  // 基地归零：防御关判负（不是靠 BOSS 死）
  battle.engine.heroHp = 0;
  battle.tick(0.2);
  assert.equal(battle.status, 'finished');
  assert.equal(battle.winner, 'red');
  assert.equal(battle.engine.status, 'lose');
});

console.log(JSON.stringify({ passed }));
