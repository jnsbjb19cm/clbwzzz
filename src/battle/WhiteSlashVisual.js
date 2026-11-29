/** Original lieutenant blade sheet; cosmetic only, never applies damage. */
export function drawWhiteSlash(renderer, ctx, fx, x, y, cellWidth) {
  const pack = renderer.bulletAnims.get('76');
  const anim = pack?.meta?.animations?.yidong;
  if (!anim?.frames?.length) { void renderer.requestBulletAnim(76); return false; }
  const progress = Math.max(0, Number(fx.t) || 0) / Math.max(.001, Number(fx.life) || .65);
  if (progress >= 1) return false;
  const frame = anim.frames[Math.min(anim.frames.length - 1, Math.floor(progress * anim.frames.length))];
  const b = frame.bounds, w = b.right - b.left + 1, h = b.bottom - b.top + 1;
  const dir = fx.team === 'enemy' ? -1 : 1;
  const distance = dir > 0 ? 11 - fx.col : fx.col;
  const step = Number(renderer.battleVisualGrid?.stepX) || cellWidth;
  const scale = cellWidth * .95 / Math.max(w, h, 1);
  ctx.save();
  ctx.translate(x + dir * step * Math.max(0, distance) * progress, y - cellWidth * .25);
  ctx.scale(dir, 1);
  ctx.globalAlpha *= Math.min(1, (1 - progress) * 6);
  ctx.drawImage(pack.sheet, frame.x + b.left, frame.y + b.top, w, h,
    -w * scale / 2, -h * scale / 2, w * scale, h * scale);
  ctx.restore();
  return true;
}
