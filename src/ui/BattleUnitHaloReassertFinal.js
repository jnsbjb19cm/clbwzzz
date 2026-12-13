import { BattleRenderer } from '../battle/BattleRenderer.js';
import { drawCraftQualityPedestal } from './BattleUnitHaloFinal.js';

const FLAG = Symbol.for('clbwzzz.battleUnitHaloReassertFinal');
let installed = false;

function reassert() {
  BattleRenderer.prototype.drawUnitHalo = drawCraftQualityPedestal;
}

export function installBattleUnitHaloReassertFinal() {
  if (installed || globalThis[FLAG]) return;
  installed = true;
  globalThis[FLAG] = true;
  reassert();
  queueMicrotask(reassert);
  setTimeout(reassert, 0);
  setTimeout(reassert, 120);
  requestAnimationFrame(() => {
    reassert();
    requestAnimationFrame(reassert);
  });
}
