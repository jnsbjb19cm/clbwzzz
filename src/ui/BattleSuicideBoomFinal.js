import { BattleRenderer } from '../battle/BattleRenderer.js';

function isBoomImpact(fx) {
  return fx?.boomRes != null || [40, 61, 65].includes(Number(fx?.res));
}

function drawSuicideBoom(renderer, ctx, engine, fx, x, y, cellW) {
  const elapsed = Math.max(0, Number(fx.t) || 0);
  const selfDestruct = [40, 61, 65].includes(Number(fx.res));
  if (selfDestruct) {
    const expand = Math.min(1, elapsed / 0.3);
    const fade = Math.max(0, 1 - elapsed / 1.0);
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.strokeStyle = '#ffb347';
    ctx.lineWidth = Math.max(3, cellW * 0.08 * (1 - expand * 0.4));
    ctx.beginPath();
    ctx.arc(x, y, cellW * (0.3 + expand * 0.95), 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = fade * 0.55;
    ctx.fillStyle = '#ff8c42';
    ctx.beginPath();
    ctx.arc(x, y, cellW * (0.22 + expand * 0.55), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  const packRes = fx.boomRes ?? (selfDestruct ? 4 : null);
  if (packRes == null) return;
  const pack = renderer.bulletAnims.get(String(packRes));
  const anim = pack?.meta?.animations?.baoza;
  if (!anim?.frames?.length) {
    if (!pack) void renderer.requestBulletAnim?.(packRes);
    return;
  }
  const rate = Math.max(1, Number(anim.frameRate) || 12);
  const duration = Math.max(0.001, Number(anim.duration) || anim.frames.length / rate);
  const alpha = elapsed <= duration
    ? 1
    : Math.max(0, 1 - (elapsed - duration) / 0.10);
  if (alpha <= 0.01) return;
  renderer.drawBulletAnimFrame(
    ctx, pack, 'baoza', x, y, cellW * 1.12,
    elapsed, false, alpha, false, 1.0,
  );
}

/**
 * 自爆/死亡爆炸最终渲染：
 * BattlefieldRuntimeStability 的 drawImpactFx 只按 fx.res 找子弹包，而 40/61/65
 * 本身没有子弹包，真正带 baoza 的是 fx.boomRes。这里在最终渲染前接管这部分事件。
 */
export function installBattleSuicideBoomFinal() {
  // RuntimeStability 会在 queueMicrotask 里重新安装 drawImpactFx，
  // 所以这里用幂等重装，确保最终包装顺序一定在最外层。
  if (BattleRenderer.prototype.drawImpactFx?.__battleSuicideBoomFinal === true) return;

  const previousDrawImpactFx = BattleRenderer.prototype.drawImpactFx;
  BattleRenderer.prototype.drawImpactFx = function drawImpactFxWithSuicideBoom(ctx, engine) {
    const list = engine?.impactFx ?? [];
    const booms = list.filter(isBoomImpact);
    if (!booms.length) return previousDrawImpactFx.call(this, ctx, engine);

    const normal = list.filter((fx) => !isBoomImpact(fx));
    const originalList = engine.impactFx;
    try {
      // 先让原有渲染器画普通命中特效，避免重复。
      engine.impactFx = normal;
      previousDrawImpactFx.call(this, ctx, engine);
    } finally {
      engine.impactFx = originalList;
    }

    const cellW = this.battleGridCellWidth?.() ?? 78;
    for (const fx of booms) {
      const x = this.battleGridX?.(fx.col);
      const y = this.battleGridY?.(Math.max(0, Math.min(4, Number(fx.lane) || 0)));
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      drawSuicideBoom(this, ctx, engine, fx, x, y, cellW);
    }
  };
  BattleRenderer.prototype.drawImpactFx.__battleSuicideBoomFinal = true;
}
