import assert from 'node:assert/strict';
import { getPvpCardDb } from '../server/battle/PvpCardDb.js';
import { PvpBattle } from '../server/battle/PvpBattle.js';
import { BattleUnit } from '../src/battle/BattleUnit.js';
import '../src/battle/BattleEngineBaseEdgeCompat.js';
import { installPvpGameplayFinal } from '../server/battle/PvpGameplayInstall.js';
import { installPvpCombatPolishFinal } from '../server/battle/PvpCombatPolishFinal.js';
import { installPvpRound2Gameplay } from '../server/battle/PvpRound2Gameplay.js';
import { installAuthorityRuleConvergence20260830 } from '../server/battle/AuthorityRuleConvergence20260830.js';
import { installPvpBotAi20260905 } from '../server/battle/PvpBotAi20260905.js';

installPvpGameplayFinal();
installPvpCombatPolishFinal();
installPvpRound2Gameplay();
installAuthorityRuleConvergence20260830();
installPvpBotAi20260905();

const db = getPvpCardDb();
const botId = -100001;
function advance(battle, seconds) {
  for (let i = 0; i < seconds * 20; i++) battle.tick(0.05);
}

function scenario(side, { roomId = 3, count = 1, level = 50, opening = false } = {}) {
  const bots = Array.from({ length: count }, (_, i) => ({
    userId: botId - i, botDifficulty: 'advanced', isBot: true, level,
  }));
  const players = bots.map((_, i) => ({ userId: i + 1, level }));
  const red = side === 'red';
  const battle = new PvpBattle({
    db, roomId, mapId: '2', teamBlue: red ? players : bots, teamRed: red ? bots : players,
  });
  const casts = [];
  const originalCast = battle.castSkill.bind(battle);
  battle.castSkill = (id, choice) => {
    const result = originalCast(id, choice);
    casts.push(result.skillId);
    return result;
  };
  if (!opening) {
    advance(battle, 27);
    assert.deepEqual(casts, [], '空场不放技能');
    // 保留正常开局产生的技能、法力、出牌记录，隔离接下来这一次局势判断。
    battle.engine.units = [];
    battle.engine.projectiles = [];
    for (const state of battle.__smartBotState.values()) {
      assert.ok(state.deployCount > 0);
      state.thinkAt = Infinity;
    }
    battle.__botTeamSkillReadyAt.clear();
  }
  function enemy(card, lane, col, fields = {}) {
    const unit = new BattleUnit({
      card: db.getById(card), lane, col: red ? col : 11 - col, team: red ? 'player' : 'enemy',
    });
    Object.assign(unit, { uid: ++battle.uidSeq }, fields);
    battle.engine.units.push(unit);
    return unit;
  }
  const swarm = () => [0, 1, 2, 3, 4].map(lane => enemy(4, lane, 2));
  function expectSkills(ids, seconds = 3.5) {
    advance(battle, seconds);
    for (const state of battle.__smartBotState.values()) assert.ok(!state.lastSkillError, state.lastSkillError);
    assert.deepEqual(casts, ids, side + ' / room ' + roomId);
  }
  return { battle, enemy, swarm, expectSkills };
}

for (const side of ['blue', 'red']) {
  const opening = scenario(side, { opening: true });
  opening.swarm();
  opening.expectSkills([], 19.9);

  // 技能解锁不等于有必要清场。跨过开局限制并继续观察，防止只把施法时间后移。
  for (const roomId of [4, 1, 3, 5]) {
    const calm = scenario(side, { roomId, opening: true });
    advance(calm.battle, 19.5);
    for (const lane of [0, 2, 4]) calm.enemy(1, lane, 2);
    calm.expectSkills([], 12);
  }

  // 3v3 的正常起手铺场，并非单人面对五路失守。前排还在时留给卡牌对攻。
  const developing = scenario(side, { roomId: 4, count: 3 });
  developing.swarm();
  for (const lane of [0, 2, 4]) {
    developing.enemy(lane === 2 ? 4 : 2, lane, 9, { team: side === 'red' ? 'enemy' : 'player' });
  }
  developing.expectSkills([]);

  const scraps = scenario(side, { roomId: 4 });
  for (const unit of scraps.swarm()) unit.hp = 1;
  scraps.expectSkills([]);

  const even = scenario(side, { roomId: 4 });
  even.swarm();
  for (let lane = 0; lane < 5; lane++) {
    even.enemy(4, lane, 9, { team: side === 'red' ? 'enemy' : 'player' });
  }
  even.expectSkills([]);

  // 同一局里继续囤后排时先留蓝，出现多路突破再果断清场。
  const counter = scenario(side, { roomId: 4 });
  for (const lane of [0, 2, 4]) counter.enemy(1, lane, 2);
  counter.expectSkills([], 6);
  for (const lane of [1, 3]) counter.enemy(3, lane, 8.4);
  counter.expectSkills([517]);

  const local = scenario(side, { roomId: 4 });
  for (let i = 0; i < 3; i++) local.enemy(1, 2, 2);
  local.expectSkills([506]);

  const fleeting = scenario(side, { roomId: 4 });
  const line = fleeting.swarm();
  fleeting.expectSkills([], 0.15);
  line[0].alive = line[1].alive = false;
  fleeting.expectSkills([]);

  // 人机的下一次出牌比技能判断晚半秒。此时先等可用的反制卡，不同时交技能。
  function readyHand(ids) {
    const game = scenario(side, { roomId: 4 });
    const state = game.battle.__smartBotState.get(botId);
    Object.assign(state, { deckIds: ids, thinkAt: 27.6, lastDeployAt: 20, globalReadyAt: 26 });
    state.cardReadyAt.clear();
    game.battle.__deployCooldowns20260830.get(botId).clear();
    Object.assign(game.battle.resourcesOf(botId), { sun: 30, food: 30 });
    return game;
  }
  for (const [opponent, hand, answer, col] of [
    [3, [2, 9, 31], 2, 8.1],  // 空路拦截
    [12, [2, 9, 31], 9, 8.1], // 飞行目标不能用地面盾拦
    [3, [2, 9, 31], 2, 5],    // 过中线提前布防
    [4, [2, 21, 31], 21, 2],  // 反弹直线射击
  ]) {
    const game = readyHand(hand);
    game.enemy(opponent, 3, col);
    game.expectSkills([], 1.5);
    assert.ok(game.battle.engine.units.some(u => u.pvpOwnerUserId === botId && u.lane === 3
      && u.cardId === answer), side + ' 应在同路打出反制卡 ' + answer);
  }
  const teammates = scenario(side, { roomId: 4, count: 3 });
  for (const [id, state] of teammates.battle.__smartBotState) {
    Object.assign(state, { deckIds: [2, 21], thinkAt: 27.6, lastDeployAt: 20, globalReadyAt: 26 });
    state.cardReadyAt.clear();
    teammates.battle.__deployCooldowns20260830.get(id).clear();
    Object.assign(teammates.battle.resourcesOf(id), { sun: 30, food: 30 });
  }
  for (const lane of [0, 4]) teammates.enemy(3, lane, 8.1);
  teammates.expectSkills([], 1.5);
  for (const lane of [0, 4]) assert.ok(teammates.battle.engine.units.some(u =>
    u.pvpOwnerUserId < 0 && u.lane === lane && u.isProtector()), '各自拦截一路');

  const cooling = readyHand([2]);
  cooling.battle.__smartBotState.get(botId).cardReadyAt.set(2, 45);
  cooling.enemy(3, 3, 8.1);
  cooling.expectSkills([506], 1.5);

  const dry = readyHand([2, 9]);
  Object.assign(dry.battle.resourcesOf(botId), { sun: 0, food: 0 });
  dry.enemy(3, 3, 8.1);
  dry.expectSkills([506], 1.5);

  const aerial = scenario(side, { opening: true });
  aerial.enemy(12, 4, 3);
  aerial.expectSkills([], 7.5);
  assert.ok(aerial.battle.engine.units.some(unit => unit.pvpOwnerUserId === botId
    && unit.lane === 4 && unit.cardId === 20), '飞行忍者出现时应在同路部署对空的怪物面包机');

  const lone = scenario(side);
  lone.enemy(1, 2, 3);
  lone.expectSkills([]);

  // 重装、均衡、速攻三套天赋可学幻火鸟。3v3 避免同队重复清场。
  for (const [roomId, count] of [[1, 1], [3, 1], [5, 1], [3, 3]]) {
    const group = scenario(side, { roomId, count });
    const targets = group.swarm();
    group.expectSkills([537]);
    assert.ok(targets.every(unit => !unit.alive), '幻火鸟应实际完成清场');
  }

  const ally = scenario(side, { count: 3 });
  ally.swarm();
  ally.battle.castSkill(botId - 2, { skillId: 537 });
  ally.expectSkills([537]);

  const cluster = scenario(side, { roomId: 2 });
  const pair = [1, 3].map(lane => cluster.enemy(4, lane, 2));
  cluster.expectSkills([529]);
  assert.ok(pair.every(unit => !unit.alive), '以空格为中心覆盖两路敌军');

  const caster = scenario(side);
  const mushroom = caster.enemy(58, 3, 2);
  caster.expectSkills([506]);
  assert.ok(!mushroom.alive, '单个全场攻击单位也值得用单格技解掉');

  const runner = scenario(side);
  const moving = runner.enemy(3, 3, 8.1, { _attackLockCol: 7, _attackAnimUntil: 24 });
  runner.expectSkills([506]);
  assert.ok(!moving.alive, '应预判攻击动作结束后的移动');

  for (const critical of [true, false]) {
    const breach = scenario(side);
    breach.enemy(3, 3, 10.8, { hp: 1000, maxHp: 1000 });
    const hp = side === 'red' ? 'enemyHeroHp' : 'heroHp';
    if (critical) breach.battle.engine[hp] = 35;
    breach.expectSkills(critical ? [504] : [503]);
    if (critical) assert.ok(breach.battle.engine[hp] > 35);
  }

  const low = scenario(side, { level: 1 });
  assert.ok(!low.battle.skillStateOf(botId).loadout.includes(537), '不得绕过天赋解锁');
  for (const blocked of ['mp', 'cooldown', 'immune']) {
    const group = scenario(side);
    const targets = group.swarm();
    const skills = group.battle.skillStateOf(botId);
    if (blocked === 'mp') skills.mp = 18;
    if (blocked === 'cooldown') skills.cooldowns[537] = 10;
    if (blocked === 'immune') for (const u of targets) u.invulnUntil = 55;
    group.expectSkills([]);
  }
}
console.log('PASS PVP bot opening, clear, team coordination, prediction, defense and skill limits on both sides');
