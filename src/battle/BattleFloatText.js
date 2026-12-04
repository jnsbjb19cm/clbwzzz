import { formatBattleDelta } from './BattleConfig.js';

const viewportRects = new WeakMap();

// Layout owners update this after applying battlefield zoom or resize. Tooling
// and small standalone canvases can still draw without mounting a battle view.
export function measureBattleFloatViewport(canvas) {
  const rect = canvas?.getBoundingClientRect?.();
  if (rect?.width && rect?.height) viewportRects.set(canvas, rect);
}

// Render real native Song type once per distinct signed value and backing
// scale. Reusing a stamp avoids resolving a DOM canvas font on every hit/frame.
const battleNumbers = new WeakMap();
const MAX_NUMBER_STAMPS = 96;

function styleNumber(ctx, size) {
  ctx.font = `bold ${size}px SimSun, "宋体", serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#000000';
}

function numberStamp(cache, text, color, size, scaleX, scaleY) {
  const key = size + ':' + color + ':' + text;
  let stamp = cache.get(key);
  if (stamp) return stamp;
  // The label contains only signed decimal digits. Leave room for the outline.
  const width = Math.ceil((size * text.length + 10) / scaleX);
  const height = Math.ceil((size * 2 + 10) / scaleY);
  if (width < 1 || height < 1 || width * height > 32768) return null;
  stamp = new OffscreenCanvas(width, height);
  const brush = stamp.getContext('2d');
  if (!brush) return null;
  brush.setTransform(1 / scaleX, 0, 0, 1 / scaleY, width / 2, height / 2);
  styleNumber(brush, size);
  brush.fillStyle = color;
  brush.strokeText(text, 0, 0);
  brush.fillText(text, 0, 0);
  if (cache.size >= MAX_NUMBER_STAMPS) cache.delete(cache.keys().next().value);
  cache.set(key, stamp);
  return stamp;
}

export function withBattleFloatText(ctx, paint, size = 20) {
  const measured = viewportRects.get(ctx.canvas);
  const rect = measured ?? ctx.canvas?.getBoundingClientRect?.();
  const matrix = rect?.width && rect?.height ? ctx.getTransform?.() : null;
  const scaleX = matrix ? rect.width / ctx.canvas.width : 1;
  const scaleY = matrix ? rect.height / ctx.canvas.height : 1;
  let cache;
  if (measured && matrix && typeof OffscreenCanvas === 'function') {
    cache = battleNumbers.get(ctx.canvas);
    if (!cache || cache.scaleX !== scaleX || cache.scaleY !== scaleY) {
      cache = { scaleX, scaleY, stamps: new Map() };
      battleNumbers.set(ctx.canvas, cache);
    }
  }
  ctx.save();
  let styled = false;
  const baseAlpha = ctx.globalAlpha;
  try {
    paint((amount, x, y, alpha = 1) => {
      const text = formatBattleDelta(amount);
      const color = amount > 0 ? '#32e63b' : '#ef2929';
      ctx.globalAlpha = baseAlpha * Math.max(0, Math.min(1, alpha));
      if (matrix) {
        const anchorX = matrix.a * x + matrix.c * y + matrix.e;
        const anchorY = matrix.b * x + matrix.d * y + matrix.f;
        const stamp = cache && numberStamp(cache.stamps, text, color, size, scaleX, scaleY);
        if (stamp) {
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.drawImage(stamp, Math.round(anchorX - stamp.width / 2), Math.round(anchorY - stamp.height / 2));
          return;
        }
        ctx.setTransform(1 / scaleX, 0, 0, 1 / scaleY, anchorX, anchorY);
        x = y = 0;
      }
      if (!styled) { styleNumber(ctx, size); styled = true; }
      ctx.fillStyle = color;
      ctx.strokeText(text, x, y);
      ctx.fillText(text, x, y);
    });
  } finally {
    ctx.restore();
  }
}

export function drawBattleFloatText(ctx, amount, x, y, { alpha = 1, size = 20 } = {}) {
  withBattleFloatText(ctx, draw => draw(amount, x, y, alpha), size);
}
