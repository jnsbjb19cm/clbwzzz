import { getCardTraits } from '../core/CardTraitRegistry.js';

export const GROUND = 1;
export const AIR = 2;

const ALL_LAYERS = GROUND | AIR;

function targetLayerMask(targetOrLayer) {
  if (typeof targetOrLayer === 'number') return targetOrLayer & ALL_LAYERS;
  return targetOrLayer?.isFlying?.() ? AIR : GROUND;
}

/**
 * Resolve the layers a unit may attack at the instant it launches an attack.
 * A flying unit attacks air only. A ground unit attacks ground unless its card
 * explicitly declares antiAir; a parabola trajectory alone never grants anti-air.
 */
export function getUnitAttackLayerMask(unit) {
  if (unit?.isFlying?.()) return AIR;

  const traits = getCardTraits(unit?.cardId) || {};
  // 抛物线只决定弹道表现，不再自动获得对空能力。只有明确标注 antiAir
  // 的卡（南瓜投手/怪物面包机/玉米炮手/幼小玉米）可以锁定空中目标。
  if (traits.antiAir) return ALL_LAYERS;
  if (traits.groundOnly) return GROUND;
  const movable = typeof unit?.isMovable === 'function'
    ? unit.isMovable()
    : Number(unit?.moveSpeed) > 0;
  if (movable) return GROUND;
  return GROUND;
}

export function canUnitAttackTargetLayer(unit, targetOrLayer) {
  return Boolean(getUnitAttackLayerMask(unit) & targetLayerMask(targetOrLayer));
}

export function projectileCanHitTargetLayer(projectile, targetOrLayer) {
  let attackLayerMask = projectile?.targetLayerMask;
  if (attackLayerMask == null) {
    attackLayerMask = projectile?.source
      ? getUnitAttackLayerMask(projectile.source)
      : projectile?.trajectory === 'parabola' ? ALL_LAYERS : GROUND;
  }
  return Boolean((Number(attackLayerMask) & ALL_LAYERS) & targetLayerMask(targetOrLayer));
}
