import { SmithyView } from './SmithyView.js';

const PATCH_FLAG = Symbol.for('clbwz.smithyStarCostPlacement20261216');

function cleanText(node) {
  return String(node?.textContent || '').replace(/\s+/g, ' ').trim();
}

/**
 * 升星页的金币消耗原来在左侧棕色框里。
 * 这里把同一份数据搬到卡牌正下方，并改成和提示行相同的 .smithy-meta 字体、颜色。
 */
export function placeSmithyStarCostUnderCard(root) {
  const host = root?.querySelector?.('.classic-smithy-screen')
    ?? (root?.matches?.('.classic-smithy-screen') ? root : null)
    ?? root?.closest?.('.classic-smithy-screen')
    ?? document.querySelector('.classic-smithy-screen');
  if (!host) return false;
  const center = host.querySelector('.starup-center');
  const card = center?.querySelector('.star-main-drop');
  if (!center || !card) return false;

  const source = host.querySelector('.starup-info .forge-price');
  let cost = center.querySelector('.starup-gold-cost');
  if (source) {
    const title = cleanText(source.querySelector('span')) || '本次消耗';
    const amount = cleanText(source.querySelector('strong')) || '—';
    const held = cleanText(source.querySelector('small'));
    const text = `${title} ${amount}${held ? ` · ${held}` : ''}`;
    if (!cost) {
      cost = document.createElement('p');
      cost.className = 'smithy-meta starup-gold-cost';
      card.insertAdjacentElement('afterend', cost);
    }
    cost.textContent = text;
    source.remove();
  }
  if (!cost) return false;
  if (card.nextElementSibling !== cost) card.insertAdjacentElement('afterend', cost);
  center.querySelectorAll('.starup-gold-cost').forEach((node) => {
    if (node !== cost) node.remove();
  });
  return true;
}

export function installSmithyStarCostPlacement20261216() {
  if (globalThis[PATCH_FLAG]) return;
  globalThis[PATCH_FLAG] = true;
  const original = SmithyView.prototype.renderBody;
  if (typeof original !== 'function') return;
  SmithyView.prototype.renderBody = function renderBodyWithStarCostPlacement20261216(...args) {
    const result = original.apply(this, args);
    try { placeSmithyStarCostUnderCard(args[0]); } catch { /* 不影响铁匠铺正常渲染 */ }
    return result;
  };
}