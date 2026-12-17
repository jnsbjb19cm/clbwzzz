import { RoomView } from './RoomView.js';
import { GuildView } from './GuildView.js';

const PATCH_FLAG = Symbol.for('clbwz.lobbyLevelDigits20261216');
const SHEET_URL = new URL('../../resources/img/等级数字.png', import.meta.url).href;
const SHEET_W = 2172;
const SHEET_H = 724;
const BADGE_SCALE = 0.30;

// 新版等级数字素材：00-50 共 51 个成品徽章，[x0, y0, x1, y1] 为在 2172×724 图中的裁切框。
const BADGE_BOXES = Object.freeze({
  0:[338,11,519,106], 1:[527,12,691,106], 2:[698,12,864,106], 3:[872,11,1040,106], 4:[1045,11,1211,106],
  5:[1218,11,1387,106], 6:[1395,11,1564,106], 7:[1569,11,1734,106], 8:[1742,11,1911,106], 9:[1920,11,2090,106],
  10:[338,117,518,211], 11:[527,118,695,211], 12:[705,117,874,211], 13:[884,117,1054,211], 14:[1064,118,1234,210], 15:[1243,118,1421,211],
  16:[338,218,523,306], 17:[544,219,723,306], 18:[741,218,923,306], 19:[944,218,1125,306], 20:[1145,218,1325,306],
  21:[339,314,523,401], 22:[543,313,723,401], 23:[741,313,923,400], 24:[945,314,1127,400], 25:[1146,314,1330,401],
  26:[341,409,519,498], 27:[544,409,721,499], 28:[744,409,920,498], 29:[946,409,1123,498], 30:[1149,409,1328,499],
  31:[341,507,497,607], 32:[516,507,669,607], 33:[689,507,837,607], 34:[856,507,1005,606], 35:[1025,507,1176,606],
  36:[1197,507,1347,606], 37:[1365,507,1509,606], 38:[1529,507,1679,607], 39:[1700,507,1852,607], 40:[1874,505,2032,608],
  41:[338,612,498,719], 42:[516,612,669,719], 43:[685,612,838,719], 44:[854,612,1009,719], 45:[1025,613,1181,719],
  46:[1200,612,1356,718], 47:[1371,612,1517,718], 48:[1535,610,1690,718], 49:[1705,610,1864,718], 50:[1881,609,2041,718],
});

function clampLevel(level) {
  return Math.max(0, Math.min(50, Math.floor(Number(level) || 0)));
}

export function lobbyLevelStyle(level) {
  return clampLevel(level);
}

export function createLobbyLevelBadge(level, { scale = BADGE_SCALE, className = '' } = {}) {
  const lv = clampLevel(level);
  const [x0, y0, x1, y1] = BADGE_BOXES[lv] || BADGE_BOXES[0];
  const el = document.createElement('span');
  el.className = `lobby-level-badge${className ? ' ' + className : ''}`;
  el.dataset.level = String(lv);
  el.setAttribute('role', 'img');
  el.setAttribute('aria-label', `等级 ${lv}`);
  el.style.cssText = [
    'display:inline-block',
    `width:${((x1 - x0 + 1) * scale).toFixed(2)}px`,
    `height:${((y1 - y0 + 1) * scale).toFixed(2)}px`,
    'flex:0 0 auto',
    `background-image:url("${SHEET_URL}")`,
    'background-repeat:no-repeat',
    `background-size:${(SHEET_W * scale).toFixed(2)}px ${(SHEET_H * scale).toFixed(2)}px`,
    `background-position:${(-x0 * scale).toFixed(2)}px ${(-y0 * scale).toFixed(2)}px`,
    'image-rendering:auto',
  ].join(';');
  return el;
}

function decorateHeroLevel(root) {
  const el = root?.querySelector?.('#lobby-player-level');
  if (!el) return;
  const rawLevel = String(el.textContent || '').trim() || String(el.dataset.levelValue || '');
  const level = Math.max(0, Math.min(50, Math.floor(Number(rawLevel) || 0)));
  el.textContent = '';
  el.classList.add('lobby-level-badge-host');
  el.dataset.levelValue = String(level);
  el.setAttribute('aria-label', `等级 ${level}`);
  el.style.setProperty('display', 'inline-flex', 'important');
  el.style.setProperty('align-items', 'center', 'important');
  el.style.setProperty('justify-content', 'center', 'important');
  el.style.setProperty('vertical-align', 'middle', 'important');
  el.style.setProperty('line-height', '0', 'important');
  el.replaceChildren(createLobbyLevelBadge(level));
  const badge = el.closest?.('.lobby-hero b');
  if (badge) {
    badge.style.setProperty('display', 'inline-flex', 'important');
    badge.style.setProperty('align-items', 'center', 'important');
    badge.style.setProperty('gap', '4px', 'important');
    badge.style.setProperty('line-height', '1', 'important');
    badge.style.setProperty('height', 'auto', 'important');
    badge.style.setProperty('padding', '2px 10px', 'important');
  }
}

function decorateOnlineRoster(root) {
  const rows = root?.querySelectorAll?.('.hall-roster .online-player') || [];
  for (const row of rows) {
    const box = row.querySelector('b');
    if (!box || box.dataset.levelBadge === '1') continue;
    const level = Math.max(1, Math.floor(Number(box.textContent) || 1));
    box.textContent = '';
    box.dataset.levelBadge = '1';
    box.classList.add('online-player-level-badge');
    box.style.setProperty('display', 'inline-flex', 'important');
    box.style.setProperty('align-items', 'center', 'important');
    box.style.setProperty('justify-content', 'center', 'important');
    box.style.setProperty('justify-self', 'center', 'important');
    box.style.setProperty('width', 'auto', 'important');
    box.style.setProperty('height', 'auto', 'important');
    box.style.setProperty('min-width', '0', 'important');
    box.style.setProperty('padding', '0', 'important');
    box.style.setProperty('border', '0', 'important');
    box.style.setProperty('border-radius', '0', 'important');
    box.style.setProperty('background', 'none', 'important');
    box.style.setProperty('box-shadow', 'none', 'important');
    box.style.setProperty('-webkit-text-stroke', '0', 'important');
    box.style.setProperty('line-height', '0', 'important');
    box.style.setProperty('overflow', 'visible', 'important');
    box.append(createLobbyLevelBadge(level));
  }
}

function decorateGuildMembers(root) {
  const tables = root?.querySelectorAll?.('.reference-guild-members tbody tr') || [];
  for (const row of tables) {
    const cell = row.cells?.[2];
    if (!cell || cell.dataset.levelBadge === '1') continue;
    const level = Math.max(1, Math.floor(Number(cell.textContent) || 1));
    cell.textContent = '';
    cell.dataset.levelBadge = '1';
    cell.classList.add('guild-member-level-badge');
    cell.style.setProperty('text-align', 'center', 'important');
    cell.style.setProperty('line-height', '0', 'important');
    cell.style.setProperty('padding-top', '4px', 'important');
    cell.style.setProperty('padding-bottom', '4px', 'important');
    cell.append(createLobbyLevelBadge(level));
  }
}

export function installLobbyLevelDigits20261216() {
  if (globalThis[PATCH_FLAG]) return;
  globalThis[PATCH_FLAG] = true;

  const originalRenderPlayerInfo = RoomView.prototype.renderPlayerInfo;
  RoomView.prototype.renderPlayerInfo = function renderPlayerInfoWithBadge20261216(...args) {
    const result = originalRenderPlayerInfo.apply(this, args);
    try { decorateHeroLevel(this.root); } catch { /* 不影响大厅渲染 */ }
    return result;
  };

  const originalRoster = RoomView.prototype.refreshLobbyRoster;
  RoomView.prototype.refreshLobbyRoster = async function refreshLobbyRosterWithBadges20261216(...args) {
    const result = await originalRoster.apply(this, args);
    try {
      decorateHeroLevel(this.root);
      decorateOnlineRoster(this.root);
    } catch { /* 不影响在线名单 */ }
    return result;
  };

  if (GuildView?.prototype?.showMembers) {
    const originalShowMembers = GuildView.prototype.showMembers;
    GuildView.prototype.showMembers = async function showMembersWithBadges20261216(...args) {
      const result = await originalShowMembers.apply(this, args);
      try { decorateGuildMembers(this.root); } catch { /* 不影响公会成员表 */ }
      return result;
    };
  }
}