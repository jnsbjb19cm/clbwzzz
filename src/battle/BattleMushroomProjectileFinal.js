import { BattleEngine } from './BattleEngine.js';
import { Projectile } from './Projectile.js';
import { unitAnimPlayer } from './UnitAnimPlayer.js';

const PATCH_FLAG = Symbol.for('clbwzzz.battleMushroomProjectileFinal');
const MUSHROOM_RES = 58;

/**
 * 2026-10-10（玩家反馈「蘑菇仙人的毒泡泡还是掉帧」）：
 * 毒泡泡「当帧还没结束」的快照数组 —— 复用同一个，避免原来每帧 filter 新建数组 + 闭包。
 */
const VISUAL_FLIGHT_SCRATCH = [];

function isValidMushroomTarget(engine, source, target) {
  if (!target?.alive || target.team === source.team || target.isLowTarget?.()) return false;
  return typeof engine.isValidEnemyTarget === 'function'
    ? engine.isValidEnemyTarget(source, target)
    : true;
}

function pushVisualToxicProjectile(engine, source, target, delay) {
  const alreadyExists = (engine.projectiles ?? []).some(
    (projectile) => projectile.visualOnly
      && Number(projectile.sourceRes) === MUSHROOM_RES
      && projectile.sourceUid === source.uid
      && projectile.targetUid === target.uid
      && !projectile.done,
  );
  if (alreadyExists) return;

  const hitCol = source.team === 'player' ? target.col - 0.42 : target.col + 0.42;
  engine.projectiles.push(new Projectile({
    owner: source.team,
    lane: source.lane,
    startCol: source.col,
    hitLane: target.lane,
    hitCol,
    resolveCol: hitCol,
    damage: 0,
    trajectory: 'straight',
    targetUid: target.uid,
    sourceUid: source.uid,
    sourceRes: MUSHROOM_RES,
    icon: '●',
    delay,
    visualOnly: true,
    pierce: true,
  }));
}

export function installBattleMushroomProjectileFinal() {
  if (globalThis[PATCH_FLAG]) return;
  globalThis[PATCH_FLAG] = true;

  const previousTryMushroomAttack = BattleEngine.prototype.tryMushroomAttack;
  BattleEngine.prototype.tryMushroomAttack = function tryMushroomAttackWithToxicProjectiles(unit) {
    const targets = (this.units ?? []).filter((target) => isValidMushroomTarget(this, unit, target));
    const result = previousTryMushroomAttack.call(this, unit);
    if (!result || Number(unit?.res) !== MUSHROOM_RES || !targets.length) return result;

    // 法杖竖直之后毒泡泡；伤害本身仍在法杖到位帧结算。
    const attackDuration = unitAnimPlayer.resolveAttackDuration(unit);
    const staffDelay = unitAnimPlayer.resolveAnimationFrameDelay(unit, 'attacking', 52, 52 / 24);
    const projectileDelay = Math.min(Math.max(0.01, attackDuration - 0.02), staffDelay + 0.02);
    for (const target of targets) pushVisualToxicProjectile(this, unit, target, projectileDelay);
    return result;
  };
  const previousUpdateProjectiles = BattleEngine.prototype.updateProjectiles;
  BattleEngine.prototype.updateProjectiles = function updateProjectilesWithVisualImpact(dt) {
    // 2026-10-10  掉帧原因
    // 原 this.projectiles.filter(...) —— updateProjectiles 每帧都计入开销，于是每帧都新建一个数组
    // 和一个闭包（毒泡泡越多数值越大）。改成复用同一个数组的 for 循环：行为完全一致、零分配。
    const flights = VISUAL_FLIGHT_SCRATCH;
    flights.length = 0;
    const all = this.projectiles;
    if (Array.isArray(all)) {
      for (let i = 0; i < all.length; i += 1) {
        const projectile = all[i];
        if (projectile?.visualOnly && !projectile.done) flights.push(projectile);
      }
    }

    const result = previousUpdateProjectiles.call(this, dt);

    for (let i = 0; i < flights.length; i += 1) {
      const projectile = flights[i];
      if (!projectile.done || projectile._visualImpactDone) continue;
      projectile._visualImpactDone = true;
      this.spawnImpactFx?.(
        projectile.hitLane,
        projectile.resolveCol ?? projectile.hitCol,
        0,
        projectile.sourceRes,
      );
    }
    flights.length = 0;
    return result;
  };
}
