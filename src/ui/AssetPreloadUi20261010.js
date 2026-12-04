import { getBossById } from '../data/bossList.js';
import { App } from './App.js';
import { RoomView } from './RoomView.js';
import { authStore } from '../core/AuthStore.js';
import {
  ANIM_GROUPS,
  assetTotalBytes,
  isGroupPreloaded,
  preloadAssetGroups,
} from '../core/AssetPreloader20261010.js';

import { unitAnimPlayer } from '../battle/UnitAnimPlayer.js';
import { skillAnimPlayer } from '../battle/SkillAnimPlayer.js';

const LIGHT_GROUPS = ['parts'];
const PATCH_FLAG = Symbol.for('clbwz.assetPreloadUi20261010');
const BADGE_ID = 'asset-preload-badge';

const mb = (bytes) => `${(bytes / 1048576).toFixed(1)}MB`;

/* ---------------------------------- 登录界面预热 ---------------------------------- */

function startLoginPreloadBadge() {
  if (typeof document === 'undefined') return;
  let badge = document.getElementById(BADGE_ID);
  if (!badge) {
    badge = document.createElement('p');
    badge.id = BADGE_ID;
    badge.className = 'asset-preload-badge';
    document.body.append(badge);
  }
  const totalBytes = assetTotalBytes(LIGHT_GROUPS);
  const onProgress = (progress) => {
    if (!badge.isConnected) return;
    badge.textContent = `正在预加载资源 ${progress.percent}%（${progress.loaded + progress.failed}/${progress.total} · ${mb(totalBytes)}）`;
  };
  const load = () => preloadAssetGroups(LIGHT_GROUPS, { concurrency: 4, onProgress }).then(progress => {
    if (badge.isConnected) {
      if (progress.failed) {
        badge.textContent = `${progress.failed} 项资源未加载成功，点击重试`;
        badge.onclick = () => { badge.onclick = null; void load(); };
        return;
      }
      badge.textContent = `资源就绪（${mb(totalBytes)}）`;
      setTimeout(() => { if (badge.isConnected) badge.remove(); }, 1500);
    }
  });
  void load();
}

/* ---------------------------------- 房间加载界面 ---------------------------------- */

// Use the same players as the canvas so versioned sheets and decoded frames are reused.
function warmRoomDeck(view) {
  const bag = view.cardInventory?.getSlots?.() ?? [];
  const selected = view.deckSelect?._selected ?? [];
  const units = new Set();
  if (view.room?.mode === 'boss' && view.room.bossId) {
    const boss = getBossById(view.room.bossId);
    const card = boss && view.db?.getById(boss.cardId);
    if (card?.spriteRes != null) units.add(String(card.spriteRes));
  }
  for (const slot of selected) {
    const card = view.db?.getById(bag[slot]?.cardId);
    if (card?.spriteRes != null) units.add(String(card.spriteRes));
  }
  const skills = new Set((view.heroSkills?.getLoadout?.() ?? []).filter(Boolean));
  const jobs = [
    ...Array.from(units, res => () => unitAnimPlayer.preload([res])),
    ...Array.from(skills, id => () => skillAnimPlayer.preload([id])),
  ];
  if (!jobs.length) return;
  const roomId = view.room?.id;
  let next = 0;
  const worker = async () => {
    while (next < jobs.length && view.room?.id === roomId) {
      await jobs[next++]();
    }
  };
  // Keep room controls available even on a slow connection.
  return Promise.all([worker(), worker()]);
}

/* ---------------------------------- 安装 ---------------------------------- */

export function installAssetPreloadUi20261010() {
  if (globalThis[PATCH_FLAG]) return;
  globalThis[PATCH_FLAG] = true;

  // 登录界面：开始预热轻量资源（只在未登录、也就是登录页显示时挂进度徽标）
  const previousMount = App.prototype.mount;
  App.prototype.mount = function mountWithAssetWarmup(...args) {
    const result = previousMount.apply(this, args);
    try {
      if (!authStore.isLoggedIn()) startLoginPreloadBadge();
    } catch { /* 预热失败不影响登录 */ }
    return result;
  };

  const previousEnterRoom = RoomView.prototype.enterRoom;
  RoomView.prototype.enterRoom = function enterRoomWithAnimLoading(...args) {
    const result = previousEnterRoom.apply(this, args);
    void warmRoomDeck(this)?.catch(() => {});
    return result;
  };

  // 给控制台/排查留个入口
  if (typeof window !== 'undefined') {
    window.__assetPreload20261010 = () => ({
      lightDone: LIGHT_GROUPS.every(isGroupPreloaded),
      animDone: ANIM_GROUPS.every(isGroupPreloaded),
    });
  }
}
