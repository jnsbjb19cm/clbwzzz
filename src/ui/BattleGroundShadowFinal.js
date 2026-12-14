import { drawUnitGroundShadow } from '../battle/BattleRenderer.js';
import { unitAnimPlayer } from '../battle/UnitAnimPlayer.js';

// Read the last presented pose. Resolving the animation a second time would
// advance landing/attack state and add work to every unit in crowded battles.
export function paintFootprint(ctx, engine, unit, layout) {
  if (layout.isDying || unit.isBoss || unit.pvpBoss || unit.bossCommanderOnly) return;
  if (unit._burrowTargetCol != null) return;
  const size = layout.circleSize || layout.portraitW || 48;
  const flying = Boolean(layout.flying) || Number(unit.viewType) === 6;
  const x = Number(unit.res) === 58 ? layout.cx
    : layout.portraitX + layout.portraitW * (.5 + (layout.shadowOffsetRatio || 0));
  const y = layout.laneFootY ?? layout.footY;
  const fade = unit._spawnFadeStart != null && unit._spawnFadeDur > 0
    ? Math.max(0, Math.min(1, (engine.time - unit._spawnFadeStart) / unit._spawnFadeDur)) : 1;
  // Fixed footprint. The old sine-wave scale/opacity made the shadow visibly
  // breathe and jitter, especially on flying units.
  drawUnitGroundShadow(ctx, x, y, size * (flying ? 0.82 : 1.0),
    fade * (flying ? 0.16 : 0.52));
}
