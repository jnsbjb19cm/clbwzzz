import './ForgeBench.css';
import { cardCategoryUrl } from './CardCategoryVisual.js';
import { usesFoodCost } from '../battle/BattleConfig.js';
import { smithyFee } from '../core/SmithyFees.js';
import { showSmithyStar } from './SmithyStarReveal.js';
import {
  formatCraftCardName,
  resolveCraftQuality,
} from '../core/constants.js';
import { CraftStateStore } from '../core/CraftStateStore.js';
import { CardCraftSystem } from '../systems/CardCraftSystem.js';
// 2026-10-10：造卡材料数量直接读配置（原来界面写死「宝石 x2」，而 craftRules 里其实是 3，两边对不上）。
import craftRules from '../data/craftRules.json';

const CRAFT_NEED = craftRules.materialsPerCraft;
import { CardStrengthenSystem } from '../systems/CardStrengthenSystem.js';
import { REVERSE_CARD_ID, StarUpgradeSystem, MAX_CARD_STAR } from '../systems/StarUpgradeSystem.js';
import { CardDecomposeSystem } from '../systems/CardDecomposeSystem.js';
import { MaterialCombineSystem } from '../systems/MaterialCombineSystem.js';
import { audio } from '../core/AudioManager.js';
import { bindClassicChat, classicBroadcastMarkup, classicChatMarkup } from './ClassicCityChrome.js';
import { itemIconMarkup } from './ItemIcon.js';
import {
  getCraftMaterialSprite,
  getCraftMaterialSpriteStyle,
  SMITHY_MATERIAL_ART,
} from './SmithyMaterialArtwork.js';

/**
 * 强化粉图标等级 = **实际要消耗的那一级粉**（道具 10001~10005 → 1~5 级）。
 * 2026-10-09 修：原来这里用 Math.min(4, star + 1) 按星数选图标 —— 0 星永远显示 1 级粉，
 * 而且 5 级粉被封在 4 级。粉的等级由卡牌等级(品质)决定，与星数无关。
 */
export function powderTierOfItem(itemId) {
  const id = Number(itemId);
  if (id >= 10001 && id <= 10005) return id - 10000;
  return Math.max(1, Math.min(5, Number(itemId) || 1));
}

function renderSmithyMaterialArt(type, level = 1, className = '') {
  // 强化粉可到 5 级；其余材料最高 4 级。
  const maxTier = type === 'powder' ? 5 : 4;
  const tier = Math.max(1, Math.min(maxTier, Number(level) || 1));
  if (type === 'powder') {
    // 强化粉改用 items.png 图集里的 10001~10005 独立图标（与背包/奖励一致）。
    // powder.png 只有 4 格（1~4 级，没有第 5 格），所以不再用那张图。
    const size = String(className).includes('large') ? 72 : 42;
    return '<span class="smithy-material-art ' + className + '" data-smithy-art="powder" data-tier="' + tier
      + '">' + itemIconMarkup(10000 + tier, size) + '</span>';
  }
  if (type === 'gem') {
    const sprite = getCraftMaterialSprite(50010 + tier);
    const rect = [sprite.x, sprite.y, sprite.width, sprite.height].join(',');
    return '<span class="smithy-material-art ' + className + '" data-smithy-art="gem" data-tier="'
      + tier + '" data-sprite-rect="' + rect + '" style="'
      + getCraftMaterialSpriteStyle(sprite) + '"></span>';
  }
  const individual = SMITHY_MATERIAL_ART[type];
  if (Array.isArray(individual)) {
    const src = individual[Math.min(tier, individual.length) - 1];
    if (!src) return '';
    return '<span class="smithy-material-art ' + className + '" data-smithy-art="' + type
      + '" data-tier="' + tier + '"><img src="' + src + '" alt="" /></span>';
  }
  if (!individual) return '';
  const offset = ((tier - 1) / 3) * 100;
  const style = 'background-image:url(' + individual + ');background-size:400% 100%;background-position:' + offset + '% 50%';
  return '<span class="smithy-material-art ' + className + '" data-smithy-art="' + type
    + '" data-tier="' + tier + '" style="' + style + '"></span>';
}

const TABS = [
  { id: 'craft', label: '造卡' },
  { id: 'strengthen', label: '强化' },
  { id: 'material', label: '加工' },
  { id: 'decompose', label: '拆解' },
];

const MAT_TYPES = [
  { id: 'parchment', label: '羊皮纸' },
  { id: 'gem', label: '宝石' },
  { id: 'charm', label: '保护符' },
  { id: 'powder', label: '强化粉' },
];

import { SMITHY_RULES, SMITHY_GUIDES } from '../data/SmithyRuleMapper.js';

/** 铁匠铺里带滚动条的容器；renderBody 重绘后要把滚动位置放回同一批元素上。 */
const SMITHY_SCROLL_SELECTORS = Object.freeze([
  '.smithy-card-pick-grid',
  '.smithy-card-catalogue',
  '.smithy-decompose-readout',
  '.starup-card-list',
  '.smithy-material-chain',
  '.smithy-material-catalog',
]);

function captureSmithyScroll(root) {
  const state = new Map();
  for (const selector of SMITHY_SCROLL_SELECTORS) {
    root.querySelectorAll(selector).forEach((element, index) => {
      if (!element.scrollTop && !element.scrollLeft) return;
      state.set(`${selector}#${index}`, { top: element.scrollTop, left: element.scrollLeft });
    });
  }
  return state;
}

function restoreSmithyScroll(root, state) {
  if (!state?.size) return;
  for (const [key, value] of state) {
    const [selector, index] = key.split('#');
    const element = root.querySelectorAll(selector)[Number(index)];
    if (!element) continue;
    if (element.scrollTop !== value.top) element.scrollTop = value.top;
    if (element.scrollLeft !== value.left) element.scrollLeft = value.left;
  }
}

export class SmithyView {
  constructor(db, itemDb, inventory, cardInventory, player, { onPlayerUpdate, onQuestEvent, initialTab, initialCardIndex } = {}) {
    this.db = db;
    this.itemDb = itemDb;
    this.inventory = inventory;
    this.cardInventory = cardInventory;
    this.player = player;
    this.onPlayerUpdate = onPlayerUpdate;
    this.onQuestEvent = onQuestEvent;
    this.tab = initialTab === 'starup' ? 'strengthen' : (initialTab ?? 'craft');
    this.craftState = new CraftStateStore();
    this.craftSys = new CardCraftSystem(db, itemDb.craftRegistry);
    this.strengthenSys = new CardStrengthenSystem(db);
    this.starUpgradeSys = new StarUpgradeSystem(db, inventory, cardInventory);
    this.decomposeSys = new CardDecomposeSystem(db, itemDb.craftRegistry);
    this.materialSys = new MaterialCombineSystem(itemDb.craftRegistry);
    this.targetCardId = this.craftSys.getCraftableCards()[0]?.id ?? null;
    this.cardIndex = initialCardIndex ?? -1;
    this._starMainIdx = this.tab === 'strengthen' ? this.cardIndex : -1;
    this._starConsecFails = 0;
    this._starCharmId = null;
    this.useCharm = false;
    this.useDna = false;
    this.useClover = false;
    this.matType = 'gem';
    this.matFromLevel = 1;
    // 一键分解开关：默认关闭，避免误触批量分解。
    this.decomposeEnabled = false;
  }

  render(root) {
    root.innerHTML = `
      <div class="page smithy-page jungle-smithy-forge classic-smithy-screen">
        ${classicBroadcastMarkup(['铁匠铺开放中：选择上方木牌进行造卡、强化、加工或拆解。'])}
        <header class="smithy-header">
          <div><h1>铁匠铺</h1><p class="smithy-hint">炼造与强化中心</p></div>
          <button type="button" class="smithy-help" aria-label="帮助">?</button>
          <div class="smithy-wallet" aria-label="炼造资源"><span>金币 <b id="smithy-gold"></b></span><span>钻石 <b id="smithy-gem"></b></span></div>
        </header>
        <div class="smithy-tabs">
          ${TABS.map((t) => `<button type="button" class="smithy-tab" data-tab="${t.id}">${t.label}</button>`).join('')}
        </div>
        <aside class="smithy-guide" aria-live="polite"></aside>
        <div id="smithy-body" class="smithy-body"></div>
        ${classicChatMarkup()}
        <button type="button" class="classic-recharge-btn smithy-stone-btn">钻石储值</button>
        <p id="smithy-toast" class="bag-toast hidden"></p>
      </div>
    `;
    root.querySelector('.classic-smithy-screen')?.insertAdjacentHTML('beforeend', `
      <div class='smithy-rules-dialog hidden' role='dialog' aria-modal='true' aria-labelledby='smithy-rules-title'>
        <section class='smithy-rules-card'>
          <button type='button' data-close-smithy-rules aria-label='\u5173\u95ed'>\u00d7</button>
          <h2 id='smithy-rules-title'></h2>
          <ol data-smithy-rule-list></ol>
        </section>
      </div>
    `);
    bindClassicChat(root);
    root.querySelector('.smithy-help')?.addEventListener('click', () => this.openRulesDialog(root));
    root.querySelector('[data-close-smithy-rules]')?.addEventListener('click', () => this.closeRulesDialog(root));
    root.querySelector('.smithy-rules-dialog')?.addEventListener('click', (event) => {
      if (event.target === event.currentTarget) this.closeRulesDialog(root);
    });
    root.querySelectorAll('.smithy-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        audio.playSfx('click');
        this.tab = btn.dataset.tab;
        root.querySelector('#smithy-toast')?.classList.add('hidden');
        this.renderBody(root);
      });
    });
    this.renderBody(root);
  }

  openRulesDialog(root) {
    const dialog = root.querySelector('.smithy-rules-dialog');
    const rules = SMITHY_RULES[this.tab] ?? SMITHY_RULES.craft;
    const title = TABS.find((tab) => tab.id === this.tab)?.label ?? '';
    if (!dialog) return;
    dialog.dataset.ruleCount = String(rules.length);
    dialog.querySelector('#smithy-rules-title').textContent = title + '\u5b8c\u6574\u89c4\u5219';
    dialog.querySelector('[data-smithy-rule-list]').innerHTML = rules.map((rule) => `<li>${rule}</li>`).join('');
    dialog.classList.remove('hidden');
  }

  closeRulesDialog(root) {
    root.querySelector('.smithy-rules-dialog')?.classList.add('hidden');
  }

  renderBody(root) {
    // 重绘会把滚动容器整个换掉；先记住位置，画完再放回去，
    // 否则在拆解列表里选下方的卡牌会立刻回弹到最顶部。
    const scrollState = captureSmithyScroll(root);
    const gold = root.querySelector('#smithy-gold');
    const gem = root.querySelector('#smithy-gem');
    if (gold) gold.textContent = Math.max(0, Number(this.player?.gold) || 0);
    if (gem) gem.textContent = Math.max(0, Number(this.player?.gem) || 0);
    root.querySelectorAll('.smithy-tab').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === this.tab);
    });
    const body = root.querySelector('#smithy-body');
    const guide = root.querySelector('.smithy-guide');
    if (guide) {
      const copy = SMITHY_GUIDES[this.tab];
      guide.innerHTML = `<h2>${copy[0]}</h2>${copy.slice(1).map((line) => `<p>${line}</p>`).join('')}`;
    }
    root.querySelector('.classic-smithy-screen')?.setAttribute('data-smithy-mode', this.tab);
    if (this.tab === 'craft') this.renderCraft(root, body);
    else if (this.tab === 'strengthen') this.renderStrengthen(root, body);
    else if (this.tab === 'decompose') this.renderDecompose(root, body);
    else this.renderMaterial(root, body);
    restoreSmithyScroll(root, scrollState);
  }

  /**
   * 游戏内确认弹窗：替代 window.confirm，避免按下去跳出浏览器网页弹框。
   * 返回 Promise<boolean>。
   */
  confirmDialog(root, message, { title = '\u8bf7\u786e\u8ba4', confirmText = '\u786e\u5b9a', cancelText = '\u53d6\u6d88', danger = true } = {}) {
    return new Promise((resolve) => {
      const host = root?.querySelector?.('.classic-smithy-screen') ?? root;
      if (!host) {
        resolve(Boolean(globalThis.confirm?.(message)));
        return;
      }
      root.querySelector('.smithy-confirm-dialog')?.remove();

      const dialog = document.createElement('div');
      dialog.className = 'smithy-confirm-dialog';
      dialog.setAttribute('role', 'dialog');
      dialog.setAttribute('aria-modal', 'true');
      dialog.innerHTML = `
        <section class="smithy-confirm-card${danger ? ' danger' : ''}">
          <h3></h3>
          <p></p>
          <div class="smithy-confirm-actions">
            <!-- 2026-10-09（要求）：确认（分解/升星…）在左，取消在右。 -->
            <button type="button" class="bag-action danger" data-confirm-ok></button>
            <button type="button" class="bag-action" data-confirm-cancel></button>
          </div>
        </section>`;
      dialog.querySelector('h3').textContent = title;
      dialog.querySelector('p').textContent = message;
      dialog.querySelector('[data-confirm-cancel]').textContent = cancelText;
      dialog.querySelector('[data-confirm-ok]').textContent = confirmText;

      const onKey = (event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          finish(false);
        } else if (event.key === 'Enter') {
          event.preventDefault();
          event.stopPropagation();
          finish(true);
        }
      };
      const finish = (value) => {
        document.removeEventListener('keydown', onKey, true);
        dialog.remove();
        resolve(value);
      };

      dialog.querySelector('[data-confirm-cancel]').addEventListener('click', () => finish(false));
      dialog.querySelector('[data-confirm-ok]').addEventListener('click', () => finish(true));
      dialog.addEventListener('click', (event) => {
        if (event.target === dialog) finish(false);
      });
      document.addEventListener('keydown', onKey, true);
      host.append(dialog);
      dialog.querySelector('[data-confirm-cancel]')?.focus();
    });
  }

  forgePicker(heading) {
    return `<section class="anvil-picker">
          <div class="anvil-heading"><strong>${heading}</strong>
            ${[['plant','植物'],['monster','怪物']].map(([id, label]) => `<button type="button" data-forge-kind="${id}" aria-pressed="${this._pickers?.[this.tab]?.kind === id}">${label}</button>`).join('')}
          </div>
          <div class="anvil-grid"></div>
          <div class="anvil-pager"><span data-page></span><button type="button" data-step="-1">上一页</button><button type="button" data-step="1">下一页</button></div>
          <div class="anvil-search"><input type="search" placeholder="搜索卡名" aria-label="按卡名查找" maxlength="32" data-forge-search>
            <select aria-label="卡牌等级" data-forge-level><option value="">全部等级</option>${[1,2,3,4,5,6].map(n => `<option value="${n}">${n} 级</option>`).join('')}</select>
          </div>
        </section>
`;
  }

  bindForgePicker(body, entries, selected, onPick) {
    const kindOf = card => card?.isMonster?.() ? 'monster' : 'plant';
    const initial = entries.find(e => selected(e.index)) || entries[0];
    this._pickers ??= {};
    const state = this._pickers[this.tab] ??= {kind: kindOf(this.db.getById(initial?.slot.cardId))};
    body.querySelectorAll('[data-forge-kind]').forEach(el => el.setAttribute('aria-pressed', String(el.dataset.forgeKind === state.kind)));
    const grid = body.querySelector('.anvil-grid');
    const search = body.querySelector('[data-forge-search]');
    const level = body.querySelector('[data-forge-level]');
    search.value = state.search ?? '';
    level.value = state.level ?? '';
    const renderPage = (page = 0) => {
      state.search = search.value;
      state.level = level.value;
      const filtered = entries.filter(({slot}) => {
        const card = this.db.getById(slot.cardId);
        return card && kindOf(card) === state.kind && (!level.value || +level.value === +card.quality)
          && formatCraftCardName(slot.craftQuality, card.name).includes(search.value.trim());
      });
      const count = Math.max(1, Math.ceil(filtered.length / 25));
      const current = state.page = Math.max(0, Math.min(page, count - 1));
      body.querySelector('[data-page]').textContent = (current + 1) + '/' + count;
      body.querySelector('[data-step="-1"]').disabled = current === 0;
      body.querySelector('[data-step="1"]').disabled = current === count - 1;
      grid.innerHTML = Array.from({length:25}, (_, i) => {
        const entry = filtered[current * 25 + i];
        if (!entry) return '<span class="anvil-cell"></span>';
        const {slot, index} = entry;
        const card = this.db.getById(slot.cardId);
        const stars = Math.min(MAX_CARD_STAR, Math.max(0, Number(slot.star ?? slot.strengthLv) || 0));
        const label = formatCraftCardName(slot.craftQuality, card.name) + ' · ' + stars + '星';
        return `<button type="button" class="anvil-cell" data-main-idx="${index}" aria-label="${label}" title="${label}" aria-pressed="${selected(index)}" style="--grade:${['#a4a78c','#178833','#147eaf','#883594','#c7a545','#b6442b'][card.quality - 1] || '#147eaf'}">
          <img class="anvil-unit" src="/sprites/cards/${card.spriteRes}.png" alt="">
          <span class="anvil-level">${'★'.repeat(stars)}</span>
          <span class="anvil-cost"><img src="/battle/jungle/${usesFoodCost(card) ? 'res_food_original' : 'res_sun_complete'}.png" alt="">${card.cost ?? 0}<img src="${cardCategoryUrl(card)}" alt=""></span>
        </button>`;
      }).join('');
      if (!filtered.length) grid.insertAdjacentHTML('beforeend', '<div class="anvil-empty">没有符合条件的卡牌</div>');
    };
    const firstSelected = entries.filter(e => kindOf(this.db.getById(e.slot.cardId)) === state.kind)
      .findIndex(e => selected(e.index));
    renderPage(state.page ?? Math.floor(firstSelected / 25));
    search.addEventListener('input', () => renderPage());
    level.addEventListener('change', () => renderPage());
    body.querySelectorAll('[data-forge-kind]').forEach(button => button.addEventListener('click', () => {
      state.kind = button.dataset.forgeKind;
      body.querySelectorAll('[data-forge-kind]').forEach(el => el.setAttribute('aria-pressed', String(el === button)));
      renderPage();
    }));
    body.querySelectorAll('[data-step]').forEach(button => button.addEventListener('click', () => renderPage(state.page + Number(button.dataset.step))));
    grid.addEventListener('click', event => {
      const button = event.target.closest('[data-main-idx]');
      if (!button) return;
      audio.playClickCard();
      onPick(Number(button.dataset.mainIdx));
    });
  }

  renderUpgradeRoute(root, body) {
    const slots = this.cardInventory.getSlots();
    const entries = slots
      .map((slot, index) => ({ slot, index }))
      .filter(({ slot }) => slot && !this.db.getById(slot.cardId)?.isExperienceCard);
    const main = this._starMainIdx >= 0 ? slots[this._starMainIdx] : null;
    const mainCard = main ? this.db.getById(main.cardId) : null;
    const star = Math.max(0, Number(main?.star ?? main?.strengthLv) || 0);
    const preview = main ? this.starUpgradeSys.preview(this._starMainIdx, [], { charmId: this._starCharmId }) : null;
    const powderCheck = main && mainCard ? this.strengthenSys.canStrengthen(main, mainCard) : null;
    const powderNeed = powderCheck?.need ?? null;
    const charmIds = [50021, 50022, 50023, 50024];
    const escrow = this.starUpgradeSys.getEscrow();

    const fee = preview?.ok ? smithyFee.upgrade(star) : null;
    const powderCount = powderNeed ? this.inventory.countItem(powderNeed.itemId) : 0;
    const powderName = powderNeed ? CardStrengthenSystem.powderName(powderNeed.itemId) : '强化粉';
    const shortGold = fee != null && Number(this.player?.gold || 0) < fee;
    const reason = !mainCard ? '从右侧选择卡牌' : !preview?.ok ? '已达星级上限'
      : !powderNeed ? powderCheck?.error : shortGold ? '金币不足'
      : powderCount < powderNeed.count ? '强化粉不足'
      : this._starCharmId && !this.inventory.countItem(this._starCharmId) ? '保护符不足' : '';
    const title = mainCard ? formatCraftCardName(main.craftQuality, mainCard.name) : '请选择卡牌';
    body.innerHTML = `
      <section class="anvil">
        <div class="anvil-rates" aria-live="polite">
          <div>花费金币 <b class="${shortGold ? 'short' : ''}">${fee ?? '—'}</b></div>
          <div>保护符加成 <b>${preview?.ok ? '+' + preview.protectionBonus + '%' : '—'}</b></div>
          <div>总成功率 <b>${preview?.ok ? preview.successRate + '%' : '—'}</b></div>
        </div>
        <section class="anvil-stone">
          <div class="anvil-portrait">${mainCard ? `<img src="/sprites/cards/${mainCard.spriteRes}.png" alt="${title}">` : '<span>选择主卡</span>'}</div>
          <strong class="anvil-name">${title}</strong>
          <div class="anvil-stars" aria-label="当前 ${star} 星">${Array.from({ length: MAX_CARD_STAR }, (_, i) => `<i class="${i < star ? 'lit' : ''}">★</i>`).join('')}</div>
          <span class="anvil-next">${reason || (star + ' 星 → ' + (star + 1) + ' 星')}</span>
          <button type="button" id="do-star-upgrade" class="anvil-orb" aria-label="强化卡牌" ${reason ? 'disabled' : ''}>强化<br>卡牌</button>
        </section>
        <div class="anvil-kit">
          <div class="anvil-powder ${powderCount < powderNeed?.count ? 'short' : ''}">
            ${powderNeed ? renderSmithyMaterialArt('powder', powderTierOfItem(powderNeed.itemId), 'large') : '<span class="anvil-dust">✦</span>'}
            <div>${powderName}<b>${powderNeed ? powderCount + ' / ' + powderNeed.count : '—'}</b></div>
          </div>
          <div class="anvil-kit-title">保护符 · 可选</div>
          ${charmIds.map((id) => {
            const name = this.itemDb.getById(id)?.name || (id - 50020) + '级保护符';
            const count = this.inventory.countItem(id);
            return `<button type="button" class="anvil-rune" data-charm-id="${id}" aria-pressed="${this._starCharmId === id}" title="${name} · 成功率提升 ${(id-50020)*5}%" ${!count && this._starCharmId !== id ? 'disabled' : ''}>
              ${renderSmithyMaterialArt('charm', id - 50020)}<b>${id-50020}级</b><span>×${count}</span></button>`;
          }).join('')}
          <button id="star-grant-test" type="button">补发材料</button>
        </div>
        ${this.forgePicker('您要强化哪张卡牌？')}
        <div class="anvil-details">${preview?.ok ? `基础 ${preview.baseRate}%　连败 ${preview.failures ?? 0} 次　${preview.pityActive ? '保底生效　' : ''}升两星 ${preview.doubleRate}%` : '强化粉按卡牌等级自动匹配'}</div>
        <section ${escrow.length ? '' : 'style="display:none!important"'} class="anvil-history"><details><summary>取回历史卡牌（右键还原）</summary><div class="starup-escrow-grid">${escrow.length ? escrow.map((entry) => {
          const card = this.db.getById(entry.slot.cardId);
          const leftHours = Math.max(0, Math.ceil((entry.expiresAt - Date.now()) / 3600000));
          return `<button type="button" class="escrow-card" data-escrow-id="${entry.id}"><img src="/sprites/cards/${card.spriteRes}.png" alt=""/><strong>${card.name}</strong><span>${entry.slot.star ?? 0}星 · ${leftHours}小时</span></button>`;
        }).join('') : '<p class="smithy-meta">这里空空如也</p>'}</div></details></section>
        <div class="star-restore-modal hidden" id="star-restore-modal"><div><h3>确认还原吗？</h3><p id="star-restore-text"></p><div><button type="button" id="star-restore-cancel">取消</button><button type="button" id="star-restore-confirm" class="bag-action primary">确认还原</button></div></div></div>
      </section>`;

    this.bindForgePicker(body, entries, index => index === this._starMainIdx, index => {
      this._starMainIdx = index;
      this.renderBody(root);
    });
    body.querySelectorAll('[data-charm-id]').forEach((button) => button.addEventListener('click', () => {
      const id = Number(button.dataset.charmId);
      this._starCharmId = this._starCharmId === id ? null : id;
      this.renderBody(root);
    }));
    body.querySelector('#star-grant-test')?.addEventListener('click', () => {
      this.inventory.grantStrengthenPowders();
      this.inventory.grantStarterMaterials();
      this.inventory.addItem?.(REVERSE_CARD_ID, 20);
      this.toast(root, '已补发强化粉、保护符和逆转卡。');
      this.renderBody(root);
    });
    body.querySelector('#do-star-upgrade')?.addEventListener('click', () => {
      const fee = smithyFee.upgrade(star);
      if (!(this.player?.gold >= fee)) return this.toast(root, `需要 ${fee} 金币`);
      const result = this.starUpgradeSys.upgrade(this._starMainIdx, [], {
        route: 'powder',
        charmId: this._starCharmId,
        powderNeed,
      });
      if (result && !result.error) this.player.gold -= fee;
      audio.playSmithResult(Boolean(result.success));
      if (result.success) this.onQuestEvent?.('card_strengthen', { count: 1 });
      // 2026-10-09：主线29「强化10次卡牌（成功失败均可）」—— 只要这一次真的执行了升星就算一次尝试。
      if (result && !result.error) this.onQuestEvent?.('card_strengthen_attempt', { count: 1 });
      if (result.success) {
        const toast = root.querySelector('#smithy-toast');
        if (toast) {
          toast.classList.add('hidden');
          toast.textContent = '';
        }
      } else {
        this.toast(root, result.message ?? result.error ?? '升星失败');
      }
      this.renderBody(root);
      if (result.success) showSmithyStar(root,this,mainCard,star,result.star);
    });

    let restoreId = null;
    const modal = body.querySelector('#star-restore-modal');
    body.querySelectorAll('[data-escrow-id]').forEach((button) => button.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      restoreId = button.dataset.escrowId;
      const entry = escrow.find((item) => item.id === restoreId);
      const need = Number(entry?.slot?.craftQuality || 1) > 4 ? 2 : 1;
      body.querySelector('#star-restore-text').textContent = `将消耗逆转卡×${need}，当前拥有${this.inventory.countItem(REVERSE_CARD_ID)}张。`;
      modal.classList.remove('hidden');
    }));
    body.querySelector('#star-restore-cancel')?.addEventListener('click', () => modal.classList.add('hidden'));
    body.querySelector('#star-restore-confirm')?.addEventListener('click', () => {
      const result = this.starUpgradeSys.restoreEscrow(restoreId);
      this.toast(root, result.message ?? result.error ?? '还原完成');
      this.renderBody(root);
    });
  }
  renderCraft(root, body) {
    const cards = this.craftSys.getCraftableCards();
    const target = this.db.getById(this.targetCardId);
    const preview = target
      ? this.craftSys.getPreview(target.id, {
          useCharm: this.useCharm,
          useDna: this.useDna,
          useClover: this.useClover,
          craftState: this.craftState,
        })
      : null;
    const level = target ? Math.min(4, target.quality) : 1;
    const cfg = this.itemDb.craftRegistry.getLevelConfig(level);
    const dnaChoices = target ? dnaCandidates(target) : [];
    if (!dnaChoices.includes(Number(this.dnaItemId))) this.dnaItemId = 0;
    const cloverId = this.itemDb.craftRegistry.getCloverItemId(level);
    const cloverOwned = target ? this.inventory.countItem(cloverId) : 0;
    const qualityPreview = this.craftSys.getCraftQualityPreview(this.useCharm);
    const last = this.lastCraftResult;
    const cardBagFull = this.cardInventory.getFreeSlots() < 1;
    const cardBagHint = `卡牌背包 ${this.cardInventory.getUsedCount()}/${this.cardInventory.getSlotCount()}(空位 ${this.cardInventory.getFreeSlots()})`;

    const percent = n => Math.round(n * 100) + '%';
    body.innerHTML = `<section class="anvil">
      <div class="anvil-rates">
        <div>花费金币 <b>${smithyFee.craft(level)}</b></div>
        <div>材料等级 <b>${level} 级</b></div>
        <div>总成功率 <b>${preview ? percent(preview.successRate) : '—'}${this.craftState.hasPity(target?.id) ? ' (保底)' : ''}</b></div>
      </div>
      <section class="anvil-stone">
        <div class="anvil-portrait">${target ? `<img src="/sprites/cards/${target.spriteRes}.png" alt="${target.name}">` : '选择卡牌'}</div>
        <strong class="anvil-name">${target?.name ?? '选择目标卡'}</strong>
        <div class="anvil-odds">${preview ? `目标　${percent(preview.targetRate)}<br>升变　${percent(preview.ascendRate)}<br>其他　${percent(preview.wrongRate)}` : ''}</div>
        <button type="button" id="do-craft" class="anvil-orb" ${cardBagFull || !target ? 'disabled' : ''}>制造<br>卡牌</button>
      </section>
      <div class="anvil-kit craft-kit">
        <div class="anvil-powder">${renderSmithyMaterialArt('parchment',level)}<div>羊皮纸<b>${cfg ? this.inventory.countItem(cfg.parchment) : 0} / ${CRAFT_NEED.parchment}</b></div></div>
        <div class="anvil-powder">${renderSmithyMaterialArt('gem',level)}<div>宝石<b>${cfg ? this.inventory.countItem(cfg.gem) : 0} / ${CRAFT_NEED.gem}</b></div></div>
        <label title="失败保留材料">${renderSmithyMaterialArt('charm',level)}<input type="checkbox" id="use-charm" ${this.useCharm ? 'checked' : ''}>保护符</label>
        <label title="成功锁定目标，升变时返还">${renderSmithyMaterialArt('dna',level)}<input type="checkbox" id="use-dna" ${this.useDna ? 'checked' : ''}>DNA</label>
        <select id="craft-dna-source" aria-label="DNA来源"><option value="0">自动匹配 DNA</option>${dnaChoices.map(id => `<option value="${id}" ${Number(this.dnaItemId) === id ? 'selected' : ''}>${this.itemDb.getById(id)?.name || level + '级通用DNA'} ×${this.inventory.countItem(id)}</option>`).join('')}</select>
        <label title="升变概率提升5%，成功才消耗，拥有 ${cloverOwned} 张">${renderSmithyMaterialArt('clover',level)}<input type="checkbox" id="use-clover" ${this.useClover ? 'checked' : ''}>四叶草</label>
      </div>
      <div class="anvil-details">${cardBagFull ? '卡牌背包已满' : last ? '上次制作 · ' + (last.displayName ?? last.cardName) : cardBagHint}</div>
      <div class="anvil-quality">底座品质${qualityPreview.map(q => `<span><i style="background:${q.color}"></i>${q.name} ${percent(q.rate)}</span>`).join('')}</div>
      ${this.forgePicker('您要制造哪张卡牌？')}
    </section>`;
    this.bindForgePicker(body, cards.map(card => ({slot:{cardId:card.id},index:card.id})),
      id => id === this.targetCardId, id => { this.targetCardId = id; this.renderBody(root); });
    const bindCheck = (id, key) => {
      const el = body.querySelector(id);
      if (el) el.addEventListener('change', () => { this[key] = el.checked; this.renderBody(root); });
    };
    bindCheck('#use-charm', 'useCharm');
    bindCheck('#use-dna', 'useDna');
    body.querySelector('#craft-dna-source')?.addEventListener('change', event => { this.dnaItemId = Number(event.target.value); });
    bindCheck('#use-clover', 'useClover');
    body.querySelector('#do-craft')?.addEventListener('click', () => {
      const fee = smithyFee.craft(level);
      if (!(this.player?.gold >= fee)) return this.toast(root, `需要 ${fee} 金币`);
      const res = this.craftSys.craft(this.targetCardId, this.inventory, this.cardInventory, this.craftState, {
        dnaItemId: this.dnaItemId,
        useCharm: this.useCharm,
        useDna: this.useDna,
        useClover: this.useClover,
      });
      if (res.ok) this.player.gold -= fee;
      if (res.ok && res.displayName) {
        this.lastCraftResult = res;
      }
      if (res.ok) {
        const failed = res.result === 'fail' || res.result === 'fail_protected';
        audio.playSmithResult(!failed);
        if (!failed && res.displayName) this.onQuestEvent?.('card_craft', { count: 1 });
      } else {
        audio.playButton('click');
      }
      this.toast(root, res.message ?? res.error ?? '完成');
      this.renderBody(root);
    });
  }

  renderStrengthen(root, body) {
    this.renderUpgradeRoute(root, body);
  }
  renderDecompose(root, body) {
    const slots = this.cardInventory.getSlots();
    const entries = slots
      .map((slot, index) => ({ slot, index }))
      .filter(({ slot }) => slot && !this.db.getById(slot.cardId)?.isExperienceCard);
    if (!(this.decomposeIndices instanceof Set)) this.decomposeIndices = new Set();
    for (const index of [...this.decomposeIndices]) {
      const slot = slots[index];
      if (!slot || this.db.getById(slot.cardId)?.isExperienceCard) this.decomposeIndices.delete(index);
    }
    if (typeof this.decomposeEnabled !== 'boolean') this.decomposeEnabled = false;
    const selected = [...this.decomposeIndices].sort((a, b) => a - b);
    const previews = selected
      .map((index) => {
        const slot = slots[index];
        const card = slot ? this.db.getById(slot.cardId) : null;
        return slot && card ? { index, slot, card, pv: this.decomposeSys.preview(slot, card) } : null;
      })
      .filter(Boolean);
    const substanceName = (itemId) => this.itemDb?.getById?.(itemId)?.name ?? `${itemId}`;
    // 合计显示实际可能得到的区间。同名 DNA 逐张抽取，不把次数当成保底数量。
    const totals = new Map();
    const addRange = (id, min, max) => {
      if (!id || !max) return;
      const row = totals.get(id) ?? { min: 0, max: 0 };
      row.min += min;
      row.max += max;
      totals.set(id, row);
    };
    for (const { pv } of previews) {
      if (!pv) continue;
      addRange(pv.gemId, pv.gem, pv.gem + Number(pv.gemExtraChance > 0));
      addRange(pv.parchmentId, 0, Number(pv.parchmentChance > 0));
      addRange(pv.pieceItemId, 0, Number(pv.pieceChance > 0));
      addRange(pv.powderId, pv.powderCount, pv.powderCount);
    }

    const rewardCell = (itemId, amount, hint = '') => {
      if (!itemId) return '';
      const title = [substanceName(itemId), hint].filter(Boolean).join(' · ');
      return `<span class="smithy-decompose-reward" title="${title}">${itemIconMarkup(itemId, 32)}<em>${amount}</em></span>`;
    };
    const chanceCell = (id, chance) => chance > 0
      ? rewardCell(id, `×1 · ${Math.round(chance * 100)}%`, '每张独立判定')
      : '';
    const cardRows = previews
      .map(({ slot, card, pv }) => {
        const quality = resolveCraftQuality(slot.craftQuality);
        const label = formatCraftCardName(slot.craftQuality, card.name);
        const star = Math.max(0, Number(slot.star ?? slot.strengthLv) || 0);
        const rewards = pv?.powderId
          ? rewardCell(pv.powderId, `×${pv.powderCount}`)
          : [
            rewardCell(pv?.gemId, pv?.gemExtraChance ? `×${pv.gem}～${pv.gem + 1}` : `×${pv?.gem}`,
              `额外返还 1 个的概率为 ${Math.round((pv?.gemExtraChance ?? 0) * 100)}%`),
            chanceCell(pv?.parchmentId, pv?.parchmentChance),
            chanceCell(pv?.pieceItemId, pv?.pieceChance),
          ].filter(Boolean).join('');
        return `
          <li class="smithy-decompose-row" style="--quality:${quality.color}">
            <img class="smithy-decompose-thumb" src="/sprites/cards/${card.spriteRes}.png" alt="" />
            <div class="smithy-decompose-meta">
              <b>${label}</b>
              <small>${star}星 · 卡牌品质 ${Math.max(1, Math.min(5, Number(card.quality) || 1))} 级</small>
            </div>
            <div class="smithy-decompose-rewards">${rewards || '<span class="smithy-decompose-none">无返还</span>'}</div>
          </li>`;
      })
      .join('');
    const totalLine = totals.size
      ? `<div class="smithy-decompose-total"><small>合计范围</small>${[...totals].map(([id, { min, max }]) =>
          rewardCell(id, min === max ? `×${min}` : `×${min}～${max}`)).join('')}</div>`
      : '';
    const readout = `<ul class="smithy-decompose-list">${cardRows}</ul>${totalLine}`;
    const locked = !this.decomposeEnabled;

    body.innerHTML = `<section class="anvil">
      <div class="anvil-rates">
        <div>已选卡牌 <b>${previews.length} 张</b></div>
        <div>拆解模式 <b>${locked ? '已关闭' : '已开启'}</b></div>
        <div>卡牌空位 <b>${this.cardInventory.getFreeSlots()}</b></div>
      </div>
      <section class="anvil-stone recycle-stone">
        <div class="smithy-decompose-readout">${previews.length ? readout : '<p>从右侧选择卡牌<br>可多选，返还材料会列在这里</p>'}</div>
        <label class="anvil-safe"><input type="checkbox" id="toggle-decompose-enabled" ${locked ? '' : 'checked'}> 启用一键分解</label>
        <button type="button" id="do-decompose-clear">清空选择</button>
        <button type="button" id="do-decompose" class="anvil-orb${locked ? ' is-locked' : ''}" aria-disabled="${locked}">一键<br>分解</button>
      </section>
      ${this.forgePicker('您要拆解哪些卡牌？')}
    </section>`;
    this.bindForgePicker(body, entries, index => this.decomposeIndices.has(index), index => {
      if (this.decomposeIndices.has(index)) this.decomposeIndices.delete(index);
      else this.decomposeIndices.add(index);
      this.cardIndex = index;
      this.renderBody(root);
    });
    body.querySelector('#toggle-decompose-enabled')?.addEventListener('change', (event) => {
      this.decomposeEnabled = Boolean(event.currentTarget.checked);
      audio.playSfx('click');
      this.renderBody(root);
    });
    body.querySelector('#do-decompose-clear')?.addEventListener('click', () => {
      this.decomposeIndices.clear();
      this.cardIndex = -1;
      this.renderBody(root);
    });
    body.querySelector('#do-decompose')?.addEventListener('click', async () => {
      if (!this.decomposeEnabled) {
        this.toast(root, '\u8bf7\u5148\u5f00\u542f\u300c\u4e00\u952e\u5206\u89e3\u300d\u5f00\u5173');
        return;
      }
      if (!previews.length) return;
      const confirmText = previews.length === 1
        ? `确定分解「${formatCraftCardName(previews[0].slot.craftQuality, previews[0].card.name)}」？`
        : `确定分解选中的 ${previews.length} 张卡牌？`;
      // 游戏内确认弹窗，不再用浏览器 confirm。
      const ok = await this.confirmDialog(root, `${confirmText}\n分解后无法撤销。`, {
        title: '确认分解',
        confirmText: '分解',
      });
      if (!ok) return;
      let count = 0;
      let dnaCount = 0;
      for (const entry of [...previews].sort((a, b) => b.index - a.index)) {
        const res = this.decomposeSys.decompose(this.inventory, this.cardInventory, entry.index);
        if (res.ok) {
          count += 1;
          dnaCount += res.rewards.pieceCount;
        }
      }
      this.decomposeIndices.clear();
      this.cardIndex = -1;
      this.toast(root, `已分解 ${count} 张卡牌` + (dnaCount ? `，获得专属 DNA ×${dnaCount}` : ''));
      this.renderBody(root);
    });
  }

  renderMaterial(root, body) {
    const ratio = this.itemDb.craftRegistry.getCombineRatio(this.matType, this.matFromLevel);
    const chain = this.itemDb.craftRegistry.getMaterialChain(this.matType);
    const from = chain.find((c) => c.level === this.matFromLevel);
    const to = chain.find((c) => c.level === this.matFromLevel + 1);
    const fromItem = from ? this.itemDb.getById(from.itemId) : null;
    const toItem = to ? this.itemDb.getById(to.itemId) : null;

    body.innerHTML = `<section class="anvil">
      <div class="anvil-rates">
        <div>花费金币 <b>${from && to ? smithyFee.combine(from.level) : '—'}</b></div>
        <div>加工比例 <b>${ratio} 合 1</b></div>
        <div>总成功率 <b>100%</b></div>
      </div>
      <section class="anvil-stone combine-stone">
        ${fromItem && toItem ? `
          <div class="anvil-portrait combine-art">
            <div>${renderSmithyMaterialArt(this.matType,from.level,'large')}<span>${fromItem.name}</span><b>×${ratio}</b></div>
            <i>➜</i>
            <div>${renderSmithyMaterialArt(this.matType,to.level,'large')}<span>${toItem.name}</span><b>×1</b></div>
          </div>
          <strong class="anvil-name">${fromItem.name}</strong>
          <div class="anvil-odds">背包拥有　${this.inventory.countItem(from.itemId)}<br>本次消耗　${ratio}</div>
          <button type="button" id="do-combine" class="anvil-orb">加工<br>材料</button>` : '已达最高等级'}
      </section>
      <section class="anvil-picker">
        <div class="anvil-heading"><strong>您要加工什么材料？</strong></div>
        <div class="combine-kinds">${MAT_TYPES.map(t => `<button type="button" aria-pressed="${t.id === this.matType}" data-mtype="${t.id}">${t.label}</button>`).join('')}</div>
        <div class="combine-options">${chain.slice(0,-1).map((c,i) => `
          <button type="button" aria-pressed="${c.level === this.matFromLevel}" data-mlv="${c.level}">
            ${renderSmithyMaterialArt(this.matType,c.level,'large')}<strong>${this.itemDb.getById(c.itemId)?.name ?? c.level+'级材料'}</strong>
            <span>➜</span>${renderSmithyMaterialArt(this.matType,chain[i+1].level,'large')}<strong>${this.itemDb.getById(chain[i+1].itemId)?.name ?? chain[i+1].level+'级材料'}</strong>
          </button>`).join('')}</div>
      </section>
    </section>`;
    body.querySelectorAll('[data-mtype]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.matType = btn.dataset.mtype;
        this.matFromLevel = 1;
        this.renderBody(root);
      });
    });
    body.querySelectorAll('[data-mlv]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.matFromLevel = Number(btn.dataset.mlv);
        this.renderBody(root);
      });
    });
    body.querySelector('#do-combine')?.addEventListener('click', () => {
      const fee = smithyFee.combine(this.matFromLevel);
      if (!(this.player?.gold >= fee)) return this.toast(root, `需要 ${fee} 金币`);
      const res = this.materialSys.combine(this.inventory, this.matType, this.matFromLevel);
      if (res.ok) this.player.gold -= fee;
      if (res.ok) this.onQuestEvent?.('material_combine', {
        count: 1,
        materialKind: this.matType,
        materialLevel: Number(res.toLevel || this.matFromLevel + 1),
      });
      this.toast(root, res.ok ? `获得 ${res.itemName}` : res.error);
      this.renderBody(root);
    });
  }

  toast(root, msg) {
    const el = root.querySelector('#smithy-toast');
    el.textContent = msg;
    // 2026-10-09（要求「铁匠铺的那些跳字也改成那个」）：
    // #smithy-toast 本来就带 .bag-toast 类，但这里没有重播动画，所以只淡出、不飞。
    el.classList.remove('hidden', 'bag-toast-rise');
    void el.offsetWidth;
    el.classList.add('bag-toast-rise');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => el.classList.add('hidden'), 3200);
  }
}
import { dnaCandidates } from '../core/CardDna.js';
