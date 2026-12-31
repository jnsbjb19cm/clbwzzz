import { COLS, LANES, roundBattleAmount } from '../battle/BattleConfig.js';
import { consumeFieldDamageTicks } from '../battle/FieldDamageTicks.js';
import { applyResetSkill, resetSkillError, tickResetSkills } from './ResetSkillEffects.js';
import {
  getCastVisualDuration,
  getSkillResolutionDelay,
  getSkillVisualDuration,
} from '../battle/SkillAnimationConfig.js';
import { audio } from '../core/AudioManager.js';
import { recordSkillCastForEngine } from '../battle/QuestBattleSettlement20261023.js';
import {
  getSkillCooldownSec,
  getSkillEffect,
  getSkillMpCost, applyManaEconomy,
  isActiveSkillCard,
} from '../core/SkillRegistry.js';

const BOSS_TARGETING_SKILL_ID = 517;

function isHostileSkillTarget(unit, engine = null, skillId = null, targetTeam = 'enemy') {
  const hostile = Boolean(
    unit?.alive && (unit.team === targetTeam || unit.team === 'neutral' || unit.pvpNeutral),
  );
  if (!hostile) return false;
  const commanderBoss = Boolean(unit?.isBoss || unit?.pvpBoss || unit?.bossCommanderOnly);
  // BOSS 是基地占位，不作为普通技能可选单位；BOSS 血条由基地伤害通道负责。
  if (engine?.coopBoss && commanderBoss) return false;
  return true;
}

/** 圣盾术等“免疫负面效果”判定：debuffImmuneUntil 未到期时跳过负面状态施加。 */
function isDebuffImmune(unit, engine = null) {
  const now = Number(engine?.time) || 0;
  return Boolean(unit?.alive && unit.debuffImmuneUntil && now < unit.debuffImmuneUntil);
}

function finite(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

export class BattleSkillSystem {
  constructor(engine, db) {
    this.engine = engine;
    this.db = db;
    this.cooldowns = {};
    this.pendingSkillId = null;
    this.pendingEffect = null;
    this.pendingCasts = [];
  }

  getSkillCard(skillId) {
    const card = this.db.getById(skillId);
    return card && isActiveSkillCard(card) ? card : null;
  }

  canCast(skillId) {
    const resetError = resetSkillError(this.engine, skillId);
    if (resetError) return { ok: false, error: resetError };
    if (this.engine.status !== 'playing') {
      return { ok: false, error: 'battle ended' };
    }
    const card = this.getSkillCard(skillId);
    if (!card) return { ok: false, error: 'invalid skill' };
    const mp = getSkillMpCost(card, this.mpDiscounts, this);
    if (!this.engine.trainingMode && this.engine.heroMp < mp) {
      return { ok: false, error: `not enough MP: ${mp}` };
    }
    const cd = this.cooldowns[skillId] ?? 0;
    if (!this.engine.trainingMode && cd > 0) {
      return { ok: false, error: `cooldown ${cd.toFixed(0)}s` };
    }
    const effect = getSkillEffect(skillId);
    if (!effect) return { ok: false, error: 'missing skill effect' };
    return { ok: true, card, effect, mpCost: mp };
  }
  beginCast(skillId) {
    const check = this.canCast(skillId);
    if (!check.ok) return check;
    if (check.effect.needsTarget) {
      this.pendingSkillId = skillId;
      this.pendingEffect = check.effect;
      this.engine.cancelPlacing();
      return { ok: true, needsTarget: true, card: check.card, effect: check.effect };
    }
    return this.resolveCast(skillId);
  }

  cancelTargeting() {
    this.pendingSkillId = null;
    this.pendingEffect = null;
    this.engine.skillTargetError = '';
  }

  tryTarget(lane, col) {
    if (!this.pendingSkillId || !this.pendingEffect) {
      return { ok: false, error: 'no pending skill' };
    }
    if (
      !Number.isInteger(lane) ||
      !Number.isInteger(col) ||
      lane < 0 ||
      lane >= LANES ||
      col < 0 ||
      col >= COLS
    ) {
      return { ok: false, error: 'skill unavailable' };
    }
    return this.resolveCast(this.pendingSkillId, { lane, col });
  }

  resolveCast(skillId, target = null) {
    const check = this.canCast(skillId);
    if (!check.ok) return check;

    const { card, mpCost } = check;
    let { effect } = check;
    if (effect.needsTarget && !target) {
      return { ok: false, error: 'target required' };
    }
    const economy = applyManaEconomy(this, this.engine.talentBonus, this.engine.skillLoadout ?? [], Number(skillId), effect);
    effect = economy.effect;
    const cdSec = getSkillCooldownSec(card) + economy.extraCooldown;

    if (!this.engine.trainingMode) {
      this.engine.heroMp = roundBattleAmount(this.engine.heroMp - mpCost);
      this.cooldowns[skillId] = cdSec;
    }
    this.pendingSkillId = null;
    this.pendingEffect = null;
    this.engine.skillTargetError = '';

    const visual = effect.kind === 'fire_wall'
      ? { ...effect, duration: getCastVisualDuration(skillId, effect) }
      : effect;
    this.showEffect(skillId, visual, target);
    const resolutionDelay = getSkillResolutionDelay(skillId, 0.9);
    if (resolutionDelay <= 0) {
      this.applyEffect(skillId, effect, target, card);
    } else {
      this.pendingCasts.push({
        at: this.engine.time + resolutionDelay,
        skillId,
        effect,
        target: target ? { lane: target.lane, col: target.col } : null,
        card,
      });
    }
    audio.playSkill(skillId);
    this.engine.pushLog('skill cast');
    // 2026-10-23（要求）：技能次数先记在 engine 上，战斗结算时统一并入 skill_cast 上报。
    recordSkillCastForEngine(this.engine);
    return { ok: true, message: 'skill cast' };
  }

  showEffect(skillId, effect, target) {
    if (effect.kind === 'invuln_all_allies') return;
    const eng = this.engine;
    if (effect.kind === 'fire_wall') {
      for (let lane = 0; lane < (eng.lanes || 5); lane += 1) {
        eng.pushSkillEffect?.('fire_wall', { lane, col: target.col }, 0, Number(skillId), effect.duration, true);
      }
      return;
    }
    // Meteor rain (517): 原实现 push 8 个全屏 fx，drawSkillFx 会对每个 fx 全屏画一遍
    // → 同一动画叠 8 层(t 同步推进)，画面糊/错乱。改为只推 1 个全屏 fx，
    // 陨石雨本来就是 position=2 全屏动画，落点分散交给 impactFx 表现。
    if (effect.kind === 'damage_all_enemies') {
      // 原版陨石雨全屏动画循环播放两遍：动画慢放后一遍 1.18s，两遍 = 2.37s
      eng.pushSkillEffect?.('damage_all_enemies',
        null, 0, skillId,
        getSkillVisualDuration(skillId, 0.9), true);
      return;
    }
    if (effect.kind === 'firebird') {
      eng.pushSkillEffect?.(
        effect.kind,
        null,
        0,
        skillId,
        getSkillVisualDuration(skillId, 0.9),
        false,
      );
      return;
    }
    const animationDuration = getSkillVisualDuration(skillId, 0.9);
    const requestedDuration = effect.duration ?? effect.burnSec ?? 0.9;
    eng.pushSkillEffect?.(
      effect.kind,
      target,
      effect.radius ?? 0,
      skillId,
      Math.max(requestedDuration, animationDuration),
      requestedDuration > animationDuration + 0.05,
    );
  }

  applyEffect(skillId, effect, target, card) {
    if (applyResetSkill(this, skillId, effect)) return;
    const eng = this.engine;
    const t = eng.time;

    switch (effect.kind) {
      case 'aoe_damage':
        this.damageInRadius(target.lane, target.col, effect.radius, effect.damage, skillId, effect);
        if (effect.markRadius && effect.markBonus) {
          this.markSkillDamageVulnerability(
            target.lane,
            target.col,
            effect.markRadius,
            effect.markBonus,
            skillId,
          );
        }
        break;
      case 'cell_damage': {
        this.damageInRadius(target.lane, target.col, 0, effect.damage, skillId, effect);
        if (effect.freezeSec) {
          const cell = this.engine.getUnitsAt(target.lane, Math.round(target.col));
          for (const u of cell) {
            if (!isHostileSkillTarget(u, eng, skillId) || isDebuffImmune(u, eng)) continue;
            u.frozenUntil = Math.max(u.frozenUntil || 0, this.engine.time + effect.freezeSec);
          }
        }
        break;
      }
      case 'row_damage':
        this.damageRow(target.lane, effect.damage, skillId);
        break;
      case 'row_damage_stun':
        for (const unit of [...eng.units]) {
          if (!isHostileSkillTarget(unit, eng, skillId) || unit.lane !== target.lane) continue;
          this.hitUnit(unit, effect.damage);
          if (unit.alive && !isDebuffImmune(unit, eng)) {
            unit.stunnedUntil = Math.max(unit.stunnedUntil ?? 0, t + effect.stunSec);
          }
        }
        break;
      case 'thunderstorm': {
        // 按卡牌描述：2 秒内对全体敌方持续造成 10 点总伤害并累计，结束后对最高血量单位追加累计伤害。
        const duration = Math.max(0.5, Number(effect.duration) || 2);
        eng.activeFields.push({
          kind: 'thunderstorm',
          targetTeam: (eng.__talentPerspectiveTeam20260912 === 'red' || eng.__pvpPerspectiveFlipped === true) ? 'player' : 'enemy',
          bonusTicks: effect.bonusSecondTicks ?? 0,
          nextBonusTick: t + 1,
          skillId: Number(skillId),
          damage: Number(effect.damage) || 10,
          duration,
          until: t + duration,
          total: 0,
        });
        break;
      }
      case 'firebird':
        for (const unit of [...eng.units]) {
          if (!isHostileSkillTarget(unit, eng, skillId)) continue;
          this.hitUnit(unit, effect.damage);
          if (!unit.alive || isDebuffImmune(unit, eng)) continue;
          unit.dots = unit.dots ?? [];
          unit.dots.push({ dps: effect.burnDps, until: t + effect.burnSec, every: 1, kind: 'burn' });
        }
        break;
      case 'sacred_revival':
        for (const unit of eng.units) {
          if (!unit.alive || unit.team !== 'player') continue;
          const healed = unit.heal(effect.amount);
          if (healed > 0) eng.spawnFloat(unit.lane, unit.col, healed);
          unit.hots = unit.hots ?? [];
          unit.hots.push({
            amount: effect.hotAmount,
            every: effect.hotEvery,
            nextAt: t + effect.hotEvery,
            until: t + effect.duration,
          });
        }
        break;
      case 'fatal_curse':
        for (const unit of eng.units) {
          if (!isHostileSkillTarget(unit, eng, skillId) || isDebuffImmune(unit, eng)) continue;
          unit.dots = unit.dots ?? [];
          unit.dots.push({ dps: effect.dps, until: t + effect.duration, every: 1, kind: 'curse' });
          unit.damageTakenBonus = Math.max(unit.damageTakenBonus ?? 0, effect.vulnerability);
          unit.damageTakenBonusUntil = Math.max(unit.damageTakenBonusUntil ?? 0, t + effect.duration);
        }
        break;
      case 'enemy_hero_damage':
        {
          if (eng.coopBoss && Number(skillId) !== BOSS_TARGETING_SKILL_ID) break;
          const applied = eng.damageBase('enemy', effect.damage);
          if (applied > 0 && !eng.coopBoss) eng.spawnFloat(2, eng.getOpponentBaseEdgeCol('player'), -applied);
        }
        break;
      case 'enemy_hero_stun':
        // 敌方"英雄"眩晕 = 禁用敌方行动：禁止敌方部署 + 暂停波次出怪（不冻结场上单位）
        {
          const stunSec = effect.stunSec ?? 10;
          eng.enemyDeployLockedUntil = Math.max(eng.enemyDeployLockedUntil ?? 0, t + stunSec);
          eng.enemySpawnHaltUntil = Math.max(eng.enemySpawnHaltUntil ?? 0, t + stunSec);
          eng.pushLog('敌方英雄被眩晕，无法释放技能和部署');
        }
        break;
      case 'aoe_rect': {
        // 矩形范围。两种写法：
        //   ① 旧：radiusLane / radiusCol（以目标格为中心的奇数边：±2 → 5 路，±1 → 3 列）
        //   ② 新：lanes / cols 直接给边长（可表达 4×5 这种偶数边，530 绽放吧..波涛）
        //      laneOffset/colOffset = 目标格距左上角的偏移，默认居中取 floor((n-1)/2)。
        const laneSpan = Math.max(0, Math.floor(finite(effect.lanes, 0)));
        const colSpan = Math.max(0, Math.floor(finite(effect.cols, 0)));
        const useSpan = laneSpan > 0 || colSpan > 0;
        const laneFrom = target.lane - Math.floor(finite(effect.laneOffset, (laneSpan - 1) / 2));
        const laneTo = laneFrom + Math.max(1, laneSpan) - 1;
        const colFrom = target.col - Math.floor(finite(effect.colOffset, (colSpan - 1) / 2));
        const colTo = colFrom + Math.max(1, colSpan) - 1;
        for (const u of [...eng.units]) {
          if (!isHostileSkillTarget(u, eng, skillId)) continue;
          const unitCol = eng.getUnitGridCol(u);
          const inRange = useSpan
            ? (u.lane >= laneFrom && u.lane <= laneTo
              && unitCol >= colFrom - 0.5 && unitCol <= colTo + 0.5)
            : (Math.abs(u.lane - target.lane) <= (effect.radiusLane ?? 1)
              && Math.abs(unitCol - target.col) <= (effect.radiusCol ?? 1));
          if (inRange) this.hitUnit(u, effect.damage);
        }
        break;
      }
      case 'buff_as_ms': {
        // 全场攻速/移速提升：倍率由技能效果给出（pct = +N%，540 全军突击 = +10%）
        const pct = Math.max(0, finite(effect.pct, 0));
        const speedMult = finite(effect.asMsSpeedUp, pct > 0 ? 1 + pct / 100 : 1.6);
        const atkMult = finite(effect.asMsAtkMult, pct > 0 ? 1 / (1 + pct / 100) : 0.65);
        for (const u of eng.units) {
          if (!u.alive || u.team !== 'player') continue;
          u.tempAsMsUntil = Math.max(u.tempAsMsUntil ?? 0, t + (effect.duration ?? 10));
          u.asMsSpeedUp = speedMult;
          u.asMsAtkMult = atkMult;
        }
        break;
      }
      case 'spawn_portal':
        // 简化：在敌方场地随机生成 3 个"传送门"占位单位（存活数秒后消失）
        {
          const count = effect.count ?? 3;
          for (let i = 0; i < count; i++) {
            const lane = Math.floor(Math.random() * LANES);
            const col = Math.max(1, COLS - 2 - i);
            eng.spawnPortal?.(lane, col, 12) ?? eng.pushLog('召唤传送门');
          }
        }
        break;
      case 'portal_wave':
        // 简化：持续期间每秒在敌方场地生成一只临时小怪
        eng.portalWaveUntil = Math.max(eng.portalWaveUntil ?? 0, t + (effect.duration ?? 10));
        break;
      case 'heal_all_allies':
        for (const u of eng.units) {
          if (!u.alive || u.team !== 'player') continue;
          const healed = u.heal(effect.amount);
          if (healed > 0) eng.spawnFloat(u.lane, u.col, healed);
        }
        break;
      case 'heal_hero':
        {
          const before = eng.heroHp;
          eng.heroHp = roundBattleAmount(
            Math.min(eng.heroMaxHp, eng.heroHp + roundBattleAmount(effect.amount)),
          );
          const healed = roundBattleAmount(eng.heroHp - before);
          if (healed > 0) eng.spawnFloat(2, eng.getOpponentBaseEdgeCol('enemy'), healed);
          // 圣光术：8 秒内己方基地血量不会降到 10 以下。
          if (effect.heroHpFloorSec) {
            eng.__heroHpFloorUntil20260830 ??= {};
            eng.__heroHpFloor20260830 ??= {};
            eng.__heroHpFloorUntil20260830.player = Math.max(
              finite(eng.__heroHpFloorUntil20260830.player),
              t + Number(effect.heroHpFloorSec),
            );
            eng.__heroHpFloor20260830.player = Math.max(
              finite(eng.__heroHpFloor20260830.player, 0),
              Number(effect.heroHpFloor) || 10,
            );
          }
        }
        break;
      case 'damage_all_enemies':
        for (const u of [...eng.units]) {
          if (!isHostileSkillTarget(u, eng, skillId)) continue;
          this.hitUnit(u, effect.damage);
        }
        break;
      case 'freeze_all_enemies':
        for (const u of eng.units) {
          if (!isHostileSkillTarget(u, eng, skillId) || isDebuffImmune(u, eng)) continue;
          u.frozenUntil = Math.max(u.frozenUntil || 0, t + effect.freezeSec);
          u.slowedUntil = Math.max(u.slowedUntil || 0, u.frozenUntil + effect.slowSec);
          u.slowAtkFactor = 0.5;
          u.slowMoveFactor = 0.45;
        }
        break;
      case 'invuln_all_allies':
        for (const u of eng.units) {
          if (!u.alive || u.team !== 'player') continue;
          u.invulnUntil = Math.max(u.invulnUntil || 0, t + effect.duration);
          if (effect.debuffImmune) {
            const immuneDuration = Math.max(0, Number(effect.debuffImmuneDuration ?? effect.duration) || 0);
            u.debuffImmuneUntil = Math.max(u.debuffImmuneUntil || 0, t + immuneDuration);
            u.frozenUntil = u.slowedUntil = u.stunnedUntil = 0;
            u.damageTakenBonus = u.damageTakenBonusUntil = 0;
            u.resetBlindUntil = u.resetSandUntil = u.resetTorrentUntil = 0;
            u.dots = [];
          }
        }
        break;
      case 'base_invulnerable': {
        const duration = Math.max(0, Number(effect.duration) || 0);
        eng.heroBaseInvulnerableUntil = Math.max(
          Number(eng.heroBaseInvulnerableUntil) || 0,
          t + duration,
        );
        // Keep the existing BattleEngine damage path authoritative. Install one
        // per-engine guard so only player-base damage is suppressed while active.
        if (!eng._heroBaseDamageGuardInstalled && typeof eng.damageBase === 'function') {
          const rawDamageBase = eng.damageBase.bind(eng);
          eng.damageBase = (side, amount) => {
            if (
              side === 'player' &&
              eng.time < (Number(eng.heroBaseInvulnerableUntil) || 0)
            ) {
              return 0;
            }
            return rawDamageBase(side, amount);
          };
          eng._heroBaseDamageGuardInstalled = true;
        }
        break;
      }
      case 'buff_atk_allies':
        for (const u of eng.units) {
          if (!u.alive || u.team !== 'player') continue;
          u.tempAtkBonus = (u.tempAtkBonus ?? 0) + effect.amount;
          u.atkBuffUntil = Math.max(u.atkBuffUntil ?? 0, t + effect.duration);
        }
        break;
      case 'buff_max_hp': {
        // 生命结界(505)：先瞬间回复上限的 healPct%（卡面描述里的"瞬间恢复50%生命值"），
        // 再提升生命上限 amount 点并补上新增的那部分血量，持续 duration。
        const healPct = Math.max(0, finite(effect.healPct, 0));
        for (const u of eng.units) {
          if (!u.alive || u.team !== 'player') continue;
          if (healPct > 0) {
            const healed = u.heal(roundBattleAmount(u.maxHp * healPct / 100));
            if (healed > 0) eng.spawnFloat(u.lane, u.col, healed);
          }
          u.tempMaxHpBonus = roundBattleAmount((u.tempMaxHpBonus ?? 0) + effect.amount);
          u.maxHp = roundBattleAmount(u.maxHp + effect.amount);
          u.hp = roundBattleAmount(Math.min(u.maxHp, u.hp + effect.amount));
          u.maxHpBuffUntil = Math.max(u.maxHpBuffUntil ?? 0, t + effect.duration);
        }
        break;
      }
      case 'fire_wall':
        eng.activeFields.push({
          kind: 'fire_wall',
          skillId: Number(skillId),
          col: target.col,
          dps: effect.dps,
          nextDamageAt: t + 1,
          until: t + effect.duration,
        });
        break;
      case 'poison_aoe':
        this.poisonInRadius(
          target.lane,
          target.col,
          effect.radius,
          effect.dps,
          effect.duration,
          skillId,
        );
        break;
      default:
        eng.pushLog('skill effect');
        break;
    }
  }

  markSkillDamageVulnerability(centerLane, centerCol, radius, bonus, skillId = null) {
    const amount = Math.max(0, Number(bonus) || 0);
    if (!amount) return;
    for (const unit of this.engine.units) {
      if (!isHostileSkillTarget(unit, this.engine, skillId)) continue;
      const unitCol = this.engine.getUnitGridCol(unit);
      if (Math.abs(unit.lane - centerLane) > radius) continue;
      if (Math.abs(unitCol - centerCol) > radius) continue;
      unit.skillDamageTakenBonus = Math.max(
        Number(unit.skillDamageTakenBonus) || 0,
        amount,
      );
    }
  }

  damageInRadius(centerLane, centerCol, radius, damage, skillId = null, effect = null) {
    const t = this.engine.time;
    for (const u of [...this.engine.units]) {
      if (!isHostileSkillTarget(u, this.engine, skillId)) continue;
      const unitCol = this.engine.getUnitGridCol(u);
      if (
        Math.abs(u.lane - centerLane) <= radius &&
        Math.abs(unitCol - centerCol) <= radius
      ) {
        let nextDamage = Number(damage);
        if (effect?.bonusBurningPct && this.isUnitBurning(u, t)) {
          nextDamage *= 1 + Number(effect.bonusBurningPct) / 100;
        }
        if (effect?.bonusFrozenPct && this.isUnitFrozen(u, t)) {
          nextDamage *= 1 + Number(effect.bonusFrozenPct) / 100;
        }
        if (effect?.bonusSlowedPct && this.isUnitSlowed(u, t)) {
          nextDamage *= 1 + Number(effect.bonusSlowedPct) / 100;
        }
        // 必须先读取命中前的冻结状态，首次命中不享受冰爆加伤。
        const frozen = effect?.bonusFrozenDamage && this.isUnitFrozen(u, t);
        if (frozen) nextDamage += effect.bonusFrozenDamage;
        this.hitUnit(u, roundBattleAmount(nextDamage));
        if (effect?.kind === 'aoe_damage' && effect.freezeSec && u.alive && !isDebuffImmune(u, this.engine)) {
          u.frozenUntil = Math.max(t, Number(u.frozenUntil) || 0) + effect.freezeSec;
        }
      }
    }
  }

  isUnitFrozen(unit, now) {
    return Boolean(unit?.frozenUntil && Number(now) < unit.frozenUntil);
  }

  isUnitSlowed(unit, now) {
    return Boolean(unit?.slowedUntil && Number(now) < unit.slowedUntil);
  }

  isUnitBurning(unit, now) {
    return Boolean(
      unit?.dots?.some((dot) => dot?.kind === 'burn' && Number(dot.until) > Number(now)),
    );
  }

  damageRow(lane, damage, skillId = null) {
    for (const u of [...this.engine.units]) {
      if (!isHostileSkillTarget(u, this.engine, skillId) || u.lane !== lane) continue;
      this.hitUnit(u, damage);
    }
  }

  poisonInRadius(centerLane, centerCol, radius, dps, duration, skillId = null) {
    const until = this.engine.time + duration;
    for (const u of this.engine.units) {
      if (!isHostileSkillTarget(u, this.engine, skillId) || isDebuffImmune(u, this.engine)) continue;
      const unitCol = this.engine.getUnitGridCol(u);
      if (
        Math.abs(u.lane - centerLane) <= radius &&
        Math.abs(unitCol - centerCol) <= radius
      ) {
        u.dots = u.dots ?? [];
        u.dots.push({ dps, until, every: 1, kind: 'poison' });
      }
    }
  }

  /** 单位是否正在中毒（死亡诅咒/毒雾/喷墨等 DoT 都算"中毒状态"）。 */
  isUnitPoisoned(unit, now) {
    return Boolean(unit?.dots?.some((dot) => (
      (dot?.kind === 'poison' || dot?.kind === 'curse') && Number(dot.until) > Number(now)
    )));
  }

  /**
   * 对单个单位造成伤害。
   * options.ignoreVulnerability：本次伤害是"中毒/诅咒伤害本身"，不吃死亡诅咒(539)的增伤
   * —— 卡面/天赋树写的是"中毒目标受到的非中毒伤害 +3"。
   */
  hitUnit(unit, damage, { ignoreVulnerability = false } = {}) {
    const now = this.engine.time;
    const cursed = (unit.damageTakenBonusUntil ?? 0) > now && this.isUnitPoisoned(unit, now);
    const vulnerability = cursed && !ignoreVulnerability ? Number(unit.damageTakenBonus || 0) : 0;
    // 魔刺突袭的 5×5 标记：后续受到我方技能伤害时固定 +10。
    const skillVulnerability = Math.max(0, Number(unit.skillDamageTakenBonus) || 0);
    const dmg = roundBattleAmount(damage + vulnerability + skillVulnerability);
    const applied = unit.takeDamage(dmg, now);
    if (applied > 0) {
      // 伤害数字只显示实际扣掉的血量（致死后不显示溢出伤害）。
      if (typeof this.engine.spawnDamageFloat === 'function') this.engine.spawnDamageFloat(unit, applied);
      else this.engine.spawnFloat(unit.lane, unit.col, -applied);
    }
    if (!unit.alive) this.engine.onUnitDeath(unit);
    return applied;
  }

  applyContinuousDamage(unit, amount) {
    unit._continuousDamageCarry = (unit._continuousDamageCarry ?? 0) + amount;
    const ready = Math.floor((unit._continuousDamageCarry + 1e-9) * 10) / 10;
    if (ready < 0.1) return 0;
    unit._continuousDamageCarry -= ready;
    return this.hitUnit(unit, ready);
  }

  tick(dt) {
    tickResetSkills(this);
    if (this.pendingCasts.length) {
      const due = [];
      const waiting = [];
      for (const cast of this.pendingCasts) {
        (this.engine.time >= cast.at ? due : waiting).push(cast);
      }
      this.pendingCasts = waiting;
      for (const cast of due) {
        this.applyEffect(cast.skillId, cast.effect, cast.target, cast.card);
      }
    }
    for (const id of Object.keys(this.cooldowns)) {
      this.cooldowns[id] = Math.max(0, this.cooldowns[id] - dt);
    }
    this.tickDots(dt);
    this.tickHots();
    this.tickFields(dt);
    this.tickBuffs();
  }

  tickDots(dt) {
    const now = this.engine.time;
    for (const u of this.engine.units) {
      if (!u.alive || !u.dots?.length) continue;
      // 中毒/诅咒伤害与灼烧等其他持续伤害分开结算：
      // 死亡诅咒(539)的 +3 只加在"非中毒伤害"上，所以中毒/诅咒本身的 DoT 不吃增伤。
      let poisonTotal = 0;
      let otherTotal = 0;
      u.dots = u.dots.filter((d) => {
        const every = Math.max(0.1, Number(d.every) || 1);
        d.nextAt ??= Math.min(d.until, now + every);
        while (now + 1e-6 >= d.nextAt && d.nextAt <= d.until + 1e-6) {
          if (d.kind === 'poison' || d.kind === 'curse') poisonTotal += d.dps;
          else otherTotal += d.dps;
          d.nextAt += every;
        }
        return now < d.until - 1e-6 || d.nextAt <= d.until + 1e-6;
      });
      if (poisonTotal > 0) this.hitUnit(u, poisonTotal, { ignoreVulnerability: true });
      if (otherTotal > 0) this.hitUnit(u, otherTotal);
    }
  }

  tickHots() {
    const now = this.engine.time;
    for (const unit of this.engine.units) {
      if (!unit.alive || !unit.hots?.length) continue;
      unit.hots = unit.hots.filter((hot) => {
        if (now > hot.until + 1e-6) return false;
        while (now + 1e-6 >= hot.nextAt && hot.nextAt <= hot.until + 1e-6) {
          const healed = unit.heal(hot.amount);
          if (healed > 0) this.engine.spawnFloat(unit.lane, unit.col, healed);
          hot.nextAt += hot.every;
        }
        return now <= hot.until + 1e-6;
      });
    }
  }

  tickFields(dt) {
    const t = this.engine.time;
    this.engine.activeFields = (this.engine.activeFields ?? []).filter((f) => {
      if (f.kind === 'fire_wall') {
        const ticks = consumeFieldDamageTicks(f, t);
        for (let tick = 0; tick < ticks; tick += 1) {
          for (const u of [...this.engine.units]) {
            if (!isHostileSkillTarget(u, this.engine, f.skillId)) continue;
            if (Math.abs(u.col - f.col) < 0.55) {
              this.applyContinuousDamage(u, f.dps);
            }
          }
        }
        return t < f.until;
      }
      if (f.kind === 'thunderstorm') {
        const enemies = this.engine.units.filter((u) => isHostileSkillTarget(u, this.engine, f.skillId, f.targetTeam));
        while (f.bonusTicks > 0 && t + 1e-6 >= f.nextBonusTick) {
          for (const unit of enemies) if (unit.alive) f.total += this.hitUnit(unit, 1);
          f.nextBonusTick += 1;
          f.bonusTicks--;
        }
        if (t >= f.until) {
          const highestHp = [...enemies].sort((a, b) => b.hp - a.hp)[0];
          if (highestHp?.alive && (f.total || 0) > 0) {
            this.hitUnit(highestHp, roundBattleAmount(f.total));
            this.engine.pushLog?.('[雷霆风暴]对最高血量单位追加记录伤害');
          }
          return false;
        }
        const duration = Math.max(0.001, Number(f.duration) || 2);
        const perEnemyDamage = Math.max(0, Number(f.damage) || 10) * dt / duration;
        for (const u of enemies) {
          const applied = this.hitUnit(u, perEnemyDamage);
          f.total = (f.total || 0) + applied;
        }
        return true;
      }
      return t < f.until;
    });
  }

  tickBuffs() {
    const t = this.engine.time;
    for (const u of this.engine.units) {
      if (u.atkBuffUntil && t >= u.atkBuffUntil) {
        u.tempAtkBonus = 0;
        u.atkBuffUntil = 0;
      }
      if (u.frozenUntil && t >= u.frozenUntil) {
        u.frozenUntil = 0;
      }
      if (u.damageTakenBonusUntil && t >= u.damageTakenBonusUntil) {
        u.damageTakenBonus = 0;
        u.damageTakenBonusUntil = 0;
      }
      if (u.maxHpBuffUntil && t >= u.maxHpBuffUntil) {
        const bonus = u.tempMaxHpBonus ?? 0;
        u.maxHp = roundBattleAmount(Math.max(1, u.maxHp - bonus));
        u.hp = roundBattleAmount(Math.min(u.hp, u.maxHp));
        u.tempMaxHpBonus = 0;
        u.maxHpBuffUntil = 0;
      }
    }
  }
}
