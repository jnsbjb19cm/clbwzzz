/**
 * 2026-11-16 海底神殿 BOSS「成功抵御 13 波」回归。
 *
 * 覆盖：
 *  ① 5 只海底神殿 BOSS 都是 defenseWaves=13 的防御关；
 *  ② 波次调度：大波定时连续出怪、满场排队、第 13 波清完 = 胜利（12 波时还继续）；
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

const { installPvpGameplayFinal } = await import('../server/battle/PvpGameplayInstall.js');
const { installBossEncounterScriptsFinal } = await import('../server/battle/BossEncounterScriptsFinal.js');
installPvpGameplayFinal();
installBossEncounterScriptsFinal();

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

test('五个神殿关卡 × 三档难度：残敌跨波，末波出完且守住基地、清空全部敌军才判胜', () => {
  for (const boss of TEMPLE_BOSSES) for (const [difficulty, batches, wait] of [['简单',3,12],['普通',6,11],['困难',9,9.5]]) {
    const battle = makeBattle(boss.id, difficulty);
    const d = battle.defense;
    let survivor;
    for (let wave = 1; wave <= 13; wave++) {
      for (let batch = 1; batch <= batches; batch++) {
        const before = battle.bossMinionCount;
        battle.tickDefenseWaves(wait - 0.1);
        assert.equal(d.wave, batch === 1 ? wave - 1 : wave);
        assert.equal(battle.bossMinionCount, before);
        battle.tickDefenseWaves(.1);
        assert.equal(d.wave, wave);
        assert.equal(d.batch, batch);
        assert.equal(d.queue.length, 0);
        assert.equal(d.done, wave === 13 && batch === batches);
        const live = battle.engine.units.filter(u => u.alive && u.pvpBossMinion);
        const cells = live.map(u => [u.lane, u.col].join(':'));
        assert.equal(new Set(cells).size, cells.length);
        assert.ok(live.every(u => db.getById(u.cardId).viewType === 3 ? [7,8].includes(u.col) : [9,10,11].includes(u.col)));
        assert.equal(battle.bossMinionCount-before,battle.defenseBatchCards(wave,batch).length);
        if (batch >= 2) assert.ok(d.units.some(u => u.col === 11));
        assert.equal(battle.status,'playing');
        survivor ??= live[0];
        for (const unit of live) if (unit !== survivor) unit.alive = false;
        battle.tickDefenseWaves(0);
        assert.equal(battle.status,'playing');
      }
      const special = ({1:21,2:20,4:28,6:16,7:20,12:45})[wave];
      if (special) assert.ok(d.units.filter(u => u.cardId === special).length >= 5);
      let base = 0;
      for (let n=1; n<=batches; n++) base += battle.defenseBatchCards(wave,n).length;
      assert.equal(d.units.length, base);
    }
    const count = battle.bossMinionCount;
    battle.tickDefenseWaves(600);
    assert.equal(battle.bossMinionCount,count);
    assert.equal(battle.engine.spawnSummon(29,0,10,'enemy'),null);
    assert.equal(battle.status,'playing');
    survivor.alive = false;
    battle.tickDefenseWaves(0);
    assert.equal(battle.winner,'blue');
    assert.equal(d.cleared,13);
  }
});

test('满场仍推进 13 大波，只重试既定卡，待出队列清空前不能结算', () => {
  const battle = makeBattle('boss_shark', '困难');
  const d = battle.defense;
  const blockers = Array.from({length:25}, (_,i) => ({alive:true,team:'enemy',lane:i%5,col:7+Math.floor(i/5)}));
  battle.engine.units.push(...blockers);
  battle.tickDefenseWaves(1111.5);
  assert.equal(d.wave,13);
  assert.equal(d.batch,9);
  assert.ok(d.done);
  assert.equal(battle.bossMinionCount,0);
  const scheduled = d.queue.length;
  assert.ok(scheduled >= 117 * 2);
  blockers[20].alive = false;
  battle.tickDefenseWaves(.5);
  assert.equal(battle.bossMinionCount,1);
  for (let i=0; i<scheduled && d.queue.length; i++) {
    for (const u of battle.engine.units) if (u !== battle.bossUnit) u.alive=false;
    battle.tickDefenseWaves(.5);
    assert.equal(battle.status,'playing');
    const live = battle.engine.units.filter(u => u.alive && u.pvpBossMinion);
    assert.equal(new Set(live.map(u => u.lane + ':' + u.col)).size,live.length);
  }
  assert.equal(d.queue.length,0);
  assert.equal(battle.bossMinionCount,scheduled);
  for (const u of battle.engine.units) if (u !== battle.bossUnit) u.alive = false;
  battle.engine.heroHp = 0;
  battle.tick(.1);
  assert.equal(battle.winner,'red');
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
  battle.tickDefenseWaves(12.01);
  const defense = battle.snapshot().defense;
  assert.equal(defense.mode, 'waves');
  assert.equal(defense.total, 13);
  assert.equal(defense.wave, 1);
  assert.equal(defense.cleared, 0);
  assert.equal(defense.active, true);
  assert.equal(defense.remaining, 5);
  assert.equal(defense.pending, 0);
  assert.equal(defense.batch, 1);
  assert.equal(defense.batches, 3);
  assert.equal(defense.waveTotal, 5);
  assert.equal(defense.shielded, true);
  assert.ok(String(battle.snapshot().title).includes('抵御13波'));
});

test('真实 tick 集成：tick 会自动生成波次并推进；基地归零判负', () => {
  const battle = makeBattle('boss_shark');
  for (let index = 0; index < 60; index += 1) battle.tick(0.2); // 约 12 秒
  assert.equal(battle.defense.wave, 1, 'tick 到首波延迟后应自动生成第 1 波');
  assert.equal(battle.defense.active, true);
  assert.ok(battle.engine.units.some((unit) => unit.pvpBossMinion && unit.alive), '引擎里应有本波小怪');
  killActiveWave(battle);
  battle.tick(0.2);
  assert.equal(battle.defense.cleared, 0, '还有两批未出场');
  assert.equal(battle.status, 'playing');

  // 基地归零：防御关判负（不是靠 BOSS 死）
  battle.engine.heroHp = 0;
  battle.tick(0.2);
  assert.equal(battle.status, 'finished');
  assert.equal(battle.winner, 'red');
  assert.equal(battle.engine.status, 'lose');
});

test('三人联机实战计时：困难琴音 117 小波，第 1111.5 秒进入最后清场', () => {
  const battle = new CoopBossBattle({
    roomId: 2, members: [1,2,3].map(userId => ({ userId, nickname: '测试'+userId, level: 50 })),
    db, bossId: 'boss_princess', difficulty: '困难', mode: 'boss',
  });
  const d = battle.defense;
  let batches = 0;
  for (let t = 1; t <= 11115; t++) {
    const oldBatch = d.batch;
    battle.tick(.1);
    assert.equal(battle.status,'playing');
    if (d.batch !== oldBatch) batches++;
    assert.equal(d.done, t === 11115);
    if (!d.done) {
      // 模拟玩家在下一小波前击杀小怪，保留实际联机计时、施法、判定流程。
      for (const u of battle.engine.units) if (u.team === 'enemy' && u !== battle.bossUnit) u.alive=false;
    }
  }
  assert.equal(batches,117);
  assert.equal(battle.snapshot().defense.done,true);
  assert.ok(battle.defenseRemainingEnemies());
  for (const u of battle.engine.units) if (u.team === 'enemy' && u !== battle.bossUnit) u.alive=false;
  battle.tick(.1);
  assert.equal(battle.winner,'blue');
});

console.log(JSON.stringify({ passed }));
