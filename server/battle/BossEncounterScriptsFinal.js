import { CoopBossBattle } from './CoopBossBattle.js';
import { SCRIPTED_MINION_CAP, spawnScriptedBossUnit } from './BossSummonRules20260819.js';
import { BOSS_GROUP_DELAY, bossDeploymentCell, bossDeploymentColumn, bossColumns, bossCellFree, isBossGuard } from './BossDeployment.js';
import { getSkillEffect } from '../../src/core/SkillRegistry.js';

const PATCH_FLAG = Symbol.for('clbwzzz.bossEncounterScriptsFinal20261209');
const SCRIPT_BOSS_IDS = new Set(['boss_dot', 'boss_gravo', 'boss_ice', 'boss_forest']);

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
  boss_ice: Object.freeze({ 50: [503, 530, 535, 536], 25: [503, 530, 535, 536] }),
  boss_forest: Object.freeze({ 50: [537, 538, 537], 25: [537, 538, 537] }),
});

const SCRIPTS = Object.freeze({
  boss_dot: {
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
    loopFrom: 4,
    steps: [
      step([column(21)]),
      step([column(18, { colN: 3 })]),
      step([single(54, 2)]),
      step([], [535, 503, 530]),
      step([column(30)], [], { formation: true }),
      step([column(35)], [], { formation: true }),
      step([single(39, 1)], [536]),
      step([single(35, 2, { colN: 3 })]),
      step([column(73, { colN: 4 })]),
      step([], [503, 530, 535]),
      step([column(73, { colN: 3 })]),
      step([column(64, { colN: 4 })]),
      step([single(35, 0)]),
      step([single(32, 2)]),
      step([column(18)]),
    ],
  },
  boss_forest: {
    loopFrom: 6,
    steps: [
      step([column(2, { colN: 1 })]),
      step([column(12)]),
      step([column(23)], [540]),
      step([column(27, { colN: 1 })]),
      step([single(36, 0), single(36, 1)], [558]),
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

function playerHpMult(count) {
  return count >= 3 ? 1.65 : count === 2 ? 1.35 : 1;
}

function playerMinionStatMult(count) {
  return 1 + (Math.max(1, count) - 1) * 0.05;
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

function allowedBySpecialLimit(battle, cardId, fullColumn) {
  const count = playerCount(battle);
  if ([39, 51].includes(Number(cardId)) && activeCount(battle, cardId) >= 1) return false;
  if (Number(cardId) === 36 && activeCount(battle, cardId) >= (battle.difficulty === '困难' ? 5 : 3)) return false;
  if (Number(cardId) === 32 && activeCount(battle, cardId) >= (battle.difficulty === '困难' ? 5 : 2)) return false;
  if (Number(cardId) === 35 && activeCount(battle, cardId) >= count) return false;
  if (!fullColumn && [43, 41].includes(Number(cardId)) && activeCount(battle, cardId) >= 2) return false;
  return true;
}

function sharedColumnFor(battle, lanes, cardId, preferred) {
  const card = battle.db.getById(cardId);
  return bossColumns(preferred ?? bossDeploymentColumn(card), card, battle)
    .find(col => lanes.every(lane => bossCellFree(battle, lane, col)));
}

function columnFromN(n) {
  return Math.max(9, Math.min(11, 12 - (Number(n) || 1)));
}

function resolveColumn(battle, cardId, spec) {
  return spec.colN != null ? columnFromN(spec.colN) : bossDeploymentColumn(battle.db.getById(cardId));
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
  if (!spec.giantColumn && !allowedBySpecialLimit(battle, cardId, spec.fullColumn)) return null;
  let safeLane = Math.max(0, Math.min(4, Math.round(Number(lane) || 0)));
  let safeCol = spec.fixedColumn ? col : sharedColumnFor(battle, [safeLane], cardId, col);
  if (safeCol == null) {
    // 单卡的指定行堵住时，仍可从相同前后排的其他空格增援。
    const cell = bossDeploymentCell(battle, battle.db.getById(cardId), safeLane);
    if (!cell) return null;
    safeLane = cell.lane;
    safeCol = cell.col;
  }
  const unit = spawnScriptedBossUnit(battle, cardId, safeLane, safeCol, wave, { forceSpecial: true, giantColumn: spec.giantColumn });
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

  if (layout === 'column' || layout === 'lanes') {
    const laneList = (Array.isArray(spec.laneList) ? spec.laneList : [0, 1, 2, 3, 4])
      .map((lane) => Number(lane) || 0)
      .slice(0, 5);
    if (!laneList.length) return;
    queueColumn(battle, busyState(battle), id, wave, laneList, resolveColumn(battle, id, spec));
    return;
  }

  if (layout === 'row') {
    const lane = spec.lane === 'random'
      ? Math.floor(Math.random() * 5)
      : Math.max(0, Math.min(4, Number(spec.lane) || 0));
    const startCol = Number(spec.colN) ? columnFromN(spec.colN) : 10;
    const amount = Math.min(5, count);
    for (let i = 0; i < amount; i += 1) {
      spawnOne(battle, spec, id, lane, Math.max(9, startCol - i), wave);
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
      const col = 9 + Math.floor(Math.random() * 3);
      spawnOne(battle, spec, pick, lane, col, wave);
    }
    return;
  }

  if (spec.randomLanes && spec.randomLanes.length) {
    const lane = Number(spec.randomLanes[Math.floor(Math.random() * spec.randomLanes.length)]);
    spawnOne(battle, spec, id, lane, resolveColumn(battle, id, spec), wave);
    return;
  }

  const lane = Math.max(0, Math.min(4, Number(spec.lane) || 0));
  spawnOne(battle, spec, id, lane, resolveColumn(battle, id, spec), wave);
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


const RESERVES = {
  boss_dot: [12, 16, 31, 27],
  boss_gravo: [23, 69, 64, 12],
  boss_ice: [73, 64, 23, 31],
  boss_forest: [27, 31, 45, 23],
};
function reserveId(battle, wave, lane = 0) {
  const pool = RESERVES[battle.bossInfo.id];
  return pool[(wave + lane) % pool.length];
}

// 优先整列，散占时逐路出兵。待出记录只保存尚未落地的名额，不按死亡数量补兵。
function tryDeployColumn(battle, pending, filledLanes) {
  if (battle.engine.time < pending.retryAt) return;
  pending.retryAt = battle.engine.time + 0.5;
  const { id, wave, lanes, preferred } = pending;
  const card = battle.db.getById(id);
  const guard = isBossGuard(card);
  const fixed = !guard && Number(card.moveSpeed) <= 0;
  const col = fixed ? null : sharedColumnFor(battle, lanes, id, preferred);
  const spec = { fixedColumn: true, giantColumn: pending.giantColumn, fullColumn: pending.fullColumn };
  pending.lanes = lanes.filter(lane => {
    if (filledLanes?.has(lane) || battle.activeBossMinions().length >= SCRIPTED_MINION_CAP) return true;
    const target = col ?? sharedColumnFor(battle, [lane], id, preferred);
    if (target != null && spawnOne(battle, spec, id, lane, target, wave)) {
      filledLanes?.add(lane);
      return false;
    }
    // 保留移动阵列的原路线。固定单位无空格、或特殊单位已满时换机动兵，不能堵住后续批次。
    if (target == null && !fixed && !guard) return true;
    const alt = reserveId(battle, wave, lane);
    const open = sharedColumnFor(battle, [lane], alt);
    if (open == null) return true;
    if (!spawnOne(battle, {fixedColumn:true}, alt, lane, open, wave)) return true;
    filledLanes?.add(lane);
    return false;
  });
}

function queueColumn(battle, state, id, wave, lanes, preferred, giantColumn = false) {
  // 每个出兵步骤独立保留未落地的路线，下一列不能覆盖上一列的缺口。
  const pending = { id, wave, lanes, preferred, giantColumn, fullColumn: lanes.length === 5, retryAt: 0 };
  tryDeployColumn(battle, pending);
  if (pending.lanes.length) state.pendingColumns.set(wave, pending);
}

function executeScriptStep(battle, script, currentStep) {
  const wave = Number(battle.bossMinionWave || 0) + 1;
  const state = busyState(battle);
  const specs = currentStep.spawns ?? [];
  const before = battle.bossMinionCount;
  const random = specs.find(spec => spec.layout === 'randomChoice');
  if (currentStep.formation) {
    const lead = specs[0].id;
    queueColumn(battle, state, lead, wave, [0,1,2,3,4], undefined, lead === 35);
  } else if (random) {
    // 多特第二轮仍在炮手和双路面包机之间抽取。
    spawnSpec(battle, random, wave);
  } else if (state.looping || !specs.length) {
    const lead = specs.length ? chooseId(specs[0]) : reserveId(battle,wave);
    const routes = state.looping ? [0,1,2,3,4] : [0,2,4];
    queueColumn(battle, state, lead, wave, routes);
  } else {
    for (const spec of specs) spawnSpec(battle, spec, wave);
    if (battle.difficulty === '困难') {
      for (const id of [36, 32]) {
        const singles = specs.filter(spec => spec.layout === 'single' && spec.id === id);
        if (singles.length !== 1) continue;
        for (const offset of [2, 4]) {
          spawnSpec(battle, single(id, (singles[0].lane + offset) % 5), wave);
        }
      }
    }
  }
  // 整批未能落地时才用机动兵替代，正常波次不追加随行卡。
  if (battle.bossMinionCount === before && (random || (!state.looping && specs.every(s => s.layout === 'single') && specs.length))) {
    spawnOne(battle, {}, reserveId(battle,wave), wave%5, 9, wave);
  }
  if (currentStep.skills?.length) {
    state.pendingStepSkills.push(...currentStep.skills.map((skillId) => ({ skillId: Number(skillId) })));
    if (state.pendingStepSkills.length === currentStep.skills.length) state.nextStepSkillAt = battle.engine.time;
  }
  // 按本轮阵型计时。整列即使暂时只落地一只也不加速，困难模式扩为三只的单卡仍按组算。
  const singleOnly = !state.looping && specs.length === 1 && specs[0].layout === 'single'
    && battle.bossMinionCount - before === 1;
  state.timer = singleOnly ? 2 : (BOSS_GROUP_DELAY[battle.difficulty] ?? BOSS_GROUP_DELAY.简单);
  battle.bossMinionWave = wave;
  state.index += 1;
  if (state.index >= script.steps.length) {
    state.looping = true;
    state.index = Math.max(0, Number(script.loopFrom) || 0);
  }
}

function createdState(battle, script) {
  return {
    index: 0, looping: false, pendingColumns: new Map(),
    timer: ({ 简单: 1.5, 普通: 1.3, 困难: 1.1 })[battle.difficulty] ?? 1.5,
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
    if (!tickPhase(this)) tickStepSkills(this);
    tickTimedEvents(this);
    const state = busyState(this);
    if (!state) return;
    // 旧批次重试不重置下一波计时，也不阻塞后续技能和出兵。
    if (state.pendingColumns.size && this.engine.time >= (state.nextRetryAt ?? 0)) {
      const filledLanes = new Set();
      state.nextRetryAt = this.engine.time + 0.5;
      for (const [wave, pending] of state.pendingColumns) {
        tryDeployColumn(this, pending, filledLanes);
        if (!pending.lanes.length) state.pendingColumns.delete(wave);
        if (filledLanes.size === 5) break;
      }
    }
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
