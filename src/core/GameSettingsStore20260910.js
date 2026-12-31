/**
 * 2026-09-10：客户端总设置（设置页里可调）。
 *
 * 之前一些开关只有各自页面里能改，或者干脆写死在代码里（比如图鉴未获得卡是否显示剪影、
 * 全屏技能特效缩放）。这里统一成一份可读写的设置，默认值集中声明，页面共用同一份数据。
 *
 * 存储位置：localStorage（离线也可用，登录状态下不覆盖服务端的音量/显示卡名设置）。
 */
export const GAME_SETTINGS_STORAGE_KEY = 'clbwz_game_settings_v1';

export const GAME_SETTINGS_DEFAULTS = Object.freeze({
  /** 图鉴：未获得的卡是否显示为剪影。默认关 —— 也就是正常显示立绘。 */
  gallerySilhouetteUnowned: false,
  classicCardTooltip: true,
  /** 2026-11-30（用户要求）：主城水流/猫头鹰等大厅动态动画**默认开启**（始终播放）。
   *  仍可在设置里改成「跟随系统动画设置」或「静止」；已选「静止」的老玩家不受影响。 */
  cityRiverMotion: 'play',
  lootMotion: 'play',
  levelUpMotion: 'system',
  smithyStarReveal: true,
  /** 全屏技能特效大小（1 = 铺满整个画布）。0.72 与代码默认值一致。 */
  fullscreenFxScale: 0.72,
  /** 画质预设：low / medium / high（选中后批量写入下面这些真实开关）。 */
  graphicsQuality: 'medium',
  /** 战斗内飘出伤害数字。默认关（与改动前的观感一致）。 */
  showDamageNumbers: false,
  /**
   * 2026-10-13 ：是否显示「普通 / 劣质」品质底座。
   * 默认关（= 不画）：劣质(1) / 普通(2) 的单位不画品质圆盘；精品(3) 及以上照常显示。
   */
  showLowQualityPedestal: false,
  /** 战斗内显示单位血条。默认开。 */
  showUnitHp: true,
  /** FPS / 性能面板。默认关。 */
  showPerfPanel: false,
  peanutMouthBullet: false,
  /** 极寒冰椰子精灵：暂时固定经典原版，切换入口已关闭。 */
  coconutSpriteMode: 'legacy',
  /** BGM 总开关；下面三个是各场景开关（战斗含 BOSS）。 */
  bgmEnabled: true,
  bgmCity: true,
  bgmRoom: true,
  bgmBattle: true,
  /**
   * 2026-10-09（）：大厅（主城）音乐用哪一首。
   * 'A' = resources/newsound/homehall.wav（新大厅曲，默认）
   * 'B' = 原来的主城音乐 /assets/sound/music/scene.mp3
   */
  lobbyMusic: 'A',
  /** 2026-10-09：首次进游戏时的「选择大厅音乐」弹窗是否已弹过（弹过不再弹）。 */
  lobbyMusicIntroSeen: false,
});

/** 画质预设可选值。 */
export const GRAPHICS_QUALITY_LEVELS = Object.freeze(['low', 'medium', 'high']);

/** 全屏特效缩放的可用区间，防止设置页拖出离谱数值。 */
export const FULLSCREEN_FX_SCALE_RANGE = Object.freeze({ min: 0.4, max: 1, step: 0.02 });

function clampFxScale(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return GAME_SETTINGS_DEFAULTS.fullscreenFxScale;
  return Math.max(FULLSCREEN_FX_SCALE_RANGE.min, Math.min(FULLSCREEN_FX_SCALE_RANGE.max, n));
}

function normalize(key, value) {
  if (key === 'cityRiverMotion' || key === 'lootMotion') return ['system', 'play', 'still'].includes(value) ? value : 'play';
  if (key === 'levelUpMotion') return ['system', 'full', 'soft'].includes(value) ? value : 'system';
  if (key === 'coconutSpriteMode') return 'legacy';
  if (key === 'fullscreenFxScale') return clampFxScale(value);
  if (key === 'graphicsQuality') {
    const raw = String(value ?? '');
    return GRAPHICS_QUALITY_LEVELS.includes(raw) ? raw : GAME_SETTINGS_DEFAULTS.graphicsQuality;
  }
  if (key === 'gallerySilhouetteUnowned' || key === 'classicCardTooltip') return Boolean(value);
  if (key === 'peanutMouthBullet' || key === 'showDamageNumbers' || key === 'showUnitHp' || key === 'showPerfPanel'
    || key === 'bgmEnabled' || key === 'bgmCity' || key === 'bgmRoom' || key === 'bgmBattle') {
    return value === true;
  }
  return value;
}

export class GameSettingsStore {
  constructor(storage = null) {
    this.storage = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
    this.listeners = new Set();
    this.values = { ...GAME_SETTINGS_DEFAULTS };
    this.load();
  }

  load() {
    try {
      const raw = this.storage?.getItem(GAME_SETTINGS_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return;
      for (const key of Object.keys(GAME_SETTINGS_DEFAULTS)) {
        if (key in parsed) this.values[key] = normalize(key, parsed[key]);
      }
    } catch {
      // 存储损坏时直接用默认值。
    }
  }

  save() {
    try {
      this.storage?.setItem(GAME_SETTINGS_STORAGE_KEY, JSON.stringify(this.values));
    } catch {
      // 隐私模式下写不进去也不影响本次会话。
    }
  }

  get(key) {
    if (!(key in GAME_SETTINGS_DEFAULTS)) return undefined;
    return this.values[key];
  }

  all() {
    return { ...this.values };
  }

  set(key, value) {
    if (!(key in GAME_SETTINGS_DEFAULTS)) return this.get(key);
    const next = normalize(key, value);
    if (this.values[key] === next) return next;
    this.values[key] = next;
    this.save();
    // 广播给运行时补丁（FPS 面板等）；用事件而不是 import，避免核心存储依赖 UI。
    try {
      if (typeof window !== 'undefined' && typeof CustomEvent === 'function') {
        window.dispatchEvent(new CustomEvent('clbwz:settings-changed', { detail: { key, value: next } }));
      }
    } catch {
      // 非浏览器环境忽略。
    }
    for (const listener of this.listeners) {
      try {
        listener(key, next, this.all());
      } catch {
        // 单个订阅者异常不影响其它订阅者。
      }
    }
    return next;
  }

  reset() {
    for (const key of Object.keys(GAME_SETTINGS_DEFAULTS)) this.set(key, GAME_SETTINGS_DEFAULTS[key]);
    return this.all();
  }

  subscribe(listener) {
    if (typeof listener !== 'function') return () => {};
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}

export const gameSettings = new GameSettingsStore();

/** 给不方便 import 单例的地方（如战斗渲染热路径）用的读取入口。 */
export function getGameSetting(key) {
  return gameSettings.get(key);
}
