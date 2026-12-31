import { BattleEngine } from '../battle/BattleEngine.js';
import { collectSelfCenteredTargets } from '../battle/SelfCenteredTargeting.js';
import { BattleView } from './BattleView.js';

const PATCH_FLAG = Symbol.for('clbwzzz.battlefieldRuntimeAuditFix');
const TRANSPARENT_DRAG_CANVAS = document.createElement('canvas');
TRANSPARENT_DRAG_CANVAS.width = 1;
TRANSPARENT_DRAG_CANVAS.height = 1;
TRANSPARENT_DRAG_CANVAS.setAttribute('aria-hidden', 'true');
TRANSPARENT_DRAG_CANVAS.style.cssText = [
  'position:fixed',
  'left:-8px',
  'top:-8px',
  'width:1px',
  'height:1px',
  'opacity:0',
  'pointer-events:none',
  'z-index:-1',
].join(';');

function ensureTransparentDragCanvas() {
  if (!TRANSPARENT_DRAG_CANVAS.isConnected && document.body) {
    document.body.appendChild(TRANSPARENT_DRAG_CANVAS);
  }
}

function isBattleHandDrag(event) {
  const target = event.target instanceof Element ? event.target : null;
  return Boolean(target?.closest('#hand [data-hand-idx]'));
}


export function installBattlefieldRuntimeAuditFix() {
  if (globalThis[PATCH_FLAG]) return;
  globalThis[PATCH_FLAG] = true;
  ensureTransparentDragCanvas();

  /*
   * 旧实现用 Math.round(col) 搜索目标，移动近战会停在相邻格边界，
   * 但 melee range=0.5 的整数循环一次都不执行。改为连续坐标距离判定。
   */
  BattleEngine.prototype.getEnemiesInLane = function getEnemiesInLaneContinuous(unit, lane) {
    if (unit.cardId === 129) return this.spearTargets(unit, lane);
    // 自中心 3×3 单位（喷喷怪/超级喷喷怪/土岩兽）必须走 3×3 索敌，不能只看本行。
    const selfCentered = collectSelfCenteredTargets(this, unit, lane);
    if (selfCentered) return selfCentered;

    const direction = unit.team === 'player' ? 1 : -1;
    const ranged = Boolean(unit.isRanged?.());
    const maxDistance = ranged
      ? Math.max(1, Number(unit.range) || 1)
      : 1.08;
    const rearTolerance = ranged ? 0.12 : 0.22;

    return this.units
      .filter((candidate) => {
        if (!candidate?.alive || candidate.lane !== lane) return false;
        if (!this.isValidEnemyTarget(unit, candidate)) return false;
        const signedDistance = direction * (candidate.col - unit.col);
        return signedDistance >= -rearTolerance && signedDistance <= maxDistance + 0.08;
      })
      .map((candidate) => ({
        unit: candidate,
        dist: Math.abs(candidate.col - unit.col),
      }));
  };

  // 施法只走可见网格的 skillFx。旧的画布像素圆环会在缩放后偏离目标格。
  /* 最后一层覆盖所有旧 dragstart 设置，彻底移除浏览器复制框/小加号。 */
  document.addEventListener('dragstart', (event) => {
    if (!isBattleHandDrag(event)) return;
    ensureTransparentDragCanvas();
    try {
      event.dataTransfer?.setDragImage(TRANSPARENT_DRAG_CANVAS, 0, 0);
      if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
    } catch {
      // 浏览器不支持时保留自定义 drag-ghost，不影响部署逻辑。
    }
  });

  /* 旧监听器先把预览吸附到格子中心；本监听器最后执行，恢复为鼠标跟随。 */
  document.addEventListener('dragover', (event) => {
    if (!document.body.classList.contains('battle-immersive')) return;
    const ghost = document.querySelector('#drag-ghost:not(.hidden)');
    if (!(ghost instanceof HTMLElement)) return;
    ghost.style.left = `${event.clientX + 14}px`;
    ghost.style.top = `${event.clientY - 18}px`;
  });

  const originalRenderBattle = BattleView.prototype.renderBattle;
  BattleView.prototype.renderBattle = async function renderBattleAudited(root) {
    const result = await originalRenderBattle.call(this, root);
    root.querySelector('.game-container')?.classList.add('battlefield-runtime-audited');
    root.querySelector('#hand')?.classList.add('battle-hand-large');
    return result;
  };

  window.__battlefieldRuntimeAudit = () => {
    const wrap = document.querySelector('.battlefield-wrap');
    const hand = document.querySelector('#hand');
    const ghost = document.querySelector('#drag-ghost');
    return {
      battlefield: wrap?.getBoundingClientRect?.() ?? null,
      hand: hand?.getBoundingClientRect?.() ?? null,
      ghost: ghost?.getBoundingClientRect?.() ?? null,
      cardJsonOnly: true,
      continuousMeleeTargeting: true,
      transparentNativeDragImage: TRANSPARENT_DRAG_CANVAS.isConnected,
    };
  };
}
