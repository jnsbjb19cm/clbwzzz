import {
  BATTLE_LOOT_DROP_CAP,
  COLS,
  ENEMY_BASE_FRAC,
  ENEMY_GRID_EDGE_FRAC,
  ENEMY_MOVABLE_MIN_COL,
  HAND_SLOT_COUNT,
  LANES,
  ENEMY_PLACE_MAX,
  ENEMY_PLACE_MIN,
  MAX_RESOURCE,
  MELEE_CONTACT_COL_DISTANCE,
  PLAYER_BASE_FRAC,
  PLAYER_GRID_EDGE_FRAC,
  PLAYER_MOVABLE_MAX_COL,
  PLAYER_PLACE_MAX,
  PLAYER_PLACE_MIN,
  RESOURCE_REGEN,
  RESOURCE_REGEN_INTERVAL,
  RESOURCE_START,
  STARTER_DECK,
  TICK_INTERVAL,
  TRAINING_ENEMY_BASE_HP,
  TRAINING_PLAYER_BASE_HP,
  TRAINING_RESOURCE,
  calcHeroHp,
  calcPlayerHeroHp,
  canPlayerPlaceCol,
  canUnitHitBase,
  getAttackCooldown,
  unitSlowRate,
  getMoveColPerSec,
  getProjectileHitFrac,
  getUnitMoveBucket,
  markFirstAttackTriggered,
  normalDropChanceForQuality,

  roundBattleAmount,
  usesFoodCost,
} from './BattleConfig.js';
import { audio } from '../core/AudioManager.js';
import { formatCraftCardName } from '../core/constants.js';
import { BattleSkillSystem } from '../systems/BattleSkillSystem.js';
import {
  HERO_MP_REGEN,
  HERO_MP_REGEN_INTERVAL,
  HERO_MP_START,
} from '../core/SkillRegistry.js';
import { BattleUnit } from './BattleUnit.js';
import {
  canUnitAttackTargetLayer,
  getUnitAttackLayerMask,
  projectileCanHitTargetLayer,
} from './CombatLayerRules.js';
import { skipsNeutralPrimary, Projectile, resolveProjectileHit } from './Projectile.js';
import { unitAnimPlayer } from './UnitAnimPlayer.js';
import { WaveManager } from './WaveManager.js';
import { attackColdBrew, COLD_BREW_CARD_ID } from './ColdBrewMachine.js';
import { calculateCardStats, ceilCardStat } from './CardStatFormula.js';
import { adventurePlacementCells, adventureQuality, ADVENTURE_ENEMY_HP_SCALE, adventureBaseHp } from '../data/AdventureCampaign.js';
import { adventureReinforceAliveCap, adventureFieldSchedule } from '../data/AdventureStageDesign.js';
import { getCardTraits, getAttackPattern, isSuicideCard } from '../core/CardTraitRegistry.js';
import { collectSelfCenteredTargets } from './SelfCenteredTargeting.js';
import { TALENT_NODE_MAP } from '../core/TalentRegistry.js';
import { recordBattleKill } from './BattleKillStats.js';

/**
 * 怪物吸尘器(34)（2026-09-12 要求）：
 *   - 放下后 3 秒才可以吸入（放置 CD）
 *   - 吞下后进入 56 秒消化期：期间**保持膨胀姿态**、不能攻击、不能再吞
 *   - 消化完毕播放"完毕"动画（素材里有 `digestEnd` 就播它）并回到待机
 */
const SWALLOW_READY_DELAY = 3;
// 2026-10-11 ：怪物吸尘器消化时间 25 秒 → **56 秒**
// 2026-10-12 ：怪物吸尘器吸收时间应为 58s（此前 56s）
const SWALLOW_DIGEST_SECONDS = 58;
/** attacking 动画里身体最鼓的那一帧（像素统计：default 平均 4684 → 第 35 帧 5812 ≈ +24% 峰值） */
const SWALLOW_PUFF_FRAME = 35;
/** 空中"碰到"的判定距离（格）：两个非自爆飞行单位最多互相靠到 ~1.0 格 */
const AERIAL_CONTACT_COLS = 1.02;
/** 自爆卡(40 飞行水蜜桃 / 61 黑铁土豆雷 / 65 热血火龙果)借用的爆炸序列 res（bullet anim 里有 baoza）*/
const SUICIDE_BOOM_RES = Object.freeze({ 40: 4, 61: 4, 65: 17 });
/**
 * 死亡爆炸(30 真·西瓜大郎 / 69 / 102 这类"死亡后触发"的卡)借用的爆炸序列 res。
 * 这些卡自己的子弹包里没有 baoza，所以借一个有的；否则死亡爆炸只有飘字、看不到爆炸。
 */
const DEATH_BOOM_RES = 4;

export class BattleEngine {
  constructor(
    db,
    stageId = 1,
    deckSlotIndices = [],
    cardInventory = null,
    {
      skillLoadout = [],
      heroMpMax = HERO_MP_START,
      trainingMode = false,
      trainingFreeRes = true,
      pvp = false,
      lootEnabled = !pvp,
      rng = Math.random,
      talentBonus = null,
      playerLevel = null,
    } = {},
  ) {
    this.db = db;
    this.cardInventory = cardInventory;
    this.skillLoadout = skillLoadout;
    this.trainingMode = trainingMode;
    this.trainingFreeRes = trainingFreeRes;
    this.lootEnabled = Boolean(lootEnabled) && !trainingMode;
    this.rng = typeof rng === 'function' ? rng : Math.random;
    this.heroMpMax = heroMpMax;
    this.heroMp = heroMpMax;
    this.mpTimer = 0;
    this.activeFields = [];
    this.skillTargetError = '';
    this.stage = db.stages.find((s) => s.stage_id === stageId) ?? db.stages[0];
    // 天赋被动加成（BattleView 从 HeroSkillStore 计算传入，兜底读 globalThis）
    // 2026-09-12 修复：这里以前重建了只含 hp/mp/atkPct/hpPct 的新对象，把
    // scarecrowAtkPct / dandelionHpPct / dandelionHealPct / lowBaseAtkPct /
    // lowBaseDamageReductionPct 全丢掉 → 512 破釜沉舟、513 坚韧不屈、515 战神祝福、
    // 516 天使之赐 在战斗中完全不生效。现在保留传入对象的全部字段，只规范化 hp/mp。
    let talentHpBonus = 0;
    let talentMpBonus = 0;
    if (talentBonus) {
      talentHpBonus = Math.max(0, Number(talentBonus.hp) || 0);
      talentMpBonus = Math.max(0, Number(talentBonus.mp) || 0);
    } else {
      try {
        const talentIds = globalThis.heroSkillStore?.unlockedTalents ?? new Set();
        for (const id of talentIds) {
          const node = TALENT_NODE_MAP.get(id);
          if (!node) continue;
          talentHpBonus += Number(node.hpBonus || 0);
          talentMpBonus += Number(node.mpBonus || 0);
        }
      } catch { /* 天赋加成失败不影响战斗 */ }
    }
    const talentAtkPct = talentBonus ? Math.max(0, Number(talentBonus.atkPct) || 0) : 0;
    const talentHpPct = talentBonus ? Math.max(0, Number(talentBonus.hpPct) || 0) : 0;
    this.talentBonus = {
      ...(talentBonus ?? {}),
      hp: talentHpBonus,
      mp: talentMpBonus,
      atkPct: talentAtkPct,
      hpPct: talentHpPct,
    };
    if (trainingMode) {
      this.heroMaxHp = TRAINING_PLAYER_BASE_HP + talentHpBonus;
      this.heroHp = TRAINING_PLAYER_BASE_HP + talentHpBonus;
      this.enemyHeroMaxHp = TRAINING_ENEMY_BASE_HP;
      this.enemyHeroHp = TRAINING_ENEMY_BASE_HP;
      this.sunlight = TRAINING_RESOURCE;
      this.food = TRAINING_RESOURCE;
    } else {
      const stageHeroHp = this.stage.adventure
        ? adventureBaseHp(this.stage)
        : calcHeroHp(this.stage.hp);
      this.heroMaxHp = playerLevel == null
        ? stageHeroHp + talentHpBonus
        : calcPlayerHeroHp(playerLevel) + talentHpBonus;
      this.heroHp = this.heroMaxHp;
      // PVE/BOSS 敌方生命仍由关卡决定，不跟随玩家等级。
      this.enemyHeroMaxHp = stageHeroHp;
      this.enemyHeroHp = this.enemyHeroMaxHp;
      this.sunlight = RESOURCE_START;
      this.food = RESOURCE_START;
    }
    this.heroMpMax = heroMpMax + talentMpBonus;
    this.heroMp = this.heroMpMax;
    this.resourceTimer = 0;
    this.tickAcc = 0;
    this.battleTick = 0;
    this.units = [];
    this.projectiles = [];
    this.floats = [];
    this.deployEffects = [];
    this.skillFx = [];
    // 兼容既有动画回归与调试接口；两者始终指向同一特效队列。
    this.skillEffects = this.skillFx;
    this.pendingDamageEvents = [];
    this.impactFx = [];
    this.bumpFx = [];
    this.lootDrops = [];
    this._lootDropSeq = 0;
    this.deck = this.buildDeck(deckSlotIndices);
    this.selectedHandIndex = null;
    this.placingActive = false;
    this.cooldowns = this.deck.map(() => 0);
    this.wave = new WaveManager(this.stage, db, { trainingMode });
    this.status = 'playing';
    this.time = 0;
    this.log = [];
    this.waveNumber = 0;
    this.totalWaves = this.wave.totalWaves;
    this.lastDeployError = '';
    this.skills = new BattleSkillSystem(this, db);
    if (trainingMode) {
      this.pushLog('训练场：无限资源 · 无敌军 · 敌方基地极高血量');
      this.pushLog('操作：自由部署测试 · 技能键 Q/W/E/R/T/Y');
    } else {
      this.pushLog(`开始：${this.stage.stage_name}`);
      this.pushLog('操作：选卡放置 · 技能键 Q/W/E/R/T/Y 或点「技能」');
    }
  }

  buildDeck(deckSlotIndices) {
    const bagSlots = this.cardInventory?.getSlots() ?? [];
    const indices =
      Array.isArray(deckSlotIndices) && deckSlotIndices.length
        ? deckSlotIndices
        : STARTER_DECK.map((id) => this.cardInventory?.findFirstInstance(id)?.index).filter(
            (i) => i != null && i >= 0,
          );

    const entries = [];
    const used = new Set();
    for (const bagIndex of indices) {
      // 训练营教学/试用：卡槽可直接携带临时卡 { cardId }（不在背包也能试用）
      if (bagIndex && typeof bagIndex === 'object' && !Array.isArray(bagIndex)) {
        const cardId = Number(bagIndex.cardId ?? bagIndex.card_id);
        if (!cardId || used.has(cardId)) continue;
        const card = this.db.getById(cardId);
        if (!card) continue;
        used.add(cardId);
        entries.push({ bagIndex: -1, card, instance: { cardId: card.id } });
        if (entries.length >= HAND_SLOT_COUNT) break;
        continue;
      }
      if (used.has(bagIndex)) continue;
      const slot = bagSlots[bagIndex];
      if (!slot) continue;
      const card = this.db.getById(slot.cardId);
      if (!card) continue;
      used.add(bagIndex);
      // 2026-10-11：连指纹一起记下来（同一张卡 + 品质 + 星级），
      // 这样即使背包下标以后错位（自动整理会重排），deploy 也能识别出「这不是我选的那张卡」。
      entries.push({
        bagIndex,
        card,
        instance: slot,
        cardId: Number(slot.cardId),
        craftQuality: slot.craftQuality ?? 1,
        strengthLv: slot.strengthLv ?? 0,
      });
      if (entries.length >= HAND_SLOT_COUNT) break;
    }

    if (!entries.length) {
      for (const id of STARTER_DECK) {
        const card = this.db.getById(id);
        if (card) entries.push({ bagIndex: -1, card, instance: null });
        if (entries.length >= HAND_SLOT_COUNT) break;
      }
    }
    return entries;
  }

  get selectedEntry() {
    return this.selectedHandIndex != null ? (this.deck[this.selectedHandIndex] ?? null) : null;
  }

  get selectedCard() {
    return this.selectedEntry?.card ?? null;
  }

  /** 手牌、场上单位、本关敌军等 — 战斗 Canvas 需预载的立绘 res */
  getBattleSpriteRes() {
    const set = new Set();
    for (const { card } of this.deck) {
      if (card?.spriteRes != null) set.add(String(card.spriteRes));
    }
    for (const unit of this.units) {
      if (unit.res != null) set.add(String(unit.res));
    }
    const boss = this.db.getById(this.stage.enemy_res);
    if (boss?.spriteRes != null) set.add(String(boss.spriteRes));
    return set;
  }

  getUnitsAt(lane, col) {
    const gridCol = Math.max(0, Math.min(COLS - 1, Math.round(col)));
    return this.units.filter(
      (u) => u.alive && u.lane === lane && this.getUnitGridCol(u) === gridCol,
    );
  }

  getUnitGridCol(unit) {
    return Math.max(0, Math.min(COLS - 1, Math.round(unit.col)));
  }

  canUnitHitTargetLayer(attacker, target) {
    return canUnitAttackTargetLayer(attacker, target);
  }

  isProjectileCollisionTarget(projectile, target) {
    if (!projectile || !target || !target.alive) return false;
    if (target.team === projectile.owner || target.isLowTarget?.()) return false;
    if (target.bossCommanderOnly === true || target.isBoss === true || target.pvpBoss === true) return false;
    if (target.isTunnelProtected?.()) return false;
    if (skipsNeutralPrimary(projectile.trajectory, projectile.sourceRes, target)) return false;
    return projectileCanHitTargetLayer(projectile, target);
  }

  firstProjectileContactInLane(projectile, previousX, lane) {
    const direction = projectile.owner === 'player' ? 1 : -1;
    if ((projectile.x - previousX) * direction < 0) return null;
    const low = Math.min(previousX, projectile.x) - 1e-6;
    const high = Math.max(previousX, projectile.x) + 1e-6;
    let closest = null;
    let best = Infinity;
    for (const unit of this.units) {
      if (!unit.alive || unit.team === projectile.owner || Math.abs(unit.lane - lane) > 0.01) continue;
      const front = unit.col - direction * 0.5;
      if (front < low || front > high || front * direction >= best) continue;
      if (!this.isProjectileCollisionTarget(projectile, unit)) continue;
      best = front * direction;
      closest = unit;
    }
    return closest ? {unit: closest, front: best * direction} : null;
  }

  isDebuffImmune(unit) {
    return Boolean(unit?.alive && unit.debuffImmuneUntil && this.time < unit.debuffImmuneUntil);
  }

  isValidEnemyTarget(attacker, enemy) {
    if (enemy.team === attacker.team || !enemy.alive) return false;
    // BOSS 是基地占位/指挥官，不是可被卡牌锁定的普通单位。
    if (enemy.bossCommanderOnly === true || enemy.isBoss === true || enemy.pvpBoss === true) return false;
    if (enemy.isLowTarget()) return false;
    // 钻地阶段与地面/空中战场双向隔离：只能锁定同样仍在地下的敌方地道卡。
    const attackerBuried = Boolean(attacker.isTunnelProtected?.());
    const enemyBuried = Boolean(enemy.isTunnelProtected?.());
    if (attackerBuried !== enemyBuried) return false;
    if (!this.canUnitHitTargetLayer(attacker, enemy)) return false;
    if (skipsNeutralPrimary(attacker.isParabola?.() ? 'parabola' : 'straight', attacker.cardId, enemy)) return false;
    return true;
  }

  spearTargets(unit, lane) {
    const direction = this.getMoveDir(unit);
    let nearest = null;
    for (const enemy of this.units) {
      if (enemy.lane !== lane || enemy.isFlying?.() || !this.isValidEnemyTarget(unit, enemy)) continue;
      const dist = (enemy.col - unit.col) * direction;
      if (dist >= 0 && dist <= unit.range && (!nearest || dist < nearest.dist)) {
        nearest = { unit: enemy, dist };
      }
    }
    return nearest ? [nearest] : [];
  }

  getEnemiesInLane(unit, lane) {
    if (unit.cardId === 129) return this.spearTargets(unit, lane);
    const dir = this.getMoveDir(unit);
    const gridCol = this.getUnitGridCol(unit);
    const found = [];

    const add = (u, dist) => {
      if (!found.some((e) => e.unit.uid === u.uid)) found.push({ unit: u, dist });
    };

    // 以自身为中心的 3×3 单位（喷喷怪62 / 超级喷喷怪101 / 土岩兽116）：只认周围 3×3（含跨行），
    // 3×3 里没人就不出手。规则集中在 collectSelfCenteredTargets，所有重写 getEnemiesInLane 的地方共用。
    const selfCentered = collectSelfCenteredTargets(this, unit, lane);
    if (selfCentered) return selfCentered;

    for (const u of this.getUnitsAt(lane, gridCol)) {
      if (this.isValidEnemyTarget(unit, u)) add(u, 0);
    }

    // 连续移动会让两个近战中心在一个大帧内轻微错身。保留一格多的身后接触判定，
    // 使已经接触/身后的单位(如基地前放单位拦截攻击基地的敌人)继续交战，不丢失目标。
    const rearContactTolerance = 1.1;
    for (const u of this.units) {
      if (u.lane !== lane || !this.isValidEnemyTarget(unit, u)) continue;
      const signedDistance = (Number(u.col) - Number(unit.col)) * dir;
      if (signedDistance < 0 && signedDistance >= -rearContactTolerance) {
        add(u, Math.abs(signedDistance));
      }
    }

    for (let d = 1; d <= unit.range; d++) {
      const tc = gridCol + dir * d;
      if (tc < 0 || tc >= COLS) break;
      for (const u of this.getUnitsAt(lane, tc)) {
        if (this.isValidEnemyTarget(unit, u)) add(u, d);
      }
    }

    return found;
  }

  pickPriorityTarget(attacker, entries) {
    if (!entries.length) return null;
    const sorted = [...entries].sort((a, b) => {
      // 最前方目标优先(dist 最小 = 离攻击者最近的前排)
      if (a.dist !== b.dist) return a.dist - b.dist;
      const aMov = a.unit.isMovable() ? 1 : 0;
      const bMov = b.unit.isMovable() ? 1 : 0;
      if (aMov !== bMov) return aMov - bMov;
      if (b.unit.maxHp !== a.unit.maxHp) return b.unit.maxHp - a.unit.maxHp;
      return a.unit.uid - b.unit.uid;
    });
    return sorted[0].unit;
  }

  /** 地刺/陷阱不挡路；普通敌方单位挡路 */
  blocksMovement(blocker, mover) {
    if (!blocker.alive || blocker.team === mover.team || blocker.isLowTarget()) return false;
    // BOSS 是基地占位，不参与普通卡牌的阻挡/占格。
    if (blocker.bossCommanderOnly === true || blocker.isBoss === true || blocker.pvpBoss === true) return false;
    // 2026-09-12：自爆单位(40/61/65)要**走到接触**才炸 —— 不能被"前面有敌人挡路"卡在一格外。
    // 报告：热血火龙果碰到敌方单位就杵在那里不自爆；飞行水蜜桃相遇也不炸。
    if (isSuicideCard(mover)) return false;
    if (blocker.isTunnelProtected?.() || mover.isTunnelProtected?.()) return false;
    // 空地单位互相穿行；只有空中单位相撞后落地，才重新参与地面阻挡。
    if (Boolean(blocker.isFlying?.()) !== Boolean(mover.isFlying?.())) return false;
    return true;
  }

  hasBlockingEnemyInCell(unit, gridCol) {
    return this.getUnitsAt(unit.lane, gridCol).some((u) => this.blocksMovement(u, unit));
  }

  requestAerialLanding(unit, { atBase = false } = {}) {
    if (!unit?.alive || unit.viewType !== 6 || unit._aerialLanded) return false;
    if (atBase) unit._baseLandingRequested = true;
    if (unit._aerialLandingRequested) return false;
    unit._aerialWasFlying = true;
    unit._aerialLandingRequested = true;
    unit._aerialLandingStartedAt = this.time;
    const duration = Math.max(
      0.45,
      unitAnimPlayer.resolveAnimationDuration(unit, 'toGround', 0.72),
    );
    unit._aerialLandingUntil = Math.max(
      Number(unit._aerialLandingUntil) || 0,
      this.time + duration,
    );
    return true;
  }

  finishAerialLanding(unit) {
    if (!unit?._aerialLandingRequested) return false;
    if (this.time + 1e-9 < (Number(unit._aerialLandingUntil) || 0)) return false;
    unit._aerialLanded = true;
    unit._aerialLandingRequested = false;
    unit._baseLandingRequested = false;
    unit._aerialWasFlying = false;
    if (Number(unit.cardId) === 45 && !unit._phantomSplitDone) {
      unit._phantomSplitDone = true;
      this.spawnPhantomCrossSplit(unit);
    }
    return true;
  }

  /** 飞行单位血量 ≤50%：立即下坠变地面单位（落地不可逆），并触发落地动画/落地技能 */
  forceAerialLanding(unit) {
    if (!unit?.alive || unit.viewType !== 6 || unit._aerialLanded === true) return false;
    // 不立即标记落地：触发落地动画(toGround)，落完由 finishAerialLanding 置 _aerialLanded(不可逆)
    if (!unit._aerialLandingRequested) {
      this.requestAerialLanding(unit);
    }
    return true;
  }

  spawnPhantomCrossSplit(source) {
    const summonCard = this.db.getById(60);
    if (!summonCard) return [];
    unitAnimPlayer.ensureLoaded([String(summonCard.res)]);
    const centerLane = Math.max(1, Math.min(LANES - 2, Number(source.lane) || 0));
    const centerCol = Math.max(1, Math.min(COLS - 2, Number(source.col) || 0));
    const points = [
      [centerLane - 1, centerCol],
      [centerLane + 1, centerCol],
      [centerLane, centerCol - 1],
      [centerLane, centerCol + 1],
    ].map(([lane, col]) => [
      Math.max(0, Math.min(LANES - 1, lane)),
      Math.max(0, Math.min(COLS - 1, col)),
    ]);
    const summons = points.map(([lane, col]) => this.spawnSummon(
      60,
      lane,
      col,
      source.team,
      { exact: true, deployEffect: true, preload: false, log: false,
        pvpOwnerUserId: source.pvpOwnerUserId, pvpBossMinion: Boolean(source.pvpBossMinion) },
    )).filter(Boolean);
    if (summons.length) {
      this.pushDeployEffect(centerLane, centerCol, summons[0].craftQuality);
      this.pushLog(`[${summonCard.name}] \u5341\u5b57\u5206\u88c2 x${summons.length}`);
    }
    return summons;
  }

  landCollidingAerialUnits(unit) {
    if (!unit?.alive) return false;              // 死了就不谈落地（要求）
    if (!unit?.isFlying?.()) return false;
    const contact = this.units.find((other) =>
      other !== unit
      && other?.alive
      && other.team !== unit.team
      && other.lane === unit.lane
      && other.isFlying?.()
      // 2026-09-12（要求）：幻·飞行忍者(45)/飞行忍者(12) 碰到敌方**飞行**单位就要落地。
      // 两个非自爆飞行单位会互相阻挡，最多走到约 1.0 格外，用 0.62 的"贴身"阈值永远判不到 ——
      // 放宽到 1.02（≈ 相邻即算碰到），相遇立刻请求落地（45 落地还会触发十字分身）。
      && Math.abs(Number(other.col) - Number(unit.col)) < AERIAL_CONTACT_COLS);
    if (!contact) return false;
    if (Number(unit.cardId) === 40) {
      unit._aerialContactDetonate = true;
      unit._aerialContactTargetUid = contact.uid;
    }
    if (Number(contact.cardId) === 40) {
      contact._aerialContactDetonate = true;
      contact._aerialContactTargetUid = unit.uid;
    }
    this.requestAerialLanding(unit);
    this.requestAerialLanding(contact);
    return true;
  }

  getMoveDir(unit) {
    if (unit?._burrowReturning || unit?._burrowEmerged) return unit.team === 'player' ? -1 : 1;
    return unit.team === 'player' ? 1 : -1;
  }

  /** 基地前沿格：同格仍有敌人时不可前进/进入攻基地态 */
  hasBaseLaneBlocker(unit) {
    // 飞行单位(飞行水蜜桃自爆等)不受地面单位阻挡——锁定基地可直接自爆/攻击基地
    if (unit.isFlying?.()) return false;
    const gridCol = this.getUnitGridCol(unit);
    const atEnemyBaseCol = unit.team === 'enemy' && gridCol === 0;
    const atPlayerBaseCol = unit.team === 'player' && gridCol === COLS - 1;
    if (!atEnemyBaseCol && !atPlayerBaseCol) return false;
    return this.hasBlockingEnemyInCell(unit, gridCol);
  }

  getAuraBonus(unit) {
    let bonus = 0;
    // 2026-10-15 花生队长(127)：周围 3x3 内的花生射手(1)/花生神射手(18) 攻击 +1；
    // 同类增益不可叠加（多个队长也只 +1）→ 用一次性开关。
    let captainApplied = false;
    for (const u of this.units) {
      if (!u.alive || u.team !== unit.team) continue;
      if (u.cardId === 19) {
        const dr = Math.abs(u.lane - unit.lane);
        const dc = Math.abs(u.col - unit.col);
        if (dr <= 1 && dc <= 1) bonus += 4;
      }
      if (!captainApplied && u.cardId === 127) {
        const isPeanut = unit.cardId === 1 || unit.cardId === 18;
        const dr = Math.abs(u.lane - unit.lane);
        const dc = Math.abs(u.col - unit.col);
        if (isPeanut && dr <= 1 && dc <= 1) { bonus += 1; captainApplied = true; }
      }
      if (u.cardId === 32) {
        // 嗜血稻草人：全屏 +4 攻击
        bonus += 4;
      }
    }
    // 图鉴：可叠加，上限20
    return Math.min(20, bonus);
  }

  /** 移速光环：部落野人(单行)/ 太古野人(全屏)，不可叠加 → 取最大加成(+50%) */
  getMoveSpeedMult(unit) {
    if (!unit.isMovable?.()) return 1;
    let mult = 1;
    // 技能"壮士断腕/全军突击"(buff_as_ms)：移速 +60%
    if (unit.tempAsMsUntil && this.time < unit.tempAsMsUntil) mult *= (unit.asMsSpeedUp ?? 1.2);
    for (const u of this.units) {
      if (!u.alive || u.team !== unit.team || u === unit) continue;
      if (u.cardId === 24 && u.lane === unit.lane) mult = Math.max(mult, 1.5);
      if (u.cardId === 39) mult = Math.max(mult, 1.5);
    }
    return mult;
  }

  /** 攻速光环：部落巫婆(3x3)/ 太古巫婆(全屏)，不可叠加 → 攻速+50%(冷却×2/3) */
  getAtkSpeedMult(unit) {
    let mult = 1;
    // 技能"全军突击"(buff_as_ms)：攻速提升（冷却缩短），倍率由技能效果给出
    if (unit.tempAsMsUntil && this.time < unit.tempAsMsUntil) mult = Math.min(mult, unit.asMsAtkMult ?? 0.65);
    for (const u of this.units) {
      if (!u.alive || u.team !== unit.team || u === unit) continue;
      if (u.cardId === 127) {
        // 花生队长：周围 3x3 内花生单位攻击间隔 -15%（取最优，不叠加）
        const isPeanut = unit.cardId === 1 || unit.cardId === 18;
        const dr = Math.abs(u.lane - unit.lane);
        const dc = Math.abs(u.col - unit.col);
        if (isPeanut && dr <= 1 && dc <= 1) mult = Math.min(mult, 0.85);
      }
      if (u.cardId === 51) {
        mult = Math.min(mult, 2 / 3);
      } else if (u.cardId === 26) {
        const dr = Math.abs(u.lane - unit.lane);
        const dc = Math.abs(u.col - unit.col);
        if (dr <= 1 && dc <= 1) mult = Math.min(mult, 2 / 3);
      }
    }
    return mult;
  }

  /** 树精守卫(3x3)/ 巨型树精守卫(全屏)：己方生命上限 +10%(可叠加，上限50%) */
  updateMaxHpAuras() {
    const globalByTeam = new Map();
    const localGuards = [];
    for (const guard of this.units) {
      if (!guard.alive) continue;
      if (guard.cardId === 103) globalByTeam.set(guard.team, (globalByTeam.get(guard.team) || 0) + 1);
      if (guard.cardId === 68) localGuards.push(guard);
    }
    for (const unit of this.units) {
      if (!unit.alive) continue;
      let count = (globalByTeam.get(unit.team) || 0) - (unit.cardId === 103 ? 1 : 0);
      for (const guard of localGuards) {
        if (count >= 5) break;
        if (guard !== unit && guard.team === unit.team &&
            Math.abs(guard.lane - unit.lane) <= 1 && Math.abs(guard.col - unit.col) <= 1) count++;
      }
      const pct = 10 * Math.min(5, count);
      const target = pct > 0
        ? Math.max(1, roundBattleAmount(((unit.baseMaxHp ?? unit.maxHp) * pct) / 100))
        : 0;
      const current = unit._treeGuardBonus ?? 0;
      if (target !== current) {
        const diff = target - current;
        unit.maxHp = roundBattleAmount(Math.max(1, unit.maxHp + diff));
        unit.hp = roundBattleAmount(Math.min(unit.maxHp, unit.hp + Math.max(0, diff)));
        unit._treeGuardBonus = target;
      }
    }
  }

  canDeploy(lane, col, handIndex = this.selectedHandIndex, { silent = false } = {}) {
    if ((this.resetHeroLockedUntil?.player || 0) > this.time) {
      if (!silent) this.lastDeployError = '海妖之声生效中：不能出牌';
      return false;
    }
    if (!silent) this.lastDeployError = '';
    if (this.status !== 'playing') {
      if (!silent) this.lastDeployError = '战斗已结束';
      return false;
    }
    const entry = this.deck[handIndex];
    const card = entry?.card;
    if (!card) return false;

    const isMovable = card.moveSpeed > 0;
    const cellUnits = this.getUnitsAt(lane, col);
    const isAlienSentinel = Number(card.id) === 38;
    const sentinelTarget = isAlienSentinel && cellUnits.some(
      (unit) => unit.alive && unit.team === 'enemy' && !unit.isMovable?.() && !unit.isFlying?.(),
    );
    if (isAlienSentinel && !sentinelTarget) {
      if (!silent) this.lastDeployError = '外星哨兵只能放在敌方不可移动单位所在格';
      return false;
    }
    if (!isAlienSentinel && !canPlayerPlaceCol(col, isMovable)) {
      if (!silent) {
        this.lastDeployError = isMovable
          ? '可移动单位只能放在靠我方 3 列'
          : '只能放在我方 1-5 列';
      }
      return false;
    }

    const blocking = cellUnits.filter(
      (u) => u.team === 'player' && u.alive && !u.isMovable?.(),
    );
    if (!isAlienSentinel && blocking.length > 0 && !isMovable) {
      if (!silent) this.lastDeployError = '该格已有单位，不可移动卡牌不能叠放';
      return false;
    }

    if (!this.trainingMode) {
      const cost = this.getDeployCost(card);
      if (this.sunlight < cost.sun || this.food < cost.food) {
        if (!silent) this.lastDeployError = '资源不足';
        return false;
      }
      if ((this.cooldowns[handIndex] ?? 0) > 0) {
        if (!silent) this.lastDeployError = '卡牌冷却中';
        return false;
      }
    }
    return true;
  }

  getDeployCost(card) {
    if (usesFoodCost(card)) return { sun: 0, food: card.cost };
    return { sun: card.cost, food: 0 };
  }

  async deploy(lane, col, handIndex = this.selectedHandIndex) {
    if (!this.canDeploy(lane, col, handIndex)) return false;
    const entry = this.deck[handIndex];
    const card = entry.card;
    // 2026-10-11（：「拥有同类型多个卡牌，选择卡牌 a 进入游戏，带进去的却是另外的卡牌 b」）：
    // 这里原来直接拿 entry.bagIndex 去当前背包取实例，但「整理背包/自动整理」会**重排**背包数组，
    // 下标一错位就会取到**别的卡**的实例（品质/星级/名字前缀全跟着错，看起来就像换了一张卡）。
    // 现在三道防线：① 按指纹（同一张卡 + 品质 + 星级）校验；
    //               ② 下标取回来的实例 cardId 对不上就判为不可用；
    //               ③ 回退到「这张卡自己的第一个实例」，绝不使用别的卡的实例。
    const wantCardId = Number(card?.id);
    const fpQuality = Number(entry.craftQuality ?? entry.instance?.craftQuality ?? 0);
    const fpStar = Number(entry.strengthLv ?? entry.instance?.strengthLv ?? 0);
    const slotMatchesEntry = (slot) => {
      if (!slot) return false;
      if (wantCardId && Number(slot.cardId) !== wantCardId) return false;
      if (fpQuality && (slot.craftQuality ?? 1) !== fpQuality) return false;
      if (fpStar !== 0 && (slot.strengthLv ?? 0) !== fpStar) return false;
      return true;
    };
    let instance = slotMatchesEntry(entry.instance) ? entry.instance : null;
    if (!instance && entry.bagIndex >= 0) {
      const byIndex = this.cardInventory?.getSlots?.()[entry.bagIndex] ?? null;
      if (slotMatchesEntry(byIndex)) instance = byIndex;
    }
    if (!instance) {
      const first = this.cardInventory?.findFirstInstance?.(card.id)?.slot ?? null;
      if (slotMatchesEntry(first)) instance = first;
    }
    if (!this.trainingMode || !this.trainingFreeRes) {
      const cost = this.getDeployCost(card);
      this.sunlight -= cost.sun;
      this.food -= cost.food;
    }
    const unit = new BattleUnit({ card, lane, col, team: 'player', instance });
    if (!this.trainingMode) {
      // 部署冷却 = 单位实际冷却(card.json 已烘焙砍半值，含星级缩减，下限 6s)
      this.cooldowns[handIndex] = unit.cardCooldown;
    }
    unitAnimPlayer.resetClock(unit);
    this.initUnitSpawnFade(unit);
    this.units.push(unit);
    this.applyTalentCardBonus(unit);
    this.displaceEnemiesAfterSummon(unit);
    this.pushDeployEffect(lane, col, unit.craftQuality);
    const label = instance
      ? formatCraftCardName(instance.craftQuality, card.name, instance.customName)
      : card.name;
    this.pushLog(`部署[${label}]→ 第${lane + 1}路 ${col}列`);
    audio.playSummon(card.id);
    return true;
  }

  /** PVP：对手部署单位到敌方半场(发送者视角 col 镜像到 11-col) */
  spawnOpponent(card, lane, senderCol) {
    if (!card) return;
    const mirrorCol = COLS - 1 - Number(senderCol);
    this.placeEnemyUnit(card, Number(lane), false, mirrorCol);
  }

  /**
   * 定点入场 + 死亡冷却门禁（2026-10-09）：
   *   · 场上个数达到 instances → 不出；
   *   · 还有计划波次（atWaves）→ 到点才出；
   *   · 计划用完 → 需要"死亡波次 + respawnAfterDeath"之后才补下一只。
   */
  canSpawnScheduledUnit(cardId) {
    const plan = adventureFieldSchedule(this.stage, cardId);
    if (!plan) return true;
    const key = Number(cardId);
    this._scheduledSpawns = this._scheduledSpawns ?? new Map();
    let state = this._scheduledSpawns.get(key);
    if (!state) {
      state = { pending: [...plan.atWaves], deaths: [], spawned: 0 };
      this._scheduledSpawns.set(key, state);
    }
    const alive = this.units.filter((u) => u.alive && u.team === 'enemy' && Number(u.cardId) === key).length;
    if (alive >= plan.instances) return false;
    const wave = Number(this.waveNumber) || 0;
    if (state.pending.length) {
      if (wave < state.pending[0]) return false;
      state.pending.shift();
      state.spawned += 1;
      return true;
    }
    if (state.spawned < plan.instances) {   // 还没凑够计划个数（例如第 18 波那只）
      const lastSpawn = Number(state.lastSpawnWave) || 0;
      if (wave - lastSpawn < plan.respawnAfterDeath) return false;
      state.spawned += 1;
      state.lastSpawnWave = wave;
      return true;
    }
    if (!state.deaths.length) return false;
    if (wave - state.deaths[0] < plan.respawnAfterDeath) return false;
    state.deaths.shift();            // 消费掉这次死亡记录，下一次死亡重新计时
    state.spawned += 1;
    state.lastSpawnWave = wave;
    return true;
  }

  /** 记录"计划单位"的死亡波次（供 9 波冷却用） */
  noteScheduledUnitDeath(unit) {
    const plan = adventureFieldSchedule(this.stage, unit?.cardId);
    if (!plan) return;
    this._scheduledSpawns = this._scheduledSpawns ?? new Map();
    const key = Number(unit.cardId);
    const state = this._scheduledSpawns.get(key) ?? { pending: [...plan.atWaves], deaths: [], spawned: 0 };
    state.deaths.push(Number(this.waveNumber) || 0);
    this._scheduledSpawns.set(key, state);
  }

  spawnEnemy(wave) {
    const card = wave.card;
    if (!card) return;
    if (wave.isWaveStart && !wave.isBoss) {
      this.pushLog(`⚠️ 第 ${wave.waveIndex} 波敌军来袭！`);
    }
    const count = wave.count ?? 1;
    for (let i = 0; i < count; i++) {
      const lane = wave.lane != null && count === 1 ? wave.lane : Math.floor(Math.random() * 5);
      if (this.stage.adventure) {
        // 2026-10-09（要求）：冒险补怪按"场上存活数"卡上限
        // （黑铁土豆雷：普通 ≤3、困难 ≤5）。波次是无限循环的，不卡上限会越堆越多。
        const aliveCap = adventureReinforceAliveCap(this.stage, card.id);
        if (aliveCap != null) {
          const aliveCount = this.units.filter((u) => u.alive && u.team === 'enemy' && Number(u.cardId) === Number(card.id)).length;
          if (aliveCount >= aliveCap) continue;
        }
        // 2026-10-09：定点入场 + 死后冷却（4-4 火龙 / 蘑菇仙人）
        if (!this.canSpawnScheduledUnit(card.id)) continue;
        const ordinal = this.adventureSpawnOrdinal || 0;
        this.adventureSpawnOrdinal = ordinal + 1;
        const cell = adventurePlacementCells(lane + 1, (wave.col ?? 9) - 6).find(({ lane: row, col }) =>
          // Movers retain the existing rear-three-column rule; occupied cells are traversed, never overwritten.
          (!(card.moveSpeed > 0) || col >= ENEMY_MOVABLE_MIN_COL) && this.getUnitsAt(row, col).length === 0);
        if (!cell) continue;
        const unit = new BattleUnit({ card, ...cell, team: 'enemy',
          instance: { craftQuality: adventureQuality(this.stage, ordinal), star: 0, strengthLv: 0 } });
        // Campaign challenge nodes still spawn ordinary cards, not BOSS entities.
        unit.isBoss = false;
        const reference = wave.referenceCardId ? this.db.getById(wave.referenceCardId) : null;
        if (reference) {
          const referenceStats = calculateCardStats(reference, unit.craftQuality, 0);
          unit.hp = unit.maxHp = unit.baseMaxHp = Math.max(1, roundBattleAmount(referenceStats.hp));
          unit.atk = roundBattleAmount(unit.atk * (wave.adventureAttackScale ?? 1));
        }
        // 冒险大陆敌方血量全局削弱系数（ADVENTURE_ENEMY_HP_SCALE，默认 1 = 原值）。
        // 放在两条血量来源（参考卡 / 自身卡）之后统一乘，改一个常量就能整体削弱。
        const hpScale = Number(ADVENTURE_ENEMY_HP_SCALE) > 0 ? Number(ADVENTURE_ENEMY_HP_SCALE) : 1;
        if (hpScale !== 1) {
          unit.hp = unit.maxHp = unit.baseMaxHp = Math.max(1, roundBattleAmount(unit.maxHp * hpScale));
        }
        this.initUnitSpawnFade(unit);
        this.units.push(unit);
        this.pushDeployEffect(cell.lane, cell.col, 1);
        continue;
      }
      this.placeEnemyUnit(card, lane, wave.isBoss, wave.col);
    }
  }

  /** 技能 543 传送门：生成一个敌方传送门单位（持续 life 秒） */
  spawnPortal(lane, col, life = 12) {
    const card = this.db.getById(543);
    if (!card) return null;
    if (this.getUnitsAt(lane, col).length > 0) return null;
    // 传送门是[己方]召唤物（player team）：不被己方攻击，被敌方攻击摧毁
    const unit = new BattleUnit({ card, lane, col, team: 'player' });
    unit._isPortal = true;
    unit._portalLife = life;
    unit._portalBornAt = this.time;
    this.initUnitSpawnFade(unit);
    this.units.push(unit);
    this.pushDeployEffect(lane, col, 1);
    return unit;
  }

  placeEnemyUnit(card, lane, isBoss = false, preferredCol = null) {
    // 2026-10-13 ：蘑菇仙人(58) "最大存在 3 个"没生效 —— 查代码发现
    // spawnEnemy() 里那份上限只覆盖"波次/滴灌"那条路，而这里是**另一条**出怪路径
    //（new BattleUnit 直接入队，没有任何上限判定）→ 从这里出的怪能绕过上限。
    // 现在把上限判定下沉到本函数（所有敌方出怪的底层入口），任何路径都不可能再超上限。
    if (this.stage?.adventure && !isBoss) {
      const cap = adventureReinforceAliveCap(this.stage, card?.id);
      if (cap != null) {
        const aliveCount = this.units.filter((u) => u.alive && u.team === 'enemy' && Number(u.cardId) === Number(card.id)).length;
        if (aliveCount >= cap) return false;
      }
    }
    const isMovable = card.moveSpeed > 0;
    // 不可移动(防御/放置型)单位：优先放配置列(如核桃卫兵在敌方最前排 col 7)，
    // 指定列被占则就近找空位；可移动单位忽略配置列，从后排出生。
    if (!isMovable && preferredCol != null) {
      const target = Math.max(0, Math.min(COLS - 1, Math.round(Number(preferredCol) || 0)));
      const placeAt = (c) => {
        if (c < ENEMY_PLACE_MIN || c > ENEMY_PLACE_MAX) return false;
        if (this.getUnitsAt(lane, c).length > 0) return false;
        const unit = new BattleUnit({ card, lane, col: c, team: 'enemy' });
        unit.isBoss = isBoss;
        this.initUnitSpawnFade(unit);
        this.units.push(unit);
        this.displaceEnemiesAfterSummon(unit);
        this.pushDeployEffect(lane, c, 1);
        this.pushLog(`${isBoss ? 'BOSS ' : ''}[${card.name}]→ 第${lane + 1}路 ${c}列`);
        audio.playSummon(card.id);
        return true;
      };
      if (placeAt(target)) return true;
      for (let d = 1; d <= 4; d++) {
        if (placeAt(target - d) || placeAt(target + d)) return true;
      }
      return false;
    }
    for (let c = ENEMY_PLACE_MAX; c >= ENEMY_PLACE_MIN; c--) {
      if (this.getUnitsAt(lane, c).length > 0) continue;
      if (isMovable && c < ENEMY_MOVABLE_MIN_COL) continue;
      const unit = new BattleUnit({ card, lane, col: c, team: 'enemy' });
        unit.isBoss = isBoss;
      this.initUnitSpawnFade(unit);
      this.units.push(unit);
      this.displaceEnemiesAfterSummon(unit);
      this.pushDeployEffect(lane, c, 1);
      this.pushLog(`${isBoss ? 'BOSS ' : ''}[${card.name}]→ 第${lane + 1}路`);
      audio.playSummon(card.id);
      return true;
    }
    return false;
  }

  tick(dt) {
    if (this.status !== 'playing') {
      this.updateProjectiles(dt);
      this.updateFloats(dt);
      this.updateDeployEffects(dt);
      this.updateFx(dt);
      return;
    }

    this.time += dt;
    for (const slime of this.rebirthingSlimes ?? []) {
      if (this.time < slime._rebirthUntil) continue;
      slime.alive = true;
      slime.hp = slime.maxHp;
      slime._deathUntil = slime._deathAnimStartedAt = slime._deathForwardUntil = slime._rebirthUntil = undefined;
      this.rebirthingSlimes.delete(slime);
    }
    if (this.trainingMode) {
      this.sunlight = TRAINING_RESOURCE;
      this.food = TRAINING_RESOURCE;
      this.heroMp = this.heroMpMax;
    } else {
      this.resourceTimer += dt;
      const resourceInterval = this.stage.adventure ? 1 : RESOURCE_REGEN_INTERVAL;
      while (this.resourceTimer >= resourceInterval) {
        this.resourceTimer -= resourceInterval;
        if (this.sunlight < MAX_RESOURCE) this.sunlight = Math.min(MAX_RESOURCE, this.sunlight + RESOURCE_REGEN);
        if (this.food < MAX_RESOURCE) this.food = Math.min(MAX_RESOURCE, this.food + RESOURCE_REGEN);
      }

      this.mpTimer += dt;
      while (this.mpTimer >= HERO_MP_REGEN_INTERVAL) {
        this.mpTimer -= HERO_MP_REGEN_INTERVAL;
        if (this.heroMp < this.heroMpMax) {
          this.heroMp = roundBattleAmount(
            Math.min(this.heroMpMax, this.heroMp + HERO_MP_REGEN),
          );
        }
      }
    }

    this.skills?.tick(dt);
    this.updatePendingDamageEvents();

    for (let i = 0; i < this.cooldowns.length; i++) {
      this.cooldowns[i] = Math.max(0, this.cooldowns[i] - dt);
    }

    if (!this.pvp) {
      // 敌方英雄眩晕：暂停波次出怪（enemy_hero_stun 效果）
      if (this.enemySpawnHaltUntil && this.time < this.enemySpawnHaltUntil) {
        // 眩晕中不生成新怪
      } else {
        this.wave.tick(dt, (w) => {
          this.waveNumber = w.waveIndex ?? this.waveNumber + 1;
          this.spawnEnemy(w);
        });
      }
    }
    // 传送门出怪：每秒在传送门位置生成一只敌方小怪（spawn_portal/portal_wave 效果）
    if (this.portalWaveUntil && this.time < this.portalWaveUntil) {
      this._portalWaveAcc = (this._portalWaveAcc ?? 0) + dt;
      while (this._portalWaveAcc >= 1) {
        this._portalWaveAcc -= 1;
        // 单位总数上限（防单位激增掉帧）
        if (this.units.length >= 40) break;
        const gates = this.units.filter((u) => u.alive && u._isPortal);
        if (!gates.length) break;
        const gate = gates[Math.floor(Math.random() * gates.length)];
        // 海之门：传送门出的是[己方]单位，在敌方场地出生后向右攻打敌方基地
        const small = this.db.getById(45) ?? this.db.getById(3);
        if (small) {
          const c = Math.min(COLS - 2, gate.col + 1);
          if (!this.getUnitsAt(gate.lane, c).length) {
            const unit = new BattleUnit({ card: small, lane: gate.lane, col: c, team: 'player' });
            this.initUnitSpawnFade(unit);
            this.units.push(unit);
          }
        }
      }
    }

    this.tickAcc += dt;
    while (this.tickAcc >= TICK_INTERVAL) {
      this.tickAcc -= TICK_INTERVAL;
      this.processBattleTick();
    }

    // 2026-10-12 ：魅惑妖灵魅惑成功后，等攻击动画播完就**从战场移除自己**
    // 与地道工兵/钻地大蒜同一套：不播死亡动画、不走掉血、不计击杀/不掉落
    for (const u of this.units) {
      if (u && u._charmVanishAt && this.time >= u._charmVanishAt) {
        u._charmVanishAt = 0;
        u.alive = false;
        u._charmRemoved = true;
        u._deathUntil = this.time;
      }
    }
    this.updateUnitMovement(dt);
    this.updateProjectiles(dt);
    this.updateFloats(dt);
    this.updateDeployEffects(dt);
    this.updateFx(dt);
    // 兜底：少数伤害路径只把 alive 置 false，未走 onUnitDeath。
    // 软泥忍者怪必须在这里补结算一次死亡分身；onUnitDeath 自身用 _deathResolved 去重。
    this.resolveSlimeNinjaSplits();
    this.units = this.units.filter(
      (u) => u.alive || (u._deathUntil && this.time < u._deathUntil),
    );
    // 传送门单位超时消失
    this.units = this.units.filter(
      (u) => !u._isPortal || !u._portalLife || this.time < (u._portalBornAt ?? 0) + u._portalLife,
    );
    this.checkEnd();
  }

  resolveSlimeNinjaSplits() {
    for (const unit of [...this.units]) {
      if (!unit.alive && unit.cardId === 28 && !unit._deathResolved && !unit._charmRemoved) {
        this.onUnitDeath(unit);
      }
    }
  }

  processBattleTick() {
    this.battleTick++;
    this.resolveSlimeNinjaSplits();
    this.updateMaxHpAuras();
    const snapshot = [...this.units];

    for (const unit of snapshot) {
      if (!unit.alive) continue;
      if (unit.attackingBase && unit.isFlying?.()) {
        this.requestAerialLanding(unit, { atBase: true });
      }
      const finishedLanding = this.finishAerialLanding(unit);
      if (finishedLanding && Number(unit.cardId) === 40
        && (unit._aerialContactDetonate || unit._baseLandingRequested)) {
        this.trySuicideBomber(unit);
        continue;
      }
      // 落地动画是战斗状态的一部分：动画完成前不移动、不攻击。
      if (unit._aerialLandingRequested) {
        unit.renderX = unit.col;
        unit.renderY = unit.lane;
        continue;
      }
      // 出土动画只播放一次；完成前不提前攻击，完成后回到普通目标/攻击流程。
      if (unit._burrowEmergeUntil && this.time < unit._burrowEmergeUntil) continue;
      if (unit.isFrozen(this.time) || unit.isStunned(this.time)) continue;

      // 蒲公英医生/精灵：常态化攻击就是治疗。
      if (unit.cardId === 22 || unit.cardId === 36) {
        unit.nextDandelionHealAt ??= this.time + 5;
        if (this.time + 1e-9 >= unit.nextDandelionHealAt) {
          unit.nextDandelionHealAt += 5;
          unit.lastHealTick = this.battleTick;
          const radius = unit.cardId === 22 ? 1 : 12;
          const healed = this.doAreaHeal(unit.lane, unit.col, unit.team, 5, radius);
          // 治疗即攻击：播放治疗音(addHP.mp3)+ 攻击动画
          if (healed > 0) audio.playHeal(unit);
          unitAnimPlayer.triggerAttack(unit, this);
        }
        unit.renderX = unit.col;
        unit.renderY = unit.lane;
        continue;
      }
      // 丛林守护者：移动同时持续为周围3x3格己方单位加血
      if (unit.cardId === 114) {
        if (this.battleTick - unit.lastHealTick > 12) {
          unit.lastHealTick = this.battleTick;
          const healed = this.doAreaHeal(unit.lane, unit.col, unit.team, 3, 1);
          if (healed > 0) audio.playHeal(unit);
        }
      }

      // 怪物工厂/怪物作坊：每隔 15/18 秒制造一只小怪物
      if (unit.cardId === 66 || unit.cardId === 93) {
        const intervalTicks = unit.cardId === 66 ? 96 : 116; // 15s / 18s @ TICK_INTERVAL=0.155
        if (this.battleTick - (unit._lastSummonTick ?? 0) > intervalTicks) {
          unit._lastSummonTick = this.battleTick;
          this.spawnSummon(unit.cardId === 66 ? 67 : 94, unit.lane, unit.col, unit.team);
        }
      }
      // 死神：召出小鬼(每15秒一只)
      if (unit.cardId === 57) {
        if (this.battleTick - (unit._lastSummonTick ?? 0) > 96) {
          unit._lastSummonTick = this.battleTick;
          this.spawnSummon(59, unit.lane, unit.col, unit.team);
        }
      }

      // 接触型特殊功能：吞噬/吸走/魅惑/冰冻(功能性防御单位，不主动攻击)
      if (Number(unit.cardId) === 34) this.updateSwallowDigest(unit);
      const contactHandler = { 34: 'trySwallow', 38: 'tryAbduct', 53: 'tryCharm', 88: 'tryIceShield' }[unit.cardId];
      if (contactHandler) {
        if (unit.cardId === 38 && this.finishAbductionIfReady(unit)) continue;
        const handled = this[contactHandler](unit);
        // 2026-09-12：怪物吸尘器(34) 消化期间不攻击；没吞到东西也不在消化 → 继续走普通攻击
        if (unit.cardId !== 34 || handled || this.isDigestingSwallow(unit)) {
          unit.renderX = unit.col;
          unit.renderY = unit.lane;
          continue;
        }
      }

      if (this.trySuicideBomber(unit)) continue;

      if (unit.isSpikeTrap()) {
        this.trySpikeTrap(unit);
      } else {
        this.tryAttack(unit);
      }

      unit.renderX = unit.col;
      unit.renderY = unit.lane;
    }

    this.resolveSlimeNinjaSplits();
    this.units = this.units.filter(
      (u) => u.alive || (u._deathUntil && this.time < u._deathUntil),
    );
    for (const u of this.units) {
      if (u.lockedTargetUid && !this.units.some((t) => t.uid === u.lockedTargetUid && t.alive)) {
        u.lockedTargetUid = null;
      }
    }
  }

  doAreaHeal(lane, col, team, amount, radius = 1) {
    const centerCol = Math.max(0, Math.min(COLS - 1, Math.round(col)));
    const healAmt = roundBattleAmount(amount);
    let totalHealed = 0;
    for (const target of this.units) {
      if (!target.alive || target.team !== team || target.hp >= target.maxHp) continue;
      const targetCol = this.getUnitGridCol(target);
      if (Math.abs(target.lane - lane) > radius || Math.abs(targetCol - centerCol) > radius) continue;
      const healed = roundBattleAmount(Math.min(healAmt, target.maxHp - target.hp));
      target.heal(healAmt);
      this.spawnFloat(target.lane, targetCol, healed);
      totalHealed += healed;
    }
    return roundBattleAmount(totalHealed);
  }

  chooseTarget(unit) {
    const enemies = this.getEnemiesInLane(unit, unit.lane);
    const traits = getCardTraits(unit.cardId) || {};
    let candidates = enemies;
    // 南瓜投手/怪物面包机/对空远程(atkStyle 3)：优先对空中单位打击
    if (traits.preferFlying || Number(unit.atkStyle) === 3) {
      const flying = enemies.filter((e) => e.unit.isFlying());
      if (flying.length) candidates = flying;
    }
    // 黑暗精灵/暗影法师：直接攻击同行最远的1个敌方单位
    let best;
    if (traits.farthestInLane && candidates.length) {
      best = [...candidates].sort((a, b) => b.dist - a.dist)[0].unit;
    } else {
      best = this.pickPriorityTarget(unit, candidates);
    }
    if (best) {
      // 已进入攻基地状态后，敌方仍可能在前沿格新召唤阻挡者；
      // 必须立刻切回攻击单位，不能隔着新单位继续打基地。
      unit.attackingBase = false;
      return best;
    }

    if (unit.attackingBase) {
      return {
        _isBase: true,
        lane: unit.lane,
        col: unit.getBaseFracCol(),
        team: unit.team === 'player' ? 'enemy' : 'player',
      };
    }

    // 可移动卡牌必须抵达敌方最后一格(attackingBase)才能攻击基地；
    // 不可移动卡牌(射手/防御)可依据射程命中基地。
    if (canUnitHitBase(unit) && !unit.isMovable?.()) {
      const baseFrac = unit.getBaseFracCol();
      return {
        _isBase: true,
        lane: unit.lane,
        col: baseFrac,
        team: unit.team === 'player' ? 'enemy' : 'player',
      };
    }
    return null;
  }

  suicideTargetFilter(bomber, target) {
    if (Number(bomber.cardId) === 61) {
      return !target.isFlying() && !target.bossCommanderOnly && !target.pvpNeutral
        && target.team !== 'neutral' && target._burrowTargetCol == null;
    }
    if (bomber.cardId === 40) {
      if (bomber._aerialContactDetonate) {
        return String(target.uid) === String(bomber._aerialContactTargetUid);
      }
      return target.isFlying();
    }
    if (bomber.cardId === 65) return !target.isFlying();
    return true;
  }

  /** 同格或 fractional col 接近即视为接触 */
  unitsInSuicideContact(unit) {
    const contactCol = 0.62;
    return this.units.filter((u) => {
      if (!u.alive || u.team === unit.team) return false;
      if (u.lane !== unit.lane) return false;
      if (Number(unit.cardId) === 61) {
        const distance = Math.abs(Number(u.col) - Number(unit.col));
        const cell = this.getUnitGridCol(unit);
        const centreEntered = distance <= 0.50 && this.getUnitGridCol(u) === cell;
        // A defender sharing this tile stops melee at 0.75 columns. Its
        // attacker's leading body reaches the trapped tile even though its
        // centre never enters it. Do not extend isolated mines' trigger range.
        const touchingDefender = distance < MELEE_CONTACT_COL_DISTANCE
          && this.units.some((defender) => defender !== unit && defender.team === unit.team
            && defender.lane === unit.lane && this.getUnitGridCol(defender) === cell
            && this.blocksMovement(defender, u)
            && Math.abs(Number(u.col) - Number(defender.col)) < MELEE_CONTACT_COL_DISTANCE);
        if (!centreEntered && !touchingDefender) return false;
      } else if (Math.abs(u.col - unit.col) >= contactCol) return false;
      return this.suicideTargetFilter(unit, u);
    });
  }

  findSuicideVictims(unit) {
    if (Number(unit.cardId) === 40 && unit._aerialContactDetonate) {
      const contact = this.units.find((candidate) => (
        candidate.alive
        && candidate.team !== unit.team
        && String(candidate.uid) === String(unit._aerialContactTargetUid)
      ));
      return contact ? [contact] : [];
    }
    return this.unitsInSuicideContact(unit);
  }

  finishSuicideUnit(unit) {
    unit.alive = false;
    unit.lastDamageDealt = 0;
    unit.__damageFloatAt = this.time;
    // 自爆结算与视觉移除分离：伤害只结算一次，但单位仍进入正常/冻结死亡动画窗口。
    // `_suicideRemoved` 必须在 markDeath 之后设置，否则 UnitAnimPlayer 会直接跳过动画。
    unit._suicideRemoved = false;
    this.onUnitDeath(unit);
    if (Number(unit.cardId) === 61) {
      unit._mineDetonated = true;
      unit._deathFrozen = false;
      unit._noDeathAnim = false;
      unit._deathAnimStartedAt = this.time;
      unit._deathUntil = this.time + 23 / 12;
      return;
    }
    unit._suicideRemoved = true;
    // 自爆单位(飞行水蜜桃/黑铁土豆雷/热血火龙果)自爆后直接消失，不播死亡动画
    unit.alive = false;
    unit._deathUntil = this.time;
  }

  /** 自爆：仅图鉴标记为自爆的卡(40 飞行水蜜桃/61 黑铁土豆雷/65 热血火龙果) */
  trySuicideBomber(unit) {
    if (!isSuicideCard(unit) || !unit.alive || unit._suicideRemoved) return false;

    const victims = this.findSuicideVictims(unit);
    // 自爆单位到达"敌方基地"位置才可炸基地；飞行单位不受地面阻挡
    const gridCol = this.getUnitGridCol(unit);
    // player 的敌基地在右侧(col COLS-1)；enemy 的敌基地(我方)在左侧(col 0)
    const atBasePos = unit.team === 'player' ? gridCol >= COLS - 1 : gridCol <= 0;
    const atHero = Number(unit.cardId) !== 61 && (unit.attackingBase || atBasePos) && !this.hasBaseLaneBlocker(unit);

    if (!victims.length && !atHero) return false;

    const dmg = roundBattleAmount(Math.max(1, unit.atk));
    audio.playAttack(unit.cardId, unit);
    // 自爆特效：在自爆单位位置产生爆炸冲击（作用于接触的本体目标）
    const boomCol = Math.round(unit.col);
    // 2026-09-12（要求）：飞行水蜜桃40 / 黑铁土豆雷61 也要有 BOOM。
    // 40/61/65 自己没有子弹包，就借一个带 baoza 爆炸序列的 res（渲染端用 fx.boomRes 取包，
    // 手绘火环仍按 fx.res 判断），否则只剩一圈手绘火环、看不到爆炸序列。
    this.spawnImpactFx(unit.lane, boomCol, dmg, unit.res, SUICIDE_BOOM_RES[Number(unit.cardId)] ?? null);
    for (const v of victims) {
      v.takeDamage(dmg, this.time);
      this.spawnDamageFloat(v, dmg);
      if (!v.alive) {
        v._suicideKilled = true; // 被自爆炸死：不触发死亡分身(如幻·飞行忍者45)
        this.onUnitDeath(v);
        this.pushLog(`${unit.name} 炸毁 ${v.name}`);
      }
    }

    if (atHero) {
      const side = unit.team === 'player' ? 'enemy' : 'player';
      // 2026-09-12：伤害数字只显示实际扣掉的基地血量（damageBase 返回实际值，
      // 只剩 20 血挨 500 就显示 -20，而不是溢出的 -500）。没装该补丁时退回名义伤害。
      const baseDealt = Number(this.damageBase(side, dmg));
      const shown = Number.isFinite(baseDealt) && baseDealt > 0 ? baseDealt : dmg;
      if (!(this.coopBoss && side === 'enemy')) this.spawnFloat(unit.lane, unit.getBaseFracCol(), -roundBattleAmount(shown));
      this.pushLog(`${unit.name} 炸击敌方基地`);
    }

    this.finishSuicideUnit(unit);
    if (victims.length) this.pushLog(`${unit.name} 自爆`);
    return true;
  }

  /** 接触判定：同路、相距 <0.75 列的敌方单位 */
  contactEnemies(unit) {
    return this.units.filter(
      (u) =>
        u.alive &&
        u.team !== unit.team &&
        u.lane === unit.lane &&
        Math.abs(u.col - unit.col) < 0.75 &&
        !u.isLowTarget?.() &&
        this.isValidEnemyTarget(unit, u),
    );
  }

  /** 飞鞋怪：仅首次碰到敌方目标时立刻释放特殊攻击击晕(2.5s)，先手于敌方攻击 */
  tryFirstContactStun(unit) {
    if (unit.cardId !== 23 || unit._firstContactStun || !unit.alive) return false;
    const victims = this.contactEnemies(unit);
    if (!victims.length) return false;
    unit._firstContactStun = true;
    // 2026-10-21：飞鞋怪的首次接触特殊攻击 = 首次攻击，触发后移速回落到 0.5。
    markFirstAttackTriggered(unit);
    if (unitAnimPlayer.hasAnimState(unit.res, 'secondAttackStatus')) {
      const dur = unitAnimPlayer.animDurationOf(unit.res, 'secondAttackStatus', 0.85);
      unitAnimPlayer.triggerState(unit, this, 'secondAttackStatus', dur);
    }
    audio.playSfx('vertigo', { tier: 'subtle' });
    audio.playSfx('stunning', { tier: 'subtle' });
    const dmg = roundBattleAmount(
      Math.max(1, unit.atk + this.getAuraBonus(unit) + (unit.tempAtkBonus ?? 0)) * 1.8,
    );
    for (const v of victims) {
      if (!this.isDebuffImmune(v)) {
        v.stunnedUntil = Math.max(v.stunnedUntil ?? 0, this.time + 2.5);
        this.pushLog(`[${unit.name}]碰到 ${v.name}，立刻击晕 2.5 秒并造成 ${dmg} 伤害`);
      } else {
        this.pushLog(`[${unit.name}]碰到 ${v.name}，但对方免疫负面效果`);
      }
      this.resolveMeleeImpact(unit, v, dmg);
    }
    return true;
  }

  /** 怪物吸尘器：吸入低品质(非橙/红)敌方单位，10秒消化至死 */
  /** 怪物吸尘器(34)：吸入 = 秒杀（立刻退场），之后进入"消化"期，期间无法攻击 */
  trySwallow(unit) {
    if (!unit.alive) return false;
    // 放置 3 秒内不能吸入（放下就秒吸太强）
    if (unit._swallowReadyAt == null) unit._swallowReadyAt = this.time + SWALLOW_READY_DELAY;
    if (this.time < Number(unit._swallowReadyAt)) return false;
    // 消化中：不能再吞（这段时间它就是"在嚼东西"，也不能攻击）
    if (this.isDigestingSwallow(unit)) return false;
    const victims = this.contactEnemies(unit).filter((u) => !u.isFlying?.() && (u.quality ?? 1) < 5);
    if (!victims.length) return false;
    let digested = 0;
    for (const v of victims) {
      if (this.isDebuffImmune(v)) {
        this.pushLog(`[${unit.name}]吸入失败：${v.name} 免疫负面效果`);
        continue;
      }
      // 2026-09-12（要求）：像大嘴花一样 —— 吸进去就是秒杀，不再让它在场上被慢慢扣血
      v._swallowedByUid = unit.uid;
      v._suicideKilled = true;          // 被吞掉 → 不触发死亡分身(如幻·飞行忍者45)
      v.alive = false;
      this.onUnitDeath(v);
      v.alive = false;
      v._deathUntil = this.time;        // 直接消失（在肚子里）
      digested += 1;
      this.pushLog(`[${unit.name}]吸入并吞下 ${v.name}`);
    }
    if (!digested) return false;
    // 消化时间（秒）：期间无法攻击、无法再吞
    unit._digestingUntil = this.time + SWALLOW_DIGEST_SECONDS;
    this.startSwallowDigestAnimation(unit);
    this.pushLog(`[${unit.name}]开始消化（${SWALLOW_DIGEST_SECONDS}秒不能攻击）`);
    return true;
  }

  /** 消化中：保持"膨胀"姿态（优先用素材里的 digest 动画，否则停在 attacking 的最鼓帧） */
  startSwallowDigestAnimation(unit) {
    try {
      if (unitAnimPlayer.hasAnimState(unit.res, 'digest')) {
        unit._animHoldFrame = null;
        unit._animHoldFrameState = null;
        unitAnimPlayer.triggerState(unit, this, 'digest', SWALLOW_DIGEST_SECONDS);
        return;
      }
      unitAnimPlayer.triggerState(unit, this, 'attacking', SWALLOW_DIGEST_SECONDS);
      // 消化期间停在"吃撑"那一帧（attacking 会先播一遍吞入动作，再定住最鼓帧）
      unit._animHoldFrameState = 'attacking';
      unit._animHoldFrame = SWALLOW_PUFF_FRAME;
    } catch { /* 动画失败不影响战斗结算 */ }
  }

  /** 消化完毕：播"完毕"动画（素材有 digestEnd 才播），然后回到待机 */
  finishSwallowDigestAnimation(unit) {
    unit._animHoldFrame = null;
    unit._animHoldFrameState = null;
    unit._digestingUntil = 0;
    try {
      if (unitAnimPlayer.hasAnimState(unit.res, 'digestEnd')) {
        unitAnimPlayer.triggerState(unit, this, 'digestEnd', unitAnimPlayer.resolveAnimationDuration(unit, 'digestEnd', 0.6));
      }
    } catch { /* 忽略 */ }
  }

  /** 吸尘器是否正在消化（消化期间不能攻击/再吞） */
  isDigestingSwallow(unit) {
    return Number(unit?.cardId) === 34
      && Number(unit._digestingUntil) > 0
      && this.time < Number(unit._digestingUntil);
  }

  /** 消化到点就收尾（播放消化完毕动画 → 回到待机） */
  updateSwallowDigest(unit) {
    if (Number(unit?.cardId) !== 34) return;
    if (!Number(unit._digestingUntil)) return;
    if (this.time < Number(unit._digestingUntil)) return;
    this.finishSwallowDigestAnimation(unit);
    this.pushLog(`[${unit.name}]消化完毕`);
  }

  /** 外星哨兵：吸走低品质敌方地面单位，吸收过程5秒 */
  tryAbduct(unit) {
    if (!unit.alive || unit._abductUntil || (unit._abductCdUntil && this.time < unit._abductCdUntil)) return false;
    const victims = this.contactEnemies(unit).filter(
      (u) => !u.isFlying?.() && !u.isMovable?.() && (u.quality ?? 1) < 5,
    );
    if (!victims.length) return false;
    unit._abductCdUntil = this.time + 5;
    unit._abductUntil = this.time + 5;
    unit._abductVictimUids = victims.map((victim) => victim.uid);
    for (const v of victims) {
      if (this.isDebuffImmune(v)) {
        this.pushLog(`[${unit.name}]吸走失败：${v.name} 免疫负面效果`);
        continue;
      }
      // 2026-09-12（要求）：外星哨兵**没有冰冻** —— 吸走期间不再冻结目标，
      // 目标照常行动，吸收满 5 秒后一起结算。
      this.pushLog(`[${unit.name}]吸走 ${v.name}，吸收中…`);
    }
    return true;
  }

  finishAbductionIfReady(unit) {
    if (!unit?._abductUntil || this.time < unit._abductUntil) return false;
    const victimUids = new Set(unit._abductVictimUids ?? []);
    for (const victim of this.units) {
      if (!victim.alive || !victimUids.has(victim.uid)) continue;
      victim.takeDamage(Math.max(1, victim.hp), this.time);
      if (!victim.alive) this.onUnitDeath(victim);
    }
    unit.takeDamage(Math.max(1, unit.hp), this.time);
    if (!unit.alive) this.onUnitDeath(unit);
    unit._abductUntil = 0;
    unit._abductVictimUids = [];
    return true;
  }

  /** 魅惑妖灵：魅惑低品质敌方单位，使其变为己方单位 */
  tryCharm(unit) {
    if (!unit.alive || (unit._charmCdUntil && this.time < unit._charmCdUntil)) return false;
    // 2026-10-12 规则：魅惑妖灵**只能魅惑一个目标**，而且**不是永久**（限时后归还）
    const candidates = this.contactEnemies(unit)
      .filter((u) => (u.quality ?? 1) < 5 && !this.isDebuffImmune(u));
    if (!candidates.length) return false;
    // 取最近的一个（稳定、可预期）
    const v = candidates.slice().sort(
      (a, b) => Math.abs(Number(a.col) - Number(unit.col)) - Math.abs(Number(b.col) - Number(unit.col)),
    )[0];
    if (!v) return false;
    unit._charmCdUntil = this.time + 2;
    audio.playSfx('sound/effect/fire/c53.mp3', { tier: 'subtle' });
    // 2026-10-12 澄清：魅惑是**永久**的（之前误改成限时 ✗）—— 但仍**只魅惑一个目标** ✔
    v.team = unit.team;
    v._charmed = true;
    this.pushLog(`[${unit.name}]魅惑 ${v.name} → 永久加入我方`);
    // 2026-10-12 ：魅惑时**播放攻击动画**，且魅惑成功后**魅惑妖灵自身消失**
    // （攻击动画沿用既有字段 _attackAnimUntil；单位移除复用钻地大蒜那套写法）
    const CHARM_ANIM_SECONDS = 0.6;
    unit._attackAnimUntil = Math.max(Number(unit._attackAnimUntil) || 0, this.time + CHARM_ANIM_SECONDS);
    unit._charmVanishAt = this.time + CHARM_ANIM_SECONDS;
    return true;
  }

  /** 魔法冰盾：抵挡远程伤害(隐式挡子弹)，靠近的敌方单位被冰冻并减速 */
  tryIceShield(unit) {
    if (!unit.alive) return false;
    unit._iceShieldFrozenTargets ??= new Set();
    const victims = this.contactEnemies(unit).filter(v => !unit._iceShieldFrozenTargets.has(v.uid));
    if (!victims.length) return false;
    for (const v of victims) {
      if (this.isDebuffImmune(v)) {
        // Keep immune targets eligible after immunity expires, without logging every frame.
        continue;
      }
      v.frozenUntil = Math.max(v.frozenUntil ?? 0, this.time + 1.5);
      unit._iceShieldFrozenTargets.add(v.uid);
      v.slowedUntil = Math.max(v.slowedUntil ?? 0, this.time + 4);
      v.slowAtkFactor = 0.5;
      v.slowMoveFactor = 0.45;
      this.pushLog(`[${unit.name}]冰冻 ${v.name}`);
    }
    return true;
  }

  /** 地刺：同格经过的敌方受到伤害，同时反伤自身 */
  trySpikeTrap(spike) {
    if (!spike.alive || spike.atk <= 0) return false;

    spike.atkTimer -= TICK_INTERVAL * unitSlowRate(spike, this.time);
    if (spike.atkTimer > 0) return false;

    const victims = this.units.filter(
      (u) =>
        u.alive &&
        u.team !== spike.team &&
        u.lane === spike.lane &&
        Math.abs(u.col - spike.col) < 0.5 &&
        !u.isFlying(),
    );
    if (!victims.length) return false;

    spike.atkTimer = getAttackCooldown(spike.atkSpeed);
    const dmg = roundBattleAmount(Math.max(1, spike.atk));
    audio.playAttack(spike.cardId, spike);
    unitAnimPlayer.triggerAttack(spike, this);

    for (const v of victims) {
      v.takeDamage(dmg, this.time);
      this.spawnDamageFloat(v, dmg);
      if (!v.alive) {
        this.onUnitDeath(v);
        this.pushLog(`${spike.name} 刺破 ${v.name}`);
      }
    }

    spike.takeDamage(dmg, this.time);
    this.spawnDamageFloat(spike, dmg);
    if (!spike.alive) {
      this.onUnitDeath(spike);
      this.pushLog(`${spike.name} 损毁`);
    }
    return true;
  }

  tryStartFirstJump(unit) {
    if (!unit?.alive || unit.specialEffect !== 5 || unit._jumpedOnce || unit.attackingBase
      || unit.isFrozen(this.time) || unit.isStunned(this.time)
      || this.time < (unit._attackAnimUntil || 0)) return false;
    const dir = this.getMoveDir(unit);
    const gridCol = this.getUnitGridCol(unit);
    const target = this.units.find(other => other.lane === unit.lane
      && this.blocksMovement(other, unit)
      && (other.col - unit.col) * dir >= -0.05
      && [gridCol, gridCol + dir].includes(this.getUnitGridCol(other)));
    if (!target) return false;
    const jumpCol = Math.max(0, Math.min(COLS - 1, this.getUnitGridCol(target) + dir));
    if (jumpCol === gridCol) return false;
    unit._jumpedOnce = true;
    // 2026-10-21：跳跃大耳怪首次接敌跳跃 = 首次攻击（首次出手），触发后移速回落到 0.5。
    markFirstAttackTriggered(unit);
    unit._jumpFromCol = unit.col;
    unit._jumpToCol = jumpCol;
    unit._jumpStart = this.time;
    unit._jumpUntil = this.time + 0.9;
    unit.renderX = unit.col;
    unit.renderY = unit.lane;
    audio.playSfx('jump_31', { tier: 'subtle' });
    return true;
  }

  isNormalAttackBlockedBySpecial(unit) {
    if (unit._jumpUntil && this.time >= unit._jumpUntil && Number.isFinite(unit._jumpToCol)) {
      unit.col = unit._jumpToCol;
      unit.renderX = unit.col;
      unit._jumpUntil = 0;
    }
    return Boolean(unit._aerialLandingRequested || unit._baseLandingRequested
      || (unit._jumpUntil && this.time < unit._jumpUntil)
      || this.tryStartFirstJump(unit));
  }

  tryAttack(unit) {
    if (this.isNormalAttackBlockedBySpecial(unit)) return false;
    if (this.time + 1e-9 < (unit.firstAttackReadyAt ?? -Infinity)) return false;
    if ((unit.resetBlindUntil || 0) > this.time && unit.isRanged?.()) return false;
    if (unit.cardId === COLD_BREW_CARD_ID) return attackColdBrew(this, unit, TICK_INTERVAL);
    if (unit.atk <= 0) return false;
    if (isSuicideCard(unit)) return this.trySuicideBomber(unit);
    // 飞鞋怪：首次碰到目标前不普通攻击（第一次攻击 = 接触时的特殊攻击击晕）
    if (unit.cardId === 23 && !unit._firstContactStun && !unit.attackingBase) return false;
    // 跳跃中不攻击：让跳跃动画完整播放，落地后再正常攻击
    if (unit._jumpUntil && this.time < unit._jumpUntil) return false;
    // 减速：攻速减半(冷却计时器递减减半)
    unit.atkTimer -= TICK_INTERVAL * unitSlowRate(unit, this.time);
    if (unit.atkTimer > 0 || this.time < (unit._attackAnimUntil || 0)) return false;

    if (unit.cardId === 58) return this.tryMushroomAttack(unit);
    if (unit.cardId === 77) return this.tryInstantFrostAttack(unit);

    if (unit.atkRate === 3 || unit.cardId === 25) {
      return this.tryTripleAttack(unit);
    }

    const target = this.chooseTarget(unit);
    if (!target) return false;

    // 2026-10-21：飞鞋怪/跳跃大耳怪——首次真正出手后移速 0.65 → 0.5（见 getUnitMoveBucket）。
    markFirstAttackTriggered(unit);

    unit.atkTimer = Math.max(
      getAttackCooldown(unit.atkSpeed) * this.getAtkSpeedMult(unit),
      unitAnimPlayer.resolveAttackDuration(unit),
    );
    const dmg = roundBattleAmount(
      Math.max(1, unit.atk + this.getAuraBonus(unit) + (unit.tempAtkBonus ?? 0)),
    );
    audio.playAttack(unit.cardId, unit);

    if (target._isBase) {
      // 铁锤侏儒：打基地不计锤数，并视为换目标重置连击。
      if (unit.cardId === 131) { unit._hammerTarget = null; unit._hammerHits = 0; }
      if (unit.isRanged()) {
        const traj = unit.isParabola() ? 'parabola' : 'straight';
        this.fireProjectile(unit, target, dmg, {
          targetBase: unit.team === 'player' ? 'enemy' : 'player',
          trajectory: traj,
        });
      } else {
        unitAnimPlayer.triggerAttack(unit, this);
        // 同上：只显示实际扣掉的基地血量，避免基地只剩一点血时飘出溢出伤害。
        const baseDealt = Number(this.damageBase(unit.team === 'player' ? 'enemy' : 'player', dmg));
        const shown = Number.isFinite(baseDealt) && baseDealt > 0 ? baseDealt : dmg;
        if (!(this.coopBoss && unit.team === 'player')) this.spawnFloat(unit.lane, target.col, -roundBattleAmount(shown));
      }
      return true;
    }

    if (unit.isRanged()) {
      const traj = unit.isParabola() ? 'parabola' : 'straight';
      this.fireProjectile(unit, target, dmg, { trajectory: traj, targetUid: target.uid });
    } else {
      unitAnimPlayer.triggerAttack(unit, this);
      // 首次攻击特殊动画并击晕(烘焙了 secondAttackStatus 的单位，如飞鞋怪)
      if (!unit._firstAttackDone && unitAnimPlayer.hasAnimState(unit.res, 'secondAttackStatus')) {
        unit._firstAttackDone = true;
        const dur = unitAnimPlayer.animDurationOf(unit.res, 'secondAttackStatus', 0.85);
        unitAnimPlayer.triggerState(unit, this, 'secondAttackStatus', dur);
        if (target.alive && !this.isDebuffImmune(target)) {
          target.stunnedUntil = Math.max(target.stunnedUntil ?? 0, this.time + 1.5);
          this.pushLog(`[${unit.name}]首次攻击击晕 ${target.name}`);
        }
      }
      // 统一近战结算(包含溅射、特性处理)
      this.resolveMeleeImpact(unit, target, dmg);
      if (!target.alive) {
        this.pushLog(`${unit.name} 击败 ${target.name}`);
      }
    }
    return true;
  }

  tryInstantFrostAttack(unit) {
    const start = Math.max(0, Math.min(LANES - 3, unit.lane - 1));
    const dir = unit.team === 'player' ? 1 : -1;
    const targets = [start, start + 1, start + 2].map(lane => {
      const front = this.getEnemiesInLane(unit, lane)
        .filter(({ unit: target }) => dir * (target.col - unit.col) >= 0)
        .sort((a, b) => dir * (a.unit.col - b.unit.col))[0]?.unit;
      if (front) return front;
      return canUnitHitBase(unit) ? { _isBase: true, lane, col: unit.getBaseFracCol() } : null;
    }).filter(Boolean);
    if (!targets.length) return false;
    unit.atkTimer = Math.max(getAttackCooldown(unit.atkSpeed) * this.getAtkSpeedMult(unit), unitAnimPlayer.resolveAttackDuration(unit));
    // 三路法术：主行 100%，其它两行各 50%。
    const attackPower = Math.max(1, unit.atk + this.getAuraBonus(unit) + (unit.tempAtkBonus ?? 0));
    const damageForLane = lane => roundBattleAmount(attackPower * (lane === unit.lane ? 1 : 0.5));
    unitAnimPlayer.triggerAttack(unit, this);
    audio.playAttack(unit.cardId, unit);
    for (const target of targets) {
      const damage = damageForLane(target.lane);
      this.spawnImpactFx(target.lane, target.col, damage, unit.res);
      if (target._isBase) {
        const dealt = this.damageBase(unit.team === 'player' ? 'enemy' : 'player', damage);
        if (dealt > 0 && !(this.coopBoss && unit.team === 'player')) this.spawnFloat(target.lane, target.col, -dealt);
      } else {
        this.applyCardHit(unit, target, damage, { ranged: true, sourceTrajectory: 'skill' });
      }
    }
    return true;
  }

  tryTripleAttack(unit) {
    // 三路子弹：主行 100%，上下相邻行各 50%。边缘行只打实际存在的两行。
    const attackPower = Math.max(1, unit.atk + this.getAuraBonus(unit) + (unit.tempAtkBonus ?? 0));
    const damageForLane = lane => roundBattleAmount(attackPower * (lane === unit.lane ? 1 : 0.5));
    const rows = [unit.lane];
    if (unit.lane > 0) rows.push(unit.lane - 1);
    if (unit.lane < LANES - 1) rows.push(unit.lane + 1);

    let bullets = 0;
    for (const tr of rows) {
      const best = this.pickPriorityTarget(unit, this.getEnemiesInLane(unit, tr));
      let target;
      if (best) {
        target = best;
      } else if (canUnitHitBase(unit) && !unit.isMovable?.()) {
        target = {
          _isBase: true,
          lane: tr,
          col: unit.getBaseFracCol(),
          team: unit.team === 'player' ? 'enemy' : 'player',
        };
      } else {
        continue;
      }

      const hitCol = target._isBase
        ? target.col
        : getProjectileHitFrac(unit.team, target.col);

      this.fireProjectile(unit, target, damageForLane(tr), {
        trajectory: 'straight',
        targetUid: target._isBase ? null : target.uid,
        targetBase: target._isBase ? (unit.team === 'player' ? 'enemy' : 'player') : null,
        hitLane: target.lane,
        hitCol,
        resolveCol: hitCol,
      });
      bullets++;
    }

    if (bullets > 0) {
      unit.atkTimer = Math.max(
        getAttackCooldown(unit.atkSpeed) * this.getAtkSpeedMult(unit),
        unitAnimPlayer.resolveAttackDuration(unit),
      );
      audio.playAttack(unit.cardId, unit);
      this.pushLog(`${unit.name} 3路直线攻击 ${bullets} 发`);
      return true;
    }
    return false;
  }

  tryMushroomAttack(unit) {
    // 蘑菇仙人：全图攻击所有敌方在场单位（含地底/飞行），不受空地/地底隔离限制
    const targets = this.units.filter(
      (target) => target.team !== unit.team && target.alive,
    );
    if (!targets.length) return false;

    const attackDuration = unitAnimPlayer.resolveAttackDuration(unit);
    // MC58 reaches its upright staff pose at frame 52 of 80 (24 fps).
    const damageDelay = unitAnimPlayer.resolveAnimationFrameDelay(unit, 'attacking', 52, 52 / 24);
    const damage = roundBattleAmount(Math.max(1, unit.atk + this.getAuraBonus(unit) + (unit.tempAtkBonus ?? 0)));
    unit.atkTimer = 1.1 * Math.max(getAttackCooldown(unit.atkSpeed) * this.getAtkSpeedMult(unit), attackDuration);
    unitAnimPlayer.triggerAttack(unit, this, attackDuration);
    audio.playAttack(unit.cardId, unit);
    this.pendingDamageEvents.push({
      at: this.time + damageDelay,
      sourceUid: unit.uid,
      targetUids: targets.map((target) => target.uid),
      damage,
    });
    return true;
  }

  updatePendingDamageEvents() {
    if (!this.pendingDamageEvents.length) return;
    const pending = [];
    for (const event of this.pendingDamageEvents) {
      if (event.at > this.time + 1e-9) {
        pending.push(event);
        continue;
      }
      const attacker = this.units.find((unit) => unit.uid === event.sourceUid);
      if (!attacker) continue;
      for (const uid of event.targetUids ?? []) {
        const target = this.units.find((unit) => unit.uid === uid && unit.alive);
        if (!target) continue;
        this.spawnImpactFx(target.lane, target.col, event.damage, attacker.res);
        this.applyCardHit(attacker, target, event.damage, {
          ranged: true,
          // 事件自身的弹道；没标的一律当技能伤害（不参与反弹）
          sourceTrajectory: event.trajectory ?? 'skill',
          ignoreCombatLayers: true,
        });
      }
    }
    this.pendingDamageEvents = pending;
  }

  fireProjectile(unit, target, damage, opts = {}) {
    unitAnimPlayer.triggerAttack(unit, this);
    const rangeWave = [48, 92].includes(Number(unit.cardId)) && !opts.reflected;
    const waveEnd = rangeWave ? Math.max(PLAYER_BASE_FRAC, Math.min(ENEMY_BASE_FRAC,
      unit.col + (unit.team === 'player' ? 1 : -1) * getAttackPattern(unit.cardId).cells)) : null;
    const trajectory = opts.trajectory ?? 'straight';
    const targetBase = opts.targetBase ?? null;
    const isBaseShot = target._isBase || targetBase;
    const baseHitCol = unit.team === 'player' ? ENEMY_BASE_FRAC : PLAYER_BASE_FRAC;
    const hitCol = isBaseShot
      ? baseHitCol
      : (opts.hitCol ?? getProjectileHitFrac(unit.team, target.col));
    const resolveCol = isBaseShot ? baseHitCol : (opts.resolveCol ?? hitCol);
    // 子弹在攻击动画的出手帧(releaseFrame)才发射，与动画动作同步
    const openingShot = unit._cornOpeningShotPending === true;
    const releaseDelay = openingShot ? 0 : unitAnimPlayer.resolveAttackReleaseDelay(unit);
    if (openingShot) unit._cornOpeningShotPending = false;
    this.projectiles.push(
      new Projectile({
        owner: unit.team,
        lane: unit.lane,
        startCol: unit.col,
        attackerCol: unit.col,
        attackerLane: unit.lane,
        hitLane: rangeWave ? unit.lane : (opts.hitLane ?? target.lane),
        hitCol: rangeWave ? waveEnd : hitCol,
        resolveCol: rangeWave ? waveEnd : resolveCol,
        damage,
        trajectory,
        // 反弹的子弹可以用 opts.attackPattern 指定形状（null = 单目标直线），否则用发射者卡牌自己的形状
        attackPattern: rangeWave ? { ...getAttackPattern(unit.cardId), rangeWave: true }
          : ('attackPattern' in opts ? (opts.attackPattern ?? null) : (getAttackPattern(unit.cardId) || null)),
        // 黑暗精灵雷电直接命中同行最远目标，无视路径阻挡
        pierce: unit.cardId === 46 || unit.cardId === 48 || unit.cardId === 92 || opts.pierce === true,
        // 2026-09-13：允许显式传 targetUid: null（反弹子弹不锁定原射手，只按本行路径命中）
        targetUid: rangeWave || isBaseShot ? null : ('targetUid' in opts ? (opts.targetUid ?? null) : target.uid),
        targetLayerMask: getUnitAttackLayerMask(unit),
        targetBase: rangeWave ? null : targetBase,
        sourceUid: unit.uid,
        sourceRes: opts.sourceRes ?? unit.res,
        // 这颗子弹是"被弹回来的"：命中时不再触发二次反射（2026-09-12）
        reflected: opts.reflected === true,
        icon: trajectory === 'parabola' ? '🥥' : '●',
        delay: releaseDelay,
      }),
    );
  }

  updateProjectiles(dt) {
    for (const p of this.projectiles) {
      if (p.done) continue;
      if (p.targetUid && !p.collidedUnit) {
        const movingTarget = this.units.find(
          (unit) => unit.uid === p.targetUid
            && this.isProjectileCollisionTarget(p, unit),
        );
        if (movingTarget) {
          p.hitLane = movingTarget.lane;
          p.hitCol = getProjectileHitFrac(p.owner, movingTarget.col);
          p.resolveCol = p.hitCol;
        }
      }
      const prevX = p.x;
      const prevY = p.y;
      p.update(dt);
      if (p.launched) p.flightT = (p.flightT ?? 0) + dt;
      // 即使本帧已经飞到终点，也必须先做整段扫掠碰撞；否则大 dt 会直接越过目标。
      if (p.launched && (p.trajectory === 'straight' || p.trajectory === 'parabola') && !p.visualOnly && !p.pierce) {
        const dir = p.owner === 'player' ? 1 : -1;
        const lo = Math.min(prevX, p.x);
        const hi = Math.max(prevX, p.x);
        let collision = null;
        const span = p.x - prevX;
        if (span * dir >= 0) {
          for (const unit of this.units) {
            if (!unit.alive || unit.team === p.owner) continue;
            const left = Number(unit.col) - .5, right = Number(unit.col) + .5;
            if (hi + 1e-6 < left || lo - 1e-6 > right) continue;
            const front = dir > 0 ? Math.max(prevX, left) : Math.min(prevX, right);
            if (collision && (front - collision.front) * dir >= 0) continue;
            const ratio = Math.abs(span) > 1e-9 ? (front - prevX) / span : 0;
            const lane = prevY + (p.y - prevY) * Math.max(0, Math.min(1, ratio));
            if (Math.abs(unit.lane - lane) <= .5 && this.isProjectileCollisionTarget(p, unit)) {
              collision = {unit, front};
            }
          }
        }
        if (collision) {
          p.x = collision.front;
          p.y = collision.unit.lane;
          p.hitLane = collision.unit.lane;
          p.resolveCol = collision.front;
          p.collidedUnit = collision.unit;
          p.targetBase = null;
          p.targetUid = collision.unit.uid;
          p.done = true;
        }
      }
      if (p.done) resolveProjectileHit(p, this);
    }
    this.projectiles = this.projectiles.filter((p) => !p.done);
  }

  /**
   * 地面单位接触规则：
   * 同一格内若同时有双方地面单位，双方所有可移动地面单位立即回到
   * 各自进入本格时的最初点（本格入口边缘）；飞行单位不参与。
   */
  resolveGroundContactTeleports() {
    const groups = new Map();
    for (const unit of this.units) {
      if (!unit?.alive || unit._isBase === true) continue;
      if (unit.isFlying?.()) continue;
      const gridCol = this.getUnitGridCol(unit);
      const key = `${unit.lane}:${gridCol}`;
      let group = groups.get(key);
      if (!group) {
        group = { lane: unit.lane, gridCol, player: [], enemy: [] };
        groups.set(key, group);
      }
      const bucket = unit.team === 'player' ? 'player' : unit.team === 'enemy' ? 'enemy' : null;
      if (bucket) group[bucket].push(unit);
    }

    for (const group of groups.values()) {
      if (!group.player.length || !group.enemy.length) continue;
      for (const unit of [...group.player, ...group.enemy]) {
        if (unit.isMovable?.() !== true) continue;
        const enemies = (unit.team === 'player' ? group.enemy : group.player);
        if (!enemies.length) continue;
        const pairs = unit._groundTeleportPairs ??= new Map();
        const now = Number(this.time) || 0;
        const hasFreshPair = enemies.some((enemy) => {
          const pairKey = Number(unit.uid) < Number(enemy.uid)
            ? `${unit.uid}:${enemy.uid}`
            : `${enemy.uid}:${unit.uid}`;
          return now >= (pairs.get(pairKey) ?? -Infinity);
        });
        if (!hasFreshPair) continue;

        const edge = unit.team === 'player'
          ? group.gridCol - 0.49
          : group.gridCol + 0.49;
        unit.col = edge;
        unit.renderX = edge;
        unit.renderY = unit.lane;
        unit._teleportSnapAt = this.time;

        // A pair only teleports once per continuous engagement. This stops the
        // two units from being pushed back and forth across cell edges while
        // still allowing a genuinely new enemy contact to trigger a warp.
        for (const enemy of enemies) {
          const pairKey = Number(unit.uid) < Number(enemy.uid)
            ? `${unit.uid}:${enemy.uid}`
            : `${enemy.uid}:${unit.uid}`;
          pairs.set(pairKey, now + 5);
        }
        if (pairs.size > 24) {
          for (const [key, until] of pairs) if (until <= now) pairs.delete(key);
        }
      }
    }
  }

  updateUnitMovement(dt) {
    for (const unit of this.units) {
      // 两个空中敌对单位相撞即坠落变地面（不受 attacking/攻击 continue 影响）
      if (unit.alive && unit.isFlying?.()) this.landCollidingAerialUnits(unit);
      if (!unit.alive || !unit.isMovable()) continue;

      // 飞行单位(飞行忍者/幻·飞行忍者等)血量 ≤50% 立即下坠变地面单位，落地不可逆，触发落地技能。
      // 飞行水蜜桃(40)保持全程飞行：即便血量低于 50% 也不下坠。
      if (unit.viewType === 6 && unit.cardId !== 40 && unit._aerialLanded !== true && unit.hp / Math.max(1, unit.maxHp) <= 0.5) {
        this.forceAerialLanding(unit);
      }

      this.finishAerialLanding(unit);
      if (unit._aerialLandingRequested) {
        unit.renderX = unit.col;
        unit.renderY = unit.lane;
        continue;
      }

      if (unit.isStunned(this.time) || unit.isFrozen(this.time)) {
        // 2026-09-11：冰冻与眩晕一样要停住不动，且检查必须放在钻地分支（地道工兵/钻地大蒜）
        // 之前——那些分支会先 continue，导致被冻住的地下单位仍继续移动。
        unit.renderX = unit.col;
        unit.renderY = unit.lane;
        continue;
      }

      // 两个仍在空中的敌对单位相撞时，双方先落地，再按地面规则交战。
      if (this.landCollidingAerialUnits(unit)) {
        unit.renderX = unit.col;
        unit.renderY = unit.lane;
        continue;
      }

      // 钻地单位(地道工兵/钻地大蒜)：从地下直达敌方阵营最后一格，爬出后攻击基地
      if (unit.isTunnelUnit?.() && !unit._burrowEmerged && !unit._burrowReturning && !unit._burrowRefunded) {
        this.updateBurrowMovement(unit, dt);
        continue;
      }

      if (unit._burrowEmergeUntil && this.time < unit._burrowEmergeUntil) {
        unit.renderX = unit.col;
        unit.renderY = unit.lane;
        continue;
      }

      if (unit._burrowReturning) {
        this.updateBurrowReturnMovement(unit, dt);
        continue;
      }

      if (unit.attackingBase) {
        // 飞行水蜜桃在基地直接自爆；其余空中单位先落地再攻击基地。
        if (unit.isFlying?.()) {
          this.requestAerialLanding(unit, { atBase: true });
          unit.renderX = unit.col;
          unit.renderY = unit.lane;
          continue;
        }
        if (this.hasBaseLaneBlocker(unit)) continue;
        unit.renderX = unit.col;
        unit.renderY = unit.lane;
        continue;
      }

      if (unit._attackAnimUntil && this.time < unit._attackAnimUntil) {
        if (Number.isFinite(unit._attackLockCol)) unit.col = unit._attackLockCol;
        unit.renderX = unit.col;
        unit.renderY = unit.lane;
        continue;
      }

      // 冰冻：不可移动
      if (unit.isFrozen(this.time)) {
        unit.renderX = unit.col;
        unit.renderY = unit.lane;
        continue;
      }

      const dir = this.getMoveDir(unit);
      const gridCol = this.getUnitGridCol(unit);

      // 跳跃大耳怪(special 5)：跳跃中从起点插值越过目标格
      if (unit._jumpUntil && this.time < unit._jumpUntil) {
        const span = Math.max(0.001, unit._jumpUntil - unit._jumpStart);
        const frac = Math.min(1, (this.time - unit._jumpStart) / span);
        unit.col = unit._jumpFromCol + (unit._jumpToCol - unit._jumpFromCol) * frac;
        unit.renderX = unit.col;
        unit.renderY = unit.lane;
        continue;
      }

      // 跳跃大耳怪(special 5)：前方一格有阻挡敌人 → 跳过一格越过首个单位(仅一次)；
      // 若落点超出战场(后面是基地)，直接跳到最后一格(COLS-1)打基地
      if (unit._jumpUntil && this.time >= unit._jumpUntil) {
        unit.col = unit._jumpToCol;
        unit._jumpUntil = 0;
      }
      if (this.tryStartFirstJump(unit)) continue;

      // 停止移动判定：
      //  - 近战(射程1)：必须「接触」前方格才有敌人阻挡才停 → 走到敌人面前才攻击（修复"距离没到就攻击"）
      //  - 远程(射程>1)：射程内有敌方目标即可停
      // 飞鞋怪例外：必须「碰到」目标才触发特殊攻击击晕，接触前继续前进
      if (unit.cardId === 23 && !unit._firstContactStun) {
        // 继续移动，直到撞到敌人触发 tryFirstContactStun
      } else if (
        this.hasBlockingEnemyInCell(unit, gridCol + dir) ||
        (unit.range > 1 && this.getEnemiesInLane(unit, unit.lane).length > 0)
      ) {
        unit.renderX = unit.col;
        unit.renderY = unit.lane;
        continue;
      }

      if (this.hasBlockingEnemyInCell(unit, gridCol)) {
        // 撞到阻挡敌人：接触点爆闪(bump 特效)，节流避免连续闪烁
        if (!unit._lastBumpAt || this.time - unit._lastBumpAt > 0.6) {
          unit._lastBumpAt = this.time;
          this.spawnBumpFx(unit.lane, unit.col);
        }
        // 飞鞋怪：首次碰到敌方目标立刻释放特殊攻击击晕(先手控制)
        this.tryFirstContactStun(unit);
        if (isSuicideCard(unit) && this.trySuicideBomber(unit)) {
          unit.renderX = unit.col;
          unit.renderY = unit.lane;
        }
        continue;
      }

      let slowFactor = 1;
      if (unit.slowedUntil && this.time < unit.slowedUntil) {
        slowFactor = Number.isFinite(Number(unit.slowMoveFactor)) ? Number(unit.slowMoveFactor) : 0.45;
      }
      if ((unit.resetTorrentUntil || 0) > this.time) slowFactor = Math.min(slowFactor, .5);
      if ((unit.resetSandUntil || 0) > this.time) slowFactor = Math.min(slowFactor, .8);
      if ((unit.resetSongUntil || 0) > this.time) slowFactor *= 1.1;
      const moveMult = this.getMoveSpeedMult(unit);

      const speed = getMoveColPerSec(getUnitMoveBucket(unit)) * slowFactor * moveMult;
      if (speed <= 0) continue;

      let nextCol = unit.col + dir * speed * dt;

      // 单位中心连续走到网格外沿再切换基地攻击；不能在半格阈值处瞬移到整列中心。
      if (dir < 0 && nextCol <= PLAYER_GRID_EDGE_FRAC) {
        unit.col = PLAYER_GRID_EDGE_FRAC;
        unit.attackingBase = true;
        this.requestAerialLanding(unit, { atBase: true });
        this.pushLog(`[${unit.name}]开始攻击基地`);
        unit.renderX = unit.col;
        unit.renderY = unit.lane;
        continue;
      } else if (dir > 0 && nextCol >= ENEMY_GRID_EDGE_FRAC) {
        unit.col = ENEMY_GRID_EDGE_FRAC;
        unit.attackingBase = true;
        this.requestAerialLanding(unit, { atBase: true });
        this.pushLog(`[${unit.name}]开始攻击基地`);
        unit.renderX = unit.col;
        unit.renderY = unit.lane;
        continue;
      }

      const nextGridCol = Math.max(0, Math.min(COLS - 1, Math.round(nextCol)));
      if (nextGridCol !== gridCol && this.hasBlockingEnemyInCell(unit, nextGridCol)) {
        // 飞鞋怪：接近到接触距离时立刻释放特殊攻击击晕
        this.tryFirstContactStun(unit);
        if (isSuicideCard(unit) && this.trySuicideBomber(unit)) {
          unit.renderX = unit.col;
          unit.renderY = unit.lane;
          continue;
        }
        if (!unit.isFlying()) {
          const boundary = (gridCol + nextGridCol) / 2;
          nextCol = dir > 0 ? Math.min(nextCol, boundary - 0.01) : Math.max(nextCol, boundary + 0.01);
        }
      }

      if (isSuicideCard(unit) && this.unitsInSuicideContact(unit).length) {
        if (this.trySuicideBomber(unit)) {
          unit.renderX = unit.col;
          unit.renderY = unit.lane;
          continue;
        }
      }

      if (Math.abs(nextCol - unit.col) < 1e-6) continue;

      unit.col = nextCol;
      unit.renderX = unit.col;
      unit.renderY = unit.lane;
    }
    this.resolveGroundContactTeleports();
  }

  updateBurrowReturnMovement(unit, dt) {
    const dir = unit.team === 'player' ? -1 : 1;
    if (unit._attackAnimUntil && this.time < unit._attackAnimUntil) {
      if (Number.isFinite(unit._attackLockCol)) unit.col = unit._attackLockCol;
      unit.renderX = unit.col;
      unit.renderY = unit.lane;
      return;
    }
    const gridCol = this.getUnitGridCol(unit);
    const enemies = this.getEnemiesInLane(unit, unit.lane);
    if (
      this.hasBlockingEnemyInCell(unit, gridCol)
      || this.hasBlockingEnemyInCell(unit, gridCol + dir)
      || (unit.range > 1 && enemies.length > 0)
    ) {
      unit.renderX = unit.col;
      unit.renderY = unit.lane;
      return;
    }
    const speed = getMoveColPerSec(unit.moveSpeed);
    if (speed <= 0) return;
    const ownBaseCol = unit.team === 'player' ? PLAYER_GRID_EDGE_FRAC : ENEMY_GRID_EDGE_FRAC;
    const nextCol = unit.col + dir * speed * dt;
    const arrived = dir < 0 ? nextCol <= ownBaseCol : nextCol >= ownBaseCol;
    unit.col = arrived ? ownBaseCol : nextCol;
    unit.renderX = unit.col;
    unit.renderY = unit.lane;
    unit.attackingBase = false;
    unit._burrowFacingReversed = true;
    if (!arrived) return;

    unit._burrowReturned = true;
    unit._burrowRefundPending = true;
    const refunded = this.onBurrowReturn?.(unit) === true;
    unit._burrowRefunded = refunded;
    // 2026-10-10（要求）：地道工兵 / 钻地大蒜回到自家基地时不再 unit.hp = 0「掉血死掉」，
    // 而是**直接从战场移除**（与自爆单位同一套：不播死亡动画、不走掉血、不计击杀/不掉落）。
    // 判定来自服务端 AES-256-GCM 加密下发的规则（这里只读同步缓存），
    // 同时异步向服务端要一份加密结算指令确认（以服务端为准，客户端无法自己编返还）。
    const action = burrowReturnAction();
    unit.alive = false;
    unit._burrowRemoved = true;
    unit._deathUntil = this.time;
    if (action === 'remove') {
      void requestBurrowInstruction(unit.cardId).then((instruction) => {
        if (instruction?.refund === true) {
          this.pushLog(`[${unit.name}]服务端确认：返回基地可返还部署资源`);
        }
      }).catch(() => {});
    }
    this.pushLog(`[${unit.name}]成功返回己方基地${refunded ? '，返还部署资源' : ''}`);
  }

  /** 钻地移动：无视沿途阻挡直达敌方后排，爬出后返向己方基地。 */
  updateBurrowMovement(unit, dt) {
    if (unit.attackingBase) {
      unit.renderX = unit.col;
      unit.renderY = unit.lane;
      return;
    }
    if (unit._burrowTargetCol == null) {
      unit._burrowTargetCol = unit.team === 'player' ? COLS - 1 : 0;
    }
    const dir = this.getMoveDir(unit);
    const speed = getMoveColPerSec(unit.moveSpeed);
    if (speed <= 0) return;
    const targetCol = unit._burrowTargetCol;
    let nextCol = unit.col + dir * speed * dt;
    const arrived = dir > 0 ? nextCol >= targetCol - 0.05 : nextCol <= targetCol + 0.05;
    if (arrived) {
      unit.col = targetCol;
      unit._burrowTargetCol = null;
      unit._burrowEmerged = true;
      unit._burrowReturning = true;
      unit._burrowFacingReversed = true;
      unit.attackingBase = false;
      const emergeDuration = unitAnimPlayer.animDurationOf(unit.res, 'toGround', 0.8);
      unit._burrowEmergeUntil = this.time + emergeDuration;
      unitAnimPlayer.triggerState(unit, this, 'toGround', emergeDuration);
      this.pushLog(`[${unit.name}]在敌方后排爬出，开始返回己方基地`);
    } else {
      unit.col = nextCol;
      // 与循环的 underMoving 动画同步，按一个动画周期补播原版钻地移动音。
      const soundInterval = Math.max(0.8, unitAnimPlayer.resolveAnimationDuration(unit, 'underMoving', 0.9));
      if (this.time >= (Number(unit._burrowNextSoundAt) || 0)) {
        unit._burrowNextSoundAt = this.time + soundInterval;
        audio.playMove(unit.cardId);
      }
    }
    unit.renderX = unit.col;
    unit.renderY = unit.lane;
  }

  damageBase(side, amount) {
    const dmg = roundBattleAmount(amount);
    if (side === 'enemy') {
      this.enemyHeroHp = roundBattleAmount(Math.max(0, this.enemyHeroHp - dmg));
      if (!this.trainingMode) this.pushLog(`敌方基地 -${dmg} HP`);
    } else if (!this.trainingMode) {
      this.heroHp = roundBattleAmount(Math.max(0, this.heroHp - dmg));
      this.pushLog(`己方基地 -${dmg} HP`);
    }
  }

  rollDeathDrop(unit) {
    if (
      !this.lootEnabled
      || !unit
      || unit._lootRolled
      || unit.team !== 'enemy'
      || unit.pvpNeutral === true
      || unit.bossCommanderOnly === true
      || unit.isBoss === true
      || unit.pvpBoss === true
    ) return null;

    unit._lootRolled = true;
    if ((this.lootDrops?.length || 0) >= BATTLE_LOOT_DROP_CAP) return null;
    const dnaDrop = appendDnaDeathDrop(this, unit);
    const level = Math.max(1, Math.min(5, Math.floor(Number(unit.quality) || 1)));
    const chance = normalDropChanceForQuality(level);
    const roll = Number(this.rng());
    if (!Number.isFinite(roll) || roll >= chance) return dnaDrop;
    if ((this.lootDrops?.length || 0) >= BATTLE_LOOT_DROP_CAP) return dnaDrop;

    const drop = {
      id: ++this._lootDropSeq,
      itemId: 10000 + level,
      count: 1,
      lane: Math.max(0, Math.min(LANES - 1, Math.floor(Number(unit.lane) || 0))),
      col: Math.max(0, Math.min(COLS - 1, Number(unit.col) || 0)),
      sourceUid: Number(unit.uid) || 0,
      sourceCardId: Number(unit.cardId) || 0,
      createdAt: Number(this.time) || 0,
    };
    this.lootDrops.push(drop);
    this.pushLog(`[${unit.name}]掉落 ${level}级强化粉`);
    return drop;
  }

  onUnitDeath(unit) {
    if (unit._rebirthUntil != null) return;
    // 2026-10-09：4-4 的火龙/蘑菇仙人"死后 9 波才补下一只"需要记下死亡波次
    this.noteScheduledUnitDeath(unit);

    unitAnimPlayer.markDeath(unit, this);
    // 击杀计数（任务/成就上报）
    recordBattleKill(this, unit);
    if (unit.team === 'player') unit._diedThisBattle = true;
    // 2026-09-12：死亡必须能看到"结算数字"。多数伤害路径会先调 spawnDamageFloat
    // （本帧飘过就不再补），但反射/吞噬/吞噬结算等路径是直接 takeDamage + onUnitDeath，
    // 之前这种死法完全没有数字。这里用实际扣血量补一个。
    if (!unit._suicideDeathHandled && unit.__damageFloatAt !== this.time) {
      const shown = roundBattleAmount(Number(unit.lastDamageDealt) || 0);
      if (shown > 0 && unit.isBoss !== true && unit.pvpBoss !== true && unit.bossCommanderOnly !== true) {
        this.spawnFloat(unit.lane, unit.col, -shown);
        unit.__damageFloatAt = this.time;
      }
    }
    audio.playDeath(unit.cardId);

    // 重生史莱姆：死亡后满血原地复活，只能复活1次
    if (unit.cardId === 109 && !unit._revivedOnce) {
      unit._revivedOnce = true;
      unit.alive = false;
      unit._deathFrozen = false;
      unit._deathAnimStartedAt = this.time;
      // 先完整播放死亡动画；随后用 0.22s 快速倒放死亡帧，然后复活并清掉死亡态。
      const deathDuration = Math.max(0.35, Number(unit._deathUntil) - this.time || 19 / 12);
      unit._deathForwardUntil = this.time + deathDuration;
      unit._deathUntil = unit._rebirthUntil = unit._deathForwardUntil + 0.22;
      (this.rebirthingSlimes ??= new Set()).add(unit);
      this.pushLog(`[${unit.name}]满血复活！`);
      return;
    }

    // 死神：死亡后满血原地复活2次
    if (unit.cardId === 57 && (unit._reviveCount ?? 0) < 2) {
      unit._reviveCount = (unit._reviveCount ?? 0) + 1;
      unit.alive = true;
      unit.hp = unit.maxHp;
      unit._deathUntil = undefined;
      this.pushLog(`[${unit.name}]满血复活(${unit._reviveCount}/2)`);
      return;
    }

    if (unit._deathResolved) return;
    unit._deathResolved = true;
    this.rollDeathDrop(unit);

    // 软泥忍者怪：非冰冻死亡固定分身出2只小软泥；冰冻死亡不分裂。
    // 用独立标记保证死亡入口漏调 onUnitDeath 时也只补分裂一次。
    if (unit.cardId === 28 && !unit._slimeSplitResolved) {
      unit._slimeSplitResolved = true;
      const frozenAtDeath = Boolean(unit._deathFrozen)
        || Boolean(unit.frozenUntil && this.time < unit.frozenUntil);
      if (!frozenAtDeath) {
        for (let i = 0; i < 2; i++) this.spawnSummon(29, unit.lane, unit.col, unit.team, {
          pvpBossMinion: Boolean(unit.pvpBossMinion),
          pvpOwnerUserId: unit.pvpOwnerUserId ?? null,
        });
      }
    }
    // 真·西瓜大郎：死亡后爆炸，对周围3x3格范围内敌方单位造成伤害。
    // 2026-10-07（要求）：爆炸伤害 = 1.5 倍单次攻击（原来 1 倍，和普通一拳一样没打击感）。
    if (unit.cardId === 30) {
      this.deathExplosion(unit, 1, unit.atk * 1.5);
    }
    // 猕猴桃剑客：死亡后单格附近所有敌方单位眩晕
    if (unit.cardId === 69) {
      this.deathStun(unit, 0, 1.5);
    }
    // 超级猕猴桃剑客：死亡后3x3格范围内所有敌方单位眩晕
    if (unit.cardId === 102) {
      this.deathStun(unit, 1, 2);
    }
  }

  /**
   * 基地格召唤后的强制位移：
   * 己方在最后一格(基地格)召唤单位时，正在攻击该基地的敌方可移动单位
   * 必须退回最后一格的入口位置，先和新召唤的单位交战。
   */
  /**
   * 召唤/部署瞬间的敌方位移：
   * 召唤卡进入的格子里若有敌方单位，敌方瞬移到该格入口；
   * 基地召唤时，所有正在攻击该基地的敌方可移动单位同样站到基地格入口。
   * 只在召唤瞬间执行，普通移动相遇不瞬移。
   */
  displaceEnemiesAfterSummon(summoned) {
    if (!summoned?.alive) return 0;
    const gridCol = this.getUnitGridCol(summoned);
    const enemyTeam = summoned.team === 'player' ? 'enemy' : 'player';
    const baseCell = summoned.team === 'player' ? 0 : COLS - 1;
    const isBaseSummon = gridCol === baseCell;
    const entryCol = (unit, cell) => unit.team === 'player'
      ? cell - 0.49
      : cell + 0.49;
    let shifted = 0;
    for (const unit of this.units) {
      if (!unit?.alive || unit.team !== enemyTeam || unit.isMovable?.() !== true) continue;
      const sameCell = unit.lane === summoned.lane && this.getUnitGridCol(unit) === gridCol;
      const baseAttacker = isBaseSummon && unit.attackingBase === true;
      if (!sameCell && !baseAttacker) continue;
      const cell = baseAttacker ? baseCell : gridCol;
      unit.col = entryCol(unit, cell);
      unit.renderX = unit.col;
      unit.renderY = unit.lane;
      unit.attackingBase = false;
      unit._baseLandingRequested = false;
      unit._teleportSnapAt = this.time;
      unit._lastOverlapResolvedCol = unit.col;
      shifted++;
    }
    if (shifted > 0) {
      this.pushLog(`${summoned.name} 召唤，${shifted} 个敌方单位瞬移到本格入口`);
    }
    return shifted;
  }

  /** 召唤一只卡牌单位到指定位置附近(用于死亡分身/定时造怪) */
  spawnSummon(cardId, lane, col, team, {
    exact = false,
    deployEffect = true,
    preload = true,
    log = true,
    pvpBossMinion = false,
    pvpOwnerUserId = null,
  } = {}) {
    if (this.defenseCleanup && team === 'enemy') return null;
    const card = this.db.getById(cardId);
    if (!card) return null;
    let placeCol = col;
    if (!exact) {
      const candidates = [col, col - 1, col + 1].filter((x) => x >= 0 && x < COLS);
      for (const cand of candidates) {
        if (this.getUnitsAt(lane, cand).length === 0) {
          placeCol = cand;
          break;
        }
      }
    }
    const unit = new BattleUnit({ card, lane, col: placeCol, team });
    if (pvpBossMinion) unit.pvpBossMinion = true;
    if (pvpOwnerUserId != null) unit.pvpOwnerUserId = pvpOwnerUserId;
    this.initUnitSpawnFade(unit, { preload });
    this.units.push(unit);
    this.displaceEnemiesAfterSummon(unit);
    if (deployEffect) this.pushDeployEffect(lane, placeCol, unit.craftQuality);
    if (log) this.pushLog(`[${card.name}]被召唤 → 第${lane + 1}路 ${placeCol}列`);
    return unit;
  }

  /** 死亡爆炸：对周围 (2r+1)x(2r+1) 敌方单位造成伤害，可选眩晕 */
  deathExplosion(unit, radius, damage, stunSec = 0) {
    const t = this.time;
    const centerCol = Math.round(unit.col);
    const dmg = roundBattleAmount(Math.max(1, damage));
    // 2026-10-07：以前这里只飘伤害字、一个爆炸动画都不放，玩家以为"真·西瓜大郎的自爆没做"。
    // 借自爆卡(40/61/65)那套带 baoza 的爆炸序列，让死亡爆炸看得见。
    this.spawnImpactFx(unit.lane, centerCol, dmg, unit.res, DEATH_BOOM_RES);
    for (let dr = -radius; dr <= radius; dr++) {
      for (let dc = -radius; dc <= radius; dc++) {
        const tr = unit.lane + dr;
        const tc = centerCol + dc;
        if (tr < 0 || tr >= LANES || tc < 0 || tc >= COLS) continue;
        for (const u of this.getUnitsAt(tr, tc)) {
          if (!u.alive || u.team === unit.team || u.isLowTarget?.()) continue;
          const dealt = u.takeDamage(dmg, t);
          this.spawnDamageFloat(u, dealt);
          if (stunSec && u.alive && !this.isDebuffImmune(u)) u.stunnedUntil = Math.max(u.stunnedUntil ?? 0, t + stunSec);
          if (!u.alive) this.onUnitDeath(u);
        }
      }
    }
    if (radius >= 1) this.pushLog(`[${unit.name}]死亡爆炸 ${2 * radius + 1}x${2 * radius + 1}`);
  }

  /** 死亡眩晕：周围 (2r+1)x(2r+1) 敌方单位眩晕 */
  deathStun(unit, radius, stunSec) {
    const t = this.time;
    const centerCol = Math.round(unit.col);
    for (let dr = -radius; dr <= radius; dr++) {
      for (let dc = -radius; dc <= radius; dc++) {
        const tr = unit.lane + dr;
        const tc = centerCol + dc;
        if (tr < 0 || tr >= LANES || tc < 0 || tc >= COLS) continue;
        for (const u of this.getUnitsAt(tr, tc)) {
          if (!u.alive || u.team === unit.team) continue;
          if (this.isDebuffImmune(u)) continue;
          u.stunnedUntil = Math.max(u.stunnedUntil ?? 0, t + stunSec);
        }
      }
    }
    this.pushLog(`[${unit.name}]死亡眩晕 ${2 * radius + 1}x${2 * radius + 1}`);
  }

  /** 技能释放特效(由 BattleSkillSystem.showEffect 调用，渲染器用 skillAnimPlayer 绘制) */
  pushSkillEffect(kind, target, radius, skillId, duration, loop = false) {
    const fullScreen = Number(skillId) === 504 || Number(skillId) === 559 || !target || target.lane == null || target.col == null;
    // 性能：同屏技能特效上限（超限丢弃最旧，避免全屏动画叠加掉帧）
    // 火墙的五个分段不能被其他技能挤掉；仅裁剪短暂施法动画。
    let excess = this.skillFx.filter(fx => fx.kind !== 'fire_wall').length - (kind === 'fire_wall' ? 10 : 9);
    for (let i = 0; i < this.skillFx.length && excess > 0;) {
      if (this.skillFx[i].kind === 'fire_wall') { i++; continue; }
      this.skillFx.splice(i, 1); excess--;
    }
    this.skillFx.push({
      kind,
      lane: fullScreen ? Math.floor(LANES / 2) : target.lane,
      col: fullScreen ? Math.floor(COLS / 2) : target.col,
      radius: Number(radius) || 0,
      skillId,
      fullScreen,
      loop: loop === true,
      t: 0,
      duration: Math.max(0.2, Number(duration) || 0.9),
    });
  }

  /** 子弹命中特效(命中点 baoza 爆炸；寿命放宽以容纳长动画，渲染端播完淡出) */
  spawnImpactFx(lane, col, amount, res = null, boomRes = null) {
    this.impactFx.push({
      lane,
      col,
      amount: Number(amount) || 0,
      res: res != null ? String(res) : null,
      boomRes: boomRes != null ? String(boomRes) : null,
      t: 0,
      life: Number(res) === 77 ? 0.8 : 2,
    });
  }

  /** 白光斩(帶刀中尉)：对自身前方所有敌方单位造成伤害 */
  whiteSlashStrike(attacker, damage) {
    if (!attacker?.alive) return;
    // A dedicated event cannot be merged into an unrelated regular hit by the FX budget.
    this.impactFx.push({ kind: 'white_slash', lane: attacker.lane, col: attacker.col,
      amount: 0, res: '76', team: attacker.team, t: 0, life: 0.65 });
    const dir = attacker.team === 'player' ? 1 : -1;
    const selfC = Math.round(attacker.col ?? 0);
    for (const u of this.units) {
      if (!u.alive || u.team === attacker.team || u.isLowTarget?.()) continue;
      if (!this.canUnitHitTargetLayer(attacker, u)) continue;
      if (u.lane !== attacker.lane) continue;
      const ah = dir * (Math.round(u.col) - selfC);
      if (ah < 0) continue;
      const dealt = u.takeDamage(damage, this.time);
      this.spawnDamageFloat(u, dealt);
      if (!u.alive) this.onUnitDeath(u);
    }
  }

  /**
   * 统一命中结算：伤害 + 全部卡牌特性(近战与远程共用)。
   * 覆盖：吸血/命中回血/总生命回血/偷资源/中毒/眩晕/定身/冰冻/减速/灼烧/
   * 克制倍率/加资源/秒杀/白光斩/受害者反射/火图腾灼烧近战。
   */
  applyCardHit(attacker, vic, baseDamage, {
    ranged = false,
    ignoreCombatLayers = false,
    // 2026-09-12：用于"把子弹真的弹回去"。反弹出来的子弹命中时 reflected=true，
    // 此时不再触发二次反射（避免两边互相弹个没完）；sourcePattern/sourceRes 让反弹的
    // 子弹沿用被打回去的那颗子弹的形状与外观。
    reflected = false,
    sourcePattern = undefined,
    sourceRes = null,
    // 2026-09-13：这颗伤害是**什么弹道**打过来的（'straight' / 'parabola' / null=近战）。
    // 要求：反弹效果只对"直线子弹"生效。
    sourceTrajectory = null,
    // 溅射目标：用于极·寒冰椰子的差异化减速，普通主目标仍使用完整减速。
    splash = false,
  } = {}) {
    if (!attacker || !vic || !vic.alive) return 0;
    if (!ignoreCombatLayers && !this.canUnitHitTargetLayer(attacker, vic)) return 0;
    const traits = getCardTraits(attacker.cardId) || {};
    const t = this.time;

    // 火龙：攻击力 = 基础攻击 + 当前所有资源量之和
    let dmg = baseDamage;
    if (getAttackPattern(attacker.cardId)?.addResources) {
      dmg += roundBattleAmount((this.sunlight ?? 0) + (this.food ?? 0));
    }
    // 邪恶狼骑：对防御类伤害 ×2；疯狂战士：对远程/法师伤害 ×2
    if (traits.doubleVsDefender && (vic.isProtector?.() || vic.isDefensive?.() || vic.atkStyle === 1)) dmg *= 2;
    if (traits.doubleVsRanged && vic.isRanged?.()) dmg *= 2;
    // 嗜血鲨(128)：目标生命低于50%时，本次伤害提升25%。
    if (traits.woundedStrikeThreshold && vic.maxHp > 0 && vic.hp / vic.maxHp < traits.woundedStrikeThreshold) {
      dmg *= 1 + Math.max(0, Number(traits.woundedStrikeBonus) || 0);
    }
    // 石巨人：重拳秒杀敌方地面单位。图鉴写"对橙、红卡无效"，而 4=紫、5=橙、6=红
    // （见 ResetEconomy.RESET_TIER_NAMES），所以门槛是 < 5 —— 之前写的 < 4 把紫卡也免疫了，和文案不符。
    if (traits.executeLowQuality && !vic.isFlying?.() && (vic.quality ?? 1) < 5) dmg = Math.max(dmg, vic.hp);
    dmg = roundBattleAmount(Math.max(1, dmg));

    const dealt = vic.takeDamage(dmg, t);
    this.spawnDamageFloat(vic, dealt);

    // 嗜血鲨(128)：击杀目标后提升攻击力，本场最多叠加5次。
    if (!vic.alive && attacker.alive && traits.attackOnKillBonus) {
      const maxStacks = Math.max(1, Number(traits.attackOnKillMaxStacks) || 1);
      const stacks = Math.min(maxStacks, Number(attacker._attackOnKillStacks) || 0);
      if (stacks < maxStacks) {
        attacker._attackOnKillStacks = stacks + 1;
        attacker.atk = roundBattleAmount((Number(attacker.atk) || 0) + Number(traits.attackOnKillBonus));
        this.pushLog?.(`[${attacker.name}]嗜血本能：攻击力提升至 ${attacker.atk}（${attacker._attackOnKillStacks}/${maxStacks}）`);
      }
    }

    let healedAttacker = false;
    if (traits.lifestealRatio) {
      const heal = Math.max(0, dealt * traits.lifestealRatio);
      if (heal > 0) healedAttacker = attacker.heal(heal) > 0 || healedAttacker;
    }
    if (traits.healOnHitRatio) {
      const heal = Math.max(0, dealt * traits.healOnHitRatio);
      if (heal > 0) healedAttacker = attacker.heal(heal) > 0 || healedAttacker;
    }
    // 恢复史莱姆：每攻击3次后，下一次攻击恢复自身最大生命值的15%。
    // 计数只在命中结算时推进；第4次命中触发回血并清零，再重新累计3次。
    if (traits.healMaxHpOnHit) {
      const everyHits = Math.max(0, Number(traits.healEveryHits) || 0);
      if (everyHits > 0) {
        const hitStreak = (Number(attacker._healMaxHpHits) || 0) + 1;
        if (hitStreak > everyHits) {
          healedAttacker = attacker.heal(attacker.maxHp * traits.healMaxHpOnHit) > 0 || healedAttacker;
          attacker._healMaxHpHits = 0;
        } else {
          attacker._healMaxHpHits = hitStreak;
        }
      } else if (!attacker._healMaxHpCdUntil || t >= attacker._healMaxHpCdUntil) {
        healedAttacker = attacker.heal(attacker.maxHp * traits.healMaxHpOnHit) > 0 || healedAttacker;
        attacker._healMaxHpCdUntil = t + (traits.healCooldownSec ?? 0);
      }
    }
    if (healedAttacker) audio.playHeal(attacker);
    // 大肚神偷：偷取1点资源(对英雄无效——打基地不经过此路径)
    if (traits.stealResource) {
      if (this.sunlight < MAX_RESOURCE) this.sunlight += 1;
      if (this.food < MAX_RESOURCE) this.food += 1;
    }

    const areaPoison = Number(attacker.cardId) === 75;
    // A forward multi-hit swing rolls its special once, not once per victim.
    const canRollPoison = !areaPoison || attacker._poisonRollAt !== t;
    if (areaPoison) attacker._poisonRollAt = t;
    if (traits.poisonChance && canRollPoison && Math.random() < traits.poisonChance) {
      const dir = attacker.team === 'player' ? 1 : -1;
      const targets = areaPoison ? this.units.filter(u => {
        const ahead = dir * (this.getUnitGridCol(u) - this.getUnitGridCol(attacker));
        return u.alive && !u.bossCommanderOnly && u.team !== attacker.team && Math.abs(u.lane - attacker.lane) <= 1
          && ahead >= 1 && ahead <= 3 && this.canUnitHitTargetLayer(attacker, u);
      }) : [vic];
      for (const target of targets) {
        if (this.isDebuffImmune(target)) continue;
        target.dots ??= [];
        target.dots.push({ kind: 'poison', dps: traits.poisonDps || 3,
          until: t + (traits.poisonSec || 5), every: 1, nextAt: t + 1 });
      }
      // Headless authority does not load sprite sheets; the known state must still be broadcast.
      if (areaPoison) {
        unitAnimPlayer.triggerState(attacker, this, 'secondAttackStatus',
          unitAnimPlayer.animDurationOf(attacker.res, 'secondAttackStatus', 1.5));
      }
    }
    if (traits.stunChance && Math.random() < traits.stunChance && !this.isDebuffImmune(vic)) {
      vic.stunnedUntil = Math.max(vic.stunnedUntil || 0, t + (traits.stunSec || 1.5));
    }
    // 超级小麦：定身
    if (traits.rootChance && Math.random() < traits.rootChance && !this.isDebuffImmune(vic)) {
      vic.stunnedUntil = Math.max(vic.stunnedUntil || 0, t + (traits.rootSec || 2.5));
    }
    // 极寒大法师：冻结
    if (traits.freezeChance && Math.random() < traits.freezeChance && !this.isDebuffImmune(vic)) {
      vic.frozenUntil = Math.max(vic.frozenUntil || 0, t + (traits.freezeSec || 1.5));
    }
    if (traits.slowSec && !this.isDebuffImmune(vic)) {
      const splashAtk = splash ? Number(traits.splashSlowAtkFactor) : NaN;
      const splashMove = splash ? Number(traits.splashSlowMoveFactor) : NaN;
      vic.slowAtkFactor = Number.isFinite(splashAtk) ? splashAtk : 0.5;
      vic.slowMoveFactor = Number.isFinite(splashMove) ? splashMove : 0.45;
      vic.slowedUntil = Math.max(vic.slowedUntil || 0, t + traits.slowSec);
    }
    if (traits.burnDps && traits.burnSec && !this.isDebuffImmune(vic)) {
      vic.dots = vic.dots ?? [];
      vic.dots.push({ kind: 'burn', dps: traits.burnDps, until: t + traits.burnSec, every: 1 });
    }
    // 长矛哥布林(129)：长矛贯穿命中的敌人会流血，3秒内每秒受到攻击力20%的伤害，最多叠2层。
    if (traits.bleedRatio && vic.alive && !this.isDebuffImmune(vic)) {
      const maxStacks = Math.max(1, Number(traits.bleedMaxStacks) || 1);
      const bleedDps = Math.max(1, roundBattleAmount((Number(attacker.atk) || 0) * Number(traits.bleedRatio)));
      const bleedSec = Math.max(0.5, Number(traits.bleedSec) || 3);
      vic.dots = vic.dots ?? [];
      const existing = vic.dots.find((dot) => dot.kind === 'bleed' && (Number(dot.until) || 0) > t);
      if (existing) {
        existing.stacks = Math.min(maxStacks, (Number(existing.stacks) || 1) + 1);
        existing.dps = Math.min(bleedDps * maxStacks, Number(existing.dps || 0) + bleedDps);
        existing.until = Math.max(Number(existing.until) || 0, t + bleedSec);
        existing.nextAt = Math.min(Number(existing.nextAt) || t + 1, t + 1);
      } else {
        vic.dots.push({
          kind: 'bleed',
          dps: bleedDps,
          until: t + bleedSec,
          every: 1,
          nextAt: t + 1,
          stacks: 1,
        });
      }
    }
    // 帶刀中尉：白光斩
    if (traits.whiteSlashChance && Math.random() < traits.whiteSlashChance && attacker.alive) {
      this.whiteSlashStrike(attacker, dealt);
    }

    // 受害者反射：荆棘战士(87，近战反伤)；巨盾核桃卫兵(21)/战盔巨头怪(27) 只反弹直线子弹
    // 2026-10-09（要求）：子弹反射**只认直线弹道**（抛物线/曲线一律不弹、也不反伤）；
    //   近战只有带 meleeReflectChance 的卡才反伤 —— 21/27 只有 projectileReflectChance，不再吃近战。
    const vicTraits = getCardTraits(vic.cardId) || {};
    // 2026-10-09（要求）：**只有纯单体直线子弹才反弹** ——
    //   ① 抛物线、全屏弹幕、技能直伤一律不弹（靠 sourceTrajectory 标记区分）；
    //   ② 带溅射/范围图案的子弹也不弹（花生神射手 1x3 row_splash 等 —— 反馈
    //      "还在弹花生神射手的"，就是因为它的弹是直线弹道但带溅射，之前只看了弹道）。
    // 判定：直线弹道 + 无溅射图案。
    const straightBullet = ranged && sourceTrajectory === 'straight' && sourcePattern == null;
    const reflectChance = straightBullet
      ? (Number(vicTraits.projectileReflectChance) || 0)
      : (ranged ? 0 : (Number(vicTraits.meleeReflectChance) || 0));
    if (!reflected && attacker.alive && reflectChance && Math.random() < reflectChance) {
      const reflectDmg = roundBattleAmount(Math.max(1, dealt * (vicTraits.reflectRatio ?? 0.5)));
      // 2026-09-13（要求）：
      //   ① **只反弹直线子弹**；
      //   ② **反弹为本行** —— 弹回去的子弹只走反射者自己这一行，
      //      不跟着原射手跑（原来 hitLane 取的是目标行，射手在别的行就会飞过去）；
      //      因此也不锁定原射手，而是打回本行路径上的第一个敌人（通常是原射手本人）。
      //   ③ 反弹弹固定单目标直线（不再继承源弹的溅射形状，避免溅射跨行）。
      if (straightBullet && vic.alive) {
        this.fireProjectile(vic, attacker, reflectDmg, {
          trajectory: 'straight',
          hitLane: vic.lane,
          targetUid: null,
          attackPattern: null,
          sourceRes: sourceRes ?? vic.res,
          reflected: true,
        });
        this.pushLog(`[${vic.name}]把 ${attacker.name} 的子弹沿本行弹了回去`);
      } else {
        attacker.takeDamage(reflectDmg, t);
        if (!attacker.alive) this.onUnitDeath(attacker);
      }
    }
    // 火图腾：被近战攻击时使攻击者灼烧
    if (!ranged && vicTraits.burnMelee && attacker.alive && !this.isDebuffImmune(attacker)) {
      attacker.dots = attacker.dots ?? [];
      attacker.dots.push({ kind: 'burn', dps: vicTraits.burnDps || 3, until: t + (vicTraits.burnSec || 5), every: 1 });
    }

    if (!vic.alive) this.onUnitDeath(vic);
    return dealt;
  }

  /** 统一处理子弹命中结算，应用溅射与卡牌特性(中毒、眩晕、吸血、治疗、减速等) */
  resolveRangeWave(proj) {
    const attacker = this.units.find(unit => unit.uid === proj.sourceUid);
    if (!attacker) return;
    const dir = proj.owner === 'player' ? 1 : -1;
    const start = proj.attackerCol;
    const length = Math.abs(proj.flightEndCol - start);
    // Resolve the whole lane only at the fixed endpoint, even if the original
    // target died or moved while the gas travelled. Nothing intercepts it.
    const targets = this.units.filter(unit => this.isProjectileCollisionTarget(proj, unit)
      && unit.lane === proj.attackerLane
      && dir * (unit.col - start) >= 0 && dir * (unit.col - start) <= length + 1e-6);
    for (const target of targets) {
      this.spawnImpactFx(target.lane, target.col, proj.damage, proj.sourceRes);
      this.applyCardHit(attacker, target, proj.damage, { ranged: true, sourcePattern: proj.attackPattern, sourceTrajectory: 'skill' });
    }
    const baseCol = proj.owner === 'player' ? ENEMY_BASE_FRAC : PLAYER_BASE_FRAC;
    if (Math.abs(proj.flightEndCol - baseCol) < 1e-6 && canUnitHitBase(attacker)) {
      const dealt = this.damageBase(proj.owner === 'player' ? 'enemy' : 'player', proj.damage);
      if (dealt > 0 && !(this.coopBoss && proj.owner === 'player')) this.spawnFloat(proj.lane, baseCol, -dealt);
    }
  }

  resolveProjectileImpact(proj, primary) {
    const engine = this;
    if (!proj || !this.isProjectileCollisionTarget(proj, primary)) return;
    // 某些旧弹道/反弹路径可能没有携带 attackPattern；按 sourceRes 回退，避免溅射卡变成单体。
    const p = proj.attackPattern
      || (!proj.reflected && proj.sourceRes != null ? getAttackPattern(proj.sourceRes) : null)
      || null;

    function splashVictimsLocal(proj, primary) {
      const pat = proj.attackPattern || p;
      const dir = proj.owner === 'player' ? 1 : -1;
      const ctr = Math.round(primary.col);
      const selfC = Math.round(proj.attackerCol ?? proj.startCol ?? 0);
      const selfL = proj.attackerLane ?? proj.lane;
      const es = engine.units.filter((u) => {
        if (!u?.alive || u.team === proj.owner || u.isLowTarget?.() || u.isTunnelProtected?.()) return false;
        // 抛物线弹道不能主动锁定中立障碍，但它的溅射仍然应该命中范围内的中立单位。
        if (skipsNeutralPrimary(proj.trajectory, proj.sourceRes, u)) {
          return projectileCanHitTargetLayer(proj, u);
        }
        return engine.isProjectileCollisionTarget(proj, u);
      });
      const check = (u) => {
        if (pat?.splashGroundOnly && u.uid !== primary.uid && u.isFlying?.()) return false;
        const c = Math.round(u.col);
        const dl = Math.abs(u.lane - primary.lane);
        const dc = Math.abs(c - ctr);
        const ah = dir * (c - selfC);
        if (!pat) return u.uid === primary.uid;
        switch (pat.kind) {
          case 'forward':     return u.lane === selfL && ah >= -0.15 && ah <= pat.cells + 0.5;
          // 小臭鼬(92)/臭鼬王(48)："对自身前方 N 格范围内所有敌方单位造成伤害" —— 覆盖范围内所有行，不限同一行。
          case 'forward_area': return ah >= -0.15 && ah <= pat.cells + 0.5;
          // 2026-10-12 ：花生神射手的溅射 = 从命中格开始**向右 3 格**（算上命中格）
          case 'row_splash':  return u.lane === primary.lane && dir * (c - ctr) >= -0.5 && dir * (c - ctr) <= 2.5;
          case 'col_splash':  return Math.abs(u.lane - primary.lane) <= pat.radius && Math.abs(c - ctr) <= 0.5;
          case 'square':      return dl <= pat.radius && dc <= pat.radius;
          case 'square_self': return Math.abs(u.lane - selfL) <= pat.radius && Math.abs(c - selfC) <= pat.radius;
          case 'x':           return dl === dc && dl <= pat.radius;
          case 'cross':       return (dl === 0 || dc === 0) && Math.max(dl, dc) <= pat.radius;
          case 'rect':        return dl <= pat.laneRadius && dir*(c-ctr) >= -pat.colBack && dir*(c-ctr) <= pat.colForward;
          default:            return u.uid === primary.uid;
        }
      };
      if (pat?.kind === 'single_bounce') {
        const distance = u => dir * (Math.round(u.col) - ctr);
        const next = es.filter(u => u.uid !== primary.uid && !u.neutral && !u.pvpNeutral
          && u.team !== 'neutral' && u.lane === primary.lane && distance(u) > 0 && distance(u) <= pat.cells)
          .sort((a,b) => dir * (a.col - b.col))[0];
        return next ? [primary, next] : [primary];
      }
      const v = es.filter(check);
      if (primary.alive && !v.some(u => u.uid === primary.uid)) v.unshift(primary);
      return v;
    }

    const attacker = this.units.find(u => u.uid === proj.sourceUid) ?? null;

    // spawn impact FX (visual)
    if (primary) this.spawnImpactFx(primary.lane, primary.col, proj.damage, proj.sourceRes);

    // determine victims
    let victims = [];
    if (primary && p && p.kind !== 'all') {
      victims = splashVictimsLocal(proj, primary);
    } else if (p && p.kind === 'all') {
      victims = this.units.filter((u) => this.isProjectileCollisionTarget(proj, u));
    } else if (primary) {
      victims = [primary];
    }

    // 玉米炮手(70)这类带 splashFactor 的溅射：命中格吃满伤，其余范围格按系数衰减。
    // splashFactor 默认 1（不衰减），只有显式配置的卡牌才生效（如玉米炮手 0.1 = 周围只吃 10%）。
    const splashFactor = Number.isFinite(Number(p?.splashFactor)) ? Number(p.splashFactor) : 1;
    for (const vic of victims) {
      if (!vic.alive) continue;
      const isPrimaryVictim = primary ? vic.uid === primary.uid : true;
      const victimDamage = isPrimaryVictim ? proj.damage : roundBattleAmount(proj.damage * splashFactor);
      // 溅射伤害仍然作用于范围内的所有目标，但命中特效只由主目标那一处播放。
      this.applyCardHit(attacker, vic, victimDamage, {
        ranged: true,
        ignoreCombatLayers: true,
        // 这颗子弹是不是"被弹回来的"：是的话不再二次反射（2026-09-12）
        reflected: proj.reflected === true,
        sourcePattern: proj.attackPattern ?? null,
        sourceRes: proj.sourceRes ?? null,
        // 只有直线子弹才允许被反弹（见 applyCardHit 里的说明）
        sourceTrajectory: proj.trajectory ?? null,
        splash: !isPrimaryVictim,
      });
    }
  }

  /** 统一处理近战命中结算(近战直接命中时调用)，应用溅射与卡牌特性 */
  resolveMeleeImpact(attacker, primary, damage) {
    if (!attacker || !primary || !this.isValidEnemyTarget(attacker, primary)) return;
    const pat = getAttackPattern(attacker.cardId) || null;

    const splashVictims = (attacker, primary) => {
      const dir = attacker.team === 'player' ? 1 : -1;
      const ctr = Math.round(primary.col);
      const selfC = Math.round(attacker.col ?? 0);
      const selfL = attacker.lane;
      const es = this.units.filter((u) => this.isValidEnemyTarget(attacker, u));
      const check = (u) => {
        const c = Math.round(u.col);
        const dl = Math.abs(u.lane - primary.lane);
        const dc = Math.abs(c - ctr);
        const ah = dir * (c - selfC);
        if (!pat) return u.uid === primary.uid;
        switch (pat.kind) {
          case 'forward':     return u.lane === selfL && ah >= -0.15 && ah <= pat.cells + 0.5;
          // 小臭鼬(92)/臭鼬王(48)："对自身前方 N 格范围内所有敌方单位造成伤害" —— 覆盖范围内所有行，不限同一行。
          case 'forward_area': return ah >= -0.15 && ah <= pat.cells + 0.5;
          // 2026-10-12 ：花生神射手的溅射 = 从命中格开始**向右 3 格**（算上命中格）
          case 'row_splash':  return u.lane === primary.lane && dir * (c - ctr) >= -0.5 && dir * (c - ctr) <= 2.5;
          case 'col_splash':  return Math.abs(u.lane - primary.lane) <= pat.radius && Math.abs(c - ctr) <= 0.5;
          case 'square':      return dl <= pat.radius && dc <= pat.radius;
          case 'square_self': return Math.abs(u.lane - selfL) <= pat.radius && Math.abs(c - selfC) <= pat.radius;
          case 'x':           return dl === dc && dl <= pat.radius;
          case 'cross':       return (dl === 0 || dc === 0) && Math.max(dl, dc) <= pat.radius;
          case 'rect':        return dl <= pat.laneRadius && dir*(c-ctr) >= -pat.colBack && dir*(c-ctr) <= pat.colForward;
          default:            return u.uid === primary.uid;
        }
      };
      const v = es.filter(check);
      if (primary.alive && !v.some(u => u.uid === primary.uid)) v.unshift(primary);
      return v;
    };

    // spawn visual fx
    this.spawnImpactFx(primary.lane, primary.col, damage, attacker.res);

    // determine victims
    let victims = [];
    if (pat && pat.kind !== 'all') {
      victims = splashVictims(attacker, primary);
    } else if (pat && pat.kind === 'all') {
      victims = this.units.filter((u) => this.isValidEnemyTarget(attacker, u));
    } else {
      victims = [primary];
    }

    // 铁锤侏儒(131)：每第三锤重砸地面，主目标额外受伤并眩晕，周围3×3内其他敌人受60%伤害。
    if (attacker.cardId === 131) {
      const hammer = getCardTraits(131) || {};
      const hits = attacker._hammerTarget === primary.uid ? (Number(attacker._hammerHits) || 0) + 1 : 1;
      attacker._hammerTarget = primary.uid;
      attacker._hammerHits = hits % 3;
      if (hits !== 3) {
        if (primary.alive) this.applyCardHit(attacker, primary, damage, { ranged: false, splash: false });
        return;
      }
      const bonus = Math.max(0, Number(hammer.hammerThirdDamageBonus) || 0);
      const primaryDamage = roundBattleAmount(damage * (1 + bonus));
      this.applyCardHit(attacker, primary, primaryDamage, { ranged: false, splash: false });
      if (primary.alive && !this.isDebuffImmune(primary)) {
        const stunSec = Math.max(0, Number(hammer.hammerThirdStunSec) || 0);
        if (stunSec > 0) {
          primary.stunnedUntil = Math.max(primary.stunnedUntil || 0, this.time + stunSec);
          this.pushLog?.(`[${attacker.name}]第三锤震地：${primary.name} 眩晕 ${stunSec} 秒`);
        }
      }
      const radius = Math.max(0, Math.round(Number(hammer.hammerThirdSplashRadius) || 0));
      const splashFactor = Math.max(0, Number(hammer.hammerThirdSplashFactor) || 0);
      if (radius > 0 && splashFactor > 0) {
        const splashDamage = roundBattleAmount(damage * splashFactor);
        for (const vic of this.units) {
          if (!vic || !vic.alive || vic.uid === primary.uid) continue;
          if (Math.abs(Number(vic.lane) - Number(primary.lane)) > radius) continue;
          if (Math.abs(Math.round(Number(vic.col)) - Math.round(Number(primary.col))) > radius) continue;
          if (!this.isValidEnemyTarget(attacker, vic)) continue;
          this.spawnImpactFx(vic.lane, vic.col, splashDamage, attacker.res);
          this.applyCardHit(attacker, vic, splashDamage, { ranged: false, splash: true });
        }
      }
      return;
    }

    const secondaryFactor = attacker.cardId === 129 && Number.isFinite(Number(pat?.splashFactor))
      ? Number(pat.splashFactor)
      : 1;
    let hitCount = 0;
    for (const vic of victims) {
      if (!this.isValidEnemyTarget(attacker, vic)) continue;
      const isPrimary = vic.uid === primary.uid;
      const victimDamage = isPrimary ? damage : roundBattleAmount(damage * secondaryFactor);
      this.applyCardHit(attacker, vic, victimDamage, { ranged: false, splash: !isPrimary });
      hitCount += 1;
    }
    if (attacker.cardId === 129 && hitCount > 1) {
      this.pushLog?.(`[${attacker.name}]长矛贯穿命中 ${hitCount} 个目标`);
    }
  }

  /** 碰撞特效(bump)：移动单位撞到阻挡敌人时爆闪 */
  spawnBumpFx(lane, col) {
    this.bumpFx.push({ lane, col, t: 0, life: 0.55 });
  }

  updateFx(dt) {
    for (const fx of this.skillFx) {
      if (fx.startAt != null && this.time < fx.startAt) continue;
      const activeDt = fx.startAt == null
        ? dt
        : Math.max(0, this.time - Math.max(fx.startAt, this.time - dt));
      // 联机地形跟随战场时间，掉帧、切后台或重连后都从当前燃烧阶段继续。
      fx.t = Number.isFinite(fx.fieldStartedAt)
        ? Math.max(0, this.time - fx.fieldStartedAt)
        : fx.t + activeDt;
      if (Number.isFinite(fx.life)) fx.life = Math.max(0, fx.life - activeDt);
    }
    this.skillFx = this.skillFx.filter(
      (fx) => (fx.startAt != null && this.time < fx.startAt)
        || (fx.t < fx.duration && (!Number.isFinite(fx.life) || fx.life > 0)),
    );
    this.skillEffects = this.skillFx;
    for (const fx of this.impactFx) fx.t += dt;
    this.impactFx = this.impactFx.filter((fx) => fx.t < fx.life);
    for (const fx of this.bumpFx) fx.t += dt;
    this.bumpFx = this.bumpFx.filter((fx) => fx.t < fx.life);
  }

  spawnFloat(lane, col, amount) {
    const amt = roundBattleAmount(amount);
    if (!amt) return;
    const targetUid = this._floatTargetUid ?? null;
    const existing = this.floats.find(
      (f) =>
        f.lane === lane &&
        f.col === col &&
        f.targetUid === targetUid &&
        this.time - f.createdAt <= 0.12 &&
        Math.sign(f.amount) === Math.sign(amt),
    );
    if (existing) {
      existing.amount = roundBattleAmount(existing.amount + amt);
      return;
    }
    // 2026-10-12 ：跳字动画时长延长约 20%（1.2 -> 1.44）
    this.floats.push({ lane, col, amount: amt, life: 2.51, y: 0, targetUid, createdAt: this.time });
    // 卡牌多时浮字数量上限（超出丢最旧，避免每帧渲染大量伤害数字卡顿）
    if (this.floats.length > 40) this.floats.splice(0, this.floats.length - 40);
  }

  /**
   * 2026-09-11：伤害数字的专用入口 —— 只显示「实际扣掉的血量」。
   *
   * 例：30 血的卡牌挨了 500 点 → 显示 -30，而不是溢出的 -500；
   * 已经死透的单位再被结算也不会冒出数字。
   * 只影响显示：血量仍按原逻辑扣减，takeDamage/applyCardHit 的返回值、
   * 吸血基数、白光斩传播、反射伤害都保持原样。
   *
   * @param target 刚受过伤害的单位（读取 takeDamage 记录的 lastDamageDealt）
   * @param fallbackAmount 兜底值：当 target 没有记录时（兼容路径）用它
   */
  spawnDamageFloat(target, fallbackAmount = 0) {
    if (!target) return;
    // 自爆单位不显示自身扣血数字。
    if (target._suicideDeathHandled === true) return;
    // BOSS 占位单位只同步顶部血条，不在脚下/占位格飘扣血数字。
    if (target.isBoss === true || target.pvpBoss === true || target.bossCommanderOnly === true) return;
    const recorded = Number(target.lastDamageDealt);
    const shown = target.lastDamageDealt != null && Number.isFinite(recorded)
      ? recorded
      : Math.max(0, Number(fallbackAmount) || 0);
    const dealt = roundBattleAmount(shown);
    if (dealt > 0) {
      const previousUid = this._floatTargetUid;
      this._floatTargetUid = target.uid ?? null;
      try { this.spawnFloat(target.lane, target.col, -dealt); }
      finally { this._floatTargetUid = previousUid; }
      // 记下"这个单位本帧已经飘过数字"，onUnitDeath 用它判断要不要补死亡结算数字
      target.__damageFloatAt = this.time;
    }
  }

  updateFloats(dt) {
    for (const f of this.floats) {
      f.life -= dt;
      f.y -= dt * 0.8;
    }
    this.floats = this.floats.filter((f) => f.life > 0);
  }

  initUnitSpawnFade(unit, { preload = true } = {}) {
    if (unit.cardId === 22 || unit.cardId === 36) unit.nextDandelionHealAt ??= this.time + 5;
    if (unit.atk > 0) {
      unit.firstAttackReadyAt ??= this.time + (unit.isRanged() && !unit._cornOpeningShotPending ? 1 : 0);
      // 2026-10-13（ ④）：保留"瞬发首攻"，但**原版的首次攻击计时器不再重复触发**。
      // 原来这里每次调用都 atkTimer = 0 —— 只要 initUnitSpawnFade 被重复调用
      //（预加载路径 preload=true 也会走到这里），冷却就会被反复清零，
      // 于是两套机制各打一枪 -> 单位攻击抽搐。
      // 现在只在**首次真正出生**时清零一次（_spawnFadeInitialized 记账）。
      if (!unit._spawnFadeInitialized) {
        unit._spawnFadeInitialized = true;
        unit.atkTimer = 0;
      }
    }
    unit._spawnFadeDur = 0.28;
    unit._spawnFadeStart = null;
    if (!preload) {
      unit._spawnFadeStart = this.time;
      return;
    }
    if (unit.res == null) {
      unit._spawnFadeStart = this.time;
      return;
    }
    const resKey = String(unit.res);
    unitAnimPlayer.ensureLoaded([resKey]);
    if (unitAnimPlayer.hasAnim(resKey)) {
      unit._spawnFadeStart = this.time;
    } else {
      const engine = this;
      void unitAnimPlayer.awaitReady(resKey).then((ok) => {
        if (!unit.alive) return;
        if (ok) {
          unit._spawnFadeStart = engine.time;
        } else {
          unit._spawnFadeDur = 0;
        }
      });
    }
  }

  /** 天赋被动卡牌加成：战意/强壮/杀戮/耐久训练 提升己方单位攻/血 */
  applyTalentCardBonus(unit) {
    if (!unit || unit.team !== 'player' || !this.talentBonus) return;
    const { atkPct, hpPct } = this.talentBonus;
    if (atkPct > 0) {
      unit.atk = ceilCardStat(unit.atk * (1 + atkPct / 100));
      unit.baseAtk = unit.atk;
    }
    if (hpPct > 0) {
      const add = ceilCardStat(unit.maxHp * hpPct / 100);
      unit.maxHp = ceilCardStat(unit.maxHp + add);
      unit.hp = ceilCardStat(unit.hp + add);
    }
  }

  pushDeployEffect(lane, col, craftQuality = 1) {
    this.deployEffects.push({
      lane,
      col,
      craftQuality,
      life: 0.55,
      maxLife: 0.55,
    });
  }

  updateDeployEffects(dt) {
    for (const fx of this.deployEffects) {
      fx.life -= dt;
    }
    this.deployEffects = this.deployEffects.filter((fx) => fx.life > 0);
  }

  checkEnd() {
    if (this.trainingMode) return;
    if (this.heroHp <= 0) {
      this.status = 'lose';
      this.heroHp = 0;
      this.pushLog('己方基地被攻破，战斗失败');
      return;
    }
    // 关键：只有敌方基地 HP **严格归零(<=0)** 才判胜；低血量(如6血)未归零不结算
    if (this.enemyHeroHp <= 0) {
      this.enemyHeroHp = 0;
      this.status = 'win';
      this.pushLog(`胜利！击破敌方基地 · ${this.stage.stage_name}`);
      return;
    }
    // 清完一波并不等于摧毁基地；冒险战只能由任一方基地 HP 归零结算。
  }

  pushLog(msg) {
    this.log.unshift({ t: this.time.toFixed(1), msg });
    if (this.log.length > 10) this.log.length = 10;
  }

  selectCard(handIndex) {
    if (
      !Number.isInteger(handIndex) ||
      handIndex < 0 ||
      handIndex >= this.deck.length
    ) {
      return;
    }
    this.selectedHandIndex = handIndex;
    this.placingActive = true;
  }

  cancelPlacing() {
    this.placingActive = false;
    this.selectedHandIndex = null;
    this.lastDeployError = '';
  }
}
import { appendDnaDeathDrop } from '../core/CardDna.js';
// 2026-10-10 修：战斗内核服务端也会 import（PVP 权威模拟），所以这里**只能**依赖纯数据 store。
// 结算指令改成注入式（浏览器侧 BurrowCipher 安装时把自己的实现塞进 store），
// 内核不直接 import 任何浏览器/网络模块 —— 否则 Node 里 import.meta.env 会直接崩。
import { burrowReturnAction, requestBurrowInstruction } from './BurrowRulesStore20261010.js';
