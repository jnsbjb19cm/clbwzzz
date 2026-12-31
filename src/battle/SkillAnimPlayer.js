import { loadFirebirdSheets, drawFirebird } from './FirebirdAnimation.js';
import { drawFrameRegion } from './FramePaintRegion.js';
import {
  fullScreenHardCutTail,
  getFullScreenCoverScale,
  getSkillFrameKeys,
  getSkillTailHoldFrames,
  resolveSkillResourceId,
  shouldInterpolateFrames,
  shouldMirrorFullScreenFx,
  SKILL_SOURCE_ANCHORS,
} from './SkillAnimationConfig.js';

const SKILL_ANIM_CACHE_BUST = '20260801-animation-sync';
import { loadSharedImage, loadSharedAssetJson } from '../core/SharedImageAssets20261013.js';
import { requestOriginalSongPack, drawOriginalSequenceFrame } from './OriginalSequenceAnimations.js';
// 技能骨骼需要看清完整过程；仅改变播放速度，不改变技能结算数值。
const SKILL_PLAYBACK_RATE = 0.72;
/**
 * 伪插帧：把浮点帧位置换算成「底层画面 + 上层画面 + 淡入权重」。
 *
 * 做法是交叉淡入（下面那层画满，上面那层按权重淡入），这样两张画面重叠的地方
 * 亮度是 t*A+(1-t)*B，不会像「两层各画一半」那样出现中段变暗。
 *
 * 淡入只占每张画面时长的最后 `window` 比例（默认 35%）：前面保持清晰，
 * 末尾短促地溶接到下一张，既补顺了跳帧，又不会长时间两张叠在一起变成重影。
 *
 * keys = 该素材每张画面的起始帧号（升序）；cyclic = 循环段允许最后一张淡回第一张。
 */
export function resolveFrameBlend(keys, position, { cyclic = false, frameCount = 0, window = 0.35 } = {}) {
  const list = Array.isArray(keys) ? keys : null;
  if (!list || list.length < 2) return null;
  const pos = Math.max(0, Number(position) || 0);
  const dissolve = Math.max(0.02, Math.min(1, Number(window) || 0.35));
  for (let i = 0; i < list.length; i += 1) {
    const start = list[i];
    const end = i + 1 < list.length ? list[i + 1] : (frameCount > 0 ? frameCount : list[i] + 1);
    if (pos < start || pos >= end) continue;
    const span = Math.max(1, end - start);
    const fraction = Math.max(0, Math.min(1, (pos - start) / span));
    const blend = Math.max(0, Math.min(1, (fraction - (1 - dissolve)) / dissolve));
    const next = i + 1 < list.length ? list[i + 1] : (cyclic ? list[0] : null);
    return { first: start, second: next, blend };
  }
  const last = list[list.length - 1];
  return cyclic ? { first: last, second: list[0], blend: 0 } : { first: last, second: null, blend: 0 };
}

export function resolveSkillFrameIndex(meta, elapsed, loop = false) {
  const position = resolveSkillFramePosition(meta, elapsed, loop);
  const frames = meta?.frames ?? [];
  if (position < 0 || !frames.length) return -1;
  return Math.min(frames.length - 1, Math.max(0, Math.floor(position)));
}

/** 与上同源的浮点版本：保留小数部分，供「伪插帧」交叉淡入使用。 */
export function resolveSkillFramePosition(meta, elapsed, loop = false) {
  const frames = meta?.frames ?? [];
  if (!frames.length) return -1;
  const duration = Math.max(0.001, Number(meta.duration) || frames.length / (meta.frameRate || 12));
  const playbackElapsed = Math.max(0, Number(elapsed) || 0) * SKILL_PLAYBACK_RATE;
  const animationTime = loop ? playbackElapsed % duration : playbackElapsed;
  return Math.max(0, animationTime * (meta.frameRate || 12));
}

/**
 * 2026-09-10：在技能特效的存活时间（duration）内把源动画恰好播 repeat 遍。
 * 陨石雨(517)要求「同一段时间里播两遍」：以前靠 loop 取模 + 动画自身时长对齐，
 * 一旦 meta.duration 与时长表有偏差，第二遍就播不完整；这里直接按 progress 切段，
 * 保证 0~duration 内恰好走完 repeat 个整周期，且不改变特效总时长。
 *
 * tailHold：非最后一轮跳过的尾帧数。陨石雨的尾段是陨石坑（占 24 帧），
 * 只能出现在最后一轮，否则第一遍就会看到坑、循环回第一帧又消失。
 */
export function resolveRepeatFrameIndex(meta, elapsed, duration, repeat, tailHold = 0) {
  const position = resolveRepeatFramePosition(meta, elapsed, duration, repeat, tailHold);
  const frames = meta?.frames ?? [];
  if (position < 0 || !frames.length) return -1;
  return Math.min(frames.length - 1, Math.max(0, Math.floor(position)));
}

/** 与上同源的浮点版本（保留小数，供伪插帧使用）。 */
export function resolveRepeatFramePosition(meta, elapsed, duration, repeat, tailHold = 0) {
  const frames = meta?.frames ?? [];
  if (!frames.length) return -1;
  const total = Math.max(0.001, Number(duration) || 0);
  const times = Math.max(1, Math.floor(Number(repeat) || 1));
  const time = Math.max(0, Number(elapsed) || 0);
  const usable = Math.max(1, Math.min(frames.length, frames.length - Math.max(0, Math.floor(Number(tailHold) || 0))));

  // 2026-09-10：各轮时长按「各自要播的帧数」比例分配，两段推进速度才一致。
  // 之前每轮平均分（各占一半时长）：第一段 23 帧、第二段 51 帧，帧率差 2 倍，看着两段快慢不均。
  const earlyWeight = usable * (times - 1);
  const totalWeight = Math.max(1, earlyWeight + frames.length);
  const earlySeconds = total * (earlyWeight / totalWeight);

  // 最后一轮：播完整段（含陨石坑），按帧数铺满本轮时长。
  if (time >= earlySeconds) {
    const fraction = Math.min(0.999999, (time - earlySeconds) / Math.max(0.001, total - earlySeconds));
    return fraction * frames.length;
  }

  // 非最后一轮：只播可用帧（不含撞击/陨石坑），一轮一次坠落，总时长不变。
  const roundSeconds = earlySeconds / Math.max(1, times - 1);
  const local = roundSeconds > 0 ? time % roundSeconds : time;
  const fraction = Math.min(0.999999, local / Math.max(0.001, roundSeconds));
  return fraction * usable;
}

/** 需要在一段特效时间里重复播放多遍的技能。 */
export const SKILL_REPEAT_COUNT = Object.freeze({
  517: 2, // 陨石雨
});

export function getSkillRepeatCount(skillId) {
  return Math.max(1, Math.floor(SKILL_REPEAT_COUNT[Number(skillId)] || 1));
}

/**
 * 重复播放时「最后一轮」的起始时间：前面几轮按帧数比例分到的时长。
 * 绘制侧要靠它判断当前是不是最后一轮（决定能不能出现撞击/陨石坑）。
 */
export function resolveRepeatEarlySeconds(meta, duration, repeat, tailHold = 0) {
  const frames = meta?.frames ?? [];
  const total = Math.max(0.001, Number(duration) || 0);
  const times = Math.max(1, Math.floor(Number(repeat) || 1));
  if (times <= 1 || !frames.length) return 0;
  const usable = Math.max(1, Math.min(frames.length, frames.length - Math.max(0, Math.floor(Number(tailHold) || 0))));
  const weight = usable * (times - 1);
  return total * (weight / Math.max(1, weight + frames.length));
}

const holyLeafSheet = new URL('./holy-leaves.webp', import.meta.url).href;
function requestHolyLeaves() {
  return loadSharedImage(holyLeafSheet).then(sheet => sheet && ({
    sheet,
    meta: { frameW: 229, frameH: 229, frames: Array.from({length: 30}, (_, i) => ({
      x: i % 6 * 229, y: Math.floor(i / 6) * 229, w: 229, h: 229,
    })) },
  }));
}

class SkillAnimPlayer {
  constructor() {
    this.packs = new Map();
    this.loading = new Map();
    this.idlePacks = new Map();
    this.idleLoading = new Map();
    this.idleMissing = new Set();
  }

  request(skillId) {
    const id = resolveSkillResourceId(skillId);
    if (this.packs.has(id)) return Promise.resolve(this.packs.get(id));
    if (this.loading.has(id)) return this.loading.get(id);
    const version = id === 561 ? 'ice-mountain-20261223' : id === 530 ? 'tidal-20261223' : SKILL_ANIM_CACHE_BUST;
    const assets = id === 537 ? loadFirebirdSheets() : id === 504 || id === 559 ? requestHolyLeaves() : id === 544 ? requestOriginalSongPack() : Promise.all([
      loadSharedAssetJson(`/sprites/skill_anim/${id}.json?v=${version}`),
      loadSharedImage(`/sprites/skill_anim/${id}.png?v=${version}`),
    ]).then(([meta, sheet]) => meta && sheet ? { meta, sheet } : null);
    const pending = assets.then(pack => {
      if (pack) this.packs.set(id, pack);
      this.loading.delete(id);
      return pack;
    });
    this.loading.set(id, pending);
    return pending;
  }

  preload(skillIds) {
    return Promise.all([...new Set(skillIds.filter(id => Number(id) > 0).map(resolveSkillResourceId))].map((id) => this.request(id)));
  }

  /** 待机（default）动画包：只给非全屏技能在选中待机/瞄准时显示。 */
  requestIdle(skillId) {
    const id = resolveSkillResourceId(skillId);
    if (this.idlePacks.has(id)) return Promise.resolve(this.idlePacks.get(id));
    if (this.idleMissing.has(id)) return Promise.resolve(null);
    if (this.idleLoading.has(id)) return this.idleLoading.get(id);
    const version = id === 561 ? 'ice-mountain-20261223' : '20261215-skill-idle';
    const assets = Promise.all([
      loadSharedAssetJson(`/sprites/skill_anim/${id}.idle.json?v=${version}`),
      loadSharedImage(`/sprites/skill_anim/${id}.idle.png?v=${version}`),
    ]).then(([meta, sheet]) => meta && sheet ? { meta, sheet } : null).catch(() => null);
    const pending = assets.then((pack) => {
      if (pack) this.idlePacks.set(id, pack);
      else this.idleMissing.add(id);
      this.idleLoading.delete(id);
      return pack;
    });
    this.idleLoading.set(id, pending);
    return pending;
  }

  idleMetrics(skillId) {
    const id = resolveSkillResourceId(skillId);
    if (this.idleMissing.has(id)) return null;
    const pack = this.idlePacks.get(id);
    if (!pack) { void this.requestIdle(skillId); return null; }
    const frames = pack.meta?.frames ?? [];
    if (!frames.length) return null;
    const frame = frames[0];
    const bounds = pack.meta.drawBounds ?? {
      left: 0,
      top: 0,
      right: (pack.meta.frameW ?? frame.w) - 1,
      bottom: (pack.meta.frameH ?? frame.h) - 1,
    };
    return {
      pack,
      frame,
      bounds,
      width: Math.max(1, bounds.right - bounds.left + 1),
      height: Math.max(1, bounds.bottom - bounds.top + 1),
    };
  }

  drawIdle(ctx, skillId, cx, cy, width, height, alpha = 1) {
    const metrics = this.idleMetrics(skillId);
    if (!metrics) return false;
    const { pack, frame, bounds } = metrics;
    const { sheet } = pack;
    const drawW = Math.max(1, Number(width) || metrics.width);
    const drawH = Math.max(1, Number(height) || metrics.height);
    ctx.save();
    ctx.globalAlpha *= Math.max(0, Math.min(2, Number(alpha) || 0));
    drawFrameRegion(
      ctx,
      sheet,
      frame,
      frame.x + bounds.left,
      frame.y + bounds.top,
      metrics.width,
      metrics.height,
      cx - drawW / 2,
      cy - drawH / 2,
      drawW,
      drawH,
    );
    ctx.restore();
    return true;
  }

  /**
   * frameFor(meta, elapsed) —— 三种取帧方式：
   *   1) 同一个 duration 内重复播放 repeat 遍（非最后一轮裁掉尾段 tailHold）
   *   2) 只取素材的一段帧区间（frameStart~frameEnd）
   *   3) 常规单遍播放
   * frameIndex 是显式覆盖（伪插帧时用来分别画两张画面）。
   */
  static framePositionFor(meta, elapsed, { duration = 0, repeat = 1, loop = false, tailHold = 0, frameStart = null, frameEnd = null, frameIndex = null } = {}) {
    const frames = meta?.frames ?? [];
    if (frameIndex != null && frames.length) {
      return Math.max(0, Math.min(frames.length - 1, Number(frameIndex) || 0));
    }
    const times = Math.max(1, Math.floor(Number(repeat) || 1));
    if (times > 1 && Number(duration) > 0) {
      return resolveRepeatFramePosition(meta, elapsed, duration, times, tailHold);
    }
    if (frameStart != null && frames.length) {
      const total = Math.max(0.001, Number(duration) || 0.001);
      const fraction = Math.max(0, Math.min(0.999999, (Number(elapsed) || 0) / total));
      const first = Math.max(0, Math.min(frames.length - 1, Math.floor(Number(frameStart) || 0)));
      const rawLast = Number.isFinite(Number(frameEnd)) ? Number(frameEnd) : frames.length - 1;
      const last = Math.max(first, Math.min(frames.length - 1, Math.floor(rawLast)));
      return Math.min(last, first + fraction * (last - first + 1));
    }
    return resolveSkillFramePosition(meta, elapsed, loop);
  }

  /** 整数帧号版本（原有调用方使用）。 */
  static frameIndexFor(meta, elapsed, options = {}) {
    const frames = meta?.frames ?? [];
    const position = SkillAnimPlayer.framePositionFor(meta, elapsed, options);
    if (position < 0 || !frames.length) return -1;
    return Math.min(frames.length - 1, Math.max(0, Math.floor(position)));
  }

  /** 素材 meta（伪插帧需要知道 frameRate / frames）。 */
  metaFor(skillId) {
    return this.packs.get(resolveSkillResourceId(skillId))?.meta ?? null;
  }

  draw(ctx, skillId, cx, cy, size, elapsed, alpha = 1, loop = false, options = null) {
    const id = resolveSkillResourceId(skillId);
    const pack = this.packs.get(id);
    if (!pack) {
      void this.request(id);
      return false;
    }
    const { meta, sheet } = pack;
    const frames = meta?.frames ?? [];
    if (!frames.length) return false;
    const frameIndex = SkillAnimPlayer.frameIndexFor(meta, elapsed, { ...options, loop });
    if (pack.originalSequence) return drawOriginalSequenceFrame(ctx,pack,frameIndex,
      {x:cx-size/2,y:cy-size/2,width:size,height:size},alpha);
    const frame = frames[frameIndex];
    const bounds = meta.drawBounds ?? {
      left: 0,
      top: 0,
      right: (meta.frameW ?? frame.w) - 1,
      bottom: (meta.frameH ?? frame.h) - 1,
    };
    const sourceW = bounds.right - bounds.left + 1;
    const sourceH = bounds.bottom - bounds.top + 1;
    const scale = size / Math.max(sourceW, sourceH, 1);
    const drawW = sourceW * scale;
    const drawH = sourceH * scale;
    const anchor = SKILL_SOURCE_ANCHORS[id];
    const anchorX = anchor ? (anchor.x - bounds.left) * scale : drawW / 2;
    const anchorY = anchor ? (anchor.y - bounds.top) * scale : drawH / 2;
    ctx.save();
    ctx.globalAlpha *= alpha;
    drawFrameRegion(
      ctx, sheet, frame,
      frame.x + bounds.left,
      frame.y + bounds.top,
      sourceW,
      sourceH,
      cx - anchorX,
      cy - anchorY,
      drawW,
      drawH,
    );
    ctx.restore();
    return true;
  }

  drawCover(ctx, skillId, x, y, width, height, elapsed, alpha = 1, loop = false, options = null) {
    const id = resolveSkillResourceId(skillId);
    const pack = this.packs.get(id);
    if (!pack) {
      void this.request(id);
      return false;
    }
    const { meta, sheet } = pack;
    const frames = meta?.frames ?? [];
    if (!frames.length) return false;
    const frameIndex = SkillAnimPlayer.frameIndexFor(meta, elapsed, { ...options, loop });
    if (pack.originalSequence) return drawOriginalSequenceFrame(ctx,pack,frameIndex,
      {x,y,width,height},alpha,options?.fit !== 'contain');
    const frame = frames[frameIndex];
    const bounds = meta.drawBounds ?? {
      left: 0,
      top: 0,
      right: (meta.frameW ?? frame.w) - 1,
      bottom: (meta.frameH ?? frame.h) - 1,
    };
    const sourceW = bounds.right - bounds.left + 1;
    const sourceH = bounds.bottom - bounds.top + 1;
    const contain = options?.fit === 'contain';
    const scale = (contain ? Math.min : Math.max)(width / Math.max(1, sourceW), height / Math.max(1, sourceH));
    if (!(scale > 0)) return false;
    // Clip in source pixels. Cropping the decoded sheet directly avoids an
    // intermediate viewport-sized surface and a second full-screen GPU copy.
    const sw = Math.min(sourceW, width / scale);
    const sh = Math.min(sourceH, height / scale);
    const dw = sw * scale, dh = sh * scale;
    const previousAlpha = ctx.globalAlpha;
    ctx.globalAlpha = previousAlpha * alpha;
    try {
      drawFrameRegion(ctx, sheet, frame, frame.x + bounds.left + (sourceW - sw) / 2,
        frame.y + bounds.top + (sourceH - sh) / 2, sw, sh,
        x + (width - dw) / 2, y + (height - dh) / 2, dw, dh);
    } finally {
      ctx.globalAlpha = previousAlpha;
    }
    return true;
  }
}

export const skillAnimPlayer = new SkillAnimPlayer();

/**
 * 2026-09-10：全屏技能（陨石雨 / 暴风雪 / 致命诅咒等）的统一绘制入口。
 *
 * 之前全屏逻辑散落在多个 drawSkillFx 覆写里，改哪份都不一定生效
 * （线上真正跑的是 BattlefieldVisibleGridMapFinal，见那边注释）。这里收敛成一份：
 *   1) **瞬间整屏铺满**：任何全屏技能都不再从一侧扫入，避免出现进度条/加载条观感
 *   2) 可选水平镜像（陨石雨素材左右对称，镜像主要是给别的技能用的）
 *   3) 同一段 duration 内播放 repeat 遍，非最后一轮裁掉尾段
 *      → 陨石雨第一段不加载陨石坑，第二段坠落陨石才加载陨石坑
 *   4) 尾段硬切技能（陨石雨）播完直接消失；其余保留原有的坑淡出
 *   5) 幻火鸟分别绘制鸟身、飞焰和地面余火
 */
export function drawFullScreenSkillFx(ctx, effect, rect, elapsed, duration) {
  const skillId = Number(effect?.skillId);
  const total = Math.max(0.001, Number(duration) || 0.001);
  const time = Math.max(0, Number(elapsed) || 0);
  if (skillId === 537 || effect?.kind === 'firebird') {
    const sheets = skillAnimPlayer.packs.get(537);
    if (sheets) drawFirebird(ctx, sheets, effect, rect, time, total);
    else void skillAnimPlayer.request(537);
    return true;
  }
  const remain = 1 - time / total;

  const fadeIn = time < 0.05 ? time / 0.05 : 1;
  // 陨石雨的陨石坑要「播完直接消失」：最后 1% 才收尾（约 1~2 帧）；其余技能沿用原来的淡出。
  const fadeOut = fullScreenHardCutTail(skillId)
    ? (remain <= 0.01 ? Math.max(0, remain / 0.01) : 1)
    : Math.min(1, remain * 4);
  const alpha = Math.max(0, Math.min(1, fadeIn)) * Math.max(0, Math.min(1, fadeOut)) * 0.92;

  if (skillId === 504 || skillId === 559) {
    const pack = skillAnimPlayer.packs.get(skillId);
    if (!pack) { void skillAnimPlayer.request(skillId); return false; }
    const frame = pack.meta.frames[Math.min(29, Math.floor(30 * time / total))];
    ctx.save();
    ctx.globalAlpha *= alpha;
    const progress = Math.min(1, time / total);
    const revival = skillId === 559;
    const glow = Math.sin(Math.PI * progress);
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * (revival ? 0.83 : 0.08);
    const radius = rect.height * (0.42 + 0.44 * progress);
    const halo = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
    halo.addColorStop(0, revival ? 'rgba(211,255,185,0.40)' : 'rgba(255,244,184,0.48)');
    halo.addColorStop(1, 'rgba(255,246,200,0)');
    ctx.fillStyle = halo;
    ctx.fillRect(rect.left, rect.top, rect.width, rect.height);
    ctx.fillStyle = revival ? '#d7ffb4' : '#ffedb0';
    ctx.save();
    ctx.globalAlpha *= glow * 0.12;
    for (let i = 0; i < 5; i++) {
      const x = rect.left + rect.width * (0.09 + i * 0.2);
      const drift = rect.width * (0.08 + 0.025 * progress);
      ctx.beginPath();
      ctx.moveTo(x, rect.top);
      ctx.lineTo(x + rect.width * 0.025, rect.top);
      ctx.lineTo(x - drift + rect.width * 0.07, rect.top + rect.height);
      ctx.lineTo(x - drift, rect.top + rect.height);
      ctx.fill();
    }
    ctx.restore();
    ctx.fillStyle = revival ? '#e8ffbc' : '#fff3c1';
    for (let i = 0; i < 18; i++) {
      const phase = (progress + i * 0.618) % 1;
      const x = rect.left + rect.width * ((i * 0.382 + 0.03 * Math.sin(phase * Math.PI)) % 1);
      const y = rect.top + rect.height * (revival ? 1 - phase : phase);
      const r = rect.height * 0.007 * Math.sin(Math.PI * phase) * glow;
      ctx.beginPath();
      ctx.moveTo(x, y - 2*r); ctx.lineTo(x+r, y); ctx.lineTo(x, y+2*r); ctx.lineTo(x-r, y);
      ctx.closePath(); ctx.fill();
    }
    ctx.drawImage(pack.sheet, frame.x, frame.y, frame.w, frame.h, rect.left, rect.top, rect.width, rect.height);
    ctx.restore();
    return true;
  }
  const drawSkillId = skillId;
  const coverScale = getFullScreenCoverScale(skillId);
  const area = coverScale >= 1 ? rect : {
    left: rect.left + rect.width * (1 - coverScale) / 2,
    top: rect.top + rect.height * (1 - coverScale) / 2,
    width: rect.width * coverScale,
    height: rect.height * coverScale,
  };

  ctx.save();
  if (shouldMirrorFullScreenFx(effect)) {
    ctx.translate(2 * area.left + area.width, 0);
    ctx.scale(-1, 1);
  }
  const options = {
    duration: total,
    repeat: Math.max(1, Math.floor(Number(effect?.repeatCount) || 0) || getSkillRepeatCount(skillId)),
    tailHold: Math.max(0, Math.floor(Number(effect?.tailHoldFrames) || 0) || getSkillTailHoldFrames(skillId)),
  };
  const loop = effect?.loop === true;

  // 伪插帧：素材同一张画面会重复 4~5 帧，按帧号播就是一格一格跳；
  // 这里在相邻两张画面之间交叉淡入（底层画满、上层按权重淡入），得到连续的运动。
  const meta = shouldInterpolateFrames(drawSkillId) ? skillAnimPlayer.metaFor(drawSkillId) : null;
  const keys = meta ? getSkillFrameKeys(drawSkillId) : null;
  if (meta && keys) {
    const frameCount = (meta.frames ?? []).length;
    const rangeStart = options.frameStart ?? 0;
    const rangeEnd = options.frameEnd != null ? options.frameEnd : frameCount - 1;
    // 非最后一轮只播到「可用帧」为止（陨石雨第一段不含撞击与陨石坑），插值也不能越过这条线。
    // 边界用 resolveRepeatEarlySeconds 算，跟着「按帧数比例分配时长」的规则走。
    const isFinalRound = options.repeat <= 1 || time >= resolveRepeatEarlySeconds(meta, total, options.repeat, options.tailHold);
    const usableEnd = isFinalRound ? rangeEnd + 1 : Math.max(rangeStart + 1, Math.min(rangeEnd + 1, frameCount - options.tailHold));
    const activeKeys = keys.filter((key) => key >= rangeStart && key < usableEnd);
    const position = SkillAnimPlayer.framePositionFor(meta, time, options);
    const blend = resolveFrameBlend(activeKeys, position, {
      // 循环段（非最后一轮）允许最后一张画面淡回第一张，让「下一波」衔接不生硬。
      cyclic: !isFinalRound,
      frameCount: usableEnd,
    });
    if (blend && blend.second != null && blend.blend > 0) {
      const firstDrawn = skillAnimPlayer.drawCover(ctx, drawSkillId, area.left, area.top, area.width, area.height, time, alpha, loop, { ...options, frameIndex: blend.first });
      const secondDrawn = skillAnimPlayer.drawCover(ctx, drawSkillId, area.left, area.top, area.width, area.height, time, alpha * blend.blend, loop, { ...options, frameIndex: blend.second });
      ctx.restore();
      return firstDrawn || secondDrawn;
    }
    if (blend) {
      const single = skillAnimPlayer.drawCover(ctx, drawSkillId, area.left, area.top, area.width, area.height, time, alpha, loop, { ...options, frameIndex: blend.first });
      ctx.restore();
      return single;
    }
  }

  const drawn = skillAnimPlayer.drawCover(
    ctx,
    drawSkillId,
    area.left,
    area.top,
    area.width,
    area.height,
    time,
    alpha,
    loop,
    options,
  );
  ctx.restore();
  return drawn;
}
