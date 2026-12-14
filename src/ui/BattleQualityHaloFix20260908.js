import { qualityPedestalGeometry } from '../battle/unitDisplayTuning.js';
import { normalizeCraftQuality } from '../core/constants.js';
import { gameSettings } from '../core/GameSettingsStore20260910.js';
import { BattleRenderer } from '../battle/BattleRenderer.js';

const INSTALL_FLAG = Symbol.for('clbwz.battleQualityHaloFix20260908');
// Literal URLs let Vite include and fingerprint all five original PNGs.
const QUALITY_IMAGES = {
  1: new URL('../../resources/img/quality-poor.png', import.meta.url).href,
  2: new URL('../../resources/img/quality-common.png', import.meta.url).href,
  3: new URL('../../resources/xinsucai/精良绿色底座_原像素提取.png', import.meta.url).href,
  4: new URL('../../resources/xinsucai/优秀蓝色底座_原像素提取.png', import.meta.url).href,
  5: new URL('../../resources/xinsucai/完美紫色底座_原像素提取.png', import.meta.url).href,
};
const bakedPedestals = new Map();
let materialReady = null;

function loadQualityImage(quality, url) {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => {
      bakedPedestals.set(quality, image);
      resolve(true);
    };
    // A missing asset must not crash battle or substitute the wrong quality.
    image.onerror = () => resolve(false);
    image.src = url;
  });
}

export function preloadQualityDiscMaterial() {
  if (materialReady) return materialReady;
  if (typeof Image === 'undefined' || typeof document === 'undefined') return Promise.resolve(false);
  materialReady = Promise.all(Object.entries(QUALITY_IMAGES).map(([quality, url]) =>
    loadQualityImage(Number(quality), url))).then((loaded) => loaded.every(Boolean));
  return materialReady;
}

export function paintQualityDisc(ctx, cx, cy, quality, circleSize) {
  const grade = normalizeCraftQuality(quality);
  if (grade <= 2 && gameSettings.get('showLowQualityPedestal') !== true) return;
  const image = bakedPedestals.get(grade);
  if (image) {
    const disc = qualityPedestalGeometry(cx, cy - 1, circleSize, grade);
    ctx.drawImage(image, cx - disc.width / 2, cy - disc.height / 2, disc.width, disc.height);
  } else {
    // Shared promise: no repeated requests or per-frame texture construction.
    void preloadQualityDiscMaterial();
  }
}

export function installBattleQualityHaloFix20260908() {
  if (globalThis[INSTALL_FLAG]) return;
  globalThis[INSTALL_FLAG] = true;
  void preloadQualityDiscMaterial();

  function drawReferenceQualityPedestal20260908(ctx, unit, layout) {
    if (!ctx || !layout || layout.isDying) return;
    paintQualityDisc(ctx, Number(layout.cx) || 0, (Number(layout.footY) || 0) + 1,
      unit?.craftQuality ?? 1, layout.circleSize);
  }
  drawReferenceQualityPedestal20260908.__qualityHaloFixed20260908 = true;
  drawReferenceQualityPedestal20260908.__qualityHaloStyle = 'original-quality-images';
  drawReferenceQualityPedestal20260908.__usesOriginalQualityImages = true;
  drawReferenceQualityPedestal20260908.__hasInteriorShadow = false;
  BattleRenderer.prototype.drawUnitHalo = drawReferenceQualityPedestal20260908;
}
