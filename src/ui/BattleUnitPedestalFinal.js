import { BattleRenderer, drawUnitGroundShadow } from '../battle/BattleRenderer.js';
import { QUALITY_DISC_WIDTH } from '../battle/unitDisplayTuning.js';
import { normalizeCraftQuality, resolveCraftQuality } from '../core/constants.js';
import { paintQualityDisc } from './BattleQualityHaloFix20260908.js';

const FLAG = Symbol.for('clbwzzz.battleUnitPedestalFinal');
const FALLBACK_WIDTH = QUALITY_DISC_WIDTH * 0.92;

function parseHexColor(hex) {
  const value = String(hex ?? '#8aa0a0').replace('#', '');
  const full = value.length === 3
    ? value.split('').map((ch) => ch + ch).join('')
    : value.padEnd(6, '0').slice(0, 6);
  const n = Number.parseInt(full, 16) || 0;
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

function drawSinglePedestal(renderer, ctx, unit, layout) {
  if (!layout || layout.isDying) return;
  if (unit.isBoss || unit.pvpBoss || unit.bossCommanderOnly) return;
  const quality = normalizeCraftQuality(unit.craftQuality);
  const x = Number(layout.cx) || 0;
  const y = (Number(layout.footY) || 0) + 1;

  // 精品及以上使用原始品质圆盘；只画这一层，不再叠加几何圆/内圈/动画光环。
  if (quality > 2 && paintQualityDisc(ctx, x, y, quality)) {
    renderer._unitPedestalAudit?.push?.({ uid: unit.uid, quality, source: 'quality-png' });
    drawUnitGroundShadow(ctx, x, y, Math.max(16, Number(layout.circleSize) * 0.82), 0.28);
    return;
  }

  // 劣质/普通使用一个程序生成的扁平底盘，避免显示原素材里的白色旋涡圈。
  const { r, g, b } = parseHexColor(resolveCraftQuality(quality).color);
  const width = FALLBACK_WIDTH;
  const height = width * 0.34;
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(x, y, width * 0.5, height * 0.5, 0, 0, Math.PI * 2);
  ctx.globalAlpha = 0.52;
  ctx.fillStyle = `rgb(${Math.round(r * 0.82)},${Math.round(g * 0.82)},${Math.round(b * 0.82)})`;
  ctx.fill();
  ctx.globalAlpha = 0.92;
  ctx.strokeStyle = `rgb(${r},${g},${b})`;
  ctx.lineWidth = 2.2;
  ctx.stroke();
  ctx.restore();
  renderer._unitPedestalAudit?.push?.({ uid: unit.uid, quality, source: 'procedural' });
  drawUnitGroundShadow(ctx, x, y, Math.max(16, Number(layout.circleSize) * 0.82), 0.28);
}

export function installBattleUnitPedestalFinal() {
  if (globalThis[FLAG]) return;
  globalThis[FLAG] = true;
  const previousDrawUnitSprite = BattleRenderer.prototype.drawUnitSprite;
  BattleRenderer.prototype.drawUnitSprite = function drawUnitSpriteWithSinglePedestal(
    ctx, engine, unit, layout, options,
  ) {
    if (layout && options?.advanceClock !== false) {
      drawSinglePedestal(this, ctx, unit, layout);
    }
    return previousDrawUnitSprite.call(this, ctx, engine, unit, layout, options);
  };
}
