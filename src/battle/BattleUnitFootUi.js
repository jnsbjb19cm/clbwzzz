import { qualityPedestalGeometry } from './unitDisplayTuning.js';
import { SpriteAtlas } from '../core/SpriteAtlas.js';

// All modes share the visible oval, so stars and HP cannot drift independently.
export function unitFootUiGeometry(unit, cx, footY, circleSize) {
  const disc = qualityPedestalGeometry(cx, footY, circleSize, unit.craftQuality);
  const count = Math.min(99, Math.max(0, Math.floor(Number(unit.strengthLv ?? unit.star) || 0)));
  const rows = Math.ceil(count / 7);
  const gap = rows > 2 ? .5 : 1;
  const size = Math.min(Math.max(7, Math.min(10, circleSize * .105)),
    disc.rx * 1.4 / 7, (disc.ry * 1.35 - Math.max(0, rows - 1) * gap) / Math.max(1, rows));
  const firstY = disc.twoThirdsY - rows * size - Math.max(0, rows - 1) * gap;
  const stars = Array.from({length:rows}, (_, row) => {
    const amount = Math.min(7, count - row * 7);
    return {count:amount, x:disc.cx - amount * size / 2, y:firstY + row * (size + gap), size};
  });
  return {disc, stars, bar:{x:disc.cx - disc.rx * .54, y:disc.tangentY, width:disc.rx * 1.08, height:7}};
}

export function drawUnitFootStars(renderer, ctx, unit, cx, footY, circleSize) {
  if (!(Number(unit.strengthLv ?? unit.star) >= 1)) return;
  const {stars} = unitFootUiGeometry(unit, cx, footY, circleSize);
  const cardStar = renderer.cardStarImage;
  for (const row of stars) {
    if (cardStar) {
      const starH = row.size * (cardStar.height / Math.max(1, cardStar.width));
      for (let i = 0; i < row.count; i += 1) {
        ctx.drawImage(cardStar, row.x + i * row.size, row.y, row.size, starH);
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
  const y = disc.tangentY;
  const width = disc.rx * 1.08;
  const ratio = Math.max(0, Math.min(1, (Number(unit.hp) || 0) / Math.max(1, Number(unit.maxHp) || 1)));
  ctx.save();
  ctx.fillStyle = 'rgba(8,18,10,.8)';ctx.fillRect(x - 1, y, width + 2, 8);
  ctx.fillStyle = '#ffffff';ctx.fillRect(x, y, width, 7);
  ctx.fillStyle = unit.team === 'player' ? '#73ff39' : unit.team === 'enemy' ? '#ff3838' : '#ffe04f';
  ctx.fillRect(x + 1, y + 1, (width - 2) * ratio, 5);
  ctx.restore();
}
