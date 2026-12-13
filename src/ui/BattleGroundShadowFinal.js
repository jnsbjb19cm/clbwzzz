import { BattleRenderer, drawUnitGroundShadow } from '../battle/BattleRenderer.js';
import { unitAnimPlayer } from '../battle/UnitAnimPlayer.js';

const PATCH_FLAG = Symbol.for('clbwzzz.battleGroundShadowFinal');

// Read the last presented pose. Resolving the animation a second time would
// advance landing/attack state and add work to every unit in crowded battles.
function paintFootprint(ctx, engine, unit, layout) {
  if (layout.isDying || unit.isBoss || unit.pvpBoss || unit.bossCommanderOnly) return;
  const now = engine.time;
  const pose = unit._lastDrawState20260911;
  const state = pose?.state ?? 'default';
  if (unit._burrowTargetCol != null || pose?.requested === 'underMoving') return;
  const moving = state === 'moving';
  const attacking = pose?.requested === 'attacking';
  const clock = unitAnimPlayer.clocks.get(`${unit.uid}:${state}`) ?? now;
  const phase = (Number(unit.uid) || 0) * 2.4;
  const wave = Math.sin(clock * (moving ? 10 : attacking ? 7 : 3) + phase);
  let lift = layout.flying ? .72 + wave * .12 : 0;
  if (unit._jumpUntil > now && unit._jumpUntil > unit._jumpStart) {
    lift = Math.sin(Math.PI * Math.max(0, (now - unit._jumpStart) / (unit._jumpUntil - unit._jumpStart)));
  } else if (unit._aerialLandingUntil > now && unit._aerialLandingUntil > unit._aerialLandingStartedAt) {
    lift = .72 * Math.min(1, (unit._aerialLandingUntil - now) / (unit._aerialLandingUntil - unit._aerialLandingStartedAt));
  }
  const stride = wave * (moving ? .115 : attacking ? .08 : .05);
  const size = layout.circleSize || layout.portraitW;
  const x = layout.portraitX + layout.portraitW * (.5 + (layout.shadowOffsetRatio || 0));
  const y = layout.laneFootY ?? layout.footY;
  const fade = unit._spawnFadeStart != null && unit._spawnFadeDur > 0
    ? Math.max(0, Math.min(1, (now - unit._spawnFadeStart) / unit._spawnFadeDur)) : 1;
  drawUnitGroundShadow(ctx, x, y, size * (1 + stride - .32 * lift),
    fade * (.93 + stride * .48 - .58 * lift));
}

export function installBattleGroundShadowFinal() {
  if (globalThis[PATCH_FLAG]) return;
  globalThis[PATCH_FLAG] = true;
  const drawSprite = BattleRenderer.prototype.drawUnitSprite;
  BattleRenderer.prototype.drawUnitSprite = function drawUnitSpriteWithFinalGroundShadow(
    ctx, engine, unit, layout, options,
  ) {
    // Above the quality ring, beneath the feet. Skip secondary mask passes.
    if (layout && options?.advanceClock !== false) paintFootprint(ctx, engine, unit, layout);
    return drawSprite.call(this, ctx, engine, unit, layout, options);
  };
}
