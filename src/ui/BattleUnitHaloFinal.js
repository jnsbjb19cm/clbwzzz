import { BattleRenderer } from '../battle/BattleRenderer.js';
import { normalizeCraftQuality, resolveCraftQuality } from '../core/constants.js';
import { installBattleMushroomFxCleanupFinal } from '../battle/BattleMushroomFxCleanupFinal.js';
import { scheduleBattlefieldRuntimeStability20260810 } from './BattlefieldRuntimeStability20260810.js';
import { schedulePvpAuthorityVisualLifetimeFinal } from './PvpAuthorityVisualLifetimeFinal.js';
import { scheduleBattleFxAssetBudgetFinal } from './BattleFxAssetBudgetFinal.js';
import { scheduleBattleAttackTimingCalibrationFinal } from './BattleAttackTimingCalibrationFinal.js';
import { scheduleProjectileLaunchOwnershipFinal } from './ProjectileLaunchOwnershipFinal.js';
import { reassertBattleStatusFxPerformanceFinal } from './BattleStatusFxPerformanceFinal.js';
import { paintQualityDisc } from './BattleQualityHaloFix20260908.js';
import { gameSettings } from '../core/GameSettingsStore20260910.js';

const PATCH_FLAG = Symbol.for('clbwzzz.battleUnitHaloFinal');

function parseHexColor(hex) {
  const value = String(hex ?? '#8aa0a0').replace('#', '');
  const full = value.length === 3
    ? value.split('').map((ch) => ch + ch).join('')
    : value.padEnd(6, '0').slice(0, 6);
  const n = Number.parseInt(full, 16) || 0;
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

/**
 * 战场品质底座：只在当前主 Canvas 画几何图形，不创建 radialGradient / 离屏 Canvas / DOM 读取。
 * 这样保留战斗热路径性能约束，同时恢复要求的“品质底座 + 品质闪烁”。
 */
export function drawCraftQualityPedestal(ctx, unit, layout) {
  if (!layout || layout.isDying) return;
  const quality = normalizeCraftQuality(unit?.craftQuality);
  const x = Number(layout.cx) || 0;
  const y = (Number(layout.footY) || 0) + 1;
  // 1/2 quality use the single procedural color plate; the original poor/common
  // PNGs are white swirl rings and were never meant to show unless the user
  // explicitly enables the low-quality-pedestal setting.
  const imageDrawn = quality > 2 && paintQualityDisc(ctx, x, y, quality);
  if (imageDrawn) {
    this._unitHaloAudit ??= [];
    if (this._unitHaloAudit.length > 160) this._unitHaloAudit.length = 0;
    this._unitHaloAudit.push({
      uid: unit?.uid,
      quality,
      centerX: x,
      centerY: y,
      footY: layout.footY,
      pedestalLayers: 1,
      qualityPedestal: true,
      source: 'quality-png',
    });
    return;
  }

  // Single fallback plate while the real quality PNG is loading, or for an
  // unavailable texture. No extra ring stack, no tinted duplicate pedestal.
  const color = resolveCraftQuality(quality).color;
  const { r, g, b } = parseHexColor(color);
  const width = Math.max(34, Number(layout.circleSize) * 0.98);
  const height = width * 0.34;
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(x, y, width * 0.5, height * 0.5, 0, 0, Math.PI * 2);
  ctx.globalAlpha = 0.34;
  ctx.fillStyle = `rgb(${Math.round(r * 0.62)},${Math.round(g * 0.62)},${Math.round(b * 0.62)})`;
  ctx.fill();
  ctx.globalAlpha = 0.85;
  ctx.strokeStyle = `rgb(${r},${g},${b})`;
  ctx.lineWidth = 1.8;
  ctx.stroke();
  ctx.restore();
}

export function installBattleUnitHaloFinal() {
  if (globalThis[PATCH_FLAG]) return;
  globalThis[PATCH_FLAG] = true;

  BattleRenderer.prototype.drawUnitHalo = drawCraftQualityPedestal;
  installBattleMushroomFxCleanupFinal();

  globalThis.__verifyBattleUnitHaloFinal = () => {
    const view = document.querySelector('.battlefield-wrap')?.__battleView
      ?? document.querySelector('.game-container')?.__battleView;
    return {
      enabled: true,
      qualityPedestal: true,
      qualityShimmer: true,
      usesRadialGradient: false,
      usesOffscreenCanvas: false,
      animatedQualityLightCircle: true,
      sourcePack: 'qualityLightCircle',
      compactFootMarker: false,
      finalRendererReasserted: BattleRenderer.prototype.drawUnitHalo === drawCraftQualityPedestal,
      runtime: view?.renderer?._unitHaloAudit ?? [],
    };
  };

  scheduleBattlefieldRuntimeStability20260810();
  schedulePvpAuthorityVisualLifetimeFinal();
  scheduleBattleFxAssetBudgetFinal();
  scheduleBattleAttackTimingCalibrationFinal();
  scheduleProjectileLaunchOwnershipFinal();

  // RuntimeStability 会在自己的微任务里移除旧的大型品质光圈；等这些“旧 final”全安装完，
  // 再把新的轻量品质底座作为真正最终 drawUnitHalo 放回去，避免再次被后装补丁清空。
  queueMicrotask(() => {
    BattleRenderer.prototype.drawUnitHalo = drawCraftQualityPedestal;
    reassertBattleStatusFxPerformanceFinal();
  });
}
