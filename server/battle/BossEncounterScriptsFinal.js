import { CoopBossBattle } from './CoopBossBattle.js';
import { spawnScriptedBossUnit } from './BossSummonRules20260819.js';
import { bossDeploymentColumn } from './BossDeployment.js';
import { getSkillEffect } from '../../src/core/SkillRegistry.js';

const PATCH_FLAG = Symbol.for('clbwzzz.bossEncounterScriptsFinal20261209');
const SCRIPT_BOSS_IDS = new Set(['boss_dot', 'boss_gravo', 'boss_ice', 'boss_forest']);
const HIGH_THREAT_IDS = new Set([28, 35, 39, 41, 43, 45, 51]);
const GUARD_IDS = new Set([2, 11, 21]);
const SINGLE_LIMIT_IDS = new Set([35, 39, 51]);

const v = (id, extra = {}) => ({ id, ...extra });
const single = (id, lane, extra = {}) => v(id, { layout: 'single', lane, ...extra });
const column = (id, extra = {}) => v(id, { layout: 'column', ...extra });
const lanes = (id, laneList, extra = {}) => v(id, { layout: 'lanes', laneList, ...extra });
const row = (id, lane, count, extra = {}) => v(id, { layout: 'row', lane, count, ...extra });
const randomCells = (id, count, extra = {}) => v(id, { layout: 'randomCells', count, ...extra });
const step = (spawns = [], skills = [], options = {}) => ({ spawns, skills, ...options });

const PHASE_SKILLS = Object.freeze({
  boss_dot: Object.freeze({ 50: [539, 538], 25: [538, 539] }),
  boss_gravo: Object.freeze({ 50: [533, 534], 25: [534, 533] }),
  boss_ice: Object.freeze({ 50: [503, 535, 536], 25: [503, 535, 536] }),
  boss_forest: Object.freeze({ 50: [537, 538, 537], 25: [537, 538, 537] }),
});

const SCRIPTS = Object.freeze({
  boss_dot: {
    interval: 10,
    firstDelay: 3,
    loopFrom: 0,
    timedEvents: [{ at: 20, kind: 'row-skill', skillId: 534, lane: 2 }],
    steps: [
      step([single(43, 2)]),
      step([column(2)]),
      step([column(27)]),
      step([{ layout: 'randomChoice', options: [row(70, 0, 4), { layout: 'multi', spawns: [row(20, 1, 4), row(20, 3, 4)] }] }]),
      step([single(12, 1, { colN: 2 }), single(16, 3, { colN: 4 })]),
      step([single(16, 1)]),
      step([column(12)]),
      step([column(28)]),
      step([single(36, 1), single(36, 3)]),
      step([], [539]),
      step([single(43, 1)]),
      step([single(36, 0)]),
      step([single(51, 1)]),
      step([column(16)]),
      step([], [538, 539]),
      step([], [534, 540]),
      step([column(12)]),
      step([column(31)]),
      step([column(2)]),
      step([column(20)]),
      step([column(30)]),
      step([column(46)]),
      step([single(43, 0, { randomLanes: [0, 3] })]),
      step([column(2, { colN: 1 })]),
      step([column(28, { colN: 2 })]),
      step([column(30, { colN: 3 })]),
      step([column(43)]),
      step([single(35, 0), column(41)], [539, 538]),
    ],
  },
  boss_gravo: {
    interval: 10,
    firstDelay: 3,
    loopFrom: 0,
    steps: [
      step([single(65, 1), single(64, 2)]),
      step([column(11, { colN: 1 })]),
      step([column(23)], [540]),
      step([single(16, 0), single(31, 1), single(36, 2), single(69, 3)]),
      step([column(11, { colN: 1 })]),
      step([column(23)], [541]),
      step([row(70, 'random', 4)]),
      step([column(31)]),
      step([single(43, 0), single(69, 1)]),
      step([column(45, { colN: 5 })]),
      step([column(43)]),
      step([column(69), single(23, 3, { colN: 4 })]),
      step([single(38, 2)]),
      step([column(11, { colN: 1 })]),
      step([column(23)], [533]),
      step([single(35, 4, { colN: 5 })]),
      step([column(46)]),
      step([column(20)]),
      step([column(41)]),
    ],
  },
  boss_ice: {
    interval: 12,
    firstDelay: 4,
    loopFrom: 4,
    steps: [
      step([column(21)]),
      step([column(18, { colN: 3 })]),
      step([single(54, 2)]),
      step([], [535, 503]),
      step([column(30, { colN: 4 })]),
      step([single(35, 4, { colN: 5 })]),
      step([single(39, 1)], [536]),
      step([single(35, 2, { colN: 3 })]),
      step([column(73, { colN: 4 })]),
      step([], [503, 535]),
      step([column(73, { colN: 3 })]),
      step([column(64, { colN: 4 })]),
      step([single(35, 0)]),
      step([single(32, 2)]),
      step([column(18)]),
    ],
  },
  boss_forest: {
    interval: 12,
    firstDelay: 4,
    loopFrom: 6,
    steps: [
      step([column(2, { colN: 1 })]),
      step([column(12)]),
      step([column(23)], [540]),
      step([column(27, { colN: 1 })]),
      step([single(36, 0), single(36, 1)], [558], { delayAfter: 6 }),
      step([], [558]),
      step([column(14)], [538]),
      step([column(11)]),
      step([column(28)]),
      step([column(20)]),
      step([], [503, 537]),
      step([], [538]),
      step([column(31)]),
      step([column(45)]),
      step([column(46)]),
      step([column(43)]),
      step([v([2, 21], { layout: 'column' })]),
      step([], [537]),
      step([single(27, 0)]),
      step([column(73)]),
      step([column(64)]),
      step([column(23)]),
      step([single(35, 4, { colN: 5 })]),
    ],
  },
});

function round2(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function playerCount(battle) {
  return Math.max(1, Math.min(3, Array.isArray(battle?.members) ? battle.members.length : 1));
}

function playerMinionCap(count) {
  return count >= 3 ? 36 : count === 2 ? 30 : 24;
}

function playerHpMult(count) {
  return count >= 3 ? 1.65 : count === 2 ? 1.35 : 1;
}

function playerMinionStatMult(count) {
  return 1 + (Math.max(1, count) - 1) * 0.05;
}

function playerIntervalMult(count) {
  return count >= 3 ? 0.85 : count === 2 ? 0.90 : 1;
}

function scriptOf(battle) {
  return SCRIPTS[battle?.bossInfo?.id] || null;
}

function busyState(battle) {
  return battle?._bossEncounterState || null;
}

function activeCount(battle, cardId) {
  return battle.activeBossMinions().filter((unit) => Number(unit.cardId) === Number(cardId)).length;
}

function allowedBySpecialLimit(battle, cardId) {
  const count = playerCount(battle);
  if ([39, 51].includes(Number(cardId)) && activeCount(battle, cardId) >= 1) return false;
  if (Number(cardId) === 36 && activeCount(battle, cardId) >= 3) return false;
  if (Number(cardId) === 32 && activeCount(battle, cardId) >= 2) return false;
  if (Number(cardId) === 35 && activeCount(battle, cardId) >= count) return false;
  if ([43, 41].includes(Number(cardId)) && activeCount(battle, cardId) >= 2) return false;
  return true;
}

function cellOccupied(battle, lane, col) {
  return [...(battle.engine?.units ?? []), ...(battle.pendingMinions ?? [])].some((unit) => {
    if (unit?.alive === false) return false;
    // 指挥官 BOSS 是基地占位，不占用普通战格，也不能阻挡小怪生成。
    if (unit.bossCommanderOnly === true || unit.isBoss === true || unit.pvpBoss === true) return false;
    return Math.round(Number(unit.lane)) === lane && Math.round(Number(unit.col)) === col;
  });
}

/**
 * 脚本出怪也必须服从战格占用规则。
 * 指定格被占用时向敌方基地方向找空列；找不到就拒绝本次生成，绝不把两张卡叠进同一格。
 */
function freeColumnFor(battle, lane, preferred, cardId = 0) {
  const card = battle.db.getById(Number(cardId));
  const movable = Number(card?.moveSpeed) > 0;
  // 与 BattleEngine.placeEnemyUnit 保持一致：可移动单位不能从最前排 7/8 列出生。
  const minCol = movable ? 9 : 7;
  const maxCol = 11;
  const safePreferred = Math.max(minCol, Math.min(maxCol, Math.round(Number(preferred) || 10)));
  const candidates = [safePreferred];
  for (let col = safePreferred + 1; col <= maxCol; col += 1) candidates.push(col);
  for (let col = safePreferred - 1; col >= minCol; col -= 1) candidates.push(col);
  for (const col of candidates) {
    if (!cellOccupied(battle, lane, col)) return col;
  }
  return null;
}

function sharedColumnFor(battle, laneList, preferred, cardId = 0) {
  const card = battle.db.getById(Number(cardId));
  const movable = Number(card?.moveSpeed) > 0;
  const minCol = movable ? 9 : 7;
  const maxCol = 11;
  const safePreferred = Math.max(minCol, Math.min(maxCol, Math.round(Number(preferred) || 10)));
  const candidates = [];
  if (GUARD_IDS.has(Number(cardId))) {
    for (const col of [7, 8]) if (col >= minCol && col <= maxCol) candidates.push(col);
    for (let col = 9; col <= 11; col += 1) candidates.push(col);
  } else {
    candidates.push(safePreferred);
    for (let col = safePreferred + 1; col <= maxCol; col += 1) candidates.push(col);
    for (let col = safePreferred - 1; col >= minCol; col -= 1) candidates.push(col);
  }
  for (const col of candidates) {
    if (laneList.every((lane) => !cellOccupied(battle, lane, col))) return col;
  }
  return null;
}

function columnFromN(n) {
  return Math.max(7, Math.min(11, 12 - Math.max(1, Math.min(5, Number(n) || 1))));
}

function guardColumnFor(battle, lane, preferred = 7) {
  for (const candidate of [preferred, Math.min(11, preferred + 1)]) {
    if (!cellOccupied(battle, lane, candidate)) return candidate;
  }
  return preferred;
}

function defaultColumnFor(cardId, battle, lane) {
  const id = Number(cardId);
  if (GUARD_IDS.has(id)) return guardColumnFor(battle, lane, 7);
  const card = battle.db.getById(id);
  return Math.max(7, Math.min(11, Number(bossDeploymentColumn(card)) || 10));
}

function resolveColumn(battle, cardId, lane, spec = {}) {
  if (GUARD_IDS.has(Number(cardId))) return guardColumnFor(battle, lane, 7);
  if (spec.colN != null) return columnFromN(spec.colN);
  return defaultColumnFor(cardId, battle, lane);
}

function scaleScriptedUnit(unit, battle) {
  if (!unit) return unit;
  const count = playerCount(battle);
  const mult = playerMinionStatMult(count);
  if (mult === 1) return unit;
  unit.maxHp = round2(unit.maxHp * mult);
  unit.baseMaxHp = unit.maxHp;
  unit.hp = unit.maxHp;
  if (unit.atk > 0) unit.atk = round2(unit.atk * mult);
  return unit;
}

function spawnOne(battle, spec, cardId, lane, col, wave = 0) {
  if (!battle.bossUnit?.alive) return null;
  if (battle.activeBossMinions().length >= playerMinionCap(playerCount(battle))) return null;
  if (!allowedBySpecialLimit(battle, cardId)) return null;
  const safeLane = Math.max(0, Math.min(4, Math.round(Number(lane) || 0)));
  const requestedCol = Math.max(7, Math.min(11, Math.round(Number(col) || 7)));
  const safeCol = freeColumnFor(battle, safeLane, requestedCol, cardId);
  if (safeCol == null) {
    battle.engine.pushLog?.(`[${battle.bossInfo?.name || 'BOSS'}]战格已满，跳过 ${battle.db.getById(cardId)?.name || cardId}`);
    return null;
  }
  const unit = spawnScriptedBossUnit(battle, cardId, safeLane, safeCol, wave, { forceSpecial: true });
  return scaleScriptedUnit(unit, battle);
}

function chooseId(spec) {
  if (Array.isArray(spec.id)) return Number(spec.id[Math.floor(Math.random() * spec.id.length)]);
  return Number(spec.id);
}

function spawnSpec(battle, spec, wave) {
  if (!spec) return;
  const layout = spec.layout || 'single';
  // 组合分支/随机分支本身没有 cardId，必须先展开再走单卡校验。
  if (layout === 'multi') {
    for (const child of spec.spawns || []) spawnSpec(battle, child, wave);
    return;
  }
  if (layout === 'randomChoice') {
    const options = Array.isArray(spec.options) ? spec.options : [];
    if (options.length) spawnSpec(battle, options[Math.floor(Math.random() * options.length)], wave);
    return;
  }
  const id = chooseId(spec);
  if (!Number.isInteger(id) || !battle.db.getById(id)) return;
  const count = Math.max(1, Math.floor(Number(spec.count) || 1));
  const limit = HIGH_THREAT_IDS.has(id)
    ? (playerCount(battle) >= 3 ? 5 : playerCount(battle) === 2 ? 3 : 2)
    : 5;

  if (layout === 'column' || layout === 'lanes') {
    const laneList = (Array.isArray(spec.laneList) ? spec.laneList : [0, 1, 2, 3, 4])
      .map((lane) => Number(lane) || 0)
      .slice(0, limit);
    if (!laneList.length) return;
    const laneId = Array.isArray(spec.id) ? chooseId(spec) : id;
    const preferred = GUARD_IDS.has(laneId) ? 7 : (spec.colN != null ? columnFromN(spec.colN) : defaultColumnFor(laneId, battle, laneList[0]));
    const sharedCol = sharedColumnFor(battle, laneList, preferred, laneId);
    if (sharedCol == null) {
      battle.engine.pushLog?.(`[${battle.bossInfo?.name || 'BOSS'}]整列战格不足，跳过 ${battle.db.getById(laneId)?.name || laneId}`);
      return;
    }
    for (const lane of laneList) spawnOne(battle, spec, laneId, lane, sharedCol, wave);
    return;
  }

  if (layout === 'row') {
    const lane = spec.lane === 'random'
      ? Math.floor(Math.random() * 5)
      : Math.max(0, Math.min(4, Number(spec.lane) || 0));
    const startCol = Number(spec.colN) ? columnFromN(spec.colN) : 10;
    const amount = Math.min(5, count);
    for (let i = 0; i < amount; i += 1) {
      spawnOne(battle, spec, id, lane, Math.max(7, startCol - i), wave);
    }
    return;
  }

  if (layout === 'randomCells') {
    for (let i = 0; i < count; i += 1) {
      const pick = Array.isArray(spec.id)
        ? Number(spec.id[Math.floor(Math.random() * spec.id.length)])
        : id;
      if (!allowedBySpecialLimit(battle, pick)) continue;
      const lane = Math.floor(Math.random() * 5);
      const col = 7 + Math.floor(Math.random() * 5);
      spawnOne(battle, spec, pick, lane, col, wave);
    }
    return;
  }

  if (spec.randomLanes && spec.randomLanes.length) {
    const lane = Number(spec.randomLanes[Math.floor(Math.random() * spec.randomLanes.length)]);
    spawnOne(battle, spec, id, lane, resolveColumn(battle, id, lane, spec), wave);
    return;
  }

  const lane = Math.max(0, Math.min(4, Number(spec.lane) || 0));
  spawnOne(battle, spec, id, lane, resolveColumn(battle, id, lane, spec), wave);
}

function castScriptedSkill(battle, skillId) {
  if (!battle.bossUnit?.alive) return;
  battle.castBossSpecial?.(Number(skillId));
}

function castScriptedRowSkill(battle, skillId, lane) {
  const effect = getSkillEffect(skillId);
  if (!effect) return;
  const level = Math.max(1, Number(battle.difficultyMult) || 1);
  const damage = round2(Number(effect.damage || 0) * level);
  battle.pushVisualEvent?.({
    kind: 'boss-skill',
    team: 'red',
    skillId: Number(skillId),
    effectKind: effect.kind || 'boss-skill',
    target: { lane, col: 2 },
    duration: 0.9,
  });
  for (const unit of battle.engine.units) {
    if (!unit?.alive || unit.team !== 'player' || Number(unit.lane) !== Number(lane)) continue;
    battle.engine.skills.hitUnit(unit, damage);
  }
}

function phaseGapFor(battle, previousSkill, nextSkill) {
  const bossId = String(battle.bossInfo?.id || '');
  if (bossId === 'boss_ice') return 2.5;
  if (bossId === 'boss_forest' && (Number(previousSkill) === 537 || Number(nextSkill) === 537)) return 10;
  return 1.5;
}

function phasePauseFor(bossId) {
  if (bossId === 'boss_ice') return 6;
  if (bossId === 'boss_forest') return 8;
  return 4;
}

function enqueuePhaseGroup(battle, threshold) {
  const state = busyState(battle);
  const phases = PHASE_SKILLS[battle.bossInfo?.id];
  const skills = phases?.[threshold];
  if (!state || !skills?.length) return;
  state.phaseGroups.push({ skills: [...skills], threshold });
}

function beginPhaseGroup(battle) {
  const state = busyState(battle);
  if (!state || state.phaseActive || !state.phaseGroups.length) return false;
  const group = state.phaseGroups.shift();
  state.phaseActive = true;
  state.phaseSkills = [...group.skills];
  state.phaseIndex = 0;
  state.phaseNextAt = battle.engine.time + 1.2;
  state.phasePauseUntil = Number.POSITIVE_INFINITY;
  state.pendingStepSkills = [];
  battle.bossSpecialTimer = 0;
  battle.pushLog?.(`[${battle.bossInfo.name}]进入${group.threshold}%血量技能阶段`);
  return true;
}

function tickPhase(battle) {
  const state = busyState(battle);
  if (!state) return false;
  if (state.phaseActive) {
    if (battle.engine.time + 1e-6 < state.phaseNextAt) return true;
    const previous = state.lastPhaseSkill;
    const skillId = state.phaseSkills[state.phaseIndex];
    state.phaseIndex += 1;
    state.lastPhaseSkill = skillId;
    castScriptedSkill(battle, skillId);
    if (state.phaseIndex < state.phaseSkills.length) {
      const nextSkill = state.phaseSkills[state.phaseIndex];
      state.phaseNextAt = battle.engine.time + phaseGapFor(battle, previous, nextSkill);
    } else {
      state.phaseActive = false;
      state.phaseSkills = [];
      state.phasePauseUntil = battle.engine.time + phasePauseFor(String(battle.bossInfo?.id || ''));
      battle.bossSpecialTimer = 0;
    }
    return true;
  }
  if (battle.engine.time < state.phasePauseUntil) return true;
  if (state.phaseGroups.length) {
    beginPhaseGroup(battle);
    return true;
  }
  return false;
}

function tickStepSkills(battle) {
  const state = busyState(battle);
  if (!state?.pendingStepSkills?.length) return false;
  if (battle.engine.time + 1e-6 < state.nextStepSkillAt) return true;
  const next = state.pendingStepSkills.shift();
  if (next) castScriptedSkill(battle, next.skillId);
  state.nextStepSkillAt = battle.engine.time + 1.3;
  return Boolean(state.pendingStepSkills.length);
}

function tickTimedEvents(battle) {
  const state = busyState(battle);
  if (!state?.timedEvents?.length) return;
  const now = Number(battle.engine.time) || 0;
  const pending = [];
  for (const event of state.timedEvents) {
    if (event.done) continue;
    if (now + 1e-6 < Number(event.at || 0)) {
      pending.push(event);
      continue;
    }
    if (event.kind === 'row-skill') castScriptedRowSkill(battle, event.skillId, event.lane);
    else castScriptedSkill(battle, event.skillId);
    event.done = true;
  }
  state.timedEvents = pending;
}

function nextScriptDelay(battle, currentStep, script) {
  if (Number(currentStep?.delayAfter) > 0) return Number(currentStep.delayAfter);
  return (Number(script.interval) || 10) * playerIntervalMult(playerCount(battle));
}

function executeScriptStep(battle, script, currentStep) {
  const wave = Number(battle.bossMinionWave || 0) + 1;
  for (const spec of currentStep.spawns || []) spawnSpec(battle, spec, wave);
  const state = busyState(battle);
  if (currentStep.skills?.length) {
    state.pendingStepSkills.push(...currentStep.skills.map((skillId) => ({ skillId: Number(skillId) })));
    state.nextStepSkillAt = battle.engine.time;
  }
  battle.bossMinionWave = wave;
  state.index += 1;
  if (state.index >= script.steps.length) state.index = Math.max(0, Number(script.loopFrom) || 0);
  state.timer = nextScriptDelay(battle, currentStep, script);
}

function createdState(battle, script) {
  return {
    index: 0,
    timer: Math.max(1, Number(script.firstDelay) || 3),
    timedEvents: (script.timedEvents || []).map((event) => ({ ...event })),
    phaseGroups: [],
    phaseActive: false,
    phaseSkills: [],
    phaseIndex: 0,
    phaseNextAt: 0,
    phasePauseUntil: 0,
    lastPhaseSkill: null,
    pendingStepSkills: [],
    nextStepSkillAt: 0,
  };
}

function installBossHpScaling(originalSpawnBoss) {
  CoopBossBattle.prototype.spawnBoss = function spawnBossWithPlayerScaling(...args) {
    const result = originalSpawnBoss.apply(this, args);
    const boss = this.bossUnit;
    if (!boss || !SCRIPT_BOSS_IDS.has(String(this.bossInfo?.id || ''))) return result;
    const count = playerCount(this);
    const mult = playerHpMult(count);
    if (mult > 1) {
      boss.maxHp = round2(boss.maxHp * mult);
      boss.baseMaxHp = boss.maxHp;
      boss.hp = boss.maxHp;
    }
    boss._phaseThresholdsHit = new Set();
    this._bossEncounterState = createdState(this, scriptOf(this));
    this.syncBossHud();
    return result;
  };
}

export function installBossEncounterScriptsFinal() {
  if (globalThis[PATCH_FLAG]) return;
  globalThis[PATCH_FLAG] = true;

  const originalSpawnBoss = CoopBossBattle.prototype.spawnBoss;
  installBossHpScaling(originalSpawnBoss);

  const originalSyncBossHud = CoopBossBattle.prototype.syncBossHud;
  CoopBossBattle.prototype.syncBossHud = function syncBossHudWithScriptedPhases(...args) {
    const result = originalSyncBossHud.apply(this, args);
    const boss = this.bossUnit;
    const state = busyState(this);
    if (state && boss?.alive && boss.maxHp > 0) {
      const ratio = Math.max(0, Number(boss.hp) || 0) / Math.max(1, Number(boss.maxHp) || 1);
      boss._phaseThresholdsHit ??= new Set();
      for (const threshold of [50, 25]) {
        if (ratio * 100 > threshold + 1e-9 || boss._phaseThresholdsHit.has(threshold)) continue;
        boss._phaseThresholdsHit.add(threshold);
        enqueuePhaseGroup(this, threshold);
      }
    }
    return result;
  };

  const originalTickBossMinions = CoopBossBattle.prototype.tickBossMinions;
  CoopBossBattle.prototype.tickBossMinions = function tickBossMinionsWithScript(dt) {
    const script = scriptOf(this);
    if (!script) return originalTickBossMinions.call(this, dt);
    if (!this.bossUnit?.alive) return;
    if (tickPhase(this)) return;
    if (tickStepSkills(this)) return;
    tickTimedEvents(this);
    const state = busyState(this);
    if (!state) return;
    state.timer -= Math.max(0, Number(dt) || 0);
    if (state.timer > 1e-6) return;
    const currentStep = script.steps[state.index] || script.steps[0];
    executeScriptStep(this, script, currentStep);
  };

  const originalBossSkillInterval = CoopBossBattle.prototype.getBossSkillInterval;
  CoopBossBattle.prototype.getBossSkillInterval = function getBossSkillIntervalWithScript() {
    if (scriptOf(this)) return Number.POSITIVE_INFINITY;
    return originalBossSkillInterval.call(this);
  };

  const originalCastBossSpecial = CoopBossBattle.prototype.castBossSpecial;
  CoopBossBattle.prototype.castBossSpecial = function castBossSpecialWithPhaseLock(skillId = null) {
    const state = busyState(this);
    if (skillId == null && state && (state.phaseActive || this.engine.time < state.phasePauseUntil)) return;
    const result = originalCastBossSpecial.call(this, skillId);
    // 脚本 BOSS 已经显式列出阶段技能，禁止旧版 539→538 / 503→537 等自动追加连招。
    if (scriptOf(this)) this.bossChain = null;
    return result;
  };

  const originalDeploy = CoopBossBattle.prototype.deploy;
  CoopBossBattle.prototype.deploy = function deployWithDottSentinel(userId, payload = {}) {
    const result = originalDeploy.call(this, userId, payload);
    if (this.bossInfo?.id !== 'boss_dot' || !result?.unit) return result;
    const cardId = Number(payload.cardId);
    if (![36, 32].includes(cardId)) return result;
    const state = busyState(this);
    if (!state || this.engine.time < (state.alienNextAt || 0)) return result;
    if ((state.alienAbsorbed || 0) >= 3) return result;
    if (this.activeBossMinions().some((unit) => Number(unit.cardId) === 38)) return result;
    const target = this.engine.units.find((unit) => Number(unit.uid) === Number(result.unit.uid));
    if (!target?.alive) return result;
    const sentinel = spawnScriptedBossUnit(this, 38, target.lane, target.col, Number(this.bossMinionWave || 0) + 1, { sentinel: true });
    if (!sentinel) return result;
    state.alienNextAt = this.engine.time + 25;
    state.alienAbsorbed = (state.alienAbsorbed || 0) + 1;
    sentinel._scriptAbsorbTargetUid = target.uid;
    return result;
  };
}

export { PHASE_SKILLS, SCRIPTS };
