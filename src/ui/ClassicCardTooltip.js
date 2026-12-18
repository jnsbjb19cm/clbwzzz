import './ClassicCardTooltip.css';
import { gameSettings } from '../core/GameSettingsStore20260910.js';
import { calculateCardStats } from '../battle/CardStatFormula.js';
import { formatBattleAmount } from '../battle/BattleConfig.js';
import { formatCraftCardName, resolveCraftQuality } from '../core/constants.js';
import { wrapTooltipText } from './TooltipBitmapText.js';
const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));

export function classicCardTooltipMarkup(card, instance = {}) {
  const stars = Math.max(0, Math.min(12, Number(instance.star) || 0));
  const stats = calculateCardStats(card, instance.craftQuality ?? 1, stars, instance.attributeRoll);
  // 星级栏固定 12 个星位（每行 6 颗，共两行），0 星也显示完整的 12 个空位。
  const starCount = 12;
  const title = instance.customName || formatCraftCardName(instance.craftQuality ?? 1, card.name);
  const nameColor = resolveCraftQuality(instance.craftQuality ?? 1).color;
  const rawBinding = instance.isBound ?? instance.bound;
  // Legacy owned cards default to bound; catalogue previews have no instance.
  const bound = rawBinding == null ? instance.cardId != null : [true, 1, '1'].includes(rawBinding);
  const lines = value => wrapTooltipText(value).map(esc).join('<br>');
  const expires = instance.expiresAt ?? instance.expires_at;
  const expiry = expires ? `有效至：${new Date(expires).toLocaleDateString('zh-CN')}` : '永久有效';
  return `<div class="classic-tip-name" data-bitmap-text style="--tip-name-color:${nameColor}">${lines(`${title}[${card.quality}级卡]`)}</div>
    <div class="classic-tip-rating">
      <div class="classic-tip-stars" aria-label="${stars}星">${Array.from({length:starCount}, (_, i) => `<span class="${i < stars ? 'earned' : ''}">${i < stars ? '★' : '☆'}</span>`).join('')}</div>
      ${bound ? '<span class="classic-tip-bound">绑定</span>' : ''}
    </div>
    <div class="classic-tip-stats" data-bitmap-text>攻击:${esc(formatBattleAmount(stats.atk))}<br>生命:${esc(formatBattleAmount(stats.hp))}<br>冷却时间:${esc(formatBattleAmount(stats.cd))}秒</div>
    <div class="classic-tip-trait" data-bitmap-text>${lines(`特技:${card.trait || card.desc || '暂无'}`)}</div>
    <div class="classic-tip-lore" data-bitmap-text>描述:<br>${lines(card.intro || card.flavor || '暂无描述')}</div>
    <div class="classic-tip-expiry" data-bitmap-text>${lines(expiry)}</div>`;
}

export function renderClassicCardTooltip(tooltip, card, instance = {}) {
  tooltip.innerHTML = classicCardTooltipMarkup(card, instance);
}

export function installClassicCardTooltip(app) {
  if (app._classicTooltipInstalled) return;
  app._classicTooltipInstalled = true;
  const tip = document.createElement('aside');
  tip.className = 'classic-card-tooltip'; tip.id = 'classic-card-tooltip'; tip.hidden = true;
  tip.setAttribute('role', 'tooltip'); document.body.append(tip);
  let active = null, nativeTitle = null, tipSize = null;
  const hide = () => {
    if (active) {
      if (nativeTitle != null) active.setAttribute('title', nativeTitle);
      if (active.getAttribute('aria-describedby') === tip.id) active.removeAttribute('aria-describedby');
    }
    active = null; nativeTitle = null; tipSize = null; tip.hidden = true;
  };
  const position = event => {
    // Cache intrinsic size after render; pointermove only updates a composited transform.
    if (!tipSize) tipSize = {width: tip.offsetWidth, height: tip.offsetHeight};
    const {width, height} = tipSize;
    const x = event.clientX + 16 + width > innerWidth ? event.clientX - width - 12 : event.clientX + 16;
    tip.style.left = '0px';
    tip.style.top = '0px';
    tip.style.transform = `translate3d(${Math.max(8, Math.min(innerWidth - width - 8, x))}px, ${Math.max(8, Math.min(innerHeight - height - 8, event.clientY + 12))}px, 0)`;
  };
  const selectors = '.card-item[data-id],.card-bag-slot[data-index],.bag-card-slot[data-index],.smithy-pick-card[data-id]';
  document.addEventListener('pointerover', event => {
    if (!gameSettings.get('classicCardTooltip')) return;
    const cell = event.target.closest?.(selectors);
    if (!cell || cell === active) return;
    hide();
    const instance = cell.matches('.card-bag-slot,.bag-card-slot') ? app.cardInventory?.getSlots?.()[Number(cell.dataset.index)] : {};
    const card = app.db?.getById(instance?.cardId ?? cell.dataset.id);
    if (!card) return;
    active = cell; nativeTitle = cell.getAttribute('title'); cell.removeAttribute('title');
    cell.setAttribute('aria-describedby', tip.id);
    renderClassicCardTooltip(tip, card, instance); tipSize = null; tip.hidden = false; position(event);
  });
  document.addEventListener('pointermove', event => { if (active) position(event); });
  document.addEventListener('pointerout', event => { if (active && !active.contains(event.relatedTarget)) hide(); });
  document.addEventListener('pointerdown', hide);
  window.addEventListener('blur', hide);
  window.addEventListener('resize', () => { tipSize = null; }, {passive:true});
  document.addEventListener('scroll', hide, true);
  gameSettings.subscribe(key => { if (key === 'classicCardTooltip') hide(); });
}
