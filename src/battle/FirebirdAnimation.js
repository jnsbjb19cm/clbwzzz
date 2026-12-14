import { loadSharedImage } from '../core/SharedImageAssets20261013.js';
import { FIREBIRD_VISUAL_SECONDS, FULLSCREEN_COVER_SCALE, getSkillAnimationDuration, getFullScreenCoverScale, shouldMirrorFullScreenFx } from './SkillAnimationConfig.js';

const birdUrl = new URL('../../resources/xinsucai/幻火鸟版本1.png', import.meta.url).href;
const boltUrl = new URL('../../resources/xinsucai/火鸟火箭.png', import.meta.url).href;
const emberUrl = new URL('../../resources/xinsucai/火鸟残留.png', import.meta.url).href;

export async function loadFirebirdSheets() {
  const [bird, bolt, ember] = await Promise.all([birdUrl, boltUrl, emberUrl].map(url => loadSharedImage(url)));
  return bird && bolt && ember ? { bird, bolt, ember } : null;
}

// Destination (fraction of the field) and impact time, measured from the foreground entrance.
const firstHit = getSkillAnimationDuration(537);
const strikes = [
  [0.60, 0.38, 1.95], [0.82, 0.31, 2.08], [0.75, 0.62, 2.22],
  [0.48, 0.65, 2.37], [0.90, 0.60, 2.56], [0.38, 0.53, 2.80],
  [0.67, 0.27, 3.02], [0.59, 0.76, 3.15], [0.86, 0.79, 3.28],
  [0.19, 0.49, 4.20], [0.33, 0.72, 4.36], [0.77, 0.45, 4.53],
].map(([x, y, time]) => [x, y, firstHit + (time - 1.95)]);

function ease(value) {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
}

function drawCell(ctx, sheet, rows, index, cx, cy, height) {
  const col = index % 4, row = Math.floor(index / 4);
  const x = Math.round(col * sheet.width / 4), y = Math.round(row * sheet.height / rows);
  const w = Math.round((col + 1) * sheet.width / 4) - x;
  const h = Math.round((row + 1) * sheet.height / rows) - y;
  const width = height * w / h;
  ctx.drawImage(sheet, x, y, w, h, cx - width / 2, cy - height / 2, width, height);
}

export function drawFirebird(ctx, sheets, effect, rect, elapsed, duration) {
  const t = elapsed * FIREBIRD_VISUAL_SECONDS / duration;
  if (t < 0 || t >= FIREBIRD_VISUAL_SECONDS) return;
  const { left, top, width, height } = rect;
  const unit = Math.min(height, width * 0.8) * getFullScreenCoverScale(537) / FULLSCREEN_COVER_SCALE;
  const mirrored = shouldMirrorFullScreenFx(effect);
  ctx.save();
  ctx.beginPath();
  ctx.rect(left, top, width, height);
  ctx.clip();
  ctx.translate(left + (mirrored ? width : 0), top);
  if (mirrored) ctx.scale(-1, 1);
  const opacity = ctx.globalAlpha;

  for (const [x, y, impact] of strikes) {
    const age = t - impact;
    if (age < 0) continue;
    const fade = ease((t - (5.58 + impact * 0.12)) / 0.70);
    const frame = age < 0.30 ? Math.floor(age * 10) : 3 + Math.floor(4.99 * fade);
    ctx.globalAlpha = opacity * (1 - fade);
    drawCell(ctx, sheets.ember, 2, frame, width * x, height * y, unit * 0.21);
  }
  ctx.globalAlpha = opacity;

  if (t < 3.95) {
    const rise = ease(t / 0.60);
    const retreat = ease((t - 1.40) / 1.0);
    const exit = ease((t - 2.90) / 1.05);
    const x = width * (0.48 - 0.24 * retreat - 0.32 * exit);
    const y = height * (1.55 - 1.04 * rise - 0.13 * retreat - 0.84 * exit);
    const size = unit * (1.18 - 0.51 * retreat);
    const frame = t < 2.9 ? Math.floor(t / 0.29) % 6 : Math.min(11, 6 + Math.floor((t - 2.9) * 7));
    ctx.save();
    ctx.translate(x, y);
    // The last row is a side-on pose looking right. Match it to the exit corner.
    if (frame >= 6) ctx.scale(-1, 1);
    drawCell(ctx, sheets.bird, 3, frame, 0, 0, size);
    ctx.restore();
  }
  for (const [x, y, impact] of strikes) {
    const remaining = impact - t;
    if (remaining <= 0 || remaining > 0.68) continue;
    const flight = remaining / 0.68;
    const distance = unit * 0.57 * flight;
    drawCell(ctx, sheets.bolt, 2, Math.min(7, Math.floor((1 - flight) * 8)),
      width * x - distance, height * y - distance, unit * 0.15);
  }
  ctx.restore();
}
