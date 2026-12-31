import { drawFrameRegion } from './FramePaintRegion.js';
const metaCache = new Map();
import { loadSharedImage, loadSharedAssetJson } from '../core/SharedImageAssets20261013.js';
import { drawStatusSpriteFrame } from './StatusSpriteFrameCache20261013.js';
import { presentationFrame } from './UnitFramePresentation.js';
import { unitAnimationSpeed } from './BattleConfig.js';
import { CORN_VIDEO_ANIMATION } from './CornVideoAnimation.js';
import { FROST_VIDEO_ANIMATION } from './FrostVideoAnimation.js';
import { createFrostRig, frostFrameSource } from './FrostMageRig.js';
/** loadAnimPack 完成后立即可用，避免 preload 判定过严导致 ready 为空 */
const resolvedPacks = new Map();
let skipAnimRes = null;

const DEATH_ANIM_DURATION = 2.0;
// 保留当前正确动画版本：待机/移动适度提速，攻击动作单独提高流畅度。
const PASSIVE_PLAYBACK_RATE = 1.0;
// 攻击/特殊动作按原始帧率播放（1.0）：此前 1.7 倍速使 animDone 阈值缩到 58%，
// 导致攻击动画只播一半就提前结束（如蘑菇仙人）。保持完整播放。
const ACTION_PLAYBACK_RATE = 1.0;

export function unitAnimationTime(engine) {
  return Number.isFinite(engine?.animationTime) ? engine.animationTime : Number(engine?.time) || 0;
}

function playbackRateForState(state) {
  if (state === 'attacking' || state === 'jump' || state === 'secondAttackStatus') {
    return ACTION_PLAYBACK_RATE;
  }
  if (String(state ?? '').startsWith('attack_')) return ACTION_PLAYBACK_RATE;
  return PASSIVE_PLAYBACK_RATE;
}

function effectiveFrameRate(anim, state) {
  let rate = (anim?.frameRate || 12) * playbackRateForState(state);
  // 攻击/特殊动作：动画包帧率偏低(9.6-12fps)会拖长到 8 秒；提升到 ≥24fps 完整播放且节奏正常
  if (state === 'attacking' || state === 'secondAttackStatus' || String(state ?? '').startsWith('attack_')) {
    rate = Math.max(rate, 24);
  }
  return Math.max(1, rate);
}

/** 有效播放帧数：完整播放（不截断，避免"播一半"） */
function getEffectiveAnimFrames(anim) {
  if (!anim?.frames?.length) return 0;
  return anim.frames.length;
}

function animationDuration(anim, fallback = 0.45, state = '') {
  const n = getEffectiveAnimFrames(anim);
  if (!n) return fallback;
  return n / effectiveFrameRate(anim, state);
}

function resolveDeathDuration(pack) {
  const anim = pack?.meta?.animations?.death;
  if (anim?.frames?.length) {
    return Math.min(DEATH_ANIM_DURATION, animationDuration(anim, DEATH_ANIM_DURATION, 'death'));
  }
  return DEATH_ANIM_DURATION;
}

let skipManifestRequest;
function loadSkipAnimRes() {
  if (!skipManifestRequest) {
    skipManifestRequest = loadSharedAssetJson('/sprites/unit_anim/manifest.json').then(manifest => {
      if (!manifest) {
        skipManifestRequest = null;
        return new Set();
      }
      skipAnimRes = new Set([
        ...(manifest.skippedAnim ?? []),
        ...(manifest.skippedLowQuality ?? []),
        ...(manifest.skippedFragment ?? []),
      ].map(String));
      return skipAnimRes;
    });
  }
  return skipManifestRequest;
}

import { drawOffsetYForUnit, FOOT_ANCHOR_RES, resNum } from './unitDisplayTuning.js';

const ANIM_CACHE_BUST = '20260826a';
// 31/57 已重新烘焙黑色面部细节，JSON 与 PNG 必须同时避开修复前的缓存。
const DARK_FEATURE_ANIM_CACHE_BUST = '20260909-dark-features';
function animationCacheVersion(res) {
  if (String(res) === '77') return 'frost-anna-v8';
  if (String(res) === '70') return '20261123-hd-video';
  if (String(res) === '88') return '20261026-ice-shield-death';
  if (String(res) === '75') return '20261209-dott-foot-anchor';
  if (String(res) === '54') return '20261214-coconut-v3';
  if (String(res) === '8') return '20260909-bigear-mouth';
  if (String(res) === '81') return '20261218d-shark-idle-52';
  if (String(res) === '128') return '20261218d-shark-anims';
  return ['31', '57'].includes(String(res)) ? DARK_FEATURE_ANIM_CACHE_BUST : ANIM_CACHE_BUST;
}
const FROZEN_DEATH_DURATION = 0.16;
const TUNNEL_RUNTIME_SHEET_RES = new Set(['41', '43']);
const COMPACT_RUNTIME_STATE_SHEET_RES = new Set(['45']);

const AERIAL_VIEW_TYPE = 6;
const LAND_HP_RATIO = 0.5;
const FULL_FRAME_ATTACK_RES = new Set([20, 22, 34, 36, 38, 41, 43, 48, 54, 56, 58, 62, 64, 72, 75, 77, 92, 101, 118]);

function animationModeSuffix(res) {
  // 极寒冰椰子暂时固定经典精灵，切换入口关闭；新版 v3 资源仍保留在目录中。
  return Number(res) === 54 ? '.legacy' : '';
}

function animUrl(res) {
  return `/sprites/unit_anim/${res}${animationModeSuffix(res)}.json?v=${animationCacheVersion(res)}`;
}

function sheetUrl(res) {
  return `/sprites/unit_anim/${res}.png?v=${animationCacheVersion(res)}`;
}

function tunnelStateMetaUrl(res) {
  return `/sprites/unit_anim/${res}.underMoving.json?v=${ANIM_CACHE_BUST}`;
}

function tunnelStateSheetUrl(res) {
  return `/sprites/unit_anim/${res}.underMoving.png?v=${ANIM_CACHE_BUST}`;
}

function compactRuntimeMetaUrl(res) {
  return `/sprites/unit_anim/${res}.runtime.json?v=${ANIM_CACHE_BUST}`;
}

function compactRuntimeStateSheetUrl(res, state) {
  return `/sprites/unit_anim/${res}.${state}.runtime.png?v=${ANIM_CACHE_BUST}`;
}

function loadImage(url) {
  return loadSharedImage(url);
}

async function loadTunnelStateSheet(res) {
  if (!TUNNEL_RUNTIME_SHEET_RES.has(String(res))) return null;
  try {
    const [runtime, sheet] = await Promise.all([
      loadSharedAssetJson(tunnelStateMetaUrl(res)),
      loadImage(tunnelStateSheetUrl(res)),
    ]);
    if (!runtime || !sheet) return null;
    if (!runtime?.animation?.frames?.length) return null;
    return {
      sheet,
      frames: runtime.animation.frames,
      originX: Number(runtime.originX) || 0,
      originY: Number(runtime.originY) || 0,
      frameW: Number(runtime.frameW) || 1,
      frameH: Number(runtime.frameH) || 1,
    };
  } catch {
    return null;
  }
}

async function loadCompactRuntimeStateSheets(res) {
  if (!COMPACT_RUNTIME_STATE_SHEET_RES.has(String(res))) return null;
  try {
    const runtime = await loadSharedAssetJson(compactRuntimeMetaUrl(res));
    if (!runtime) return null;
    const entries = Object.entries(runtime?.animations ?? {})
      .filter(([, animation]) => animation?.frames?.length);
    if (!entries.length) return null;
    const initialState = runtime.animations.flying ? 'flying' : entries[0][0];
    const stateSheet = await loadCompactRuntimeStateSheet(res, initialState, runtime);
    if (!stateSheet) return null;
    return {
      runtime,
      stateSheets: { [initialState]: stateSheet },
    };
  } catch {
    return null;
  }
}

async function loadCompactRuntimeStateSheet(res, state, runtime) {
  const animation = runtime?.animations?.[state];
  if (!animation?.frames?.length) return null;
  const sheet = await loadImage(compactRuntimeStateSheetUrl(res, state));
  if (!sheet) return null;
  return {
    sheet,
    frames: animation.frames,
    originX: Number(animation.originX) || 0,
    originY: Number(animation.originY) || 0,
    frameW: Number(animation.frameW) || 1,
    frameH: Number(animation.frameH) || 1,
  };
}

function ensureDeferredCompactStateSheet(pack, res, state) {
  if (pack?.stateSheets?.[state]?.sheet) {
    return Promise.resolve(pack.stateSheets[state]);
  }
  const runtime = pack?.compactRuntimeMeta;
  if (!runtime?.animations?.[state]) return Promise.resolve(null);
  pack.compactStatePromises ??= {};
  if (!pack.compactStatePromises[state]) {
    pack.compactStatePromises[state] = loadCompactRuntimeStateSheet(res, state, runtime)
      .then((stateSheet) => {
        if (stateSheet) pack.stateSheets[state] = stateSheet;
        return stateSheet;
      });
  }
  return pack.compactStatePromises[state];
}

function ensureDeferredMainSheet(pack, res) {
  if (!pack?.deferredMain) return Promise.resolve(pack?.sheet ?? null);
  if (pack.mainSheet) return Promise.resolve(pack.mainSheet);
  if (!pack.mainSheetPromise) {
    pack.mainSheetPromise = loadImage(sheetUrl(res)).then((sheet) => {
      pack.mainSheet = sheet;
      return sheet;
    });
  }
  return pack.mainSheetPromise;
}

function frameSource(pack, state, frameIndex, res) {
  if (pack.rig) return frostFrameSource(pack, state, frameIndex);
  const stateSheet = pack?.stateSheets?.[state];
  if (stateSheet?.sheet) {
    const frame = stateSheet.frames[frameIndex] ?? stateSheet.frames.at(-1);
    return {
      sheet: stateSheet.pages?.[frame.page ?? 0] ?? stateSheet.sheet,
      frame,
      originX: stateSheet.originX,
      originY: stateSheet.originY,
      packed: !pack.meta.fullFrameStateSheets,
    };
  }
  if (pack?.compactRuntimeMeta?.animations?.[state]) {
    void ensureDeferredCompactStateSheet(pack, res, state);
    return null;
  }
  const sheet = pack?.deferredMain ? pack.mainSheet : pack?.sheet;
  if (!sheet) {
    void ensureDeferredMainSheet(pack, res);
    return null;
  }
  return presentationFrame(pack,state,frameIndex,res,{
    sheet,
    frame: pack.meta.animations?.[state]?.frames?.[frameIndex],
    originX: 0,
    originY: 0,
    packed: false,
  });
}

async function loadAnimPack(res) {
  const key = String(res);
  if (metaCache.has(key)) return metaCache.get(key);

  const promise = (async () => {
    try {
      const meta = await loadSharedAssetJson(animUrl(key));
      if (!meta) return null;
      if (key === '77' && meta.source === 'frost-rig60') {
        const asset = suffix => '/sprites/unit_anim/77_' + suffix + '?v=' + animationCacheVersion(key);
        const [sheet, skeleton, atlas] = await Promise.all([
          loadImage(asset('tex.png')), loadSharedAssetJson(asset('ske.json')), loadSharedAssetJson(asset('tex.json')),
        ]);
        if (!sheet || !skeleton || !atlas) return null;
        const pack = { meta, sheet, rig: createFrostRig(skeleton, atlas), deferredMain: false };
        resolvedPacks.set(key, pack);
        return pack;
      }
      // Some supplied animations use one original sheet per state. Load both
      // before publishing the pack so the first attack cannot show idle pixels.
      if (meta.stateSheets) {
        const entries = await Promise.all(Object.entries(meta.stateSheets).map(async ([state,file]) => {
          const files = Array.isArray(file) ? file : [file];
          if (!files.length || files.some(name => !/^[a-zA-Z0-9_.-]+\.(?:png|webp)$/.test(name))) return null;
          const pages = await Promise.all(files.map(name => loadImage(`/sprites/unit_anim/${name}?v=${animationCacheVersion(key)}`)));
          const [originX, originY] = meta.stateSheetOrigins?.[state] ?? [0, 0];
          return pages.every(Boolean) && meta.animations?.[state]?.frames?.length ? [state,{
            sheet:pages[0], pages, frames:meta.animations[state].frames, originX, originY,
            frameW:meta.frameW,frameH:meta.frameH,
          }] : null;
        }));
        if (entries.some(entry=>!entry)) return null;
        const stateSheets=Object.fromEntries(entries);
        const sheet=stateSheets.default?.sheet ?? entries[0]?.[1]?.sheet;
        if (!sheet) return null;
        const pack={meta,sheet,stateSheets,deferredMain:false,mainSheet:sheet};
        resolvedPacks.set(key,pack);
        return pack;
      }
      const [tunnelStateSheet, compactRuntime] = await Promise.all([
        loadTunnelStateSheet(key),
        loadCompactRuntimeStateSheets(key),
      ]);
      const stateSheets = {
        ...(compactRuntime?.stateSheets ?? {}),
        ...(tunnelStateSheet ? { underMoving: tunnelStateSheet } : {}),
      };
      const firstStateSheet = Object.values(stateSheets)[0]?.sheet ?? null;
      const customSheet = typeof meta.sheet === 'string' && /^[a-zA-Z0-9_.-]+\.(?:png|webp)$/.test(meta.sheet)
        ? `/sprites/unit_anim/${meta.sheet}?v=${animationCacheVersion(key)}`
        : null;
      const sheet = firstStateSheet ?? await loadImage(customSheet ?? sheetUrl(key));
      if (!sheet) return null;
      const hasStateSheets = Object.keys(stateSheets).length > 0;
      const pack = hasStateSheets
        ? {
          meta,
          sheet,
          stateSheets,
          compactRuntimeMeta: compactRuntime?.runtime ?? null,
          compactStatePromises: {},
          deferredMain: true,
          mainSheet: null,
          mainSheetPromise: null,
        }
        : { meta, sheet, deferredMain: false, mainSheet: sheet };
      resolvedPacks.set(key, pack);
      return pack;
    } catch {
      return null;
    }
  })();

  metaCache.set(key, promise);
  promise.then(pack => { if (!pack) metaCache.delete(key); });
  return promise;
}

function packHasFrames(pack) {
  return Object.values(pack?.meta?.animations ?? {}).some(
    (anim) => anim?.frames?.length > 0,
  );
}

function registerPack(key, pack, readyMap) {
  if (!pack || !packHasFrames(pack)) return false;
  resolvedPacks.set(key, pack);
  readyMap?.set(key, pack);
  return true;
}

// 2026-09-11 性能：resolveHpAnimKeys 会被 pickAnimState 每单位每帧调用 1~3 次，
// 每次都 Object.keys + filter + sort 一遍。动画包（pack）本身按 res 缓存、身份稳定，
// 所以按 pack+prefix 缓存结果数组即可（调用方只读遍历，不再修改）。
const hpAnimKeysCache = new WeakMap();

function resolveHpAnimKeys(pack, prefix) {
  if (pack && typeof pack === 'object') {
    let entry = hpAnimKeysCache.get(pack);
    if (!entry) {
      entry = new Map();
      hpAnimKeysCache.set(pack, entry);
    } else if (entry.has(prefix)) {
      return entry.get(prefix);
    }
    const computed = computeHpAnimKeys(pack, prefix);
    entry.set(prefix, computed);
    return computed;
  }
  return computeHpAnimKeys(pack, prefix);
}

function computeHpAnimKeys(pack, prefix) {
  const metaKeys = prefix === 'default'
    ? pack.meta.hpAnims
    : pack.meta.attackHpAnims;
  const keys = metaKeys
    ?? Object.keys(pack.meta.animations ?? {}).filter((k) => k.startsWith(`${prefix}_`));
  return [...keys]
    .filter((k) => !k.startsWith('effect_'))
    .sort((a, b) => Number(a.split('_')[1]) - Number(b.split('_')[1]));
}

function resolveHpAnim(pack, unit, prefix) {
  const hpKeys = resolveHpAnimKeys(pack, prefix);
  if (!hpKeys.length) return null;

  const pct = (unit.hp / Math.max(1, unit.maxHp)) * 100;
  for (const key of hpKeys) {
    const threshold = Number(key.split('_')[1]);
    if (pct <= threshold && pack.meta.animations[key]) return key;
  }
  const full = hpKeys[hpKeys.length - 1];
  return pack.meta.animations[full] ? full : null;
}

export function isEffectivelyFlying(unit) {
  return unit.viewType === AERIAL_VIEW_TYPE
    && !unit._aerialLandingRequested
    && !unit._baseLandingRequested
    && !unit._aerialLanded
    && unit.hp / Math.max(1, unit.maxHp) > LAND_HP_RATIO;
}

export function shouldLoopUnitAnimation(state, anim) {
  if (state === 'toGround' || state === 'jump') return false;
  return Boolean(anim?.loop || state === 'underMoving');
}

export function resolveStableAttackFrameX({
  stableLeft,
  scaleBounds,
  frameW,
  sourceWidth,
  scale,
  flipX = false,
  useFullFrame = false,
}) {
  if (useFullFrame) {
    const inset = flipX
      ? Math.max(0, frameW - 1 - scaleBounds.right)
      : Math.max(0, scaleBounds.left);
    return stableLeft - inset * scale;
  }
  const stableWidth = scaleBounds.right - scaleBounds.left + 1;
  return stableLeft + (stableWidth - sourceWidth) * scale / 2;
}

export function resolveFrameAnchorOffset(res, state, frame, flipX = false) {
  const offset = Number(frame?.anchorOffsetX) || 0;
  return flipX ? -offset : offset;
}

function syncAerialLandState(unit) {
  if (unit.viewType !== AERIAL_VIEW_TYPE) return;
  if (isEffectivelyFlying(unit)) {
    unit._aerialWasFlying = true;
  }
}

function resolveAerialAnimState(unit, pack) {
  if (unit.viewType !== AERIAL_VIEW_TYPE) return null;
  syncAerialLandState(unit);
  const anims = pack?.meta?.animations ?? {};

  if (isEffectivelyFlying(unit)) {
    unit._aerialWasFlying = true;
    unit._aerialLanded = false;
    return 'flying';
  }

  if (unit._aerialWasFlying && anims.toGround && !unit._aerialLanded) {
    return 'toGround';
  }
  // 已落地：重置飞行标记并回到地面动画（default/moving），避免还播放空中动画
  if (unit._aerialLanded) {
    unit._aerialWasFlying = false;
  }
  return null;
}

export function resolveUnitAnimState(unit, engine) {
  if (!unit.alive && unit._mineDetonated && engine.time < unit._deathUntil) return 'attacking';
  if (!unit.alive) return 'death';
  // A mine never performs repeat normal attacks while waiting for contact.
  if (Number(unit.cardId) === 61) return 'default';
  // 优先使用由引擎临时强制的动画状态(比如首触眩晕动画)
  if (unit._forcedAnimState && engine.time < (unit._forcedAnimUntil ?? 0)) {
    return unit._forcedAnimState;
  }
  // 眩晕(击晕)状态：烘焙包含 'stun' 动画时优先播放(问题7)
  if (unit.stunnedUntil && engine.time < unit.stunnedUntil) return 'stun';
  if (unit._burrowTargetCol != null) return 'underMoving';
  // attackingBase 只锁定战斗位置，不代表整段攻击冷却都处于攻击动画。
  // 仅真正出手的动画窗口进入 attacking，避免 PVE/PVP 两侧基地攻击时末帧→首帧反复“回弹”。
  if (unit._jumpUntil && engine.time < unit._jumpUntil) return 'jump';
  if (unit._attackAnimUntil && engine.time < unit._attackAnimUntil) return 'attacking';
  // 多特是原地指挥的 BOSS，网络同步修正列坐标不能触发行走帧。
  // 已显式触发的攻击、受控和死亡动作仍优先，普通同图卡保留移动。
  if (Number(unit.res) === 75 && (unit.bossCommanderOnly || unit.isBoss || unit.pvpBoss)
      && (unit.bossCommanderOnly || unit.immobile)) return 'default';
  if (unit.isMovable?.()) {
    const prev = unit._prevRenderX ?? unit.col;
    // 减速单位每帧位移很小，但仍应继续播放 moving，不能退回静态 default。
    if (Math.abs(unit.col - prev) > 0.00001) return 'moving';
  }
  if (isEffectivelyFlying(unit)) return 'flying';
  return 'default';
}

function pickAnimState(pack, unit, requested) {
  const anims = pack.meta.animations ?? {};

  if (requested === 'death') {
    if (unit._deathFrozen) return null;
    if (anims.death) return 'death';
    return anims.default ? 'default' : null;
  }

  if (requested === 'attacking') {
    // 正常攻击用 attacking 动画；跳跃阶段由 resolveUnitAnimState 走 'jump' 分支
    const hpAtk = resolveHpAnim(pack, unit, 'attack');
    if (hpAtk) return hpAtk;
    if (anims.attacking) return 'attacking';
    const hpIdle = resolveHpAnim(pack, unit, 'default');
    if (hpIdle) return hpIdle;
    if (anims.default) return 'default';
    return null;
  }

  if (requested === 'flying') {
    if (anims.flying) return 'flying';
    if (anims.default) return 'default';
    const hpAnim = resolveHpAnim(pack, unit, 'default');
    if (hpAnim) return hpAnim;
    return null;
  }

  if (requested === 'default') {
    const hpAnim = resolveHpAnim(pack, unit, 'default');
    if (hpAnim) return hpAnim;
    if (anims.default) return 'default';
    if (anims.flying && unit.isFlying?.()) return 'flying';
    return null;
  }

  if (anims[requested]?.frames?.length) return requested;

  const hpAnim = resolveHpAnim(pack, unit, 'default');
  if (hpAnim) return hpAnim;
  if (anims.default) return 'default';
  if (anims.flying && unit.isFlying?.()) return 'flying';
  return null;
}

const PER_FRAME_DRAW_STATES = new Set(['flying', 'toGround', 'jump']);
const GROUND_UNIFORM_STATES = new Set(['default', 'moving']);

function padBounds(bounds, pad, frameW, frameH) {
  if (!bounds) return null;
  return {
    ...bounds,
    left: Math.max(0, bounds.left - pad),
    top: Math.max(0, bounds.top - pad),
    right: Math.min((frameW ?? 999) - 1, bounds.right + pad),
    bottom: Math.min((frameH ?? 999) - 1, bounds.bottom + pad),
  };
}

function getDrawBounds(pack, state, frameIndex, { fullFrame = false } = {}) {
  const anim = pack.meta.animations[state];
  const fr = anim?.frames?.[frameIndex];
  const fw = pack.meta.frameW;
  const fh = pack.meta.frameH;
  if (fullFrame && fr) {
    return { left: 0, top: 0, right: fr.w - 1, bottom: fr.h - 1 };
  }
  if (pack.meta.uniformBounds && GROUND_UNIFORM_STATES.has(state)) {
    return pack.meta.uniformBounds;
  }
  const usePerFrame = pack.meta.usePerFrameBounds
    || !GROUND_UNIFORM_STATES.has(state)
    || (pack.meta.flying && PER_FRAME_DRAW_STATES.has(state));
  if (usePerFrame) {
    const raw = fr?.bounds ?? pack.meta.uniformBounds ?? null;
    const pad = PER_FRAME_DRAW_STATES.has(state) ? 22 : 8;
    return padBounds(raw, pad, fw, fh) ?? raw;
  }
  if (pack.meta.uniformBounds) return pack.meta.uniformBounds;
  return fr?.bounds ?? null;
}
function resolveFootFrac(pack, state) {
  const dfy = pack.meta.drawFootY;
  if (dfy) {
    return dfy[state] ?? dfy.default ?? dfy.flying ?? null;
  }
  const ub = pack.meta.uniformBounds;
  if (ub) return (ub.bottom + 1) / pack.meta.frameH;
  return 0.88;
}

export class UnitAnimPlayer {
  constructor() {
    this.ready = new Map();
    this.clocks = new Map();
    this.lastDrawTimes = new Map();
  }

  async preload(resSet) {
    const skip = await loadSkipAnimRes();
    await Promise.all(
      [...resSet].map(async (res) => {
        const key = String(res);
        if (skip.has(key)) return;
        const pack = await loadAnimPack(res);
        registerPack(key, pack, this.ready);
      }),
    );
  }

  /** Clear one cached animation pack (used when a sprite mode setting changes). */
  reloadRes(res) {
    const key = String(res);
    metaCache.delete(key);
    resolvedPacks.delete(key);
    this.ready.delete(key);
    this.clocks.clear();
    this.lastDrawTimes.clear();
    return this.preload([key]);
  }

  hasAnim(res) {
    const key = String(res);
    return this.ready.has(key) || resolvedPacks.has(key);
  }

  /** 指定单位是否烘焙了某个动画状态(如 secondAttackStatus / jump) */
  hasAnimState(res, state) {
    const key = String(res);
    const pack = this.ready.get(key) ?? resolvedPacks.get(key);
    return Boolean(pack?.meta?.animations?.[state]?.frames?.length);
  }

  /** 获取指定动画时长(秒)，无则返回 fallback */
  animDurationOf(res, state, fallback = 0.45) {
    const key = String(res);
    const pack = this.ready.get(key) ?? resolvedPacks.get(key);
    const anim = pack?.meta?.animations?.[state];
    return animationDuration(anim, fallback, state);
  }

  resolveAttackDuration(unit, duration) {
    if (duration != null) return duration;
    const pack = this.ready.get(String(unit.res)) ?? resolvedPacks.get(String(unit.res));
    const atkState = pack
      ? (pickAnimState(pack, unit, 'attacking') ?? 'attacking')
      : 'attacking';
    const anim = pack?.meta.animations?.[atkState];
    // fallback 用 3.5s（≈80帧@24fps 完整时长上限）：preload 异步未完成时，
    // 若 fallback 太短(0.45/1.5s)，攻击动画(如蘑菇仙人画法阵在帧34+)会被截断、
    // 且 skillFx 时长(attackDuration-bubbleDelay)随之缩短导致特效显示不完全。
    const fallback = Number(unit.res) === 70
      ? CORN_VIDEO_ANIMATION.attackFrames / CORN_VIDEO_ANIMATION.fps
      : Number(unit.res) === 77
        ? FROST_VIDEO_ANIMATION.attackFrames / FROST_VIDEO_ANIMATION.fps : Number(unit.res) === 58 ? 80 / 24 : 3.5;
    return animationDuration(anim, fallback, atkState);
  }

  resolveAnimationDuration(unit, state, fallback = 1.5) {
    const pack = this.ready.get(String(unit.res)) ?? resolvedPacks.get(String(unit.res));
    const anim = pack?.meta?.animations?.[state];
    return animationDuration(anim, fallback, state);
  }

  resolveAnimationFrameDelay(unit, state, frame, fallback = 0) {
    const pack = this.ready.get(String(unit.res)) ?? resolvedPacks.get(String(unit.res));
    const anim = pack?.meta?.animations?.[state];
    if (anim?.frames?.length) {
      const safeFrame = Math.max(0, Math.min(anim.frames.length - 1, Number(frame) || 0));
      return safeFrame / effectiveFrameRate(anim, state);
    }
    return fallback;
  }

  resolveAnimationReleaseDelay(unit, state, fallbackRatio = 0.42) {
    const pack = this.ready.get(String(unit.res)) ?? resolvedPacks.get(String(unit.res));
    const anim = pack?.meta?.animations?.[state];
    const duration = this.resolveAnimationDuration(unit, state);
    if (anim?.releaseFrame != null && anim.frameRate) {
      return Math.max(0, Math.min(duration, anim.releaseFrame / effectiveFrameRate(anim, state)));
    }
    return Math.max(0.08, Math.min(duration * 0.75, duration * fallbackRatio));
  }

  resolveAttackReleaseDelay(unit) {
    const pack = this.ready.get(String(unit.res)) ?? resolvedPacks.get(String(unit.res));
    const atkState = pack
      ? (pickAnimState(pack, unit, 'attacking') ?? 'attacking')
      : 'attacking';
    const anim = pack?.meta.animations?.[atkState];
    const duration = this.resolveAttackDuration(unit);
    if (anim?.releaseFrame != null && anim.frameRate) {
      return Math.max(0, Math.min(duration, anim.releaseFrame / effectiveFrameRate(anim, atkState)));
    }
    if (Number(unit.res) === 70) return CORN_VIDEO_ANIMATION.releaseFrame / CORN_VIDEO_ANIMATION.fps;
    const ratio = anim?.releaseRatio ?? pack?.meta?.attackReleaseRatio ?? 0.42;
    return Math.max(0.08, Math.min(duration * 0.7, duration * ratio));
  }

  pickDrawState(pack, unit, engine) {
    // 2026-09-11：冰冻 = 精灵动画完全暂停。
    // 冻结期间固定用「冻结前最后解析出的状态」，空中/攻击等本来会自行切换的状态也不再变化；
    // 帧序号由 drawUnit 冻结 clock 保证不动，两者合起来就是真正的暂停。
    const frozen = Boolean(unit.frozenUntil && engine.time < unit.frozenUntil);
    if (frozen && unit._lastDrawState20260911) return unit._lastDrawState20260911;
    const resolved = this._resolveDrawStateLive(pack, unit, engine);
    // 非冻结帧持续记录最新状态，冻结发生的那一刻自然就锁在上一帧的状态上。
    unit._lastDrawState20260911 = resolved;
    return resolved;
  }

  _resolveDrawStateLive(pack, unit, engine) {
    const aerial = resolveAerialAnimState(unit, pack);
    const requested = aerial ?? resolveUnitAnimState(unit, engine);
    if (requested === 'toGround') {
      const anim = pack.meta.animations.toGround;
      if (anim?.frames?.length) {
        const clockKey = `${unit.uid}:toGround`;
        const clock = this.clocks.get(clockKey) ?? 0;
        const frameDur = 1 / effectiveFrameRate(anim, 'toGround');
        if (!unit._aerialLandingRequested && clock >= getEffectiveAnimFrames(anim) * frameDur) {
          unit._aerialLanded = true;
          const ground = pickAnimState(pack, unit, resolveUnitAnimState(unit, engine));
          return { requested: 'default', state: ground ?? 'default' };
        }
        return { requested: 'toGround', state: 'toGround' };
      }
      unit._aerialLanded = true;
    }
    if (requested !== 'attacking') {
      return { requested, state: pickAnimState(pack, unit, requested) };
    }

    const atkState = pickAnimState(pack, unit, 'attacking');
    if (!atkState) {
      return { requested, state: pickAnimState(pack, unit, 'default') };
    }

    const anim = pack.meta.animations[atkState];
    if (!anim?.frames?.length) {
      return { requested, state: pickAnimState(pack, unit, 'default') };
    }

    const attackClock = this.clocks.get(`${unit.uid}:${atkState}`) ?? 0;
    const frameDur = 1 / effectiveFrameRate(anim, atkState);
    const animDone = !anim.loop && attackClock >= getEffectiveAnimFrames(anim) * frameDur;
    if (animDone) {
      const idle = pickAnimState(pack, unit, 'default');
      return { requested, state: idle ?? atkState };
    }
    return { requested, state: atkState };
  }

  triggerAttack(unit, engine, duration) {
    // 防抖：同一攻击动画已在播放时不重置（防止高频触发导致动画反复从头"跳一半"）
    if (unit._attackAnimUntil && engine.time < unit._attackAnimUntil) return;
    const attackDuration = this.resolveAttackDuration(unit, duration);
    const animationSpeed = unitAnimationSpeed(unit, engine.time, 'attacking');
    const visualAttackDuration = attackDuration / Math.max(0.1, animationSpeed);
    const openingOffset = Number(unit.res) === 70 && unit._cornOpeningShotPending === true
      ? CORN_VIDEO_ANIMATION.releaseFrame / CORN_VIDEO_ANIMATION.fps : 0;
    unit._attackAnimStartedAt = engine.time - openingOffset;
    unit._attackAnimUntil = engine.time + Math.max(0, visualAttackDuration - openingOffset);
    unit._attackInstanceTokenTime = unit._attackAnimUntil;
    if (unit.isMovable?.()) {
      unit._attackLockCol = unit.col;
      unit._attackLockUntil = unit._attackAnimUntil;
    }
    const key = String(unit.res);
    let pack = this.ready.get(key);
    if (!pack) {
      this.ensureLoaded([key]);
      pack = this.ready.get(key);
    }
    // Seed the clock before preload finishes too: opening shots skip wind-up.
    if (!pack && Number(unit.res) !== 70) return;
    const atkState = pack ? (pickAnimState(pack, unit, 'attacking') ?? 'attacking') : 'attacking';
    this.clocks.set(`${unit.uid}:${atkState}`, openingOffset);
  }

  triggerState(unit, engine, state, duration) {
    const stateDuration = duration ?? this.resolveAnimationDuration(unit, state);
    unit._forcedAnimState = state;
    unit._forcedAnimUntil = engine.time + stateDuration;
    this.clocks.set(`${unit.uid}:${state}`, 0);
    return stateDuration;
  }

  resetClock(unit) {
    const prefix = `${unit.uid}:`;
    for (const key of this.clocks.keys()) {
      if (key.startsWith(prefix)) this.clocks.delete(key);
    }
    this.lastDrawTimes.delete(unit.uid);
  }

  markDeath(unit, engine) {
    if (unit._suicideRemoved) return;
    const frozenDeath = !!(unit.frozenUntil && engine.time < unit.frozenUntil);
    unit._deathFrozen = frozenDeath;
    if (frozenDeath) {
      unit._deathUntil = engine.time + FROZEN_DEATH_DURATION;
      this.resetClock(unit);
      return;
    }
    const key = String(unit.res);
    this.ensureLoaded([key]);
    const pack = this.ready.get(key) ?? resolvedPacks.get(key);
    const hasDeath = pack?.meta?.animations?.death?.frames?.length;
    // 2026-09-12：素材包已加载、但**没有死亡动画**的单位 → 直接消除。
    // 以前这种情况会把 _deathUntil 设成时间 + DEATH_ANIM_DURATION(2 秒)，
    // 于是单位只能"站着"当 2 秒尸体（pickDrawState 拿不到 death 状态，退回待机帧）。
    // 素材包还没加载完（例如服务端没有素材）时返回 null，保持原有占位时长，避免影响联机端的死亡表现。
    if (this.deathAnimState(key) === false) {
      unit._deathAnimStartedAt = engine.time;
      unit._deathUntil = engine.time;
      unit._noDeathAnim = true;
      return;
    }
    const dur = resolveDeathDuration(pack);
    unit._deathAnimStartedAt = engine.time;
    unit._deathUntil = engine.time + dur;
    if (hasDeath) this.clocks.set(`${unit.uid}:death`, 0);
  }

  /**
   * 该素材是否烘焙了死亡动画。
   * @returns {boolean|null} true=有 death 帧；false=素材已加载但没有 death 帧；
   *   null=素材还没加载完（无法判断，调用方应保持原行为）
   */
  deathAnimState(res) {
    const key = String(res);
    if (!this.ready.has(key) && !resolvedPacks.has(key)) return null;
    return Boolean(this.hasAnimState(key, 'death'));
  }

  ensureLoaded(resSet) {
    const skip = skipAnimRes;
    const requests = this._visualRequests ??= new Map();
    for (const res of resSet) {
      const key = String(res);
      if (skip?.has(key) || this.ready.has(key)) continue;
      if (resolvedPacks.has(key)) {
        this.ready.set(key, resolvedPacks.get(key));
        continue;
      }
      if ((requests.get(key) ?? 0) > Date.now()) continue;
      requests.set(key, Infinity);
      void this.preload([key]).catch(() => {}).finally(() => {
        if (this.ready.has(key)) requests.delete(key);
        else requests.set(key, Date.now() + 2000);
      });
    }
  }

  async awaitReady(res, timeoutMs = 2500) {
    const key = String(res);
    if (skipAnimRes?.has(key)) return false;
    if (this.ready.has(key) || resolvedPacks.has(key)) {
      if (!this.ready.has(key)) this.ready.set(key, resolvedPacks.get(key));
      return true;
    }
    const load = this.preload(new Set([key]));
    await Promise.race([
      load,
      new Promise((resolve) => { setTimeout(resolve, timeoutMs); }),
    ]);
    return this.ready.has(key);
  }

  resolveFrameSource(pack, state, frameIndex, res) {
    return frameSource(pack, state, frameIndex, res);
  }

  /** 当前播放帧的可见宽高，供地面阴影随动作/移动同步缩放。 */
  currentFrameMetrics(unit, engine) {
    const key = String(unit?.res);
    const pack = this.ready.get(key) ?? resolvedPacks.get(key);
    if (!pack) return null;
    const { state } = this.pickDrawState(pack, unit, engine);
    const anim = state ? pack.meta.animations[state] : null;
    const frames = anim?.frames ?? [];
    if (!frames.length) return null;
    const clock = this.clocks.get(`${unit.uid}:${state}`) ?? 0;
    const frameDur = 1 / effectiveFrameRate(anim, state);
    const effFrames = getEffectiveAnimFrames(anim);
    const loop = shouldLoopUnitAnimation(state, anim)
      && state !== 'attacking' && state !== 'secondAttackStatus' && !String(state ?? '').startsWith('attack_');
    const fi = loop
      ? Math.floor(clock / frameDur) % effFrames
      : Math.min(effFrames - 1, Math.max(0, Math.floor(clock / frameDur)));
    const frame = frames[fi] ?? frames[0];
    const bounds = frame?.bounds;
    const firstBounds = frames[0]?.bounds;
    if (!bounds || !firstBounds) return null;
    return {
      state,
      frameIndex: fi,
      frameWidth: bounds.right - bounds.left + 1,
      frameHeight: bounds.bottom - bounds.top + 1,
      referenceWidth: firstBounds.right - firstBounds.left + 1,
      referenceHeight: firstBounds.bottom - firstBounds.top + 1,
    };
  }

  ensureMainSheet(pack, res) {
    return ensureDeferredMainSheet(pack, res);
  }

  /** 拖拽预览：绘制卡牌单位待机动画(无 BattleUnit 实例) */
  drawPreview(ctx, res, boxX, boxY, boxW, boxH, timeSec = 0) {
    const key = String(res);
    if (skipAnimRes?.has(key)) return false;
    let pack = this.ready.get(key) ?? resolvedPacks.get(key);
    if (!pack) {
      this.ensureLoaded([key]);
      pack = this.ready.get(key) ?? resolvedPacks.get(key);
      if (!pack) return false;
    }

    const fakeUnit = {
      uid: 'drag-preview',
      res: key,
      hp: 100,
      maxHp: 100,
      viewType: 0,
      alive: true,
      col: 0,
      _prevRenderX: 0,
      attackingBase: false,
      _attackAnimUntil: 0,
      isMovable: () => false,
      isFlying: () => false,
    };

    const state = pickAnimState(pack, fakeUnit, 'default') ?? 'default';
    const anim = pack.meta.animations[state];
    if (!anim?.frames?.length) return false;

    const frameDur = 1 / effectiveFrameRate(anim, state);
    const fi = Math.floor(timeSec / frameDur) % anim.frames.length;
    const fr = anim.frames[fi];
    const source = frameSource(pack, state, fi, key);
    if (!source?.frame) return false;
    const drawBounds = getDrawBounds(pack, state, fi, {
      fullFrame: !!pack.meta.flying && !source.packed,
    });
    if (!drawBounds) return false;

    const srcX = source.frame.x + drawBounds.left - source.originX;
    const srcY = source.frame.y + drawBounds.top - source.originY;
    const srcW = drawBounds.right - drawBounds.left + 1;
    const srcH = drawBounds.bottom - drawBounds.top + 1;
    const scaleW = drawBounds.right - drawBounds.left + 1;
    const scaleH = drawBounds.bottom - drawBounds.top + 1;
    const boost = pack.meta.scaleBoost ?? 1.12;
    const scale = Math.min(boxW / scaleW, boxH / scaleH) * 0.98 * boost;
    const dw = srcW * scale;
    const dh = srcH * scale;
    const dx = boxX + (boxW - dw) / 2 + (Number(fr.anchorOffsetX) || 0) * scale;
    const dy = boxY + (boxH - dh) / 2;

    ctx.clearRect(boxX, boxY, boxW, boxH);
    drawFrameRegion(ctx, source.sheet, source.frame, srcX, srcY, srcW, srcH, dx, dy, dw, dh);
    return true;
  }

  draw(ctx, unit, engine, boxX, boxY, boxW, boxH, {
    flipX = false, footY = null, advanceClock = true,
  } = {}) {
    if (unit._mineDetonated && !unit.alive && engine.time >= unit._deathUntil) return false;
    const key = String(unit.res);
    if (skipAnimRes?.has(key)) return false;
    let pack = this.ready.get(key) ?? resolvedPacks.get(key);
    if (!pack) {
      this.ensureLoaded([key]);
      return false;
    }
    if (!this.ready.has(key)) this.ready.set(key, pack);

    if (unit._spawnFadeDur && unit._spawnFadeStart == null) {
      unit._spawnFadeStart = engine.time;
    }

    const { requested, state } = this.pickDrawState(pack, unit, engine);
    if (!state) return false;

    const anim = pack.meta.animations[state];
    if (!anim?.frames?.length) return false;

    const clockKey = `${unit.uid}:${state}`;
    let clock = this.clocks.get(clockKey) ?? 0;
    if (unit._mineDetonated && !unit.alive) {
      clock = Math.max(0, engine.time - unit._deathAnimStartedAt);
    }
    let frameDelta = 0;
    if (advanceClock) {
      const now = unitAnimationTime(engine);
      const previous = this.lastDrawTimes.get(unit.uid);
      frameDelta = previous == null ? 0 : Math.max(0, now - previous);
      this.lastDrawTimes.set(unit.uid, now);
      // 2026-09-11：冰冻时精灵图也停住（停在当前帧）。lastDrawTimes 仍然更新，
      // 这样解冻后的第一帧不会因为把整段冰冻时间累进 frameDelta 而跳帧。
      if (unit.frozenUntil && engine.time < unit.frozenUntil) frameDelta = 0;
      else frameDelta *= unitAnimationSpeed(unit, engine.time, state);
      if (requested === 'death' && unit._deathAnimStartedAt != null && unit._deathUntil) {
        const visibleDuration = Math.max(0.001, unit._deathUntil - unit._deathAnimStartedAt);
        const sourceDuration = animationDuration(anim, DEATH_ANIM_DURATION, 'death');
        frameDelta *= sourceDuration / visibleDuration;
      }
      clock += frameDelta;
      if (state === 'toGround' && Number.isFinite(unit._aerialLandingStartedAt)
        && unit._aerialLandingUntil > unit._aerialLandingStartedAt
        && !(unit.frozenUntil && engine.time < unit.frozenUntil)) {
        const progress = Math.max(0,Math.min(1,(engine.time-unit._aerialLandingStartedAt)
          /(unit._aerialLandingUntil-unit._aerialLandingStartedAt)));
        clock = progress * animationDuration(anim,0.72,'toGround');
      }
      this.clocks.set(clockKey, clock);
    }

    if (advanceClock && requested === 'attacking') {
      const atkState = pickAnimState(pack, unit, 'attacking');
      if (atkState && atkState !== state) {
        const atkClockKey = `${unit.uid}:${atkState}`;
        let atkClock = this.clocks.get(atkClockKey) ?? 0;
        atkClock += frameDelta;
        this.clocks.set(atkClockKey, atkClock);
      }
    }

    const frameDur = 1 / effectiveFrameRate(anim, state);
    const effFrames = getEffectiveAnimFrames(anim);
    // 蘑菇仙人待机：脚边小蘑菇必须持续轻微闪烁/摆动。


    // 2026-10-13 修复"攻击动画回弹"：攻击类动画**不循环**。
    // 原因：帧号用 clock/frameDur 取模，只要攻击窗口(_attackAnimUntil)略长于动画本身，
    // 帧号就会绕回 0（末帧→首帧）—— 这就是肉眼看到的"明显回弹"。
    // 攻击/特殊动作播完应停在末帧（下面那个 Math.min(effFrames-1, ...) 分支就是为此）。
    const isAttackAnim = state === 'attacking'
      || state === 'secondAttackStatus'
      || String(state ?? '').startsWith('attack_');
    let fi = (shouldLoopUnitAnimation(state, anim) && !isAttackAnim)
      ? (Math.floor(clock / frameDur) % effFrames)
      : Math.min(effFrames - 1, Math.max(0, Math.floor(clock / frameDur)));
    if (state === 'death' && unit._rebirthUntil > engine.time) {
      const forwardEnd = Number.isFinite(Number(unit._deathForwardUntil))
        ? Number(unit._deathForwardUntil)
        : Number(unit._deathUntil);
      const startedAt = Number(unit._deathAnimStartedAt) || 0;
      if (engine.time <= forwardEnd) {
        const progress = Math.max(0, Math.min(1, (engine.time - startedAt) / Math.max(0.001, forwardEnd - startedAt)));
        fi = Math.min(effFrames - 1, Math.floor(progress * effFrames));
      } else {
        const reverseProgress = Math.max(0, Math.min(1,
          (engine.time - forwardEnd) / Math.max(0.001, unit._rebirthUntil - forwardEnd)));
        fi = Math.max(0, Math.min(effFrames - 1, Math.floor((1 - reverseProgress) * (effFrames - 1))));
      }
    }
    // 2026-10-10（玩家反馈「以前好久版本前蘑菇仙人下面的小蘑菇还会不灵不灵地动」）：
    // 这里原来有一句 `if (shouldHoldMushroomIdleFrame(unit, engine, state)) fi = 0;` ——
    // 蘑菇仙人(58)在「场上没有可攻击目标」时会被**冻在 idle 第 0 帧**，于是它脚边那窝小蘑菇
    // 就不再一闪一闪了。按要求恢复：idle 一直播（该素材 default 本来就有 50 帧 / 10.8fps）。
    // 顺带把那个已经没人用的判定函数删掉了（性能影响可忽略：一个单位 10.8fps）。
    // 2026-09-12：**停在指定帧**（怪物吸尘器 34 消化中要保持"吃撑鼓起来"的姿态）。
    // 只对该状态生效，其它状态不受影响。
    if (unit._animHoldFrameState === state && Number.isFinite(Number(unit._animHoldFrame))) {
      fi = Math.min(effFrames - 1, Math.max(0, Math.round(Number(unit._animHoldFrame))));
    }

    const fr = anim.frames[fi];
    const source = frameSource(pack, state, fi, key);
    if (!source?.frame) return false;
    const flying = isEffectivelyFlying(unit);
    const isAerialPack = !!pack.meta.flying;
    const useFullFrame = !source.packed && (
      isAerialPack
      || (state === 'attacking' && FULL_FRAME_ATTACK_RES.has(resNum(unit)))
    );
    // 攻击状态中心锚定(下方 dx 处理)：逐帧边界保留攻击动作，单位中心不漂移
    const attackAnchor = state === 'attacking';
    // 攻击动画固定绘制窗口(uniformBounds)：攻击时单位完全不动，动作靠帧内像素变化
    // (猫妖祭祀/近战突进弹回问题：之前逐帧 bounds 造成出手帧位移)
    const drawBounds = attackAnchor && pack.meta.uniformBounds && !useFullFrame
      ? pack.meta.uniformBounds
      : getDrawBounds(pack, state, fi, { fullFrame: useFullFrame });
    if (!drawBounds) return false;

    const fw = pack.meta.frameW;
    const fh = pack.meta.frameH;
    // 裁切框只决定从图集中取哪些像素，不允许参与角色缩放。
    // 所有状态始终使用动画包的固定显示边界，避免攻击前后体积变化。
    const scaleBounds = pack.meta.uniformBounds ?? {
      left: 0, top: 0, right: fw - 1, bottom: fh - 1,
    };

    const srcX = source.frame.x + drawBounds.left - source.originX;
    const srcY = source.frame.y + drawBounds.top - source.originY;
    const srcW = drawBounds.right - drawBounds.left + 1;
    const srcH = drawBounds.bottom - drawBounds.top + 1;

    const scaleW = scaleBounds.right - scaleBounds.left + 1;
    const scaleH = scaleBounds.bottom - scaleBounds.top + 1;
    const boost = pack.meta.scaleBoost ?? 1.12;
    const margin = flying ? 0.94 : 0.98;
    const scale = Math.min(boxW / scaleW, boxH / scaleH) * margin * boost;
    const dw = srcW * scale;
    const dh = srcH * scale;
    const stableLeft = boxX + (boxW - scaleW * scale) / 2;
    const stableTop = boxY + (boxH - scaleH * scale) / 2;
    // 攻击状态中心锚定：动作帧左右延伸保留(攻击可见)，但单位中心不漂移(不晃动)
    let dx;
    if (attackAnchor) {
      dx = resolveStableAttackFrameX({
        stableLeft,
        scaleBounds,
        frameW: fw,
        sourceWidth: srcW,
        scale,
        flipX,
        useFullFrame,
      });
    } else {
      dx = stableLeft + (drawBounds.left - scaleBounds.left) * scale;
    }
    const footAnchored = footY != null || FOOT_ANCHOR_RES.has(resNum(unit));
    // 2026-10-11：把是否攻击姿态传下去 —— 待机与攻击用不同偏移（西瓜太郎浮空 vs 攻击错位）
    const offsetY = drawOffsetYForUnit(unit, boxH, { footAnchored, flying, attacking: Boolean(attackAnchor) });
    const footPad = pack.meta.footOpaqueInset ?? 0;
    // 攻击状态 y 也锚定：动作帧上下起伏不再让底座整体位移(花生/小麦等底座弹回)
    let dy;
    if (attackAnchor) {
      dy = stableTop + offsetY;
    } else {
      dy = stableTop + (drawBounds.top - scaleBounds.top) * scale + offsetY;
    }
    if (footY != null && (isAerialPack || !flying)) {
      const footFrac = resolveFootFrac(pack, state) ?? 0.9;
      // drawFootY 是相对完整帧的脚点，不能乘裁切后的高度。
      dy = footY - footFrac * fh * scale + drawBounds.top * scale
        + offsetY + footPad * scale;
    }

    let alpha = 1;
    if (unit._spawnFadeStart != null && unit._spawnFadeDur) {
      alpha = Math.min(1, Math.max(0, (engine.time - unit._spawnFadeStart) / unit._spawnFadeDur));
      if (alpha <= 0) return false;
    }

    // 完整帧可能超出画布顶部/左缘(lane0/col0 的蘑菇法杖/法阵)：
    // 非基地单位仍 clamp 进画布；攻击基地时保持统一锚点，允许动作自然伸出边缘，避免回弹。
    if (!Number.isFinite(dx)) dx = boxX;
    if (!Number.isFinite(dy)) dy = boxY;
    // The battlefield has visual overscan. Clamping to logical zero detaches
    // idle sprites from their pedestals and makes them jump on attack.
    const anchorOffsetX = resolveFrameAnchorOffset(unit.res, state, fr, flipX);
    const shiftedDx = dx + anchorOffsetX * scale;

    const transformOrFade = flipX || alpha !== 1;
    if (transformOrFade) ctx.save();
    if (alpha !== 1) ctx.globalAlpha *= alpha;
    if (flipX) {
      ctx.transform(-1, 0, 0, 1, shiftedDx + dw, dy);
      drawFrameRegion(ctx, source.sheet, source.frame, srcX, srcY, srcW, srcH, 0, 0, dw, dh, drawStatusSpriteFrame);
    } else {
      drawFrameRegion(ctx, source.sheet, source.frame, srcX, srcY, srcW, srcH, shiftedDx, dy, dw, dh, drawStatusSpriteFrame);
    }
    if (transformOrFade) ctx.restore();
    return true;
  }
}

export const unitAnimPlayer = new UnitAnimPlayer();
if (typeof window !== 'undefined') window.__unitAnimPlayerForDiagnostics = unitAnimPlayer;
void loadSkipAnimRes();
