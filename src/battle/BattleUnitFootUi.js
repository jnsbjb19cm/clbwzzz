import { qualityPedestalGeometry } from './unitDisplayTuning.js';
import { SpriteAtlas } from '../core/SpriteAtlas.js';

// Experimental: pull the complete star + HP group down toward the pedestal lip.
const FOOT_UI_DROP_Y = 0;

// The staff and spell ring extend beyond the seated body. Keep the label above the cap.
export function unitNameY(unit, layout) {
  return Number(unit.res) === 58
    ? Math.min(layout.cellTop + 2, layout.footY - layout.portraitH * 2.1 - 12)
    : layout.cellTop + 2;
}

// All modes share the visible oval, so stars and HP cannot drift independently.
export function unitFootUiGeometry(unit, cx, footY, circleSize) {
  const disc = qualityPedestalGeometry(cx, footY, circleSize, unit.craftQuality);
  const count = Math.min(99, Math.max(0, Math.floor(Number(unit.strengthLv ?? unit.star) || 0)));
  const rows = Math.ceil(count / 7);
  const gap = rows > 2 ? .5 : 1;
  const size = Math.min(Math.max(7, Math.min(9, circleSize * .095)),
    disc.rx * 1.4 / 7, (disc.ry * 1.35 - Math.max(0, rows - 1) * gap) / Math.max(1, rows));
  const barX = disc.cx - disc.rx * .54;
  const barY = disc.tangentY + FOOT_UI_DROP_Y;
  const firstY = barY - 1 - rows * size - Math.max(0, rows - 1) * gap;
  const stars = Array.from({length:rows}, (_, row) => {
    const amount = Math.min(7, count - row * 7);
    // Start every star row at the HP bar's top-left corner, extending right.
    return {count:amount, x:barX, y:firstY + row * (size + gap), size};
  });
  return {disc, stars, bar:{x:barX, y:barY, width:disc.rx * 1.08, height:7}};
}

// 同一局中同星数、同尺寸的单位共用整组星标。坐标随单位移动，不参与缓存。
const starSheets = new WeakMap();
function starGroup(image, stars) {
  const first = stars[0], last = stars[stars.length - 1];
  if (!first || first.size <= 0 || !image.width || !image.height || typeof document === 'undefined') return null;
  let sheets = starSheets.get(image);
  if (!sheets) starSheets.set(image, sheets = new Map());
  const count = (stars.length - 1) * 7 + last.count;
  const key = count + '/' + first.size;
  if (sheets.has(key)) return sheets.get(key);
  const h = first.size * image.height / image.width * 1.28;
  const width = first.count * first.size;
  const height = last.y - first.y + h;
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(width * 3);
  canvas.height = Math.ceil(height * 3);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.scale(canvas.width / width, canvas.height / height);
  for (const row of stars) {
    for (let i = 0; i < row.count; i++) {
      ctx.drawImage(image, i * row.size, row.y - first.y, row.size, h);
    }
  }
  const group = {canvas, width, height, offsetY:(first.size - h) * .5};
  if (sheets.size >= 64) sheets.delete(sheets.keys().next().value);
  sheets.set(key, group);
  return group;
}

export function drawUnitFootStars(renderer, ctx, unit, cx, footY, circleSize) {
  if (!(Number(unit.strengthLv ?? unit.star) >= 1)) return;
  const {stars} = unitFootUiGeometry(unit, cx, footY, circleSize);
  const cardStar = renderer.cardStarImage;
  if (cardStar && stars[0]?.count > 1) {
    const group = starGroup(cardStar, stars);
    if (group) {
      ctx.drawImage(group.canvas, stars[0].x, stars[0].y + group.offsetY, group.width, group.height);
      return;
    }
  }
  for (const row of stars) {
    if (cardStar) {
      const starH = row.size * (cardStar.height / Math.max(1, cardStar.width)) * 1.28;
      const starY = row.y - (starH - row.size) * .5;
      for (let i = 0; i < row.count; i += 1) {
        ctx.drawImage(cardStar, row.x + i * row.size, starY, row.size, starH);
      }
      continue;
    }
    // Fallback only while /ui/card-star.png is loading.
    let remaining = row.count, x = row.x;
    while (remaining > 0) {
      const chunk = Math.min(6, remaining), image = renderer.partsCache.get(`single_star_${chunk}`);
      if (image) SpriteAtlas.drawContained(ctx, image, x, row.y, chunk * row.size, row.size);
      x += chunk * row.size; remaining -= chunk;
    }
  }
}

export function drawUnitFootHp(ctx, unit, layout) {
  // BOSS 本体的血条由顶部 HUD 承载，任何渲染分支都不再画脚下血条。
  if (unit.isBoss === true || unit.pvpBoss === true || unit.bossCommanderOnly === true) return;
  const disc = qualityPedestalGeometry(layout.cx, layout.footY, layout.circleSize, unit.craftQuality);
  const x = disc.cx - disc.rx * .54;
  const y = disc.tangentY + FOOT_UI_DROP_Y;
  const width = disc.rx * 1.08;
  const ratio = Math.max(0, Math.min(1, (Number(unit.hp) || 0) / Math.max(1, Number(unit.maxHp) || 1)));
  ctx.save();
  ctx.fillStyle = 'rgba(8,18,10,.8)';ctx.fillRect(x - 1, y, width + 2, 8);
  ctx.fillStyle = '#ffffff';ctx.fillRect(x, y, width, 7);
  ctx.fillStyle = unit.team === 'player' ? '#73ff39' : unit.team === 'enemy' ? '#ff3838' : '#ffe04f';
  ctx.fillRect(x + 1, y + 1, (width - 2) * ratio, 5);
  ctx.restore();
}
