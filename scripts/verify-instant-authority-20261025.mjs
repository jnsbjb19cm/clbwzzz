import assert from 'node:assert/strict';
import { getPvpCardDb } from '../server/battle/PvpCardDb.js';
import { PvpBattle } from '../server/battle/PvpBattle.js';
import { CoopBossBattle } from '../server/battle/CoopBossBattle.js';
import { BattleUnit } from '../src/battle/BattleUnit.js';
import { installPvpGameplayFinal } from '../server/battle/PvpGameplayInstall.js';
import { INSTANT_SKILL_IDS, getSkillResolutionDelay } from '../src/battle/SkillAnimationConfig.js';
import { getSkillEffect } from '../src/core/SkillRegistry.js';
import { installPvpCombatPolishFinal } from '../server/battle/PvpCombatPolishFinal.js';
import { installPvpRound2Gameplay } from '../server/battle/PvpRound2Gameplay.js';
import { installPvpNeutralDamageOwnership20260903 } from '../server/battle/PvpNeutralDamageOwnership20260903.js';

installPvpGameplayFinal();
installPvpCombatPolishFinal();
installPvpRound2Gameplay();
installPvpNeutralDamageOwnership20260903();
const db = getPvpCardDb();
for (const mode of ['blue', 'red', 'pve', 'local']) {
  for (const skillId of [...INSTANT_SKILL_IDS, 559]) {
    const battle = mode === 'pve'
      ? new CoopBossBattle({roomId:9903, db, members:[{userId:1}], mode:'pve', stageId:10001})
      : new PvpBattle({roomId:9903, mapId:'2', db, teamBlue:[{userId:1}], teamRed:[{userId:2}]});
    const e = battle.engine, user = mode === 'red' ? 2 : 1;
    const state = battle.skillStateOf(user);
    state.loadout = [skillId]; state.mp = 999;
    const own = mode === 'red' ? 'enemy' : 'player';
    const ally = new BattleUnit({card:db.getById(2), team:own, lane:2, col:1});
    const enemy = new BattleUnit({card:db.getById(2), team:own === 'player' ? 'enemy' : 'player', lane:2, col:6});
    ally.maxHp = enemy.maxHp = 10000; ally.hp = enemy.hp = 1000;
    e.units = [ally, enemy]; e.time = 10;
    let applied = 0;
    const apply = e.skills.applyEffect.bind(e.skills);
    e.skills.applyEffect = (...args) => { applied++; return apply(...args); };
    const tick = () => mode === 'local' ? e.skills.tick(0) : mode === 'pve' ? battle.tickPlayerStates(0) : battle.tickPlayerSkills(0);
    if (mode === 'local') {
      e.skillLoadout = [skillId]; e.heroMp = 999;
      assert.ok(e.skills.resolveCast(skillId, {lane:2,col:6}).ok);
    } else {
      const result = battle.castSkill(user, {skillId, target:{lane:2,col:6}});
      assert.equal(result.effectKind, getSkillEffect(skillId).kind, 'instant cast must retain visual effect kind');
      assert.ok(result.duration > 0, 'instant cast must retain visual duration');
    }
    if (skillId === 559) {
      assert.equal(applied, 0, `${mode}: revival must wait`);
      assert.equal(ally.hp, 1000);
      e.time = 10 + getSkillResolutionDelay(559) - .001; tick();
      assert.equal(applied, 0);
      e.time += .002; tick();
      assert.equal(ally.hp, 1130, `${mode}: revival heals 130`);
    } else {
      assert.equal(applied, 1, `${mode}/${skillId}: effect must happen before next tick`);
      if (skillId === 503) {
        assert.equal(enemy.frozenUntil, 15); assert.equal(enemy.slowedUntil, 20);
        assert.ok(!(ally.frozenUntil > 10));
      }
      if (skillId === 502) assert.equal(ally.hp, 1030);
    }
    tick(); tick(); assert.equal(applied, 1, `${mode}/${skillId}: no double resolution`);
  }
}
assert.equal(globalThis.__testDatabaseCalls ?? 0, 0);
for (const user of [1, 2]) {
  const battle = new PvpBattle({roomId:9904,mapId:'2',db,teamBlue:[{userId:1}],teamRed:[{userId:2}]});
  const state = battle.skillStateOf(user); state.loadout = [500,503]; state.mp = 999;
  battle.engine.units = []; battle.engine.time = 10;
  battle.castSkill(user, {skillId:500,target:{lane:2,col:6}});
  assert.equal(state.pending.length, 1);
  const earlier = state.pending[0];
  const instant = battle.castSkill(user, {skillId:503});
  assert.equal(instant.effectKind, 'freeze_all_enemies');
  assert.equal(battle.__pvpVisualEvents.at(-1).effectKind, 'freeze_all_enemies');
  assert.equal(state.pending.length, 1); assert.equal(state.pending[0], earlier);
  assert.equal(earlier.skillId, 500);
}
console.log('PASS 52 local/PVP blue/PVP red/PVE casts: instant, non-instant revival 130, no duplicates, no account writes');
console.log('PASS instant cast keeps its own visual while a different skill is pending (both teams)');
