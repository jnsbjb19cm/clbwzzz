import { BOSS_GROUP_DELAY, bossDeploymentCell, bossCellFree, bossColumns, isBossGuard } from './BossDeployment.js';
// 先建立无头浏览器环境，再动态载入客户端共用战斗引擎。
import { PvpBattle } from './PvpBattle.js';
import { reinforceAdventure } from './AdventureReinforcements.js';
import { snapshotBattleKills } from '../../src/battle/BattleKillStats.js';
import { resetSkillError } from '../../src/systems/ResetSkillEffects.js';
import { sanitizeCustomCardName } from '../../src/core/constants.js';

const { BattleEngine } = await import('../../src/battle/BattleEngine.js');
const { BattleUnit } = await import('../../src/battle/BattleUnit.js');
const { unitAnimPlayer } = await import('../../src/battle/UnitAnimPlayer.js');
const {
  MAX_RESOURCE,
  RESOURCE_REGEN,
  RESOURCE_REGEN_INTERVAL,
  RESOURCE_START,
  calcPlayerHeroHp,
  usesFoodCost,
} = await import('../../src/battle/BattleConfig.js');
const {
  DEFAULT_SKILL_LOADOUT,
  HERO_MP_MAX,
  HERO_MP_REGEN,
  HERO_MP_REGEN_INTERVAL,
  HERO_MP_START,
  SKILL_SLOT_COUNT,
  getSkillCooldownSec,
  getSkillEffect,
  getSkillMpCost, applyManaEconomy,
  isActiveSkillCard,
} = await import('../../src/core/SkillRegistry.js');
const {
  getSkillResolutionDelay,
  getCastVisualDuration,
} = await import('../../src/battle/SkillAnimationConfig.js');
const { BOSS_DIFFICULTY_MULT, getBossById } = await import('../../src/data/bossList.js');

const BLUE_STATIC_COLS = new Set([0, 1, 2, 3, 4]);
const BLUE_MOVABLE_COLS = new Set([0, 1, 2]);
const HIDDEN_ENEMY_BASE_HP = 999_999_999;
// 2026-11-16（用户要求）：海底神殿所有 BOSS 关卡改为「成功抵御 13 波即可」通关。
// 波次在服务端权威结算；BOSS 本体由神殿结界保护，不能提前击杀。
const DEFENSE_BATCHES = Object.freeze({ 简单: 3, 普通: 6, 困难: 9 });
const TEMPLE_COLUMNS = [16, 31, 23, 27, 12, 28, 64, 45, 30, 69, 23, 73];
const TEMPLE_OPENERS = [21, 20, 18, 28, 25, 16, 20, 54, 70, 18, 25, 45, 54];
const TEMPLE_ELITES = { 7: 76, 10: 75, 13: 58 };
const TEMPLE_FLANKS = { boss_shark: 16, boss_lobster: 69, boss_bluebaby: 12, boss_turtle: 27, boss_princess: 31 };

const DEFAULT_BOSS_SKILL_IDS = {
  boss_dot: [539, 538, 522],
  boss_gravo: [522, 538, 523, 527],
  boss_fire: [537, 522, 538],
  boss_forest: [527, 538, 522],
  boss_ice: [503, 522, 537],
};

function round2(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function normalizeInstance(payload = {}) {
  const craftQuality = Math.max(1, Math.min(5, Math.round(Number(payload.craftQuality) || 1)));
  // 与普通 PVE / 权威 PVP 同步：保留真实 8+ 星，只规范为非负整数。
  const strengthLv = Math.max(0, Math.min(12, Math.round(Number(payload.strengthLv ?? payload.star) || 0)));
  return {
    craftQuality,
    strengthLv,
    star: strengthLv,
    customName: sanitizeCustomCardName(payload.customName),
    attributeRoll: payload.attributeRoll && typeof payload.attributeRoll === 'object'
      ? {
          atk: Math.max(-20, Math.min(20, Number(payload.attributeRoll.atk) || 0)),
          hp: Math.max(-20, Math.min(20, Number(payload.attributeRoll.hp) || 0)),
          cd: Math.max(-20, Math.min(20, Number(payload.attributeRoll.cd) || 0)),
        }
      : null,
    awakened: Boolean(payload.awakened),
  };
}

function normalizeSkillLoadout(db, value) {
  const source = Array.isArray(value) ? value : DEFAULT_SKILL_LOADOUT;
  return Array.from({ length: SKILL_SLOT_COUNT }, (_, index) => {
    const id = Number(source[index]);
    if (!Number.isInteger(id) || id <= 0) return null;
    const card = db.getById(id);
    return card && isActiveSkillCard(card) && getSkillEffect(id) ? id : null;
  });
}

function normalizeTarget(effect, target) {
  if (!effect?.needsTarget) return null;
  const lane = Math.floor(Number(target?.lane));
  const col = Math.floor(Number(target?.col));
  if (lane < 0 || lane > 4 || col < 0 || col > 11) throw new Error('技能目标位置无效');
  return { lane, col };
}


function animState(engine, unit) {
  const now = engine.time;
  if (!unit.alive) return 'death';
  if (unit.stunnedUntil && now < unit.stunnedUntil) return 'stun';
  if (unit.frozenUntil && now < unit.frozenUntil) return 'frozen';
  if (unit._forcedAnimState && now < Number(unit._forcedAnimUntil || 0)) return unit._forcedAnimState;
  if (unit._burrowTargetCol != null) return 'underMoving';
  if (unit._aerialLandingRequested || unit._baseLandingRequested) return 'toGround';
  if (unit.attackingBase || (unit._attackAnimUntil && now < unit._attackAnimUntil)) return 'attacking';
  if (unit._jumpUntil && now < unit._jumpUntil) return 'jump';
  if (unit.isFlying?.()) return 'flying';
  if (unit.isMovable?.() && Math.abs(Number(unit.col) - Number(unit._prevRenderX ?? unit.col)) > 0.00001) {
    return 'moving';
  }
  return 'default';
}

export class CoopBossBattle {
  constructor({ roomId, members, db, bossId, difficulty, mode = 'boss', stageId = null, mapId = null }) {
    // 2026-09-11：同一套服务端权威合作战斗同时服务 BOSS 联机与野外冒险(PVE)联机。
    // mode='boss' 走 BOSS 逻辑（默认，保持原有行为不变）；mode='pve' 走关卡波次逻辑。
    this.mode = mode === 'pve' ? 'pve' : 'boss';
    this.roomId = Number(roomId);
    this.db = db;
    this.stageId = Number(stageId) || 1;
    this.mapId = mapId == null ? null : String(mapId);
    this.members = members.map((member) => ({
      userId: Number(member.userId),
      nickname: member.nickname || '玩家',
      level: Math.max(1, Math.floor(Number(member.level) || 1)),
      team: 'blue',
    }));
    this.teamBlue = this.members;
    this.teamRed = [];

    if (this.mode === 'boss') {
      this.bossInfo = getBossById(bossId);
      if (!this.bossInfo) throw new Error('BOSS数据不存在');
      this.difficulty = String(difficulty || this.bossInfo.difficulty || '简单');
      this.difficultyMult = Number(BOSS_DIFFICULTY_MULT[this.difficulty]) || 1;

      this.engine = new BattleEngine(db, 1, [], null, {
        trainingMode: false,
        pvp: false,
      });
      this.engine.onBurrowReturn = (unit) => this.refundBurrowReturn(unit);
      this.engine.pvp = false;
      this.engine.coopBoss = true;
      this.engine.stage = {
        stage_id: 1,
        stage_name: `${this.bossInfo.name}：${this.difficulty}`,
        enemy_name: this.bossInfo.name,
        enemy_res: Number(this.bossInfo.cardId),
        hp: this.teamHeroHp(),
      };
      this.engine.wave.queue = [];
      this.engine.wave.done = true;
      this.engine.wave.totalWaves = 1;
      this.engine.totalWaves = 1;
      this.engine.waveNumber = 1;
      this.engine.heroMaxHp = this.teamHeroHp();
      this.engine.heroHp = this.engine.heroMaxHp;
      this.engine.enemyHeroMaxHp = HIDDEN_ENEMY_BASE_HP;
      this.engine.enemyHeroHp = HIDDEN_ENEMY_BASE_HP;
      this.engine.units = [];
      this.engine.projectiles = [];
      this.engine.floats = [];
      this.engine.status = 'playing';
    } else {
      this.bossInfo = null;
      this.difficulty = null;
      this.difficultyMult = 1;
      // PVE：直接复用客户端战斗引擎，按关卡自动铺波次/基地血量（与单机冒险完全一致）。
      this.engine = new BattleEngine(db, this.stageId, [], null, {
        trainingMode: false,
        pvp: false,
        lootEnabled: true,
      });
      this.engine.onBurrowReturn = (unit) => this.refundBurrowReturn(unit);
      this.engine.pvp = false;
      this.engine.coopBoss = false;
      this.engine.status = 'playing';
    }

    this.playerTalentBonuses = new Map();
    this.engine.__authorityTalentBonusForUser20260912 = (userId) => ({
      bonus: this.playerTalentBonuses.get(Number(userId)) ?? null,
      team: 'blue',
    });
    if (this.mode === 'pve') {
      this.engine.heroMaxHp = this.teamHeroHp();
      this.engine.heroHp = this.engine.heroMaxHp;
    }

    this.resources = new Map();
    this.skillStates = new Map();
    for (const member of this.members) {
      this.resources.set(member.userId, { sun: RESOURCE_START, food: RESOURCE_START });
      this.skillStates.set(member.userId, {
        loadout: normalizeSkillLoadout(db, DEFAULT_SKILL_LOADOUT),
        mp: HERO_MP_START,
        maxMp: HERO_MP_MAX,
        mpTimer: 0,
        cooldowns: {},
        pending: [],
      });
    }

    this.uidSeq = 200000;
    this.resourceTimer = 0;
    this.status = 'playing';
    this.winner = null;
    this.visualEvents = [];
    this.visualEventSeq = 0;
    this.bossSpecialTimer = 0;
    this.bossSpecialCount = 0;
    this.pendingBossSkills = [];
    this.bossMinionTimer = 0;
    this.bossMinionCount = 0;
    // 2026-11-16：defenseWaves > 0 的海底神殿 BOSS 改为「波次防御」通关：
    // 按时推进，出完 13 大波后守住基地并清场获胜；BOSS 只是指挥/技能单位（结界保护）。
    this.defenseWaves = this.mode === 'boss'
      ? Math.max(0, Math.floor(Number(this.bossInfo?.defenseWaves) || 0))
      : 0;
    this.defenseMode = this.defenseWaves > 0;
    this.defense = this.defenseMode
      ? {
          total: this.defenseWaves,
          wave: 0,
          cleared: 0,
          active: false,
          timer: BOSS_GROUP_DELAY[this.difficulty] ?? BOSS_GROUP_DELAY.简单,
          units: [],
          waveTotal: 0,
          batches: DEFENSE_BATCHES[this.difficulty] ?? DEFENSE_BATCHES.简单,
          batch: 0, queue: [], retryIn: 0, done: false,
          shieldLogAt: -999,
        }
      : null;
    if (this.mode === 'boss') {
      this.spawnBoss();
      this.installBossDamageRoute();
    }
  }

  teamHeroHp() {
    return this.members.slice(0, 3).reduce((sum, member) =>
      sum + calcPlayerHeroHp(member.level), 0);
  }

  setPlayerTalentBonus(userId, talentBonus = {}) {
    const id = Number(userId);
    if (!this.teamOf(id)) throw new Error('你不是本房间玩家');
    const previous = this.playerTalentBonuses.get(id) ?? {};
    const bonus = { ...talentBonus };
    this.playerTalentBonuses.set(id, bonus);
    this.engine.__sacredBodyTeamTalents ??= {};
    if (bonus.sacredBody) this.engine.__sacredBodyTeamTalents.player = true;
    const hpDelta = Math.max(0, Number(bonus.hp) || 0)
      - Math.max(0, Number(previous.hp) || 0);
    this.engine.heroMaxHp = Math.max(1, round2(this.engine.heroMaxHp + hpDelta));
    this.engine.heroHp = Math.max(0, Math.min(this.engine.heroMaxHp,
      round2(this.engine.heroHp + hpDelta)));
    return bonus;
  }

  applyPlayerTalent(unit, userId) {
    const bonus = this.playerTalentBonuses.get(Number(userId));
    if (!bonus) return unit;
    unit.__talentBonus20260912 = bonus;
    unit.__talentTeam20260912 = 'blue';
    this.engine.applyTalentCardBonus(unit);
    return unit;
  }

  spawnBoss() {
    if (this.mode !== 'boss') return;
    const card = this.db.getById(Number(this.bossInfo.cardId));
    if (!card) throw new Error(`BOSS卡牌${this.bossInfo.cardId}不存在`);
    const lane = Math.max(0, Math.min(4, Math.floor(Number(this.bossInfo.lane ?? 3))));
    const col = Math.max(0, Math.min(11, Number(this.bossInfo.col ?? 10)));
    const unit = new BattleUnit({ card, lane, col, team: 'enemy' });
    unit.uid = ++this.uidSeq;
    unit.isBoss = true;
    unit.pvpBoss = true;
    unit.bossScale = Math.max(1, Number(this.bossInfo.displayScale) || 4);
    if (this.bossInfo.immobile !== false) {
      unit.moveSpeed = 0;
      unit._bossImmobile = true;
      unit.attackingBase = false;
    }
    unit.maxHp = Math.max(1, round2(Number(this.bossInfo.hp) * this.difficultyMult));
    unit.baseMaxHp = unit.maxHp;
    unit.hp = unit.maxHp;
    unit.atk = Math.max(1, round2(Number(this.bossInfo.atk) * this.difficultyMult));
    unit.atkTimer = Math.max(0.5, Number(this.bossInfo.cd) || 10);
    if (this.defenseMode) {
      // 2026-11-16：技能伤害（如 517 陨石雨走 hitUnit/takeDamage）不经过 damageBase，
      // 必须在这里也拦掉；否则 BOSS 会被技能打死，和「抵御 13 波」的胜负判定冲突。
      unit.__defenseShielded20261116 = true;
      unit.takeDamage = () => {
        this.logDefenseShield();
        return 0;
      };
    }
    this.bossUnit = unit;
    this.engine.units.push(unit);
    this.engine.initUnitSpawnFade?.(unit);
    this.syncBossHud();
  }

  installBossDamageRoute() {
    if (this.mode !== 'boss') return;
    const originalDamageBase = this.engine.damageBase.bind(this.engine);
    this.engine.damageBase = (side, amount) => {
      const damage = Math.max(0, round2(amount));
      const boss = this.bossUnit;
      if (side === 'enemy' && damage > 0 && boss?.alive) {
        // 2026-11-16：海底神殿防御关的目标是抵御 13 波，不是打空 BOSS 血量；
        // BOSS 在神殿结界保护下不可被提前击杀（仍会照常放技能/召唤）。
        if (this.defenseMode) {
          this.logDefenseShield();
          return 0;
        }
        const dealt = round2(boss.takeDamage(damage, this.engine.time));
        if (dealt > 0) {
          // Base damage can come from several sources. The defender's projectile is never the hit effect.
          this.engine.spawnImpactFx?.(boss.lane, boss.col, dealt);
          // BOSS 占位单位只在顶部血条同步扣血，不在占位格飘伤害数字。
          const shown = round2(Math.max(0, Number(boss.lastDamageDealt) > 0 ? boss.lastDamageDealt : dealt));
          this.engine.pushLog?.(`[${boss.name}]-${shown} HP`);
        }
        if (!boss.alive && !boss._deathUntil) this.engine.onUnitDeath(boss);
        this.syncBossHud();
        return dealt;
      }
      return originalDamageBase(side, damage);
    };
  }

  activeBossMinions() {
    return this.engine.units.filter((unit) =>
      unit.alive && unit.team === 'enemy' && unit.pvpBossMinion === true);
  }

  spawnBossMinion() {
    if (this.mode !== 'boss') return null;
    if (!this.bossUnit?.alive) return null;
    const cardIds = Array.isArray(this.bossInfo.minionCardIds)
      ? this.bossInfo.minionCardIds.map(Number).filter((id) => Number.isInteger(id) && id > 0)
      : [];
    if (!cardIds.length) return null;
    const cap = Math.max(1, Math.floor(Number(this.bossInfo.minionCap) || 6));
    if (this.activeBossMinions().length >= cap) return null;

    const cardId = cardIds[this.bossMinionCount % cardIds.length];
    const card = this.db.getById(cardId);
    if (!card) return null;
    const cell = bossDeploymentCell(this, card, this.bossMinionCount % 5);
    if (!cell) return null;
    const {lane, col} = cell;
    const spawnLane = lane;
    const unit = new BattleUnit({ card, lane: spawnLane, col, team: 'enemy' });
    unit.uid = ++this.uidSeq;
    unit.pvpBossMinion = true;
    unit.pvpOwnerUserId = null;
    if (Number(card.id) === 73) {
      unit.moveSpeed = 1;
      unit.moveEvery = 20;
    }
    // BOSS 难度也影响召唤物，但不让小怪属性膨胀到盖过 BOSS 本体。
    const minionMult = 1 + Math.max(0, this.difficultyMult - 1) * 0.5;
    unit.maxHp = Math.max(1, round2(unit.maxHp * minionMult));
    unit.baseMaxHp = unit.maxHp;
    unit.hp = unit.maxHp;
    if (unit.atk > 0) unit.atk = Math.max(1, round2(unit.atk * minionMult));
    this.engine.units.push(unit);
    this.engine.initUnitSpawnFade?.(unit);
    this.engine.pushDeployEffect?.(lane, col, Math.max(1, Number(unit.craftQuality) || 1));
    this.engine.pushLog?.(`[${this.bossInfo.name}]召唤 ${card.name}`);
    this.bossMinionCount += 1;
    this.pushVisualEvent({
      kind: 'boss-summon',
      team: 'red',
      skillId: 0,
      effectKind: 'boss-summon',
      target: { lane, col },
      duration: 0.8,
    });
    return unit;
  }

  tickBossMinions(dt) {
    if (this.mode !== 'boss') return;
    if (!this.bossUnit?.alive) return;
    const interval = Math.max(3, Number(this.bossInfo.minionInterval) || 8);
    this.bossMinionTimer += Math.max(0, Number(dt) || 0);
    while (this.bossMinionTimer + 1e-9 >= interval) {
      this.bossMinionTimer -= interval;
      this.spawnBossMinion();
    }
  }

  // ==================== 2026-11-16 海底神殿「抵御 13 波」 ====================
  defenseRemainingEnemies() {
    if (!this.defenseMode) return 0;
    return this.engine.units.filter((unit) => {
      if (!unit?.alive || unit.team !== 'enemy') return false;
      return unit !== this.bossUnit && !unit.isBoss && !unit.pvpBoss && !unit.bossCommanderOnly;
    }).length;
  }

  /** 防御关里 BOSS 由神殿结界保护：受击不掉血，并提示玩家坚持完 13 波。 */
  logDefenseShield() {
    if (!this.defenseMode) return;
    const now = Number(this.engine.time) || 0;
    if (now < Number(this.defense?.shieldLogAt || 0)) return;
    this.engine.pushLog?.('神殿结界保护着 BOSS：守住基地，抵御 13 大波并消灭全部敌军！');
    if (this.defense) this.defense.shieldLogAt = now + 10;
  }

  /** 兜底：任何绕过 takeDamage 的伤害/状态都不能把防御关 BOSS 判死。 */
  keepDefenseBossAlive() {
    if (!this.defenseMode) return;
    const boss = this.bossUnit;
    if (!boss) return;
    const needsRestore = !boss.alive || boss.hp <= 0 || boss.hp < boss.maxHp;
    if (!needsRestore) return;
    boss.alive = true;
    boss.hp = boss.maxHp;
    boss._deathUntil = 0;
    boss._deathAnimStartedAt = null;
    this.logDefenseShield();
    this.syncBossHud();
  }

  defenseBatchCards(wave, batch) {
    const flank = TEMPLE_FLANKS[this.bossInfo.id] ?? 16;
    const elite = TEMPLE_ELITES[wave];
    if (elite && batch === this.defense.batches) return [flank, elite, flank];
    if (batch === 1) return Array(5).fill(TEMPLE_OPENERS[wave - 1]);
    // 首批是突击队或卫兵时，下一批就架设后排。长波次中段轮换一列远程。
    if ((batch === 2 && [1,4,6,12].includes(wave)) || batch === 6) {
      return Array(5).fill([18,25,54,70][(wave + batch) % 4]);
    }
    if ((batch === 3 && [1,4,6,12].includes(wave)) || (batch === 2 && wave % 3 === 1)) return Array(5).fill(23);
    if (batch === 3 && wave % 3 === 2) return Array(5).fill(flank);
    return Array(5).fill(TEMPLE_COLUMNS[(wave * 5 + batch + flank) % TEMPLE_COLUMNS.length]);
  }

  defenseFormation(wave, batch) {
    const ids = this.defenseBatchCards(wave, batch);
    const elite = ids.length === 3;
    // 敌军朝左进攻。飞鞋怪中路前突两格，两翼依次后撤；忍者走交错阵。
    const columns = elite ? [9, ids[1] === 58 ? 11 : 10, 9]
      : ids[0] === 23 ? [11,10,9,10,11]
      : ids[0] === 12 ? [10,9,10,9,10] : null;
    const card = this.db.getById(ids[0]);
    const preferred = isBossGuard(card) ? 7 : card.moveSpeed > 0 ? 10 : 11;
    const col = columns || preferred === 11 ? null : bossColumns(preferred,card,this)
      .find(c => ids.every((_,lane) => bossCellFree(this,lane,c)));
    return ids.map((id,i) => ({
      wave, id, lane: elite ? i+1 : i, col: columns?.[i] ?? col ?? preferred,
    }));
  }

  spawnDefenseMinion(wave, card, { lane, col }) {
    const spawnLane = lane;
    const unit = new BattleUnit({ card, lane: spawnLane, col, team: 'enemy' });
    unit.uid = ++this.uidSeq;
    unit.pvpBossMinion = true;
    unit.pvpOwnerUserId = null;
    if (Number(card.id) === 73) {
      unit.moveSpeed = 1;
      unit.moveEvery = 20;
    }
    unit.__defenseWave = wave;
    // 难度与波次双重成长：后期波更硬，但不指数膨胀。
    const minionMult = (1 + Math.max(0, this.difficultyMult - 1) * 0.5)
      * (1 + Math.min(0.6, Math.max(0, wave - 1) * 0.04));
    unit.maxHp = Math.max(1, round2(unit.maxHp * minionMult));
    unit.baseMaxHp = unit.maxHp;
    unit.hp = unit.maxHp;
    if (unit.atk > 0) unit.atk = Math.max(1, round2(unit.atk * minionMult));
    this.engine.units.push(unit);
    this.engine.initUnitSpawnFade?.(unit);
    this.engine.pushDeployEffect?.(lane, col, Math.max(1, Number(unit.craftQuality) || 1));
    this.pushVisualEvent({
      kind: 'boss-summon',
      team: 'red',
      skillId: 0,
      effectKind: 'boss-summon',
      target: { lane, col },
      duration: 0.8,
    });
    this.bossMinionCount += 1;
    return unit;
  }

  scheduleDefenseBatch() {
    const d = this.defense;
    if (!d || d.done) return;
    if (!d.wave || d.batch === d.batches) {
      d.wave++;
      d.batch = 0;
      d.active = true;
      d.units = [];
      d.waveTotal = 0;
      this.bossMinionWave = d.wave;
      this.engine.pushLog?.(`⚠️ 海底神殿 第 ${d.wave}/${d.total} 大波敌军来袭！`);
    }
    d.batch++;
    const formation = this.defenseFormation(d.wave, d.batch);
    d.queue.push(...formation);
    d.waveTotal += formation.length;
    this.deployDefenseQueue();
    d.done = d.wave === d.total && d.batch === d.batches;
    if (d.done) {
      d.timer = 0;
      this.engine.defenseCleanup = true;
      this.bossChain = null;
      this.pendingBossSkills = this.pendingBossSkills.filter(cast => Number(cast.skillId) !== 543);
    } else {
      d.timer += BOSS_GROUP_DELAY[this.difficulty] ?? BOSS_GROUP_DELAY.简单;
    }
  }

  deployDefenseQueue() {
    const d = this.defense;
    // 优先保留路线和阵型。固定单位不挤占移动通道，满编时改派本关机动兵。
    // 只重试尚未落地的卡，一个重试周期最多放出一列，避免积压后同时刷满。
    let deployed = 0;
    const blocked = new Set();
    d.queue = d.queue.filter(({ wave, id, lane, col }) => {
      if (deployed >= 5) return true;
      let card = this.db.getById(id);
      const cols = bossColumns(col,card,this);
      let cell = cols.includes(col) && bossCellFree(this,lane,col) ? {lane,col} : null;
      if (!cell) {
        const sameLane = cols.find(c => bossCellFree(this,lane,c));
        if (sameLane != null) cell = {lane,col:sameLane};
      }
      if (!cell && !blocked.has(cols.join())) {
        cell = bossDeploymentCell(this,card,lane);
        if (!cell) blocked.add(cols.join());
      }
      if (!cell && card.moveSpeed <= 0 && id !== 58) {
        card = this.db.getById(TEMPLE_FLANKS[this.bossInfo.id] ?? 16);
        if (!blocked.has('mobile')) {
          cell = bossDeploymentCell(this,card,lane);
          if (!cell) blocked.add('mobile');
        }
      }
      if (!cell) return true;
      const unit = this.spawnDefenseMinion(wave, card, cell);
      if (wave === d.wave) d.units.push(unit);
      deployed++;
      return false;
    });
    d.retryIn = 0.5;
  }

  tickDefenseWaves(dt) {
    const d = this.defense;
    if (!d || this.status !== 'playing' || this.engine.heroHp <= 0) return;
    const elapsed = Math.max(0, Number(dt) || 0);
    d.retryIn -= elapsed;
    if (!d.done) d.timer -= elapsed;
    while (!d.done && d.timer <= 1e-6) this.scheduleDefenseBatch();
    if (d.queue.length && d.retryIn <= 0) this.deployDefenseQueue();

    // 倒计时与存活数量无关。只有最后一批已落地且所有残敌均消灭才结算。
    if (d.queue.length || this.defenseRemainingEnemies()) return;
    if (d.batch === d.batches) d.cleared = d.wave;
    if (!d.done) return;
    d.active = false;
    this.status = 'finished';
    this.winner = 'blue';
    this.engine.status = 'win';
    this.engine.pushLog?.('成功抵御全部神殿波次！');
    this.syncBossHud();
  }

  syncBossHud() {
    if (this.mode !== 'boss') return;
    const boss = this.bossUnit;
    this.engine.enemyHeroMaxHp = boss?.maxHp ?? 1;
    this.engine.enemyHeroHp = boss?.alive ? Math.max(0, boss.hp) : 0;
  }

  teamOf(userId) {
    return this.members.some((member) => member.userId === Number(userId)) ? 'blue' : null;
  }

  resourcesOf(userId) {
    const id = Number(userId);
    if (!this.resources.has(id)) this.resources.set(id, { sun: RESOURCE_START, food: RESOURCE_START });
    return this.resources.get(id);
  }

  publicResources(userId) {
    const resource = this.resourcesOf(userId);
    return { sun: round2(resource.sun), food: round2(resource.food) };
  }

  skillStateOf(userId) {
    const id = Number(userId);
    if (!this.skillStates.has(id)) {
      this.skillStates.set(id, {
        loadout: normalizeSkillLoadout(this.db, DEFAULT_SKILL_LOADOUT),
        mp: HERO_MP_START,
        maxMp: HERO_MP_MAX,
        mpTimer: 0,
        cooldowns: {},
        pending: [],
      });
    }
    return this.skillStates.get(id);
  }

  setSkillLoadout(userId, loadout, maxMp = HERO_MP_MAX) {
    if (!this.teamOf(userId)) throw new Error('你不是本房间玩家');
    const state = this.skillStateOf(userId);
    const wasFull = state.mp >= Number(state.maxMp || HERO_MP_MAX) - 0.001;
    state.loadout = normalizeSkillLoadout(this.db, loadout);
    state.maxMp = Math.max(HERO_MP_MAX, Math.min(500, Math.round(Number(maxMp) || HERO_MP_MAX)));
    state.mp = wasFull ? state.maxMp : Math.min(state.maxMp, state.mp);
    return this.publicSkillState(userId);
  }

  publicSkillState(userId) {
    const state = this.skillStateOf(userId);
    const cooldowns = {};
    for (const skillId of state.loadout.filter(Boolean)) {
      cooldowns[skillId] = round2(state.cooldowns[skillId] ?? 0);
    }
    return {
      loadout: [...state.loadout],
      mpDiscounts: {...state.mpDiscounts},
      thunderCellDiscountPending: {...(state.thunderCellDiscountPending ?? {})},
      mp: round2(state.mp),
      maxMp: round2(state.maxMp),
      cooldowns,
    };
  }

  deployCost(card) {
    const amount = Math.max(0, Number(card.cost) || 0);
    return usesFoodCost(card) ? { sun: 0, food: amount } : { sun: amount, food: 0 };
  }

  refundBurrowReturn(unit) {
    if (!unit?._burrowRefundPending || unit._burrowRefunded) return false;
    const ownerUserId = Number(unit.pvpOwnerUserId);
    const resource = this.resources.get(ownerUserId);
    const card = this.db.getById(Number(unit.cardId));
    if (!resource || !card) return false;
    const refund = this.deployCost(card);
    resource.sun = Math.min(MAX_RESOURCE, resource.sun + refund.sun);
    resource.food = Math.min(MAX_RESOURCE, resource.food + refund.food);
    unit._burrowRefundPending = false;
    unit._burrowRefunded = true;
    return true;
  }

  deploy(userId, payload = {}) {
    const error = resetSkillError(this.engine, 0, 'player');
    if (error) throw new Error(error);
    if (this.status !== 'playing') throw new Error('战斗已结束');
    if (!this.teamOf(userId)) throw new Error('你不是本房间玩家');
    const lane = Math.floor(Number(payload.lane));
    const col = Math.floor(Number(payload.col));
    if (lane < 0 || lane > 4 || col < 0 || col > 11) throw new Error('放置位置无效');

    const card = this.db.getById(Number(payload.cardId));
    if (!card || card.isActiveSkill?.() || Number(card.type) === 4) {
      throw new Error('卡牌不存在或不能直接部署');
    }
    const movable = Number(card.moveSpeed) > 0;
    if (!(movable ? BLUE_MOVABLE_COLS : BLUE_STATIC_COLS).has(col)) {
      throw new Error(movable ? '可移动卡牌只能放在己方靠基地3列' : '不可移动卡牌只能放在己方5列');
    }

    const ownFixed = this.engine.getUnitsAt(lane, col).some((unit) =>
      unit.alive && unit.team === 'player' && !unit.isMovable?.());
    if (!movable && ownFixed) throw new Error('该格已有己方不可移动单位');

    const resource = this.resourcesOf(userId);
    const cost = this.deployCost(card);
    if (resource.sun < cost.sun || resource.food < cost.food) {
      const name = cost.food > 0 ? '食物' : '阳光';
      const amount = cost.food > 0 ? cost.food : cost.sun;
      throw new Error(`${name}不足(需要 ${amount})`);
    }
    resource.sun -= cost.sun;
    resource.food -= cost.food;

    const unit = new BattleUnit({ card, lane, col, team: 'player', instance: normalizeInstance(payload) });
    unit.uid = ++this.uidSeq;
    unit.pvpOwnerUserId = Number(userId);
    this.applyPlayerTalent(unit, userId);
    this.engine.initUnitSpawnFade?.(unit);
    this.engine.units.push(unit);
    this.engine.pushDeployEffect?.(lane, col, unit.craftQuality);
    return { unit: this.publicUnit(unit), resources: this.publicResources(userId) };
  }

  castSkill(userId, payload = {}) {
    const error = resetSkillError(this.engine, payload.skillId, 'player');
    if (error) throw new Error(error);
    if (this.status !== 'playing') throw new Error('战斗已结束');
    if (!this.teamOf(userId)) throw new Error('你不是本房间玩家');
    const skillId = Number(payload.skillId);
    const state = this.skillStateOf(userId);
    if (!state.loadout.includes(skillId)) throw new Error('该技能未装备');
    const card = this.db.getById(skillId);
    const effect = getSkillEffect(skillId);
    if (!card || !isActiveSkillCard(card) || !effect) throw new Error('技能无效');
    const target = normalizeTarget(effect, payload.target);
    const mpCost = getSkillMpCost(card, state.mpDiscounts, state);
    if (state.mp < mpCost) throw new Error(`MP不足(需要 ${mpCost})`);
    const cooldown = Number(state.cooldowns[skillId]) || 0;
    if (cooldown > 0) throw new Error(`技能冷却中(${Math.ceil(cooldown)}秒)`);

    const economy = applyManaEconomy(state, this.playerTalentBonuses.get(Number(userId)), state.loadout, skillId, effect);
    state.mp -= mpCost;
    state.cooldowns[skillId] = getSkillCooldownSec(card) + economy.extraCooldown;
    const duration = getCastVisualDuration(skillId, economy.effect);
    const applyAt = this.engine.time + getSkillResolutionDelay(skillId, 0.9);
    const cast = { userId: Number(userId), skillId, card, effect: economy.effect, target, applyAt };
    if (applyAt <= this.engine.time) this.applyPlayerSkill(cast);
    else state.pending.push(cast);
    const event = this.pushVisualEvent({
      kind: 'skill',
      userId: Number(userId),
      team: 'blue',
      skillId,
      effectKind: effect.kind,
      target,
      duration,
    });
    return {
      ...event,
      applyAt: round2(applyAt),
      skill: this.publicSkillState(userId),
    };
  }

  pushVisualEvent({ kind, userId = null, team, skillId, effectKind, target = null, duration = 0.9 }) {
    const event = {
      id: ++this.visualEventSeq,
      kind,
      userId,
      team,
      skillId: Number(skillId),
      effectKind,
      target: target ? { ...target } : null,
      startedAt: round2(this.engine.time),
      duration: round2(duration),
      repeatCount: Number(skillId) === 517 ? 2 : 1,
      direction: team === 'red' ? -1 : 1,
    };
    this.visualEvents.push(event);
    if (this.visualEvents.length > 64) this.visualEvents.splice(0, this.visualEvents.length - 64);
    return event;
  }

  applyPlayerSkill(cast) {
    this.engine.skills.applyEffect(cast.skillId, cast.effect, cast.target, cast.card);
  }

  tickPlayerStates(dt) {
    for (const state of this.skillStates.values()) {
      state.mpTimer += dt;
      while (state.mpTimer >= HERO_MP_REGEN_INTERVAL) {
        state.mpTimer -= HERO_MP_REGEN_INTERVAL;
        state.mp = Math.min(state.maxMp, state.mp + HERO_MP_REGEN);
      }
      for (const skillId of Object.keys(state.cooldowns)) {
        state.cooldowns[skillId] = Math.max(0, state.cooldowns[skillId] - dt);
      }
      const waiting = [];
      for (const cast of state.pending) {
        if (this.engine.time + 1e-6 >= cast.applyAt) this.applyPlayerSkill(cast);
        else waiting.push(cast);
      }
      state.pending = waiting;
    }
  }

  tickResources(dt) {
    this.resourceTimer += dt;
    const interval = this.engine.stage?.adventure ? 1 : RESOURCE_REGEN_INTERVAL;
    while (this.resourceTimer >= interval) {
      this.resourceTimer -= interval;
      for (const resource of this.resources.values()) {
        resource.sun = Math.min(MAX_RESOURCE, resource.sun + RESOURCE_REGEN);
        resource.food = Math.min(MAX_RESOURCE, resource.food + RESOURCE_REGEN);
      }
    }
  }

  castBossSpecial(chainId = null) {
    if (this.mode !== 'boss') return;
    const boss = this.bossUnit;
    if (!boss?.alive) return;
    const configured = Array.isArray(this.bossInfo.skillIds) ? this.bossInfo.skillIds : [];
    const skillIds = configured.length >= 2
      ? configured.map(Number).filter((id) => getSkillEffect(id))
      : (DEFAULT_BOSS_SKILL_IDS[this.bossInfo.id] ?? [527, 538, 522]);
    const skillId = chainId ?? skillIds[this.bossSpecialCount % skillIds.length];
    // 给客户端一个明确的施法窗口，树妖等立绘可做轻微身体动作。
    boss._bossCastStartedAt = Number(this.engine.time) || 0;
    boss._bossCastUntil = boss._bossCastStartedAt + 1.35;
    const effect = getSkillEffect(skillId) ?? {};
    const duration = getCastVisualDuration(skillId, effect);
    const players = this.engine.units.filter((unit) => unit.alive && unit.team === 'player');
    let target = null;

    if ((skillId === 523 || skillId === 533 || skillId === 534 || skillId === 535 || skillId === 536) && players.length) {
      if (skillId === 535 || skillId === 536) {
        const lanePower = new Map();
        for (const unit of players) {
          lanePower.set(unit.lane, (lanePower.get(unit.lane) || 0) + Math.max(0, Number(unit.atk) || 0));
        }
        const ranked = [...lanePower].sort((a, b) => b[1] - a[1] || a[0] - b[0]);
        const previous = Number(boss._lastIceWheelLane);
        const preferred = skillId === 536 && ranked.length > 1
          ? (ranked.find(([lane]) => lane !== previous) || ranked[0])
          : ranked[0];
        target = { lane: preferred?.[0] ?? 2, col: 2 };
        boss._lastIceWheelLane = target.lane;
      } else {
        const laneCounts = new Map();
        for (const unit of players) laneCounts.set(unit.lane, (laneCounts.get(unit.lane) || 0) + 1);
        const lane = [...laneCounts].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];
        target = { lane, col: 2 };
      }
    }

    // 安娜预判覆盖人数最多的完整 4×5 区域。施法后落点固定，允许移动躲避。
    if (skillId === 530 && this.bossInfo.id === 'boss_ice') {
      let best = -1;
      for (let top = 0; top <= 5 - effect.lanes; top++) {
        for (let left = 0; left <= 12 - effect.cols; left++) {
          const hits = players.filter(unit => {
            const col = this.engine.getUnitGridCol(unit);
            return unit.lane >= top && unit.lane < top + effect.lanes && col >= left && col < left + effect.cols;
          }).length;
          if (hits <= best) continue;
          best = hits;
          target = { lane: top + effect.laneOffset, col: left + effect.colOffset };
        }
      }
    }

    // 沃里尔的雷鸣之箭：从全屏改为单格，选取玩家最多的线路中血量最高的单位所在格。
    if (skillId === 527 && players.length) {
      const laneCounts = new Map();
      for (const unit of players) laneCounts.set(unit.lane, (laneCounts.get(unit.lane) || 0) + 1);
      const lane = [...laneCounts].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];
      const focus = players
        .filter((unit) => unit.lane === lane)
        .sort((a, b) => Number(b.maxHp) - Number(a.maxHp) || Number(a.uid) - Number(b.uid))[0];
      target = { lane, col: Math.max(0, Math.min(11, Math.round(Number(focus?.col) || 0))) };
    }

    if (this.bossInfo.region === 'temple' && effect.needsTarget && !target) {
      const focus = players.reduce((best, unit) => !best || unit.hp > best.hp ? unit : best, null);
      target = { lane: focus?.lane ?? 2, col: Math.round(focus?.col ?? 2) };
    }

    // 多特释放技能时播放剧毒巫师的特殊施法动作（secondAttackStatus）。
    if (this.bossInfo.id === 'boss_dot') {
      const rawDuration = unitAnimPlayer.animDurationOf(boss.res, 'secondAttackStatus', 1.2);
      const animDuration = Math.min(1.2, Math.max(0.6, Number(rawDuration) || 1.2));
      unitAnimPlayer.triggerState(boss, this.engine, 'secondAttackStatus', animDuration);
    }
    this.pushVisualEvent({
      kind: 'boss-skill',
      team: 'red',
      skillId,
      effectKind: effect.kind ?? 'boss-skill',
      target,
      duration,
    });
    if (chainId == null) {
      this.bossSpecialCount += 1;
      const follow = {539:538, 557:538, 503:537, 535:523}[skillId];
      if (follow) this.bossChain = {skillId:follow, at:this.engine.time + duration};
    }
    const delay = getSkillResolutionDelay(skillId, 0.9);
    if (delay > 0) {
      this.pendingBossSkills.push({ skillId, effect, target, applyAt: this.engine.time + delay });
      return;
    }
    this.resolveBossSkill(skillId, effect, target);
  }

  resolveBossSkill(skillId, effect, target) {
    const boss = this.bossUnit;
    if (!boss?.alive) return;
    if (this.bossInfo.region === 'temple') {
      PvpBattle.prototype.withTeamPerspective.call(this, 'red', () => {
        const previousSide = this.engine.__pvpActiveSkillSide;
        this.engine.__pvpActiveSkillSide = 'enemy';
        try {
          this.engine.skills.applyEffect(skillId, effect, target, this.db.getById(skillId));
        } finally {
          this.engine.__pvpActiveSkillSide = previousSide;
        }
      });
      return;
    }
    const players = this.engine.units.filter(unit => unit.alive && unit.team === 'player');
    if (skillId === 530 && this.bossInfo.id === 'boss_ice' && target) {
      const damage = 50; // 安娜的波涛在所有难度下固定为每个目标 50 点。
      const top = target.lane - effect.laneOffset;
      const left = target.col - effect.colOffset;
      for (const unit of players) {
        const col = this.engine.getUnitGridCol(unit);
        if (unit.lane >= top && unit.lane < top + effect.lanes && col >= left && col < left + effect.cols) {
          this.engine.skills.hitUnit(unit, damage);
        }
      }
      return;
    }
    if (skillId === 503) {
      const freezeSec = this.difficulty === '普通' ? 3 : effect.freezeSec;
      const slowSec = this.difficulty === '普通' ? 4 : effect.slowSec;
      for (const unit of players) {
        if (this.engine.isDebuffImmune(unit)) continue;
        unit.frozenUntil = Math.max(Number(unit.frozenUntil) || 0, this.engine.time + freezeSec);
        unit.slowedUntil = Math.max(Number(unit.slowedUntil) || 0, this.engine.time + freezeSec + slowSec);
        unit.slowAtkFactor = 0.5;
        unit.slowMoveFactor = 0.45;
      }
      return;
    }
    if (skillId === 537) {
      const firebirdDamage = this.difficulty === '普通' ? 35 : effect.damage;
      for (const unit of players) {
        this.engine.skills.hitUnit(unit, firebirdDamage * this.difficultyMult);
        if (!unit.alive || this.engine.isDebuffImmune(unit)) continue;
        unit.dots ??= [];
        unit.dots.push({
          kind: 'burn',
          dps: effect.burnDps * this.difficultyMult,
          every: 1,
          until: this.engine.time + effect.burnSec,
        });
      }
      return;
    }
    if (skillId === 539) {
      for (const unit of players) {
        if (this.engine.isDebuffImmune(unit)) continue;
        unit.dots ??= [];
        unit.dots.push({
          kind: 'curse',
          dps: effect.dps * this.difficultyMult,
          every: 1,
          until: this.engine.time + effect.duration,
        });
        unit.damageTakenBonus = Math.max(
          Number(unit.damageTakenBonus) || 0,
          effect.vulnerability,
        );
        unit.damageTakenBonusUntil = this.engine.time + effect.duration;
      }
      return;
    }
    if (skillId === 538) {
      for (const unit of [boss, ...this.activeBossMinions()]) {
        const healed = unit.heal((unit === boss ? 70 : effect.amount) * this.difficultyMult);
        if (healed > 0 && unit !== boss) this.engine.spawnFloat(unit.lane, unit.col, healed);
        unit.hots ??= [];
        unit.hots.push({
          amount: effect.hotAmount * this.difficultyMult,
          every: effect.hotEvery,
          nextAt: this.engine.time + effect.hotEvery,
          until: this.engine.time + effect.duration,
        });
      }
      return;
    }
    if (skillId === 522 || skillId === 541) {
      for (const unit of this.activeBossMinions()) {
        unit.tempAtkBonus = Math.max(Number(unit.tempAtkBonus) || 0, effect.amount * this.difficultyMult);
        unit.atkBuffUntil = Math.max(
          Number(unit.atkBuffUntil) || 0,
          this.engine.time + effect.duration,
        );
      }
      return;
    }
    if (skillId === 533 || skillId === 534 || skillId === 535 || skillId === 536) {
      const damage = skillId === 536 ? 45 : effect.damage;
      for (const unit of players.filter((entry) => entry.lane === target?.lane)) {
        this.engine.skills.hitUnit(unit, damage * this.difficultyMult);
      }
      return;
    }
    if (skillId === 540) {
      for (const unit of this.activeBossMinions()) {
        unit.tempAsMsUntil = Math.max(Number(unit.tempAsMsUntil) || 0, this.engine.time + (effect.duration ?? 10));
        unit.asMsSpeedUp = Number(effect.asMsSpeedUp) || 1.1;
        unit.asMsAtkMult = Number(effect.asMsAtkMult) || 0.9;
      }
      return;
    }
    if (skillId === 558) {
      for (const unit of players) {
        this.engine.skills.hitUnit(unit, (Number(effect.damage) || 10) * this.difficultyMult);
      }
      return;
    }
    if (skillId === 527) {
      // 沃里尔的雷鸣之箭：单格 80 点伤害（基础值 80 × 难度倍率）。
      if (target == null) return;
      const damage = 80 * this.difficultyMult;
      for (const unit of players.filter((entry) => entry.lane === target.lane
        && Math.round(Number(entry.col) || 0) === target.col)) {
        this.engine.skills.hitUnit(unit, damage);
      }
      return;
    }
  }

  tickPendingBossSkills() {
    if (this.mode !== 'boss') return;
    if (!this.pendingBossSkills.length) return;
    const waiting = [];
    for (const cast of this.pendingBossSkills) {
      if (this.engine.time + 1e-6 < cast.applyAt) {
        waiting.push(cast);
        continue;
      }
      this.resolveBossSkill(cast.skillId, cast.effect, cast.target);
    }
    this.pendingBossSkills = waiting;
  }

  getBossSkillInterval() {
    return this.mode === 'boss' ? (this.bossSpecialCount === 0 ? 70 : 35) : Infinity;
  }

  tick(dt) {
    if (this.status !== 'playing') return;
    const step = Math.max(0, Number(dt) || 0);
    // 2026-09-11：PVE 联机——敌人波次/基地血量完全交给引擎，按「打爆敌方基地=胜 / 己方基地=负」结算。
    if (this.mode === 'pve') {
      this.engine.status = 'playing';
      this.engine.tick(step);
      reinforceAdventure(this);
      this.tickPlayerStates(step);
      this.tickResources(step);
      if (this.engine.heroHp <= 0) {
        this.status = 'finished';
        this.winner = 'red';
        this.engine.status = 'lose';
      } else if (this.engine.enemyHeroHp <= 0) {
        this.status = 'finished';
        this.winner = 'blue';
        this.engine.status = 'win';
      } else {
        this.status = 'playing';
        this.engine.status = 'playing';
      }
      this.collectExpiredLoot();
      return;
    }
    // 敌方“基地”只是命中入口；damageBase(enemy) 已被重定向到真实 BOSS 实体。
    this.engine.enemyHeroHp = HIDDEN_ENEMY_BASE_HP;
    this.engine.enemyHeroMaxHp = HIDDEN_ENEMY_BASE_HP;
    this.engine.status = 'playing';
    this.engine.tick(step);
    if (this.defenseMode) this.keepDefenseBossAlive();
    this.tickPlayerStates(step);
    this.tickPendingBossSkills();
    if (this.bossChain && this.engine.time >= this.bossChain.at) {
      const {skillId} = this.bossChain;
      this.bossChain = null;
      this.castBossSpecial(skillId);
    }
    this.tickResources(step);
    if (this.defenseMode) this.tickDefenseWaves(step);
    else this.tickBossMinions(step);

    this.bossSpecialTimer += step;
    const interval = this.getBossSkillInterval();
    if (!this.defense?.done && this.bossSpecialTimer >= interval) {
      this.bossSpecialTimer %= interval;
      this.castBossSpecial();
    }

    if (this.defenseMode) {
      // 防御关：赢 = 13 波全部抵御（由 tickDefenseWaves 置 finished）；输 = 基地被打穿。
      if (this.status === 'finished') {
        this.engine.status = this.winner === 'blue' ? 'win' : 'lose';
      } else if (this.engine.heroHp <= 0) {
        this.status = 'finished';
        this.winner = 'red';
        this.engine.status = 'lose';
      } else {
        this.status = 'playing';
        this.engine.status = 'playing';
      }
    } else if (!this.bossUnit?.alive || this.bossUnit.hp <= 0) {
      this.status = 'finished';
      this.winner = 'blue';
      this.engine.status = 'win';
    } else if (this.engine.heroHp <= 0) {
      this.status = 'finished';
      this.winner = 'red';
      this.engine.status = 'lose';
    } else {
      this.status = 'playing';
      this.engine.status = 'playing';
    }
    this.collectExpiredLoot();
    this.syncBossHud();
  }

  publicUnit(unit) {
    const state = animState(this.engine, unit);
    const now = Number(this.engine.time) || 0;
    return {
      uid: unit.uid,
      cardId: unit.cardId,
      res: unit.res,
      team: unit.team,
      lane: unit.lane,
      col: unit.col,
      hp: round2(unit.hp),
      maxHp: round2(unit.maxHp),
      atk: round2(unit.atk),
      craftQuality: unit.craftQuality,
      strengthLv: unit.strengthLv,
      customName: unit.customName || null,
      alive: unit.alive !== false,
      debuffImmuneUntil: round2(unit.debuffImmuneUntil || 0),
      ...(unit.slowedUntil > 0 ? { slowAtkFactor: unit.slowAtkFactor ?? 0.5, slowMoveFactor: unit.slowMoveFactor ?? 0.45 } : {}),
      ...(unit.resetTorrentUntil > 0 ? { resetTorrentUntil: round2(unit.resetTorrentUntil) } : {}),
      slowedUntil: round2(unit.slowedUntil),
      frozenUntil: round2(unit.frozenUntil),
      stunnedUntil: round2(unit.stunnedUntil),
      dots: (Array.isArray(unit.dots) ? unit.dots : [])
        .filter((dot) => Number(dot?.until) > now)
        .map((dot) => ({
          kind: String(dot.kind ?? ''),
          dps: round2(dot.dps),
          every: round2(dot.every),
          until: round2(dot.until),
        })),
      ...(unit._rebirthUntil != null ? { rebirthUntil: round2(unit._rebirthUntil) } : {}),
      deathStartedAt: unit._deathAnimStartedAt == null ? null : round2(unit._deathAnimStartedAt),
      deathUntil: unit._deathUntil == null ? null : round2(unit._deathUntil),
      ...(unit._mineDetonated ? { mineDetonated: true } : {}),
      ownerUserId: unit.pvpOwnerUserId ?? null,
      state,
      animState: state,
      animUntil: round2(Math.max(
        Number(unit._attackAnimUntil) || 0,
        Number(unit._jumpUntil) || 0,
        Number(unit._forcedAnimUntil) || 0,
        Number(unit.stunnedUntil) || 0,
        Number(unit.frozenUntil) || 0,
      )),
      attackToken: Math.round(Number(unit._attackInstanceTokenTime ?? unit._attackAnimUntil ?? 0) * 1000),
      jumpToken: Math.round(Number(unit._jumpUntil || 0) * 1000),
      forcedToken: Math.round(Number(unit._forcedAnimUntil || 0) * 1000),
      burrowTargetCol: unit._burrowTargetCol ?? null,
      burrowEmerged: Boolean(unit._burrowEmerged),
      burrowReturning: Boolean(unit._burrowReturning),
      burrowFacingReversed: Boolean(unit._burrowFacingReversed),
      aerialWasFlying: Boolean(unit._aerialWasFlying),
      aerialLandingRequested: Boolean(unit._aerialLandingRequested),
      baseLandingRequested: Boolean(unit._baseLandingRequested),
      aerialLanded: Boolean(unit._aerialLanded),
      aerialLandingUntil: round2(unit._aerialLandingUntil),
      aerialLandingStartedAt: round2(unit._aerialLandingStartedAt),
      jumpedOnce: Boolean(unit._jumpedOnce),
      attackingBase: Boolean(unit.attackingBase),
      boss: Boolean(unit.isBoss || unit.pvpBoss),
      bossCommanderOnly: unit.bossCommanderOnly === true,
      bossScale: unit.isBoss || unit.pvpBoss ? Math.max(1, Number(unit.bossScale) || Number(this.bossInfo?.displayScale) || 4) : 1,
      bossMinion: Boolean(unit.pvpBossMinion),
      bossCastStartedAt: Number(unit._bossCastStartedAt) || 0,
      bossCastUntil: Number(unit._bossCastUntil) || 0,
    };
  }

  /**
   * 2026-09-11：PVE 联机的共享掉落拾取（每个玩家各自拾取一份，真正的发放由客户端
   * /player/stage-result 按「各自结算」入库）。BOSS 没有掉落，不受影响。
   */
  collectExpiredLoot() {
    for (const drop of this.engine.lootDrops ?? []) {
      if (!drop.collected && (this.status === 'finished' || this.engine.time - drop.createdAt >= 5)) {
        drop.collected = true;
        drop.collectedAt = this.engine.time;
      }
    }
  }

  collectLootDrop(userId, dropId) {
    if (!['pve', 'boss'].includes(this.mode)) throw new Error('该战斗不支持拾取掉落');
    if (!this.teamOf(userId)) throw new Error('你不是本房间玩家');
    const drop = (this.engine.lootDrops ?? []).find((entry) => Number(entry.id) === Number(dropId));
    if (!drop) throw new Error('掉落不存在或已被拾取');
    const id = Number(userId);
    drop.collectedBy ??= [];
    if (!drop.collectedBy.includes(id)) drop.collectedBy.push(id);
    return { ...drop, recipientUserId:id, recipientNickname:this.members.find(m => Number(m.userId) === id)?.nickname };

  }

  /** 2026-09-11：PVE 联机快照（关卡/波次/双方基地血量），客户端按同一套 applySnapshot 渲染。 */
  pveSnapshot(now) {
    const stage = this.engine.stage ?? {};
    return {
      mode: 'pve',
      killCountsByTeam: snapshotBattleKills(this.engine),
      t: round2(now),
      status: this.status,
      winner: this.winner,
      title: String(stage.stage_name ?? '冒险'),
      stage: {
        id: Number(stage.stage_id) || this.stageId,
        name: String(stage.stage_name ?? ''),
        enemyRes: Number(stage.enemy_res) || null,
        hp: Number(stage.hp) || 0,
        mapId: this.mapId,
      },
      wave: {
        number: Number(this.engine.waveNumber) || 0,
        // 冒险是无尽波次(Infinity)，JSON 会变成 null —— 统一用 null 表示「无限」，客户端显示 ∞。
        total: Number.isFinite(Number(this.engine.totalWaves)) ? Number(this.engine.totalWaves) : null,
      },
      heroHp: {
        blue: round2(this.engine.heroHp),
        red: round2(this.engine.enemyHeroHp),
      },
      heroMaxHp: {
        blue: round2(this.engine.heroMaxHp),
        red: round2(this.engine.enemyHeroMaxHp),
      },
      players: this.members.map((member) => ({ ...member })),
      units: this.engine.units
        .filter((unit) => unit.alive || (unit._deathUntil && now < unit._deathUntil))
        .map((unit) => this.publicUnit(unit)),
      lootDrops: (this.engine.lootDrops ?? []).map((drop) => ({ ...drop })),
      logs: this.engine.logs?.slice(-5) ?? this.engine.log?.slice(-5) ?? [],
      visualEvents: this.visualEvents.filter(
        (event) => now - Number(event.startedAt || 0) <= Math.max(5, Number(event.duration || 0) + 1),
      ),
      coopPveVersion: 'coop-pve-v1',
    };
  }

  snapshot() {
    this.syncBossHud();
    const now = Number(this.engine.time) || 0;
    if (this.mode === 'pve') return this.pveSnapshot(now);
    return {
      mode: 'boss',
      killCountsByTeam: snapshotBattleKills(this.engine),
      t: round2(now),
      status: this.status,
      winner: this.winner,
      title: this.defenseMode
        ? `${this.bossInfo.name}：${this.difficulty} · 抵御${this.defense.total}波`
        : `${this.bossInfo.name}：${this.difficulty}`,
      boss: {
        id: this.bossInfo.id,
        name: this.bossInfo.name,
        difficulty: this.difficulty,
        cardId: Number(this.bossInfo.cardId),
        hp: round2(this.bossUnit?.hp ?? 0),
        maxHp: round2(this.bossUnit?.maxHp ?? 1),
        atk: round2(this.bossUnit?.atk ?? 0),
        lane: Number(this.bossUnit?.lane ?? this.bossInfo.lane ?? 3),
        col: Number(this.bossUnit?.col ?? this.bossInfo.col ?? 10),
        displayScale: Math.max(1, Number(this.bossInfo.displayScale) || 4),
        castStartedAt: Number(this.bossUnit?._bossCastStartedAt) || 0,
        castUntil: Number(this.bossUnit?._bossCastUntil) || 0,
      },
      heroHp: {
        blue: round2(this.engine.heroHp),
        red: round2(this.bossUnit?.hp ?? 0),
      },
      // 2026-11-16：海底神殿「抵御 13 波」进度（非防御关为 null）。
      defense: this.defenseMode ? {
        mode: 'waves',
        total: this.defense.total,
        wave: this.defense.wave,
        cleared: this.defense.cleared,
        active: Boolean(this.defense.active),
        remaining: this.defenseRemainingEnemies(),
        waveTotal: Math.max(0, Number(this.defense.waveTotal) || 0),
        batch: this.defense.batch,
        batches: this.defense.batches,
        pending: this.defense.queue.length,
        done: this.defense.done,
        nextIn: Math.max(0, round2(this.defense.timer)),
        shielded: true,
      } : null,
      players: this.members.map((member) => ({ ...member })),
      units: this.engine.units
        .filter((unit) => unit.alive || (unit._deathUntil && now < unit._deathUntil))
        .map((unit) => this.publicUnit(unit)),
      lootDrops: (this.engine.lootDrops ?? []).map((drop) => ({ ...drop })),
      logs: this.engine.logs?.slice(-5) ?? this.engine.log?.slice(-5) ?? [],
      visualEvents: this.visualEvents.filter(
        (event) => now - Number(event.startedAt || 0) <= Math.max(5, Number(event.duration || 0) + 1),
      ),
      coopBossVersion: 'coop-boss-v2',
    };
  }
}
