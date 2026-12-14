import { CELL_W } from '../battle/BattleConfig.js';
import { drawUnitGroundShadow } from '../battle/BattleRenderer.js';
import { unitAnimPlayer } from '../battle/UnitAnimPlayer.js';
import { flyingAltitudeForRes, qualityPedestalGeometry } from '../battle/unitDisplayTuning.js';

const FLAG = Symbol.for('clbwzzz.battleUnitShadowSystem20261213');
const PACK_CACHE = new WeakMap();
const ROLLING_RES = new Set([3, 23]);
const SHADOW_BODY_SCALE_BY_RES = Object.freeze({35: 0.87});
const STATE_KEYS = ['default', 'moving', 'attacking', 'flying', 'death', 'underMoving'];
const FALLBACK_FRAME_W = 220;

let contactShadowTexture = null;

const silhouetteShadowCache = new WeakMap();
function getSilhouetteShadow(pack) {
  if (!pack || typeof pack !== 'object') return null;
  if (silhouetteShadowCache.has(pack)) return silhouetteShadowCache.get(pack);
  let result = null;
  try {
    const meta = pack.meta ?? {};
    const stateSheet = pack.stateSheets?.default;
    const anim = meta.animations?.default;
    const frame = stateSheet?.frames?.[0] ?? anim?.frames?.[0];
    const sheet = stateSheet?.pages?.[0] ?? stateSheet?.sheet ?? pack.sheet ?? pack.mainSheet;
    const b = frame?.bounds ?? meta.uniformBounds;
    if (sheet && frame && b) {
      const bw = Math.max(2, Number(b.right) - Number(b.left));
      const bh = Math.max(2, Number(b.bottom) - Number(b.top));
      const lowerH = Math.max(2, bh * 0.3);
      const centerX = (Number(b.left) + Number(b.right)) * 0.5;
      const bodyW = bw * 0.72;
      const sx = Math.max(0, centerX - bodyW * 0.5);
      const sy = Math.max(0, Number(b.bottom) - lowerH);
      const canvas = document.createElement('canvas');
      canvas.width = 128;
      canvas.height = 48;
      const c = canvas.getContext('2d');
      if (c) {
        c.imageSmoothingEnabled = true;
        // Pre-bake once: lower-body silhouette, softened at bake time.
        if ('filter' in c) c.filter = 'blur(1.4px)';
        c.drawImage(sheet, sx, sy, Math.min(bodyW, bw), lowerH, 0, 0, canvas.width, canvas.height);
        c.globalCompositeOperation = 'source-in';
        c.fillStyle = '#030502';
        c.fillRect(0, 0, canvas.width, canvas.height);
        result = canvas;
      }
    }
  } catch { result = null; }
  silhouetteShadowCache.set(pack, result);
  return result;
}
function getContactShadowTexture() {
  if (contactShadowTexture) return contactShadowTexture;
  try {
    if (typeof document !== 'undefined' && document.createElement) {
      const canvas = document.createElement('canvas');
      canvas.width = 128;
      canvas.height = 48;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.translate(64, 24);
        ctx.scale(1, 0.3);
        const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, 60);
        grad.addColorStop(0, 'rgba(0,0,0,0.92)');
        grad.addColorStop(0.52, 'rgba(0,0,0,0.74)');
        grad.addColorStop(0.78, 'rgba(0,0,0,0.22)');
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(0, 0, 60, 0, Math.PI * 2);
        ctx.fill();
      }
      contactShadowTexture = canvas;
    }
  } catch { contactShadowTexture = null; }
  return contactShadowTexture;
}

function drawContactShadow(ctx, x, y, width, opacity, stretchX = 1) {
  const texture = getContactShadowTexture();
  if (!texture || opacity <= 0) return;
  const w = Math.max(8, width) * stretchX;
  const h = Math.max(3, width * 0.2);
  ctx.save();
  ctx.globalAlpha *= Math.min(1, opacity);
  ctx.globalCompositeOperation = 'source-over';
  ctx.filter = 'none';
  ctx.drawImage(texture, x - w / 2, y - h / 2, w, h);
  ctx.restore();
}

function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }

function percentile(values, ratio) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) * ratio)];
}

function packMetrics(pack) {
  if (!pack || typeof pack !== 'object') return null;
  if (PACK_CACHE.has(pack)) return PACK_CACHE.get(pack);
  const widths = [];
  const heights = [];
  const anims = pack.meta?.animations ?? {};
  for (const state of STATE_KEYS) {
    const frames = anims[state]?.frames ?? [];
    const step = Math.max(1, Math.floor(frames.length / 8));
    for (let i = 0; i < frames.length; i += step) {
      const b = frames[i]?.bounds;
      if (!b) continue;
      const w = Number(b.right) - Number(b.left);
      const h = Number(b.bottom) - Number(b.top);
      if (w > 1) widths.push(w);
      if (h > 1) heights.push(h);
    }
  }
  const uniform = pack.meta?.uniformBounds;
  if (uniform) {
    const w = Number(uniform.right) - Number(uniform.left);
    const h = Number(uniform.bottom) - Number(uniform.top);
    if (w > 1) widths.push(w);
    if (h > 1) heights.push(h);
  }
  const result = {
    sourceBodyWidth: percentile(widths, 0.35) || FALLBACK_FRAME_W * 0.42,
    sourceBodyHeight: percentile(heights, 0.5) || FALLBACK_FRAME_W * 0.42,
    frameW: Number(pack.meta?.frameW) || FALLBACK_FRAME_W,
  };
  PACK_CACHE.set(pack, result);
  return result;
}

function readDrawState(unit) {
  const raw = unit?._lastDrawState20260911;
  if (typeof raw === 'string') return raw;
  return String(raw?.state ?? raw?.requested ?? 'default');
}

function resolveState(unit, layout) {
  if (!unit?.alive) return 'death';
  if (unit.viewType === 7 && unit._burrowTargetCol != null && !unit._burrowEmerged) return 'burrow';
  const drawState = readDrawState(unit);
  if (drawState === 'underMoving' || drawState === 'toGround' || drawState === 'jump') return 'burrow';
  if (layout?.flying || Number(unit.viewType) === 6) return 'flying';
  if (unit.isRolling?.() || ROLLING_RES.has(Number(unit.res))) return 'rolling';
  if (/attack/i.test(drawState)) return 'attacking';
  if (/moving|run/i.test(drawState)) return 'moving';
  if (unit.isDefensive?.() || (Number(unit.atk) <= 0 && Number(unit.moveSpeed) === 0)) return 'rooted';
  return 'idle';
}

function getOverride(unit) {
  const table = globalThis.__battleShadowOverrides;
  if (!table) return null;
  return table[unit?.res] ?? table[String(unit?.cardId)] ?? null;
}

function resolveMetrics(unit, layout, engine) {
  const state = resolveState(unit, layout);
  const pack = unitAnimPlayer.ready.get(String(unit.res));
  const pm = packMetrics(pack);
  const scale = pm ? (Number(layout.portraitW) || 1) / pm.frameW : 1;
  const sourceWidth = pm?.sourceBodyWidth || (Number(layout.portraitW) || CELL_W) * 0.42;
  const override = getOverride(unit);
  const flying = state === 'flying';

  let bodyWidth = sourceWidth * scale;
  if (flying) bodyWidth *= 0.68;
  if (state === 'rooted') bodyWidth *= 1.04;
  bodyWidth *= Number(override?.bodyWidthScale ?? 1);
  bodyWidth *= SHADOW_BODY_SCALE_BY_RES[Number(unit.res)] ?? 1;
  bodyWidth = clamp(bodyWidth, CELL_W * 0.3, CELL_W * 1.25);

  let shadowWidth = bodyWidth * (flying ? 0.82 : 1.25);
  if (state === 'moving') shadowWidth *= 1.08;
  if (state === 'rolling') shadowWidth *= 1.35;
  if (state === 'rooted') shadowWidth *= 1.04;
  shadowWidth *= Number(override?.widthScale ?? 1);
  shadowWidth = clamp(shadowWidth, CELL_W * 0.42, CELL_W * 1.55);

  let opacity = flying
    ? clamp(0.24 - flyingAltitudeForRes(Number(unit.res)) * 0.16, 0.1, 0.24)
    : state === 'attacking' ? 0.36
      : state === 'moving' ? 0.4
        : state === 'rooted' ? 0.44
          : 0.38;
  opacity *= Number(override?.opacityScale ?? 1);

  const disc = qualityPedestalGeometry(layout.cx, layout.footY, layout.circleSize, unit.craftQuality);
  // The pedestal is opaque, so the shadow must extend beyond the body/base
  // footprint to remain visible. The contact pass is intentionally wider than
  // the body but still narrower than the ambient pass.
  let ambientWidth = flying
    ? shadowWidth * 1.1
    : Math.max(shadowWidth * 1.35, (disc?.rx || CELL_W * 0.5) * 2.1);
  let ambientOpacity = opacity * (flying ? 0.62 : 0.42);
  let contactWidth = flying ? 0 : Math.max(bodyWidth * 1.1, (disc?.rx || CELL_W * 0.5) * 1.25);
  let contactOpacity = flying ? 0 : Math.min(0.72, opacity * 1.55);
  let contactStretch = state === 'rolling' ? 1.3 : state === 'moving' ? 1.08 : 1;

  let deathFade = 1;
  if (state === 'death') {
    const startedAt = Number(unit._deathAnimStartedAt) || Number(engine?.time) || 0;
    const until = Number(unit._deathUntil) || (startedAt + 0.8);
    const total = Math.max(0.001, until - startedAt);
    deathFade = clamp((until - (Number(engine?.time) || 0)) / total, 0, 1);
    const fade = 0.25 + deathFade * 0.45;
    ambientWidth *= 0.75 + deathFade * 0.15;
    ambientOpacity *= fade;
    contactWidth *= 0.78 + deathFade * 0.12;
    contactOpacity *= fade;
  }

  const bodyCenterX = Number(layout.portraitX) + Number(layout.portraitW)
    * (0.5 + (Number(layout.shadowOffsetRatio) || 0));
  const groundY = Number(layout.laneFootY ?? layout.footY);
  const shadowX = clamp(bodyCenterX, disc.cx - disc.rx * 0.24, disc.cx + disc.rx * 0.24)
    + Number(override?.anchorDx ?? 0);
  // Keep the shadow on the pedestal surface; never down on the stars/HP UI.
  const shadowMaxHeight = Math.min(disc.ry * 1.15, disc.rx * 0.62);
  const shadowY = disc.centerY + Number(override?.anchorDy ?? 0);
  const visible = state !== 'burrow';

  return {
    state, flying, bodyWidth, shadowWidth, shadowX, shadowY, groundY, disc, shadowMaxHeight,
    ambientWidth, ambientOpacity: clamp(ambientOpacity, 0, 0.7),
    contactWidth, contactOpacity: clamp(contactOpacity, 0, 0.7), contactStretch,
    opacity: clamp(opacity, 0, 0.7), deathFade, visible,
    altitude: flying ? flyingAltitudeForRes(Number(unit.res)) : 0,
    override,
  };
}

export function getUnitShadowMetrics(unit, layout, engine) {
  const state = resolveState(unit, layout);
  const deathTick = state === 'death' ? Math.floor((Number(engine?.time) || 0) * 12) : 0;
  const key = [
    state, Math.round(Number(layout.portraitW) || 0), Math.round(Number(layout.portraitX) || 0),
    Math.round(Number(layout.footY) || 0), Math.round(Number(unit.hp) || 0),
    unit.alive ? 1 : 0, deathTick,
  ].join('|');
  if (unit._shadowCacheKey === key && unit._shadowMetrics) return unit._shadowMetrics;
  const metrics = resolveMetrics(unit, layout, engine);
  unit._shadowCacheKey = key;
  unit._shadowMetrics = metrics;
  if (globalThis.__battleShadowAudit) {
    globalThis.__battleShadowAudit.push({ uid: unit.uid, res: unit.res, ...metrics });
    if (globalThis.__battleShadowAudit.length > 240) globalThis.__battleShadowAudit.shift();
  }
  return metrics;
}

function paintLayeredShadow(ctx, x, y, width, opacity, stretchX = 1, dense = false, maxHeight = Infinity) {
  if (!(width > 0) || !(opacity > 0)) return;
  const bands = 24;
  const totalHeight = Math.min(width * (dense ? 0.30 : 0.46), maxHeight);
  const bandHeight = Math.max(0.5, totalHeight / bands);
  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  ctx.filter = 'none';
  for (let i = 0; i < bands; i += 1) {
    const t = (i + 0.5) / bands;
    const q = Math.abs(t * 2 - 1);
    const rowWidth = width * Math.sqrt(Math.max(0, 1 - q * q)) * stretchX;
    if (rowWidth < 1) continue;
    const a = Math.min(0.72, opacity * (dense ? 0.95 : 0.42) * (1 - q * 0.28));
    ctx.fillStyle = `rgba(4,6,3,${a})`;
    ctx.fillRect(x - rowWidth * 0.5, y - totalHeight * 0.5 + i * bandHeight,
      rowWidth, bandHeight + 0.55);
  }
  ctx.restore();
}

export function drawUnitShadowPass(ctx, engine, unit, layout) {
  if (!ctx || !layout) return;
  const m = getUnitShadowMetrics(unit, layout, engine);
  if (!m.visible) return;
  globalThis.__battleShadowDrawCount = (globalThis.__battleShadowDrawCount || 0) + 1;
  unit._shadowPassDrawn = true;
  // Layered ellipse falloff: visibly dark, soft-edged, no drop-shadow filter,
  // no realtime blur and no transparent-canvas texture dependency.
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.filter = 'none';
  const disc = m.disc;
  // Draw a finite band above the star row. No clip: clip paths were hiding
  // shadows under the opaque PNG pedestal in some animation states.
  paintLayeredShadow(ctx, m.shadowX, m.shadowY,
    Math.min(m.ambientWidth, (disc?.rx || m.ambientWidth) * 1.9),
    m.ambientOpacity, 1, false, m.shadowMaxHeight);
  if (m.contactOpacity > 0) {
    paintLayeredShadow(ctx, m.shadowX, m.shadowY,
      Math.min(m.contactWidth, (disc?.rx || m.contactWidth) * 1.5),
      m.contactOpacity, m.contactStretch, true, m.shadowMaxHeight);
  }
  ctx.restore();
}

export function drawShadowDebugOverlay(ctx, renderer, alive, layouts, engine) {
  if (!globalThis.__battleShadowDebug) return;
  ctx.save();
  ctx.lineWidth = 1;
  ctx.font = '10px monospace';
  for (const unit of alive) {
    const layout = layouts.get(unit);
    if (!layout) continue;
    const m = getUnitShadowMetrics(unit, layout, engine);
    if (!m.visible) continue;
    ctx.strokeStyle = 'rgba(0,230,255,.8)';
    ctx.strokeRect(layout.portraitX, layout.portraitY, layout.portraitW, layout.portraitH);
    ctx.strokeStyle = 'rgba(65,255,90,.95)';
    ctx.beginPath(); ctx.moveTo(m.shadowX - 7, m.groundY); ctx.lineTo(m.shadowX + 7, m.groundY);
    ctx.moveTo(m.shadowX, m.groundY - 7); ctx.lineTo(m.shadowX, m.groundY + 7); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,70,230,.95)';
    ctx.beginPath(); ctx.arc(m.shadowX, m.shadowY, 3, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,150,40,.9)';
    ctx.beginPath();
    ctx.ellipse(m.shadowX, m.shadowY, m.ambientWidth * 0.5, m.ambientWidth * 0.16, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.fillText(`${unit.res} ${m.state} amb:${Math.round(m.ambientWidth)}@${m.ambientOpacity.toFixed(2)} contact:${Math.round(m.contactWidth)}@${m.contactOpacity.toFixed(2)}`,
      m.shadowX + 8, m.shadowY - 8);
  }
  ctx.restore();
}

export function installBattleUnitShadowSystem20261213() {
  if (globalThis[FLAG]) return;
  globalThis[FLAG] = true;
  globalThis.__battleShadowOverrides ??= {};
  globalThis.__battleShadowDebug ??= false;
  globalThis.__battleShadowDump = () => ({
    enabled: true,
    debug: Boolean(globalThis.__battleShadowDebug),
    overrides: globalThis.__battleShadowOverrides,
    audit: globalThis.__battleShadowAudit?.slice(-20) ?? [],
  });
}

installBattleUnitShadowSystem20261213();
