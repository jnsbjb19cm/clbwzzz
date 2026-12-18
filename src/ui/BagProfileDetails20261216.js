import { BagView } from './BagView.js';
import { authStore } from '../core/AuthStore.js';
import { getExpToNextLevel, PLAYER_LEVEL_CAP } from '../core/PlayerProgression.js';

const PATCH_FLAG = Symbol.for('clbwz.bagProfileDetails20261216');

/**
 * 背包经验的统一口径：
 * - need = 当前等级所需最大经验（升到下一级的本级上限）
 * - 前面所有等级经验总和 - 当前已有经验 = 累计升到下一级所需总经验 - 累计已有经验 = 下一级还需经验
 */
export function getBagExpBreakdown(player) {
  const level = Math.max(1, Math.min(PLAYER_LEVEL_CAP, Number(player?.level) || 1));
  const current = Math.max(0, Math.floor(Number(player?.exp) || 0));
  const maxLevel = level >= PLAYER_LEVEL_CAP;
  const need = maxLevel ? 0 : Math.max(0, Math.floor(getExpToNextLevel(level)));
  let previousLevelsTotal = 0;
  for (let lv = 1; lv < level; lv += 1) {
    previousLevelsTotal += Math.max(0, Math.floor(getExpToNextLevel(lv)));
  }
  const cumulativeCurrent = previousLevelsTotal + current;
  const cumulativeNext = previousLevelsTotal + need;
  const remain = Math.max(0, cumulativeNext - cumulativeCurrent);
  return { level, current, need, previousLevelsTotal, cumulativeCurrent, cumulativeNext, remain, maxLevel };
}

function resolvePlayerName(view) {
  const candidates = [
    view?.player?.nickname,
    authStore.snapshot?.profile?.nickname,
    authStore.user?.nickname,
    authStore.user?.username,
  ];
  for (const value of candidates) {
    const text = String(value ?? '').trim();
    if (text) return text;
  }
  return '玩家';
}

function decorateBagProfile(view, root) {
  if (!root?.querySelector) return;
  const name = resolvePlayerName(view);
  if (view?.player) view.player.nickname = name;
  const nameEl = root.querySelector('#bag-profile-name');
  if (nameEl) {
    const existing = String(nameEl.textContent || '');
    const prefix = /^昵称[\s\u3000:：]*/.exec(existing)?.[0] || '';
    nameEl.textContent = prefix ? `${prefix}${name}` : name;
    nameEl.title = name;
  }

  const expEl = root.querySelector('#bag-profile-exp');
  if (!expEl) return;
  const b = getBagExpBreakdown(view?.player);
  const { current, need, remain, cumulativeCurrent, cumulativeNext, maxLevel } = b;
  const percent = need > 0 ? Math.max(0, Math.min(100, 100 * current / need)) : 100;
  expEl.textContent = !maxLevel && need > 0 ? `${current} / ${need}` : '已满级';
  expEl.title = !maxLevel && need > 0
    ? `当前等级进度 ${current} / ${need}（当前等级所需最大经验 ${need}）；累计已有经验 ${cumulativeCurrent}，累计升到下一级需 ${cumulativeNext}，下一级还需 ${remain} 经验（${Math.round(percent)}%）`
    : '已达最高等级';
  expEl.style.setProperty('--progress', `${percent}%`);

  const parent = expEl.parentElement;
  if (!parent) return;
  let next = parent.querySelector('.bag-profile-exp-next');
  if (!next) {
    next = document.createElement('small');
    next.className = 'bag-profile-exp-next';
    expEl.insertAdjacentElement('afterend', next);
  }
  next.textContent = !maxLevel && need > 0 ? `下一级所需经验 ${need}（还需 ${remain}）` : '已达最高等级';
  next.style.cssText = 'display:block;margin:1px 0 0;font-size:clamp(8px,0.72vw,11px);line-height:1.12;font-weight:700;text-align:center;color:#3b4a1c;white-space:normal;overflow-wrap:anywhere;';
}

export function installBagProfileDetails20261216() {
  if (globalThis[PATCH_FLAG]) return;
  globalThis[PATCH_FLAG] = true;

  const originalRender = BagView.prototype.render;
  BagView.prototype.render = function renderWithProfileDetails20261216(root, ...args) {
    const result = originalRender.call(this, root, ...args);
    try { decorateBagProfile(this, root); } catch { /* 不影响背包渲染 */ }
    return result;
  };

  const originalRefresh = BagView.prototype.refresh;
  BagView.prototype.refresh = function refreshWithProfileDetails20261216(root, ...args) {
    const result = originalRefresh.call(this, root, ...args);
    try { decorateBagProfile(this, root); } catch { /* 不影响背包刷新 */ }
    return result;
  };
}