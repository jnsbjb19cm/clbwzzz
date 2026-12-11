import { BattleRenderer, drawUnitGroundShadow } from '../battle/BattleRenderer.js';
import { calcContainedRect, getOpaqueBounds } from '../core/SpriteAtlas.js';
import { unitAnimPlayer } from '../battle/UnitAnimPlayer.js';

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
      // 阴影随当前动画帧的可见宽度变化；移动/跳跃时类似原版会变大变小。
      let shadowBodySize = layout.portraitW;
      try {
        const metrics = unitAnimPlayer.currentFrameMetrics(unit, engine);
        if (metrics?.frameWidth > 0 && metrics?.referenceWidth > 0) {
          const widthRatio = metrics.frameWidth / metrics.referenceWidth;
          const heightRatio = metrics.frameHeight > 0 && metrics.referenceHeight > 0
            ? metrics.frameHeight / metrics.referenceHeight
            : 1;
          // 动作帧越舒展/越高，脚影略大；收腿/腾空帧略小，跟原版一样随动画变化。
          const frameScale = Math.max(0.70, Math.min(1.30,
            widthRatio * 0.58 + heightRatio * 0.42));
          shadowBodySize *= frameScale;
        }
        if (['moving', 'underMoving', 'jump', 'toGround'].includes(String(metrics?.state || ''))) {
          shadowBodySize *= 1 + 0.035 * Math.sin((Number(engine?.time) || 0) * 8.2 + (Number(unit?.uid) || 0));
        }
      } catch { /* 动画帧信息异常时使用基础尺寸 */ }
      drawUnitGroundShadow(ctx, shadowX, shadowY, shadowBodySize, false, shadowImage);
    } catch { /* 阴影失败不影响战斗 */ }
    return result;
  };
}
