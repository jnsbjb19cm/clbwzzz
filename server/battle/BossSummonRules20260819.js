import { postWorrierAssaultCard, BOSS_FORMATION_CARDS, bossDeploymentCell, bossDeploymentCells, bossDeploymentColumn, bossGuardCard } from './BossDeployment.js';
import { CoopBossBattle } from './CoopBossBattle.js';

const { BattleUnit } = await import('../../src/battle/BattleUnit.js');

const PATCH_FLAG = Symbol.for('clbwzzz.bossSummonRules20260819');
const ALIEN_SENTINEL_CARD_ID = 38;
const ALIEN_SENTINEL_DELAY = 5;
const STONE_GIANT_CARD_ID = 35;
const MONSTER_TOASTER_CARD_ID = 20;
const WALNUT_GUARD_CARD_ID = 2;
const BURROW_CARD_IDS = new Set([43, 41]); // 钻地大蒜 / 地道工兵
const PHANTOM_FLYING_NINJA_CARD_ID = 45; // 幻·飞行忍者
const GIANT_HEAD_CARD_ID = 5; // 巨头怪
const SLIME_NINJA_CARD_ID = 28; // 软泥忍者怪
const DANDELION_CARD_ID = 36; // 蒲公英精灵

// 循环波次里的特殊召唤数量：简单/普通/困难。
const DIFFICULTY_FLYING_NINJA_COUNT = Object.freeze({ 简单: 3, 普通: 5, 困难: 5 });

// 各 BOSS 的出怪卡池由关卡和自身阵容共同决定。
const FIXED_HIGH_CARD_IDS = Object.freeze([36, 32, 54, 41, 43, 45, 64, MONSTER_TOASTER_CARD_ID]);
const RANDOM_HIGH_CARD_IDS = Object.freeze([73, 46, 105, 100, 102]);
const LOW_CARD_IDS = Object.freeze([5, 28, 12, 16, 69, 3, 25, 27, 21]);
const BONUS_CARD_IDS = Object.freeze([STONE_GIANT_CARD_ID, 39, 51, WALNUT_GUARD_CARD_ID]);

export const BOSS_MINION_CARD_IDS = Object.freeze([
  ...new Set([
    ...FIXED_HIGH_CARD_IDS,
    ...RANDOM_HIGH_CARD_IDS,
    ...LOW_CARD_IDS,
    ...BONUS_CARD_IDS,
    ALIEN_SENTINEL_CARD_ID,
  ]),
]);

const DEFAULT_ROSTER = Object.freeze({
  fixed: FIXED_HIGH_CARD_IDS,
  random: RANDOM_HIGH_CARD_IDS,
  low: LOW_CARD_IDS,
  bonus: BONUS_CARD_IDS,
});

const BOSS_ROSTERS = Object.freeze({
  boss_dot: {
    fixed: [36, 32, 43, 31, MONSTER_TOASTER_CARD_ID],
    random: [73, 46],
    low: [5, 28, 3, 25, 21, 41],
    bonus: [STONE_GIANT_CARD_ID, 39, WALNUT_GUARD_CARD_ID],
  },
  boss_gravo: {
    fixed: [36, 41, 43, 64, MONSTER_TOASTER_CARD_ID],
    random: [105, 100, 102],
    low: [27, 5, 12, 16, 69, 21],
    bonus: [STONE_GIANT_CARD_ID, 39, WALNUT_GUARD_CARD_ID],
  },
  boss_fire: {
    fixed: [36, 32, 45, 64, MONSTER_TOASTER_CARD_ID],
    random: [105, 100, 102, 46],
    low: [16, 69, 12, 27, 3, 43, 41],
    bonus: [STONE_GIANT_CARD_ID, 51, WALNUT_GUARD_CARD_ID],
  },
  boss_forest: {
    fixed: [36, 32, 54, 41, 43, MONSTER_TOASTER_CARD_ID],
    random: [73, 46, 100],
    low: [28, 3, 25, 21, 5],
    bonus: [STONE_GIANT_CARD_ID, 39, 51, WALNUT_GUARD_CARD_ID],
  },
  boss_ice: {
    fixed: [36, 54, 45, 64, 43, MONSTER_TOASTER_CARD_ID],
    random: [46, 105, 102, 73],
    low: [28, 12, 69, 27, 21, 41],
    bonus: [STONE_GIANT_CARD_ID, 51, WALNUT_GUARD_CARD_ID],
  },
});

/*
 * 主批次严格是 3 / 5 个，而不是“若干个 3/5 人 group”。
 * 普通难度在 3 与 5 之间交替；困难固定 5。
 * 石巨人是例外：场上最多 1 个。
 * 钻地大蒜/地道工兵是渗透单位：按难度分列出场，普通补兵会避开已在场的渗透小队。
 * 品质/星级还会随波数缓慢成长，但各难度区间互相错开。
 */
const DIFFICULTY_SUMMON_PROFILE = Object.freeze({
  简单: { interval: 15, batch: () => 5, craftBase: 1, craftMax: 2, starBase: 0, starMax: 2, cap: 28 },
  普通: { interval: 12, batch: () => 5, craftBase: 2, craftMax: 4, starBase: 1, starMax: 4, cap: 36 },
  困难: { interval: 9, batch: () => 5, craftBase: 3, craftMax: 5, starBase: 2, starMax: 6, cap: 46 },
});

function profileOf(battle) {
  return DIFFICULTY_SUMMON_PROFILE[battle.difficulty] ?? DIFFICULTY_SUMMON_PROFILE.简单;
}

function isTargetBoss(battle) {
  return ['boss_dot', 'boss_gravo'].includes(String(battle?.bossInfo?.id || ''));
}

function rosterOf(battle) {
  return BOSS_ROSTERS[battle.bossInfo?.id] ?? DEFAULT_ROSTER;
}

function uniqueIds(values) {
  return [...new Set((values ?? []).map(Number).filter((id) => Number.isInteger(id) && id > 0))];
}

const FORMATION = [
  {id: 2, cap: 5}, {id: 21, cap: 5}, {id: 32, cap: 3},
  {id: 36, cap: 3}, {id: 35, cap: 1},
];

function fullPoolOf(battle) {
  if (battle.__bossDeckIds) return battle.__bossDeckIds;
  const roster = rosterOf(battle);
  battle.__bossDeckIds = uniqueIds([
    ...FORMATION.map(slot => slot.id),
    ...(battle.bossInfo?.minionCardIds ?? []),
    ...roster.low,
    ...roster.random,
    ...roster.fixed,
    ...roster.bonus,
    ...BOSS_FORMATION_CARDS,
  ]).filter((id) => battle.db?.getById?.(id) && (id !== 18 || (battle.bossInfo.order >= 4 && battle.bossInfo.minionCardIds?.includes(id))));
  return battle.__bossDeckIds;
}

function cardPoolOf(battle, movable) {
  return fullPoolOf(battle).filter((id) => {
    const card = battle.db?.getById?.(id);
    return card && (Number(card.moveSpeed) > 0) === movable;
  });
}

function activeCardCount(battle, cardId) {
  return [...battle.activeBossMinions(), ...(battle.pendingMinions || [])].filter((unit) => Number(unit.cardId) === Number(cardId)).length;
}

function activeBurrowCount(battle) {
  return [...battle.activeBossMinions(), ...(battle.pendingMinions || [])].filter((unit) => BURROW_CARD_IDS.has(Number(unit.cardId))).length;
}

function effectiveMinionCap(battle) {
  const profile = profileOf(battle);
  const configured = Math.max(1, Math.floor(Number(battle.bossInfo?.minionCap) || 6));
  return Math.max(configured, profile.cap);
}

function instanceForWave(battle, wave) {
  const profile = profileOf(battle);
  const growth = Math.floor(Math.max(0, wave - 1) / 4);
  const craftQuality = Math.min(profile.craftMax, profile.craftBase + Math.floor(growth / 2));
  const star = Math.min(profile.starMax, profile.starBase + growth);
  return { craftQuality, strengthLv: star, star };
}

function chooseCard(battle, pool, startIndex = 0, { avoidActiveStatic = false } = {}) {
  if (!pool.length) return null;
  for (let offset = 0; offset < pool.length; offset += 1) {
    const id = pool[(startIndex + offset) % pool.length];
    const card = battle.db?.getById?.(id);
    if (!card) continue;
    if (avoidActiveStatic && Number(card.moveSpeed) <= 0 && activeCardCount(battle, id) > 0) continue;
    if (BURROW_CARD_IDS.has(Number(id)) && activeBurrowCount(battle) > 0) continue;
    return card;
  }
  return null;
}

function bossMinionLane(battle, cardId, preferredLane) {
  if (Number(cardId) !== 73) return preferredLane;
  const units = [...(battle.engine?.units ?? []), ...(battle.pendingMinions ?? [])]
    .filter((unit) => unit?.alive !== false && Number(unit.cardId) === 73);
  const used = new Set(units.map((unit) => Number(unit.lane)));
  const preferred = Math.max(0, Math.min(4, Math.floor(Number(preferredLane) || 0)));
  if (!used.has(preferred)) return preferred;
  return [0, 1, 2, 3, 4].find((lane) => !used.has(lane)) ?? preferred;
}

function queueBossMinionGroup(battle, wave, cardId, { count = 5, lane = null, cols = null, delay = null } = {}) {
  battle.bossScheduledMinionGroups ??= [];
  const wait = delay == null ? 8 + (Math.max(1, Number(wave) || 1) % 3) : Math.max(0, Number(delay) || 0);
  battle.bossScheduledMinionGroups.push({
    wave: Math.max(1, Number(wave) || 1),
    cardId: Number(cardId),
    count: Math.max(1, Math.floor(Number(count) || 1)),
    lane: lane == null ? null : Math.max(0, Math.min(4, Math.floor(Number(lane) || 0))),
    cols: Array.isArray(cols) ? cols.map((value) => Math.max(0, Math.min(11, Math.floor(Number(value) || 0)))) : null,
    at: Number(battle.engine.time || 0) + wait,
  });
}

function drainBossMinionGroups(battle) {
  const groups = battle.bossScheduledMinionGroups;
  if (!Array.isArray(groups) || !groups.length) return [];
  const now = Number(battle.engine.time || 0);
  const waiting = [];
  const spawned = [];
  for (const group of groups) {
    if (now + 1e-6 < Number(group.at || 0)) { waiting.push(group); continue; }
    const card = battle.db?.getById?.(Number(group.cardId));
    if (!card) continue;
    for (let i = 0; i < group.count; i += 1) {
      const lane = group.cols
        ? (group.lane ?? 0)
        : (group.lane != null ? group.lane : (group.wave + i) % 5);
      const col = group.cols?.[i] ?? bossDeploymentColumn(card);
      const unit = spawnUnit(battle, card, lane, col, group.wave, { forceSpecial: true });
      if (unit) spawned.push(unit);
    }
  }
  battle.bossScheduledMinionGroups = waiting;
  return spawned;
}

function spawnBossDotWave8(battle) {
  const spawned = battle.pendingMinions = [];
  try {
    const guard = battle.db.getById(21);
    if (guard) {
      spawnUnit(battle, guard, 0, bossDeploymentColumn(guard), 8, { forceSpecial: true });
    }
    // 第 8 波：第一行先出 1 个巨盾核桃卫兵，8 秒后再出 3 个玉米炮手。
    queueBossMinionGroup(battle, 8, 70, { count: 3, lane: 0, cols: [9, 10, 11], delay: 8 });
  } finally {
    delete battle.pendingMinions;
  }
  for (const unit of spawned) deployMinion(battle, unit);
  battle.bossMinionWave = 8;
  return spawned;
}

function scheduleSecondBossGroup(battle, wave, spawned) {
  if (!spawned.length) return;
  const used = new Set(spawned.map((unit) => Number(unit.cardId)));
  const capById = new Map(FORMATION.map((slot) => [Number(slot.id), Number(slot.cap) || 1]));
  const pool = fullPoolOf(battle).filter((id) => {
    const numericId = Number(id);
    if (used.has(numericId)) return false;
    return (capById.get(numericId) ?? 5) >= 5 && ![35, 39, 51].includes(numericId);
  });
  const card = chooseCard(battle, pool, (wave * 3) % Math.max(1, pool.length), { avoidActiveStatic: false });
  if (!card) return;
  // 不同种类固定 5 只，和上一组间隔 8~10 秒；整波仍在 15 秒内出完。
  queueBossMinionGroup(battle, wave, card.id, { count: 5, delay: 8 + (wave % 3) });
}

function spawnUnit(battle, card, lane, col, wave, { sentinel = false, forceSpecial = false } = {}) {
  if (!battle.bossUnit?.alive || !card) return null;
  if (battle.activeBossMinions().length >= effectiveMinionCap(battle)) return null;
  // 特殊波次直接使用关卡指定的卡牌。
  if (!forceSpecial && !fullPoolOf(battle).includes(Number(card.id))) return null;
  const formation = FORMATION.find(slot => slot.id === Number(card.id));
  if ([39, 51].includes(Number(card.id)) && activeCardCount(battle, card.id)) return null;
  if (formation && activeCardCount(battle, card.id) >= formation.cap) return null;

  // 多特/沃里尔 BOSS 战中，敌方蒲公英精灵固定为普通品质、0 星。
  const spawnLane = bossMinionLane(battle, card.id, lane);
  const isDandelion = isTargetBoss(battle) && Number(card.id) === DANDELION_CARD_ID;
  const unit = new BattleUnit({
    card,
    lane: spawnLane,
    col,
    team: 'enemy',
    instance: isDandelion
      ? { craftQuality: 2, strengthLv: 0, star: 0 }
      : instanceForWave(battle, wave),
  });
  unit.pvpBossMinion = true;
  unit.pvpOwnerUserId = null;
  if (Number(card.id) === 73) {
    unit.moveSpeed = 1;
    unit.moveEvery = 20;
  }

  const minionMult = 1 + Math.max(0, battle.difficultyMult - 1) * 0.5;
  unit.maxHp = Math.max(1, Math.round(unit.maxHp * minionMult * 100) / 100);
  unit.baseMaxHp = unit.maxHp;
  unit.hp = unit.maxHp;
  if (unit.atk > 0) unit.atk = Math.max(1, Math.round(unit.atk * minionMult * 100) / 100);

  if (sentinel) {
    unit._alienSentinelLane = lane;
    unit._alienSentinelCol = col;
    unit._alienSentinelResolveAt = battle.engine.time + ALIEN_SENTINEL_DELAY;
    unit._alienSentinelResolved = false;
  }

  if (battle.pendingMinions) battle.pendingMinions.push(unit);
  else deployMinion(battle, unit);
  return unit;
}

function deployMinion(battle, unit) {
  const {lane, col} = unit;
  const sentinel = unit._alienSentinelResolveAt != null;
  unit.uid = ++battle.uidSeq;
  battle.engine.units.push(unit);
  battle.engine.initUnitSpawnFade?.(unit);
  battle.engine.pushDeployEffect?.(lane, col, Math.max(1, Number(unit.craftQuality) || 1));
  battle.engine.pushLog?.(`[${battle.bossInfo.name}]召唤 ${unit.name}`);
  battle.bossMinionCount += 1;
  battle.pushVisualEvent?.({
    kind: 'boss-summon',
    team: 'red',
    skillId: 0,
    effectKind: sentinel ? 'alien-abduct' : 'boss-summon',
    target: { lane, col },
    duration: sentinel ? ALIEN_SENTINEL_DELAY : 0.8,
  });
}

function fallbackCellForCard(battle, card, wave, extra = []) {
  const col = bossDeploymentColumn(card);
  const occupied = new Set();
  for (const unit of [...battle.engine.units, ...(battle.pendingMinions ?? []), ...extra]) {
    if (!unit?.alive || Number(unit.cardId) !== Number(card.id)) continue;
    if (Math.round(Number(unit.col)) !== col) continue;
    occupied.add(Number(unit.lane));
  }
  for (let i = 0; i < 5; i += 1) {
    const lane = (wave + i) % 5;
    if (!occupied.has(lane)) return { lane, col };
  }
  return { lane: wave % 5, col };
}

function groupSize(battle, id, wave) {
  if ([35, 39, 51].includes(id)) return 1;
  if (id === SLIME_NINJA_CARD_ID) return 5;
  return profileOf(battle).batch(wave);
}

function stageGroup(battle, wave, id, count = groupSize(battle, id, wave), scheduled = false) {
  const card = battle.db.getById(id);
  if (!card || (!scheduled && BURROW_CARD_IDS.has(id) && activeBurrowCount(battle))) return false;
  const cells = bossDeploymentCells(battle, card, wave % 5).slice(0, count);
  if (cells.length !== count) return false;
  const start = battle.pendingMinions.length;
  for (const cell of cells) {
    if (!spawnUnit(battle, card, cell.lane, cell.col, wave, {forceSpecial: true})) {
      battle.pendingMinions.length = start;
      return false;
    }
  }
  return true;
}

function spawnFormation(battle, wave, limit) {
  const spawned = [];
  const first = (wave - 1) % FORMATION.length;
  const order = [...FORMATION.slice(first), ...FORMATION.slice(0, first)];

  if (wave % 16 === 0) order.unshift(FORMATION.find(slot => slot.id === DANDELION_CARD_ID));
  for (const slot of order) {
    if (spawned.length >= limit) break;
    if ([2, 21].includes(slot.id) && slot.id !== bossGuardCard(battle.bossInfo.id, wave)) continue;
    if (slot.id === DANDELION_CARD_ID && wave % 16 !== 0) continue;
    const card = battle.db?.getById?.(slot.id);
    if (!card) continue;
    if (activeCardCount(battle, slot.id) >= slot.cap) continue;
    const cell = bossDeploymentCell(battle, card, (wave + spawned.length) % 5);
    if (!cell) continue;
    const unit = spawnUnit(battle, card, cell.lane, cell.col, wave);
    if (unit) spawned.push(unit);
  }
  return spawned;
}

// 循环波次特殊召唤：
// - 第 4 波（4,14,24...）加钻地大蒜/地道工兵：简单3 / 普通3或5 / 困难5
// - 第 11 波（11,21,31...）加幻·飞行忍者：简单3 / 普通5 / 困难5
function scheduledCard(battle, wave) {
  if (!isTargetBoss(battle)) return null;
  if (wave % 10 === 4) return Math.floor(wave / 10) % 2 === 0 ? 43 : 41;
  if (wave > 10 && wave % 10 === 1) return PHANTOM_FLYING_NINJA_CARD_ID;
  return null;
}

export function installBossSummonRules20260819() {
  if (globalThis[PATCH_FLAG]) return;
  globalThis[PATCH_FLAG] = true;

  const originalSpawnBoss = CoopBossBattle.prototype.spawnBoss;
  if (originalSpawnBoss && !originalSpawnBoss.__bossCommanderOnly20260908) {
    function spawnDisplayOnlyBoss20260908(...args) {
      const result = originalSpawnBoss.apply(this, args);
      const boss = this.bossUnit;
      if (boss) {
        boss.bossCommanderOnly = true;
        boss.moveSpeed = 0;
        boss.attackingBase = false;
        boss.atk = 0;
        boss.atkTimer = Number.POSITIVE_INFINITY;
      }
      // 第一波小怪在开战约 3 秒后出现。
      this.bossMinionTimer = Math.max(0, (this.getBossMinionInterval?.() ?? 15) - 3);
      return result;
    }
    spawnDisplayOnlyBoss20260908.__bossCommanderOnly20260908 = true;
    CoopBossBattle.prototype.spawnBoss = spawnDisplayOnlyBoss20260908;
  }

  CoopBossBattle.prototype.getBossMinionInterval = function getBossMinionInterval() {
    return profileOf(this).interval;
  };

  CoopBossBattle.prototype.getBossMinionBatchSize = function getBossMinionBatchSize(wave = null) {
    const targetWave = Number.isInteger(Number(wave)) && Number(wave) > 0
      ? Number(wave)
      : Math.max(1, Number(this.bossMinionWave || 0) + 1);
    return profileOf(this).batch(targetWave);
  };

  CoopBossBattle.prototype.spawnBossMinion = function spawnBossMinionLatest() {
    const wave = Math.max(1, Number(this.bossMinionWave || 0) + 1);
    const card = chooseCard(this, cardPoolOf(this, true).filter(id => id !== SLIME_NINJA_CARD_ID && id !== MONSTER_TOASTER_CARD_ID), this.bossMinionCount);
    if (!card) return null;
    const lane = this.bossMinionCount % 5;
    const cell = bossDeploymentCell(this, card, lane);
    return cell ? spawnUnit(this, card, cell.lane, cell.col, wave) : null;
  };

  CoopBossBattle.prototype.spawnBossMinionBatch = function spawnBossMinionBatch() {
    if (!this.bossUnit?.alive) return [];
    const wave = Math.max(0, Number(this.bossMinionWave) || 0) + 1;
    if (this.bossInfo.id === 'boss_dot' && wave === 8) return spawnBossDotWave8(this);
    const mainPool = fullPoolOf(this).filter(id => id !== MONSTER_TOASTER_CARD_ID && !FORMATION.some(slot => slot.id === id));
    const free = effectiveMinionCap(this) - this.activeBossMinions().length;
    const spawned = this.pendingMinions = [];
    try {
      if (wave === 1) {
        if (!stageGroup(this, wave, bossGuardCard(this.bossInfo.id, wave))) return [];
      } else {
        const scheduled = scheduledCard(this, wave);
        if ((wave === 2 && isTargetBoss(this)) || wave % 7 === 0) {
          if (!stageGroup(this, wave, MONSTER_TOASTER_CARD_ID)) {
            // An existing battery can still hold every legal cell.
            if (!activeCardCount(this, MONSTER_TOASTER_CARD_ID)) return [];
          }
        }
        if (scheduled) {
          const count = scheduled === PHANTOM_FLYING_NINJA_CARD_ID
            ? DIFFICULTY_FLYING_NINJA_COUNT[this.difficulty] ?? 3 : profileOf(this).batch(wave);
          if (!stageGroup(this, wave, scheduled, count, true)) return [];
        }
        const assault = postWorrierAssaultCard(this.bossInfo, wave);
        if (assault && !spawned.length && !stageGroup(this, wave, assault, groupSize(this, assault, wave), true)) return [];
        if (wave % 16 === 0 || (!spawned.length && wave % 3 === 0)) {
          spawnFormation(this, wave, wave % 16 === 0 ? 1 : profileOf(this).batch(wave));
        }
        if (!spawned.length) {
          for (let i = 0; i < mainPool.length; i++) {
            const index = ((this.bossPoolCursor ?? 0) + i) % mainPool.length;
            const id = mainPool[index];
            if (groupSize(this, id, wave) <= free && stageGroup(this, wave, id)) {
              this.bossPoolCursor = (index + 1) % mainPool.length;
              break;
            }
          }
        }
      }
      if (!spawned.length || spawned.length > free) return [];
      const targetSize = Math.min(free, profileOf(this).batch(wave));
      const fillPool = mainPool.length ? mainPool : fullPoolOf(this);
      for (let attempt = 0; attempt < fillPool.length * 2 && spawned.length < targetSize; attempt += 1) {
        const card = chooseCard(this, fillPool, (wave + spawned.length + attempt) % fillPool.length, { avoidActiveStatic: false });
        if (!card) continue;
        const col = bossDeploymentColumn(card);
        const lane = (wave + spawned.length) % 5;
        const cell = bossDeploymentCell(this, card, lane) ?? fallbackCellForCard(this, card, wave, spawned);
        spawnUnit(this, card, cell.lane, cell.col, wave, { forceSpecial: true });
      }
    } finally {
      delete this.pendingMinions;
    }
    this.bossMinionWave = wave;
    for (const unit of spawned) deployMinion(this, unit);
    scheduleSecondBossGroup(this, wave, spawned);
    this.engine.pushLog?.('[' + this.bossInfo.name + ']第' + wave + '批：补充' + spawned.length + '个单位（卡池' + fullPoolOf(this).length + '种）');
    return spawned;
  };

  CoopBossBattle.prototype.tickBossMinions = function tickBossMinionsLatest(dt) {
    if (!this.bossUnit?.alive) return;
    const delayed = drainBossMinionGroups(this);
    if (delayed.length) {
      this.engine.pushLog?.('[' + this.bossInfo.name + ']第' + (this.bossMinionWave || 0) + '波：第二组增援 ' + delayed.length + ' 只');
    }
    const interval = this.getBossMinionInterval();
    this.bossMinionTimer += Math.max(0, Number(dt) || 0);
    while (this.bossMinionTimer + 1e-9 >= interval) {
      this.bossMinionTimer -= interval;
      this.spawnBossMinionBatch();
    }
  };
}
