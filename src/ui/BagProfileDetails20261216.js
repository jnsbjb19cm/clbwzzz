import { BagView } from './BagView.js';
import { authStore } from '../core/AuthStore.js';
import { getExpToNextLevel, PLAYER_LEVEL_CAP } from '../core/PlayerProgression.js';

const PATCH_FLAG = Symbol.for('clbwz.bagProfileDetails20261216');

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
  const level = Math.max(1, Math.min(PLAYER_LEVEL_CAP, Number(view?.player?.level) || 1));
  const current = Math.max(0, Math.floor(Number(view?.player?.exp) || 0));
  const need = level >= PLAYER_LEVEL_CAP ? 0 : Math.max(0, Math.floor(getExpToNextLevel(level)));
  const percent = need > 0 ? Math.max(0, Math.min(100, 100 * current / need)) : 100;
  expEl.textContent = need > 0 ? `${current} / ${need}` : '已满级';
  expEl.title = need > 0
    ? `当前经验 ${current}，下一级所需经验 ${need}，还需 ${Math.max(0, need - current)} 经验升级（${Math.round(percent)}%）`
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
  next.textContent = need > 0 ? `下一级所需经验 ${need}` : '已达最高等级';
  next.style.cssText = 'display:block;margin:1px 0 0;font-size:clamp(9px,0.8vw,12px);line-height:1.15;font-weight:700;text-align:center;color:#3b4a1c;white-space:nowrap;';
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