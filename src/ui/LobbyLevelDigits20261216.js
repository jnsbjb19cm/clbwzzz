import { RoomView } from './RoomView.js';

const PATCH_FLAG = Symbol.for('clbwz.lobbyLevelDigits20261216');
const SHEET_URL = new URL('../../resources/img/等级数字.png', import.meta.url).href;
const SHEET_W = 1774;
const SHEET_H = 887;
const DIGIT_SCALE = 0.26;

// 5 种风格的数字，对应素材图 5 条数字行；每条包含 0-9 的精确裁切框。
// 顺序：1 木牌绿叶 / 2 金框绿叶 / 3 紫花金框 / 4 蓝金框 / 5 蓝翼徽章。
const STYLE_INFO = Object.freeze({
  1: Object.freeze({ y0: 212, y1: 321, x: [[92,199],[276,362],[449,549],[618,725],[778,879],[949,1049],[1114,1209],[1277,1364],[1433,1532],[1591,1685]] }),
  2: Object.freeze({ y0: 340, y1: 452, x: [[71,199],[262,367],[431,553],[598,724],[766,886],[924,1049],[1092,1213],[1262,1365],[1413,1538],[1576,1691]] }),
  3: Object.freeze({ y0: 469, y1: 582, x: [[79,206],[266,365],[431,551],[608,723],[764,886],[924,1046],[1093,1218],[1261,1365],[1417,1539],[1583,1696]] }),
  4: Object.freeze({ y0: 599, y1: 710, x: [[73,207],[262,373],[428,558],[605,722],[764,885],[935,1053],[1095,1219],[1259,1365],[1417,1539],[1574,1700]] }),
  5: Object.freeze({ y0: 732, y1: 864, x: [[58,203],[239,373],[416,560],[582,723],[751,890],[919,1055],[1082,1223],[1249,1386],[1408,1547],[1570,1712]] }),
});

/** 等级 → 数字风格。范围按当前需求先排一版，后续只需改这里。 */
export function lobbyLevelStyle(level) {
  const lv = Math.max(0, Math.floor(Number(level) || 0));
  if (lv <= 9) return 1;    // 0-9
  if (lv <= 12) return 3;   // 10-12
  if (lv <= 16) return 4;   // 13-16
  if (lv <= 29) return 2;   // 17-29
  if (lv <= 35) return 5;   // 30-40 前段（0-5）
  if (lv < 40) return 4;    // 36-39
  return 5;                 // 40-50（及满级后）
}

function makeDigit(digit, style) {
  const row = STYLE_INFO[style] || STYLE_INFO[1];
  const [x0, x1] = row.x[digit] || row.x[0];
  const w = (x1 - x0 + 1) * DIGIT_SCALE;
  const h = (row.y1 - row.y0 + 1) * DIGIT_SCALE;
  const el = document.createElement('i');
  el.className = 'lobby-level-digit';
  el.dataset.digit = String(digit);
  el.setAttribute('aria-hidden', 'true');
  el.style.cssText = [
    'display:inline-block',
    `width:${w.toFixed(2)}px`,
    `height:${h.toFixed(2)}px`,
    'flex:0 0 auto',
    `background-image:url("${SHEET_URL}")`,
    'background-repeat:no-repeat',
    `background-size:${(SHEET_W * DIGIT_SCALE).toFixed(2)}px ${(SHEET_H * DIGIT_SCALE).toFixed(2)}px`,
    `background-position:${(-x0 * DIGIT_SCALE).toFixed(2)}px ${(-row.y0 * DIGIT_SCALE).toFixed(2)}px`,
    'image-rendering:auto',
  ].join(';');
  return el;
}

export function decorateLobbyLevelElement(el) {
  if (!el) return false;
  const level = Math.max(0, Math.floor(Number(el.textContent) || 0));
  const style = lobbyLevelStyle(level);
  const number = String(level);
  el.textContent = '';
  el.classList.add('lobby-level-digits');
  el.dataset.levelStyle = String(style);
  el.dataset.levelValue = number;
  el.setAttribute('aria-label', `等级 ${number}`);
  el.style.setProperty('display', 'inline-flex', 'important');
  el.style.setProperty('align-items', 'center', 'important');
  el.style.setProperty('justify-content', 'center', 'important');
  el.style.setProperty('gap', '1px', 'important');
  el.style.setProperty('vertical-align', 'middle', 'important');
  el.style.setProperty('line-height', '0', 'important');
  for (const char of number) {
    el.append(makeDigit(Number(char) || 0, style));
  }
  // 新的游戏大厅里，等级数字放在 .lobby-hero b 的胶囊框中。
  const badge = el.closest?.('.lobby-hero b');
  if (badge) {
    badge.style.setProperty('display', 'inline-flex', 'important');
    badge.style.setProperty('align-items', 'center', 'important');
    badge.style.setProperty('gap', '4px', 'important');
    badge.style.setProperty('line-height', '1', 'important');
    badge.style.setProperty('height', 'auto', 'important');
    badge.style.setProperty('padding', '2px 12px', 'important');
  }
  return true;
}

export function installLobbyLevelDigits20261216() {
  if (globalThis[PATCH_FLAG]) return;
  globalThis[PATCH_FLAG] = true;
  const original = RoomView.prototype.renderPlayerInfo;
  if (typeof original !== 'function') return;
  RoomView.prototype.renderPlayerInfo = function renderPlayerInfoWithLevelDigits20261216(...args) {
    const result = original.apply(this, args);
    try {
      decorateLobbyLevelElement(this.root?.querySelector?.('#lobby-player-level'));
    } catch { /* 不影响大厅渲染 */ }
    return result;
  };
}