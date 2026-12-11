import { BattleRenderer, drawUnitGroundShadow } from '../battle/BattleRenderer.js';
import { calcContainedRect, getOpaqueBounds } from '../core/SpriteAtlas.js';

const PATCH_FLAG = Symbol.for('clbwzzz.battleGroundShadowFinal');

/**
 * 最终地面阴影收口：
 * 在所有战斗表现补丁之后包装单位 sprite 绘制，保证无论走哪条 drawUnits 路径，
 * 每张非飞行卡牌都会在立绘之后得到一份贴着底边的小脚影。
 */
export function installBattleGroundShadowFinal() {
  if (globalThis[PATCH_FLAG]) return;
  globalThis[PATCH_FLAG] = true;

  const previousDrawUnitSprite = BattleRenderer.prototype.drawUnitSprite;
  BattleRenderer.prototype.drawUnitSprite = function drawUnitSpriteWithFinalGroundShadow(
    ctx,
    engine,
    unit,
    layout,
    options = {},
  ) {
    const result = previousDrawUnitSprite.call(this, ctx, engine, unit, layout, options);
    if (result === false || !layout || layout.flying || layout.isDying) return result;
    if (unit?.isBoss === true || unit?.pvpBoss === true || unit?.bossCommanderOnly === true) return result;
    try {
      const shadowImage = this.spriteCache?.get?.(String(unit.res))
        ?? this.cardCache?.get?.(String(unit.res))
        ?? null;
      let shadowX = layout.portraitX + layout.portraitW
        * (0.5 + Number(layout.shadowOffsetRatio || 0));
      let shadowY = Number(layout.footY) || 0;
      // 关键：最终布局会二次缩放 portrait 框，必须按这张图的真实透明边界
      // 重新算可见底边，否则阴影会落在格子底部、和卡牌之间留出一大截空隙。
      if (shadowImage) {
        const bounds = getOpaqueBounds(shadowImage);
        const rect = calcContainedRect(
          shadowImage,
          layout.portraitX,
          layout.portraitY,
          layout.portraitW,
          layout.portraitH,
        );
        if (bounds) {
          const visibleBottom = rect.dy + (bounds.bottom + 1) * rect.scale;
          const visibleCenterX = layout.flipX
            ? rect.dx + (rect.iw - (bounds.left + bounds.right + 1) / 2) * rect.scale
            : rect.dx + ((bounds.left + bounds.right + 1) / 2) * rect.scale;
          shadowX = visibleCenterX;
          shadowY = visibleBottom;
        }
      }
      drawUnitGroundShadow(ctx, shadowX, shadowY, layout.portraitW, false, shadowImage);
    } catch { /* 阴影失败不影响战斗 */ }
    return result;
  };
}
