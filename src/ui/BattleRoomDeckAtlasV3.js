import cardPartsUrl from '../../resources/img/cardParts.png?url';
import { DeckSelectView } from './DeckSelectView.js';
import { cardCategoryUrl } from './CardCategoryVisual.js';
import { fitCardPortraits } from './BattleHandPortrait.js';

const PATCH_FLAG = Symbol.for('clbwzzz.battleRoomDeckAtlasV3');
// 交给 Vite 管理这张图集：生产构建时会自动复制到 dist/assets 并生成正确 URL，
// 不再依赖 Nginx 单独映射 /resources/img/cardParts.png。
const ATLAS_URL = cardPartsUrl;
import { CARD_FUNCTION_FRAME_BY_LABEL } from '../data/cardFunctionIcon.js';

const ATLAS_SIZE = 1024;
let atlasPreloadPromise = null;

const FRAME_BY_LABEL = Object.freeze({
  ...CARD_FUNCTION_FRAME_BY_LABEL,   // 2026-10-11：新标签（远程攻击/近战攻击/防御/辅助/特殊效果）
  攻击: 'cardType_1',
  远程: 'cardType_1',
  防御: 'cardType_3',   // 防御改用盾形（原来占着刀 cardType_2，已让给近战）
  辅助: 'cardType_4',   // 辅助改用鼓（原来占着三角 cardType_3，已让给防御）
  陷阱: 'cardType_4',
  突击: 'cardType_5',
  主动: 'cardType_7',
});

const GRADE_COLORS = Object.freeze({
  1: '#d9ddd0',
  2: '#6fa552',
  3: '#5f92ad',
  4: '#9572a4',
  5: '#c7b94f',
});

function preloadAtlas() {
  if (atlasPreloadPromise) return atlasPreloadPromise;
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    atlasPreloadPromise = Promise.resolve(false);
    return atlasPreloadPromise;
  }

  // 在大厅/选卡 DOM 真正渲染前就要求浏览器拉取图集，避免首屏卡牌先裸底再补背景。
  if (!document.head.querySelector(`link[data-clbwz-card-atlas="${ATLAS_URL}"]`)) {
    const link = document.createElement('link');
    link.rel = 'preload';
    link.as = 'image';
    link.href = ATLAS_URL;
    link.setAttribute('fetchpriority', 'high');
    link.dataset.clbwzCardAtlas = ATLAS_URL;
    document.head.append(link);
  }

  atlasPreloadPromise = new Promise((resolve) => {
    const image = new Image();
    image.decoding = 'async';
    image.onload = () => resolve(true);
    image.onerror = () => resolve(false);
    image.src = ATLAS_URL;
    if (image.complete && image.naturalWidth > 0) resolve(true);
  });

  return atlasPreloadPromise;
}

function getFrame(view, name) {
  return view?._db?.atlases?.cardParts?.sprites?.find((frame) => frame.name === name) ?? null;
}

function atlasStyle(view, name) {
  const frame = getFrame(view, name);
  if (!frame) return '';
  const xRange = Math.max(1, ATLAS_SIZE - frame.width);
  const yRange = Math.max(1, ATLAS_SIZE - frame.height);
  return [
    `--atlas-url:url('${ATLAS_URL}')`,
    `--atlas-size-x:${((ATLAS_SIZE / frame.width) * 100).toFixed(5)}%`,
    `--atlas-size-y:${((ATLAS_SIZE / frame.height) * 100).toFixed(5)}%`,
    `--atlas-pos-x:${((frame.x / xRange) * 100).toFixed(5)}%`,
    `--atlas-pos-y:${((frame.y / yRange) * 100).toFixed(5)}%`,
  ].join(';');
}

function cardGrade(view, button) {
  const rawIndex = button.dataset.bagIdx ?? button.dataset.idx;
  const bagIndex = Number(rawIndex);
  const slot = Number.isInteger(bagIndex) ? view?._bagSlots?.[bagIndex] : null;
  const card = slot ? view?._db?.getById(slot.cardId) : null;
  const raw = Number(card?.quality ?? card?.card_quality ?? 1);
  return Math.max(1, Math.min(5, Number.isFinite(raw) ? raw : 1));
}

function decorateCardBackgrounds(view, root) {
  root?.querySelectorAll?.('.room-deck-ui-v3 .v3-drawer-card, .room-deck-ui-v3 .v3-deck-slot.filled').forEach((button) => {
    if (!(button instanceof HTMLElement)) return;
    const grade = cardGrade(view, button);
    const layer = button.querySelector('.v3-card-quality');
    if (!(layer instanceof HTMLElement)) return;
    const style = atlasStyle(view, `card_bg_${grade}`);
    if (!style) return;

    button.dataset.cardGrade = String(grade);
    button.classList.add('v3-card-grade-atlas');
    button.style.setProperty('--quality', GRADE_COLORS[grade]);
    layer.className = 'v3-card-quality v3-atlas-card-bg';
    layer.style.cssText = style;
  });
}

function decorateFunctionIcons(view, root) {
  root?.querySelectorAll?.('.room-deck-ui-v3 .v3-card-function').forEach((footer) => {
    const label = String(
      footer.getAttribute('title')
      ?? footer.querySelector('em')?.textContent
      ?? footer.getAttribute('aria-label')
      ?? '',
    ).trim();
    const frameName = FRAME_BY_LABEL[label] ?? 'cardType_1';
    const icon = footer.querySelector('i');
    if (!(icon instanceof HTMLElement)) return;
    const button = footer.closest('[data-bag-idx], [data-idx]');
    const bagIndex = Number(button?.dataset.bagIdx ?? button?.dataset.idx);
    const slot = Number.isInteger(bagIndex) ? view._cardInventory?.getSlots?.()?.[bagIndex] : null;
    const card = slot ? view._db?.getById(slot.cardId) : null;
    const iconUrl = cardCategoryUrl(card, frameName);
    icon.className = 'v3-card-function-icon v3-atlas-function-icon';
    icon.textContent = '';
    icon.setAttribute('aria-hidden', 'true');
    icon.dataset.categoryVisual = 'colored';
    icon.style.cssText = `--category-icon:url('${iconUrl}')`;
  });
}

function decorateAll(view, root) {
  if (!root) return;
  decorateCardBackgrounds(view, root);
  decorateFunctionIcons(view, root);
  fitCardPortraits(root, '.room-deck-ui-v3 img.v3-card-art');
}

export function installBattleRoomDeckAtlasV3() {
  if (globalThis[PATCH_FLAG]) return;
  globalThis[PATCH_FLAG] = true;

  // main.js 在 App.mount() 前安装补丁，因此这里会比房间卡牌渲染更早开始加载图集。
  void preloadAtlas();

  const previousDeck = DeckSelectView.prototype._renderDeckSlots;
  DeckSelectView.prototype._renderDeckSlots = function renderDeckSlotsWithAtlas(root) {
    const result = previousDeck.call(this, root);
    decorateAll(this, root.querySelector('#deck-slots-row'));
    return result;
  };

  const previousDrawer = DeckSelectView.prototype._renderDrawer;
  DeckSelectView.prototype._renderDrawer = function renderDrawerWithAtlas(root) {
    const result = previousDrawer.call(this, root);
    decorateAll(this, root.querySelector('#drawer-cards'));
    return result;
  };

  window.__verifyBattleRoomDeckAtlasV3 = () => ({
    enabled: true,
    atlasUrl: ATLAS_URL,
    atlasBundledByVite: !ATLAS_URL.startsWith('/resources/'),
    icons: document.querySelectorAll('.room-deck-ui-v3 .v3-atlas-function-icon').length,
    gradeBackgrounds: document.querySelectorAll('.room-deck-ui-v3 .v3-atlas-card-bg').length,
    gradeSix: document.querySelectorAll('.room-deck-ui-v3 [data-card-grade="6"]').length,
  });
}
