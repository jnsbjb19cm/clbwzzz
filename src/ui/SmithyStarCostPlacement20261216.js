import { SmithyView } from './SmithyView.js';
import { resolveCraftQuality } from '../core/constants.js';

const PATCH_FLAG = Symbol.for('clbwz.smithyStarCostPlacement20261216');
const WALLET_STYLE_ID = 'smithy-wallet-icons-20261217';
const GOLD_ICON_URL = new URL('../../resources/img/activity-icon-gold.png', import.meta.url).href;
const GEM_ICON_URL = new URL('../../resources/img/activity-icon-diamond.png', import.meta.url).href;

function cleanText(node) {
  return String(node?.textContent || '').replace(/\s+/g, ' ').trim();
}

function ensureSmithyWalletIconStyle() {
  if (document.getElementById(WALLET_STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = WALLET_STYLE_ID;
  style.textContent = `
    .classic-smithy-screen .smithy-wallet > span { display:inline-flex!important; align-items:center!important; gap:.32em!important; }
    .classic-smithy-screen .smithy-wallet .smithy-wallet-icon { display:inline-block!important; width:1.2em!important; height:1.2em!important; flex:0 0 auto!important; background-position:center!important; background-size:contain!important; background-repeat:no-repeat!important; filter:drop-shadow(0 2px 2px rgba(3,26,44,.78)); }
    .classic-smithy-screen .smithy-wallet .smithy-wallet-icon-gold { background-image:url("${GOLD_ICON_URL}")!important; }
    .classic-smithy-screen .smithy-wallet .smithy-wallet-icon-gem { background-image:url("${GEM_ICON_URL}")!important; }
    /* 铁匠铺材料加工页的宝石图标：保持 543:724 原比例并稍微加高，避免被方框横向拉伸。 */
    .classic-smithy-screen .anvil .combine-art .smithy-material-art[data-smithy-art="gem"],
    .classic-smithy-screen .anvil .combine-options .smithy-material-art[data-smithy-art="gem"] { width:min(4.65cqw,8.25cqh)!important; height:min(6.2cqw,11cqh)!important; background-size:400% 100%!important; }
    .classic-smithy-screen .anvil-powder .smithy-material-art[data-smithy-art="gem"] { width:auto!important; height:100%!important; aspect-ratio:543 / 724!important; flex:0 0 auto!important; background-size:400% 100%!important; }
    .classic-smithy-screen .anvil-details .last-craft-name { font-weight:700; text-shadow:0 1px 2px rgba(0,0,0,.55); }
  `;
  document.head.append(style);
}

/** 铁匠铺资源栏：金币 / 钻石由文字标签改成图标，数值与 #smithy-gold/#smithy-gem 保持不变。 */
export function decorateSmithyWallet(root) {
  const host = root?.querySelector?.('.classic-smithy-screen')
    ?? (root?.matches?.('.classic-smithy-screen') ? root : null)
    ?? root?.closest?.('.classic-smithy-screen')
    ?? document.querySelector('.classic-smithy-screen');
  const wallet = host?.querySelector('.smithy-wallet');
  if (!wallet) return false;
  ensureSmithyWalletIconStyle();
  const spans = [...wallet.querySelectorAll(':scope > span')];
  for (const span of spans) {
    const amount = span.querySelector('b');
    if (!amount) continue;
    const type = amount.id === 'smithy-gem' || /钻石/.test(span.textContent) ? 'gem' : 'gold';
    const label = type === 'gem' ? '钻石' : '金币';
    for (const node of [...span.childNodes]) {
      if (node.nodeType === Node.TEXT_NODE) node.remove();
      else if (node.nodeType === Node.ELEMENT_NODE && node !== amount && !node.classList.contains('smithy-wallet-icon')) node.remove();
    }
    if (!span.querySelector('.smithy-wallet-icon')) {
      const icon = document.createElement('i');
      icon.className = `smithy-wallet-icon smithy-wallet-icon-${type}`;
      icon.setAttribute('role', 'img');
      icon.setAttribute('aria-label', label);
      span.insertBefore(icon, amount);
    }
    span.classList.add('smithy-wallet-entry');
    span.setAttribute('aria-label', `${label} ${cleanText(amount)}`);
    span.title = label;
  }
  wallet.dataset.walletIcons = '1';
  return true;
}

/** 上次制作：按制作品质给卡名上色（普通/精良/优秀/完美）。 */
export function paintLastCraftQuality(view, root) {
  const host = root?.querySelector?.('.classic-smithy-screen')
    ?? (root?.matches?.('.classic-smithy-screen') ? root : null)
    ?? root?.closest?.('.classic-smithy-screen')
    ?? document.querySelector('.classic-smithy-screen');
  const details = host?.querySelector('.anvil-details');
  const last = view?.lastCraftResult;
  if (!details || !last) return false;
  if (!String(details.textContent || '').includes('上次制作')) return false;
  const displayName = String(last.displayName ?? last.cardName ?? '').trim();
  if (!displayName) return false;
  const quality = last.craftQualityInfo?.name ? last.craftQualityInfo : resolveCraftQuality(last.craftQuality);
  const color = String(quality?.color || '#fefefe');
  details.textContent = '上次制作 · ';
  const label = document.createElement('span');
  label.className = 'last-craft-name';
  label.style.color = color;
  label.textContent = displayName;
  details.append(label);
  details.title = displayName;
  return true;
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
    try {
      decorateSmithyWallet(args[0]);
      placeSmithyStarCostUnderCard(args[0]);
      paintLastCraftQuality(this, args[0]);
    } catch { /* 不影响铁匠铺正常渲染 */ }
    return result;
  };
}