import { BattleEngine } from './BattleEngine.js';
import {
  PLAYER_MOVABLE_MAX_COL,
  PLAYER_PLACE_MAX,
  PLAYER_PLACE_MIN,
} from './BattleConfig.js';
import { unitAnimPlayer } from './UnitAnimPlayer.js';

const PATCH_FLAG = Symbol.for('clbwzzz.battleRound3Rules');

function finite(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function isAuthorityBattle(engine) {
  return Boolean(engine?.pvp || engine?.coopBoss);
}

function attackCooldownFloor(atkSpeed) {
  const speed = Math.max(0, finite(atkSpeed));
  if (speed <= 0) return 99;
  if (speed <= 1) return 4.0;
  if (speed <= 2) return 3.5;
  if (speed <= 3) return 3.1;
  if (speed <= 4) return 2.8;
  if (speed <= 5) return 2.65;
  return 2.55;
}

function exactPlayerPlacement(engine, lane, col, handIndex, options = {}) {
  const silent = options.silent === true;
  if (!silent) engine.lastDeployError = '';
  if (engine.status !== 'playing') {
    if (!silent) engine.lastDeployError = '战斗已结束';
    return false;
  }

  const entry = engine.deck?.[handIndex];
  const card = entry?.card;
  if (!card) return false;

  const row = Math.floor(Number(lane));
  const column = Math.floor(Number(col));
  if (row < 0 || row > 4) {
    if (!silent) engine.lastDeployError = '行数无效';
    return false;
  }

  const movable = Number(card.moveSpeed) > 0;
  const columnAllowed = movable
    ? column >= PLAYER_PLACE_MIN && column <= PLAYER_MOVABLE_MAX_COL
    : column >= PLAYER_PLACE_MIN && column <= PLAYER_PLACE_MAX;
  if (!columnAllowed) {
    if (!silent) {
      engine.lastDeployError = movable
        ? '可移动单位只能放在靠我方基地前三列'
        : '不可移动卡牌只能放在我方五列';
    }
    return false;
  }

  // 敌方与中立单位永远不影响我方落点；可移动单位也不参与占格。
  // 只有不可移动卡牌需要检查同格是否已有己方不可移动单位。
  const ownUnits = (engine.getUnitsAt?.(row, column) ?? []).filter(
    (unit) => unit?.alive && unit.team === 'player' && !unit.pvpNeutral,
  );
  const ownFixedOccupied = ownUnits.some((unit) => !unit.isMovable?.());
  if (!movable && ownFixedOccupied) {
    if (!silent) {
      engine.lastDeployError = '该格已有己方不可移动单位';
    }
    return false;
  }

  if (!engine.trainingMode) {
    const cost = engine.getDeployCost?.(card) ?? { sun: 0, food: 0 };
    if (finite(engine.sunlight) < finite(cost.sun) || finite(engine.food) < finite(cost.food)) {
      if (!silent) engine.lastDeployError = '资源不足';
      return false;
    }
    if (finite(engine.cooldowns?.[handIndex]) > 0) {
      if (!silent) engine.lastDeployError = '卡牌冷却中';
      return false;
    }
  }
  return true;
}

function installAnimationClockSmoothing() {
  if (unitAnimPlayer.__round3AnimationClockInstalled) return;
  unitAnimPlayer.__round3AnimationClockInstalled = true;

  const originalDraw = unitAnimPlayer.draw;
  const lastPerformance = new Map();

  unitAnimPlayer.draw = function drawRound3SmoothAnimation(
    ctx,
    unit,
    engine,
    boxX,
    boxY,
    boxW,
    boxH,
    options = {},
  ) {
    const advanceClock = options.advanceClock !== false;
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (advanceClock) {
      const previousMs = lastPerformance.get(unit.uid);
      const realDt = previousMs == null
        ? 0
        : Math.max(0, Math.min(0.1, (nowMs - previousMs) / 1000));
      lastPerformance.set(unit.uid, nowMs);
      // draw() 原本用 engine.time 差值推进动画。权威快照会反复校正 engine.time，
      // 这里改成真实逐帧时间，避免每 50ms 回跳造成卡顿，并保持素材原始播放速率。
      this.lastDrawTimes.set(unit.uid, finite(engine?.time) - realDt);
      if (lastPerformance.size > 768) {
        const first = lastPerformance.keys().next().value;
        lastPerformance.delete(first);
      }
    }

    return originalDraw.call(this, ctx, unit, engine, boxX, boxY, boxW, boxH, options);
  };
}

export function installBattleRound3Rules() {
  if (globalThis[PATCH_FLAG]) return;
  globalThis[PATCH_FLAG] = true;

  installAnimationClockSmoothing();

  const previousCanDeploy = BattleEngine.prototype.canDeploy;
  BattleEngine.prototype.canDeploy = function canDeployRound3(lane, col, handIndex = this.selectedHandIndex, options = {}) {
    if (!this.pvp && !this.coopBoss) {
      return previousCanDeploy.call(this, lane, col, handIndex, options);
    }
    return exactPlayerPlacement(this, lane, col, handIndex, options);
  };

  const previousTryAttack = BattleEngine.prototype.tryAttack;
  BattleEngine.prototype.tryAttack = function tryAttackRound3Pacing(unit) {
    const attacked = previousTryAttack.call(this, unit);
    if (!attacked || !isAuthorityBattle(this) || !unit) return attacked;
    const animationDuration = unitAnimPlayer.resolveAttackDuration(unit);
    unit.atkTimer = Math.max(
      finite(unit.atkTimer),
      attackCooldownFloor(unit.atkSpeed),
      animationDuration + 0.12,
    );
    return attacked;
  };
}
