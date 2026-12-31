import { getSkillEffect } from '../core/SkillRegistry.js';
import { skillAnimPlayer } from './SkillAnimPlayer.js';

const COLS = 12;
const LANES = 5;
const ELEMENT_ARROW_IDS = new Set([526, 527, 528]);
const ARROW_COLORS = Object.freeze({
  526: ['#e64b20', '#ffb847', '#fff4bb'],
  527: ['#6b46c9', '#b59aff', '#f6f2ff'],
  528: ['#257eaa', '#80e3ff', '#f4ffff'],
});
const KIND_COLORS = Object.freeze({
  fire_wall: '#ff9a43',
  poison_aoe: '#9fe35f',
  row_damage: '#8bdcff',
  aoe_damage: '#ffd76a',
  aoe_rect: '#ffd76a',
  cell_damage: '#ffd76a',
});
const SKILL_COLORS = Object.freeze({
  506: '#79e8ff',
  530: '#20deff',
  561: '#80edff',
});

function drawFallbackRune(ctx, x, y, cellW, cellH, color, pulse, nowSec) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(nowSec * 0.8);
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1, cellW * 0.025);
  ctx.globalAlpha *= 0.62 + 0.22 * pulse;
  const r = cellW * 0.26;
  ctx.beginPath();
  for (let i = 0; i < 4; i += 1) {
    const a = i * Math.PI / 2;
    const px = Math.cos(a) * r;
    const py = Math.sin(a) * r * (cellH / Math.max(1, cellW));
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.stroke();
  ctx.restore();
}

function drawIdleAt(ctx, skillId, cx, cy, { minMax = 92, alpha = 1, pulse = 0, scale = 1 } = {}) {
  const metrics = skillAnimPlayer.idleMetrics(skillId);
  if (!metrics) return null;
  const maxDim = Math.max(metrics.width, metrics.height);
  const factor = Math.max(0.62, minMax / Math.max(1, maxDim)) * scale;
  const breathing = 0.95 + 0.05 * pulse;
  const width = metrics.width * factor * breathing;
  const height = metrics.height * factor * breathing;
  const drawn = skillAnimPlayer.drawIdle(
    ctx,
    skillId,
    cx,
    cy,
    width,
    height,
    alpha * (0.84 + 0.16 * pulse),
  );
  return drawn ? { width, height, sourceWidth: metrics.width, sourceHeight: metrics.height } : null;
}
function drawElementArrowStandby(ctx, skillId, x, y, cellH, pulse, nowSec, alpha) {
  const [edge, light, core] = ARROW_COLORS[skillId] ?? ['#e6b44a', '#ffe7a0', '#fffbe8'];
  const s = cellH * 0.9;
  const bob = Math.sin(nowSec * 3.2) * cellH * 0.06;
  ctx.save();
  ctx.translate(x, y - cellH * 0.95 + bob);
  ctx.scale(s, s);
  ctx.globalAlpha *= alpha * (0.86 + 0.14 * pulse);
  ctx.fillStyle = edge;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(-0.12, -0.2);
  ctx.lineTo(-0.035, -0.16);
  ctx.lineTo(-0.03, -0.7);
  ctx.lineTo(-0.13, -0.86);
  ctx.lineTo(0, -0.8);
  ctx.lineTo(0.13, -0.86);
  ctx.lineTo(0.03, -0.7);
  ctx.lineTo(0.035, -0.16);
  ctx.lineTo(0.12, -0.2);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = light;
  ctx.lineWidth = 0.035;
  ctx.beginPath();
  ctx.moveTo(0, -0.78);
  ctx.lineTo(0, -0.05);
  ctx.stroke();
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(0, -0.22);
  ctx.lineTo(0.08, -0.2);
  ctx.fill();
  ctx.restore();
}

// 以目标格为基准，预览和施法共用同一块区域。偶数边的中心可能在两格之间。
export function skillGridRect(grid, lane, col, effect) {
  const row = effect.kind === 'row_damage' || effect.kind === 'row_damage_stun';
  const column = effect.kind === 'fire_wall';
  const rows = column ? LANES : row ? 1 : effect.lanes ?? 2 * (effect.radiusLane ?? effect.radius ?? 1) + 1;
  const cols = row ? COLS : column ? 1 : effect.cols ?? 2 * (effect.radiusCol ?? effect.radius ?? 1) + 1;
  const firstLane = column ? 0 : lane - Math.floor(effect.laneOffset ?? (rows - 1) / 2);
  const firstCol = row ? 0 : col - Math.floor(effect.colOffset ?? (cols - 1) / 2);
  return {
    left: grid.x0 + firstCol * grid.stepX - grid.cellW / 2,
    top: grid.y0 + firstLane * grid.stepY - grid.cellH / 2,
    width: grid.stepX * (cols - 1) + grid.cellW,
    height: grid.stepY * (rows - 1) + grid.cellH,
  };
}

function drawRowStandby(ctx, skillId, lane, grid, color, pulse, alpha) {
  const { left, width, top, height: rowHeight } = skillGridRect(grid, lane, 0, {kind:'row_damage'});
  const cy = top + rowHeight / 2;
  ctx.save();
  ctx.globalAlpha *= alpha * (0.11 + 0.05 * pulse);
  ctx.fillStyle = color;
  ctx.fillRect(left, cy - grid.cellH / 2, width, grid.cellH);
  ctx.restore();
  const metrics = skillAnimPlayer.idleMetrics(skillId);
  if (!metrics) return { drawn: false, count: 0, width: 0, height: 0 };
  const height = Math.max(grid.cellH * 1.15, 100);
  const nativeWidth = Math.max(1, height * metrics.width / Math.max(1, metrics.height));
  const count = Math.max(1, Math.min(6, Math.round(width / Math.max(1, nativeWidth * 1.15))));
  const breathing = 0.95 + 0.05 * pulse;
  let drawn = false;
  for (let i = 0; i < count; i += 1) {
    const cx = left + ((i + 0.5) / count) * width;
    drawn = skillAnimPlayer.drawIdle(
      ctx,
      skillId,
      cx,
      cy,
      nativeWidth * breathing,
      height * breathing,
      alpha * (0.78 + 0.18 * pulse),
    ) || drawn;
  }
  return { drawn, count, width: nativeWidth, height };
}

function drawColumnStandby(ctx, skillId, col, grid, color, pulse, alpha) {
  const cx = grid.x0 + grid.stepX * col;
  const { top, height } = skillGridRect(grid, 0, col, {kind:'fire_wall'});
  ctx.save();
  ctx.globalAlpha *= alpha * (0.11 + 0.05 * pulse);
  ctx.fillStyle = color;
  ctx.fillRect(cx - grid.cellW / 2, top, grid.cellW, height);
  ctx.restore();
  let first = null;
  for (let lane = 0; lane < LANES; lane += 1) {
    const cy = grid.y0 + grid.stepY * lane;
    const drawn = drawIdleAt(ctx, skillId, cx, cy, { minMax: 100, alpha: alpha * 0.96, pulse });
    if (drawn && !first) first = drawn;
  }
  return first
    ? { drawn: true, count: LANES, width: first.width, height: first.height }
    : { drawn: false, count: 0, width: 0, height: 0 };
}
// Standby/idle preview shown while a non-fullscreen skill is armed and waiting for its target.
export function drawSkillStandby(ctx, {
  skillId,
  effect = null,
  lane = 2,
  col = 6,
  grid = null,
  hovered = false,
  now = null,
} = {}) {
  if (!ctx || !grid || !Number.isFinite(grid.x0) || !Number.isFinite(grid.y0)) return null;
  const id = Number(skillId);
  const kind = effect?.kind ?? getSkillEffect(id)?.kind ?? '';
  const nowMs = now != null && Number.isFinite(Number(now))
    ? Number(now)
    : (typeof performance !== 'undefined' ? performance.now() : Date.now());
  const nowSec = nowMs / 1000;
  const pulse = 0.5 + 0.5 * Math.sin(nowSec * Math.PI * 2 / 1.15);
  const alpha = hovered ? 0.94 : 0.74;
  const color = SKILL_COLORS[id] ?? ARROW_COLORS[id]?.[1] ?? KIND_COLORS[kind] ?? '#f6d66e';
  const x = grid.x0 + grid.stepX * col;
  const y = grid.y0 + grid.stepY * lane;
  const audit = {
    skillId: id,
    kind,
    lane,
    col,
    hovered,
    x,
    y,
    mode: 'single',
    drawn: false,
    width: 0,
    height: 0,
    count: 1,
  };

  if (ELEMENT_ARROW_IDS.has(id)) {
    drawElementArrowStandby(ctx, id, x, y, grid.cellH, pulse, nowSec, alpha);
    return { ...audit, mode: 'arrow', drawn: true };
  }

  if (kind === 'aoe_rect' || id === 561) {
    const shape = getSkillEffect(id) ?? effect;
    const rect = skillGridRect(grid, lane, col, shape);
    const field = skillGridRect(grid, 0, 0, {kind:'aoe_rect', lanes:LANES, cols:COLS, laneOffset:0, colOffset:0});
    ctx.save();
    ctx.beginPath();
    ctx.rect(field.left, field.top, field.width, field.height);
    ctx.clip();
    ctx.fillStyle = color;
    ctx.globalAlpha *= alpha * (.18 + pulse * .08);
    ctx.fillRect(rect.left, rect.top, rect.width, rect.height);
    ctx.restore();
    if (id === 561) drawIdleAt(ctx, id, x, y, { minMax: 92, alpha, pulse });
    return { ...audit, ...rect, mode: 'rect', drawn: true };
  }

  if (kind === 'row_damage' || kind === 'row_damage_stun') {
    const row = drawRowStandby(ctx, id, lane, grid, color, pulse, alpha);
    return { ...audit, mode: 'row', ...row };
  }

  if (kind === 'fire_wall') {
    const column = drawColumnStandby(ctx, id, col, grid, color, pulse, alpha);
    return { ...audit, mode: 'column', ...column };
  }

  const idle = drawIdleAt(ctx, id, x, y, { minMax: 92, alpha, pulse });
  if (idle) {
    return { ...audit, drawn: true, width: idle.width, height: idle.height };
  }
  drawFallbackRune(ctx, x, y, grid.cellW, grid.cellH, color, pulse, nowSec);
  return { ...audit, drawn: true, mode: 'rune' };
}
