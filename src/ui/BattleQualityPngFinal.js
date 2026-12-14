import { BattleRenderer } from '../battle/BattleRenderer.js';
import { paintQualityDisc } from './BattleQualityHaloFix20260908.js';

const FLAG = Symbol.for('clbwzzz.battleQualityPngFinal');

function drawPngPedestal(ctx, unit, layout, engine) {
  if (!ctx || !layout || layout.isDying) return;
  const x = Number(layout.cx) || 0;
  const y = (Number(layout.footY) || 0) + 1;
  paintQualityDisc(ctx, x, y, unit?.craftQuality ?? 1, layout.circleSize);
}

export function installBattleQualityPngFinal() {
  if (globalThis[FLAG]) return;
  globalThis[FLAG] = true;
  const reassert = () => {
    BattleRenderer.prototype.drawUnitHalo = drawPngPedestal;
  };
  reassert();
  queueMicrotask(reassert);
  setTimeout(reassert, 0);
  setTimeout(reassert, 120);
  requestAnimationFrame(() => {
    reassert();
    requestAnimationFrame(reassert);
  });
}
