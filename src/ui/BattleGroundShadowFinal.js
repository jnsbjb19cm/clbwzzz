import { BattleRenderer, drawUnitGroundShadow } from '../battle/BattleRenderer.js';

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
      const shadowX = layout.portraitX + layout.portraitW
        * (0.5 + Number(layout.shadowOffsetRatio || 0));
      const spriteBottom = layout.portraitY + layout.portraitH
        * Number(layout.shadowYRatio ?? 1);
      const shadowY = Number.isFinite(spriteBottom)
        ? Math.min(Number(layout.footY) || spriteBottom, spriteBottom)
        : Number(layout.footY) || 0;
      const shadowImage = this.spriteCache?.get?.(String(unit.res))
        ?? this.cardCache?.get?.(String(unit.res))
        ?? null;
      drawUnitGroundShadow(ctx, shadowX, shadowY, layout.portraitW, false, shadowImage);
    } catch { /* 阴影失败不影响战斗 */ }
    return result;
  };
}
