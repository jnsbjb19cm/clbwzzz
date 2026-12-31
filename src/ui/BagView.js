import { TalentView } from './TalentView.js';
import { bindItemHover, itemGrades, itemKinds } from './ItemHover.js';
import './BagTalent.css';
import './BagClassicLayout.css';
﻿import { getExpToNextLevel } from '../core/PlayerProgression.js';
import { cardStarRows } from './CardStarRows.js';
import { calculateCardStats } from '../battle/CardStatFormula.js';
// 2026-10-11 量 = 我方基地血量 = 玩家等级决定的战场英雄生命（1级200，每级+30）
import { calcPlayerHeroHp } from '../battle/BattleConfig.js';

/**
 * 2026-10-11
 *   · 上榜（荣誉榜只回前 50 名）→ 显示「第 xx 名」
 *   · 未上榜 → 显示「xxxx 积分」（也就是该玩家的荣誉值）
 */
function honorRankText20261011(player) {
  const rank = Number(player?.honorRank ?? 0);
  if (rank > 0) return `第 ${rank} 名`;
  const honor = Math.max(0, Number(player?.honor) || 0);
  return `${honor} 积分`;
}

/**
 * 2026-10-11 量/魔法要显示真实值 —— 缺失就显示 —，不再编造默认值。
 */
function realStatText20261011(value) {
  const num = Number(value);
  return Number.isFinite(num) && num > 0 ? num : '—';
}

/**
 * 2026-10-11 验显示两个数字（当前绝对经验 / 升到下一级所需经验），
 * 鼠标悬停显示「还需 X 经验升级 · 当前进度 Y%」。
 */
function expInfo20261011(player) {
  const level = Math.max(1, Number(player?.level) || 1);
  const current = Math.max(0, Number(player?.exp) || 0);
  const need = getExpToNextLevel(level);
  const remain = Math.max(0, need - current);
  const pct = need > 0 ? Math.min(100, Math.round((current / need) * 1000) / 10) : 100;
  return { current, next: need, tip: `还需 ${remain} 经验升级 · 当前进度 ${pct}%` };
}
import {

  CARD_QUALITY,
  CARD_TYPE,
  formatCraftCardName,
  normalizeCraftQuality,
  resolveCraftQuality,
  sanitizeCustomCardName,
} from '../core/constants.js';
import { StorageView20261009 } from './StorageView20261009.js';

/** 制作品质名唯一来源：core/constants.js 的 CRAFT_QUALITY（避免各处写死导致 3/4 名写反）。 */
const craftQualityLabel = (craftQuality) => resolveCraftQuality(craftQuality).name;
import { roundBattleAmount } from '../battle/BattleConfig.js';
import { audio } from '../core/AudioManager.js';
import { referenceCharacterMarkup, refreshReferenceInventory } from './ReferenceInventoryLayout.js';
import { bindWardrobe } from './wardrobe/Wardrobe.js';
import { usesFoodCost, isPlantCard, isMonsterCard } from '../battle/BattleConfig.js';
import { authStore } from '../core/AuthStore.js';
import { validateNickname } from '../core/ContentFilter.js';
import { ItemUseSystem } from '../systems/ItemUseSystem.js';
import itemAtlasData from '../data/atlas/preload_items.json';
import {
  getItemExtensionSprite,
  ITEM_EXTENSION_URL,
} from './ItemExtensionSprites.js';
import {
  getCraftMaterialImage,
  getCraftMaterialSprite,
  getCraftMaterialSpriteStyle,
} from './SmithyMaterialArtwork.js';
import { namedItemIconUrl } from './NamedItemIcons.js';

const MODE_TABS = [
  // 2026-10-09：左侧竖排改成「储藏室 / 背包 / 卡牌」三项（储藏室在最上）。
  { id: 'storage', label: '储藏室' },
  { id: 'item', label: '背包' },
  { id: 'card', label: '卡牌' },
];

const ITEM_ATLAS = new Map(itemAtlasData.sprites.map((sprite) => [String(sprite.name), sprite]));

const ITEM_TABS = [
  { id: 'all', label: '全部' },
  { id: '1', label: '道具' },
  { id: '3', label: '强化' },
  { id: '2', label: '其他' },
];

const CARD_TYPE_TABS = [
  { id: 'all', label: '全部' },
  ...Object.entries(CARD_TYPE).map(([k, v]) => ({ id: k, label: v })),
];

export class BagView {
  constructor(itemDb, inventory, cardDb, cardInventory, player, { onPlayerUpdate, onNavigate, heroSkills } = {}) {
    this.itemDb = itemDb;
    this.inventory = inventory;
    this.cardDb = cardDb;
    this.cardInventory = cardInventory;
    this.player = player;
    this.onPlayerUpdate = onPlayerUpdate;
    this.onNavigate = onNavigate;
    this.heroSkills = heroSkills;
    this.itemUse = new ItemUseSystem(cardDb, itemDb);
    this.mode = 'item';
    this.tab = 'all';
    this.cardKeyword = '';
    this.cardQuality = '';
    this.selectedIndex = -1;
    this._imeComposing = false;
    this._organizeModeIndex = 0;
    this.autoOrganize = (() => {
      try { return localStorage.getItem('clbwz_bag_auto_organize') === '1'; } catch { return false; }
    })();
    // 2026-10-09：数量输入方式（使用/出售/丢弃 共用）—— 默认滑块，可在工具栏切成填数字。
    this.qtyMode = (() => {
      try { return localStorage.getItem('clbwz_bag_qty_mode') === 'number' ? 'number' : 'slider'; } catch { return 'slider'; }
    })();
    this.storageView = null;
  }

  render(root) {
    root.innerHTML = `
      <div class="page bag-page jungle-bag-workbench classic-bag-screen">
        <header class="bag-header">
          <nav class="classic-bag-section-tabs" aria-label="角色页面">
            <button type="button" class="active" data-bag-section="profile">资料</button>
            <button type="button" data-bag-section="talent">天赋</button>
          </nav>
          <h1>背包</h1>
          <button type="button" id="bag-debug-btn" title="测试补发道具">🧪补发</button>
          <p class="bag-capacity" id="bag-capacity-text">已用 <b id="bag-used">0</b> / <b id="bag-max">0</b> 格</p>
          <button type="button" class="classic-bag-close" aria-label="返回大厅">×</button>
        </header>
        <div class="bag-mode-tabs classic-bag-tabs">
          ${MODE_TABS.map(
            (t) =>
              `<button type="button" class="bag-mode-tab" data-mode="${t.id}" data-bag-page="${t.id === 'item' ? 'items' : t.id === 'storage' ? 'storage' : 'cards'}">${t.label}</button>`,
          ).join('')}
        </div>
        <div class="bag-toolbar" id="bag-toolbar"></div>
        <div class="bag-body">
          <div class="bag-talent-mount" hidden></div>
          <aside class="bag-profile-panel classic-bag-profile" aria-label="角色资料">
            <div class="bag-profile-title"><span id="bag-profile-name">昵称　${this.player?.nickname ?? this.player?.name ?? '森林守卫'}</span><b id="bag-profile-level"></b></div>
            <div class="bag-profile-lines"><span>公会　${this.player?.guildName ?? '无'}</span><span>功勋　${Number(this.player?.honor) || 0}</span></div>
            <div class="bag-role-frame">
              ${referenceCharacterMarkup(this.player)}
              <button type="button" class="bag-equip-slot bag-equip-hat">帽子</button>
              <button type="button" class="bag-equip-slot bag-equip-hair">头发</button>
              <button type="button" class="bag-equip-slot bag-equip-glass">眼镜</button>
              <button type="button" class="bag-equip-slot bag-equip-eye">眼睛</button>
              <button type="button" class="bag-equip-slot bag-equip-cloth">衣服</button>
              <button type="button" class="bag-equip-slot bag-equip-face">脸饰</button>
              <button type="button" class="bag-equip-slot bag-equip-suit">套装</button>
              <button type="button" class="bag-equip-slot bag-equip-ring">戒指</button>
              <button type="button" class="bag-equip-slot bag-equip-neck">项链</button>
              <button type="button" class="bag-equip-slot bag-equip-badge">翅膀</button>
            </div>
            <dl class="bag-profile-stats">
              <div class="pack-rank"><dt>排名</dt><dd>${honorRankText20261011(this.player)}</dd></div>
              <div><dt>竞技积分</dt><dd id="bag-profile-arena"></dd></div><div><dt>经验</dt><dd id="bag-profile-exp" title=""></dd></div>
              <div><dt>生命</dt><dd id="bag-profile-hp"></dd></div><div><dt>荣誉</dt><dd id="bag-profile-honor"></dd></div>
              <div><dt>卡数</dt><dd>${this.cardInventory.getUsedCount()}</dd></div><div><dt>金币</dt><dd id="bag-profile-gold"></dd></div>
            </dl>
          </aside>
          <div id="bag-grid" class="bag-grid classic-bag-grid"></div>
          <aside id="bag-detail" class="bag-detail empty">
            <p id="bag-detail-hint">点击物品查看详情</p>
          </aside>
          <!-- 2026-10-09：储藏室独立容器。
               之前把储藏室渲染进 #bag-grid，会继承背包格子的 grid 样式，
               结果整块被塞进一个格子、其余格子空着（格子占用全是空的/被压缩」）。 -->
          <section id="bag-storage-panel" class="bag-storage-panel" hidden></section>
        </div>
        <footer class="classic-bag-footer">
          <span class="bag-currency bag-currency-gem"><small>钻石</small><b data-wallet="gem">${Math.max(0, Number(this.player?.gem) || 0).toLocaleString('zh-CN')}</b></span>
          <span class="bag-currency bag-currency-gold"><small>金币</small><b data-wallet="gold">${Math.max(0, Number(this.player?.gold) || 0).toLocaleString('zh-CN')}</b></span>
          <button type="button" id="bag-footer-sell">出售物品</button>
          <button type="button" id="bag-footer-organize">背包整理</button>
          <button type="button" id="bag-footer-split">拆分物品</button>
        </footer>
        <p id="bag-toast" class="bag-toast hidden"></p>
      </div>
    `;

    bindWardrobe(root, this.player);
    this.bindItemShortcuts(root, root.querySelector('#bag-grid'));
    root.querySelector('#bag-profile-level').textContent = `Lv.${Math.max(1, Number(this.player?.level) || 1)}`;
    // 2026-10-11 量显示真实血量（原来 hp 缺失时硬编码 1000 是假的）
    // 2026-10-11 量显示**我方基地血量**（= 玩家等级决定的战场英雄生命：1级 200，此后每级 +30）
    root.querySelector('#bag-profile-hp').textContent = calcPlayerHeroHp(this.player?.level);
    root.querySelector('#bag-profile-honor').textContent = Math.max(0, Number(this.player?.honor) || 0);
    // 2026-10-11 技积分就是荣誉 → 直接显示荣誉值（不再用 player.arena 这个假字段）
    root.querySelector('#bag-profile-arena').textContent = Math.max(0, Number(this.player?.honor) || 0);
    // 2026-10-11 验值显示两个 —— 当前绝对经验 / 升到下一级所需经验；
    // 悬停显示：还差多少经验 + 当前百分比。
    const expCell = root.querySelector('#bag-profile-exp');
    if (expCell) {
      const info = expInfo20261011(this.player);
      expCell.textContent = `${info.current} / ${info.next}`;
      expCell.title = info.tip;
      expCell.style.setProperty('--progress', (info.next ? Math.min(100, 100 * info.current / info.next) : 100) + '%');
    }
    root.querySelector('#bag-profile-gold').textContent = Math.max(0, Number(this.player?.gold) || 0);

    this.bindModeEvents(root);
    this.refresh(root);
  }

  bindModeEvents(root) {
    root.querySelector('.classic-bag-close')?.addEventListener('click', () => {
      audio.playSfx('click');
      this.onNavigate?.('main');
    });
    const mount = root.querySelector('.bag-talent-mount');
    const profile = root.querySelector('.classic-bag-profile');
    const tabs = root.querySelectorAll('[data-bag-section]');
    const selectSection = showTree => {
      if (showTree && (!this.heroSkills || !matchMedia('(min-width:760px)').matches)) {
        this.onNavigate?.('talent');
        return;
      }
      tabs.forEach(btn => {
        const active = (btn.dataset.bagSection === 'talent') === showTree;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', String(active));
      });
      profile.classList.toggle('showing-tree', showTree);
      mount.hidden = !showTree;
      if (!showTree) {
        this.talents?.destroy();
        mount.replaceChildren();
        return;
      }
      this.talents ??= new TalentView(this.cardDb, this.heroSkills, this.player, {
        onPlayerUpdate: this.onPlayerUpdate, onNavigate: this.onNavigate, compact: true,
      });
      this.talents.render(mount);
    };
    tabs.forEach(btn => btn.addEventListener('click', () => {
      audio.playSfx('click');
      selectSection(btn.dataset.bagSection === 'talent');
    }));
    root.querySelector('#bag-footer-organize')?.addEventListener('click', () => this.handleOrganize(root));
    root.querySelector('#bag-footer-sell')?.addEventListener('click', () => {
      root.querySelector('#bag-sell, #bag-card-drop')?.click();
    });
    root.querySelector('#bag-footer-split')?.addEventListener('click', () => {
      this.toast(root, '请选择可堆叠物品；拆分数量功能将在物品详情中开放。');
    });
    root.querySelector('#bag-debug-btn')?.addEventListener('click', () => {
      audio.playSfx('click');
      const testItems = [1,1,1, 2,2, 3, 5, 9, 15, 10001,10001,10002,10003, 30055,30055, 31055, 80,81,82,84,92];
      for (const id of testItems) this.inventory.addItem(id, 1);
      this.player.gold = (this.player.gold||0) + 100000;
      this.player.gem = (this.player.gem||0) + 500;
      this.onPlayerUpdate?.();
      this.refresh(root);
      this.toast(root, `补发 ${testItems.length} 个测试道具 + 100k金币 + 500钻`);
    });
    root.querySelectorAll('.bag-mode-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        audio.playSfx('click');
        if (btn.dataset.mode === 'talent') {
          this.onNavigate?.('talent');
          return;
        }
        this.mode = btn.dataset.mode;
        this.tab = 'all';
        this.cardKeyword = '';
        this.cardQuality = '';
        this.selectedIndex = -1;
        this.refresh(root);
      });
    });
  }

  getActiveStore() {
    return this.mode === 'card' ? this.cardInventory : this.inventory;
  }

  /** 2026-10-09：储藏室页签渲染（复用同一个 StorageView，切换页签不重复发请求）。 */
  renderStorage(root, host) {
    if (!this.storageView) {
      this.storageView = new StorageView20261009({
        inventory: this.inventory,
        itemDb: this.itemDb,
        onInventorySync: () => this.onPlayerUpdate?.(),
        onCapacity: (used, capacity) => {
          const usedEl = root.querySelector('#bag-used');
          const maxEl = root.querySelector('#bag-max');
          const label = root.querySelector('#bag-capacity-text');
          if (usedEl) usedEl.textContent = used;
          if (maxEl) maxEl.textContent = capacity;
          if (label?.childNodes[0]) label.childNodes[0].textContent = '储藏室已用 ';
        },
      });
    }
    this.storageView.mount(host, root);
  }

  renderToolbar(root) {
    const toolbar = root.querySelector('#bag-toolbar');
    if (this.mode === 'storage') {
      // 2026-10-09：储藏室现在是左侧竖排的一个页签，工具栏只放说明。
      toolbar.innerHTML = '<p class="bag-toolbar-hint">储藏室容量按格子算（不同道具各占一格，上限 2000）。用「全部存入 / 全部取出」在背包与储藏室之间搬运。</p>';
      return;
    }
    if (this.mode === 'item') {
      toolbar.innerHTML = `
        <div class="bag-tabs">
          ${ITEM_TABS.map(
            (t) =>
              `<button type="button" class="bag-tab" data-tab="${t.id}">${t.label}</button>`,
          ).join('')}
        </div>
        <button type="button" id="bag-organize" class="bag-deck-btn">整理背包</button>
        <button type="button" id="bag-auto-organize" class="bag-deck-btn${this.autoOrganize ? ' active' : ''}">自动整理：${this.autoOrganize ? '开' : '关'}</button>
        <button type="button" id="bag-qty-mode" class="bag-deck-btn" title="切换「使用/出售/丢弃」的数量输入方式">数量输入：${this.qtyMode === 'number' ? '填数字' : '滑块'}</button>
        <button type="button" id="bag-expand" class="bag-expand-btn">扩容背包</button>
        <button type="button" id="bag-test-gem" class="bag-deck-btn" title="测试用">测试+钻石</button>
        <button type="button" id="bag-grant-mat" class="bag-deck-btn" title="补发羊皮纸/宝石/保护符等">补发材料</button>
        <button type="button" id="bag-grant-powder" class="bag-deck-btn" title="补发一级~五级强化粉">补发强化粉</button>
        <button type="button" id="bag-reset" class="bag-reset-btn" title="重置试玩数据">重置</button>
      `;
      toolbar.querySelector('#bag-grant-mat')?.addEventListener('click', () => {
        const res = this.inventory.grantStarterMaterials();
        this.refresh(root);
        if (res.ok) {
          this.toast(root, '已补发制作材料各 1000(羊皮纸/宝石/保护符/DNA)');
        } else {
          const names = res.failed.map((f) => f.name).join('、');
          this.toast(root, `背包仍满，未能放入：${names}。请先整理或扩容`);
        }
      });
      toolbar.querySelector('#bag-grant-powder')?.addEventListener('click', () => {
        const res = this.inventory.grantStrengthenPowders();
        this.refresh(root);
        if (res.ok) {
          this.toast(root, '已补发强化粉(一级~五级)');
        } else {
          this.toast(root, '背包已满，强化粉未能全部放入，请先整理或扩容');
        }
      });
      toolbar.querySelectorAll('.bag-tab').forEach((btn) => {
        btn.addEventListener('click', () => {
          audio.playSfx('click');
          this.tab = btn.dataset.tab;
          this.selectedIndex = -1;
          this.refresh(root, { rebuildToolbar: false });
        });
      });
      toolbar.querySelector('#bag-organize')?.addEventListener('click', () => this.handleOrganize(root));
      toolbar.querySelector('#bag-auto-organize')?.addEventListener('click', () => this.toggleAutoOrganize(root));
      // 2026-10-09：切换数量输入方式（滑块 ↔ 填数字），记住选择。
      toolbar.querySelector('#bag-qty-mode')?.addEventListener('click', () => {
        audio.playSfx('click');
        this.qtyMode = this.qtyMode === 'number' ? 'slider' : 'number';
        try { localStorage.setItem('clbwz_bag_qty_mode', this.qtyMode); } catch { /* 存不下也不影响 */ }
        this.refresh(root);
        this.toast(root, this.qtyMode === 'number' ? '数量输入已改为「填数字」' : '数量输入已改为「滑块」');
      });
      toolbar.querySelector('#bag-expand').addEventListener('click', () => this.handleExpand(root));
      toolbar.querySelector('#bag-test-gem')?.addEventListener('click', () => this.handleTestGem(root));
      toolbar.querySelector('#bag-reset').addEventListener('click', () => this.handleReset(root));
      return;
    }

    toolbar.innerHTML = `
      <div class="bag-tabs">
        ${CARD_TYPE_TABS.map(
          (t) =>
            `<button type="button" class="bag-tab" data-tab="${t.id}">${t.label}</button>`,
        ).join('')}
      </div>
      <label class="bag-card-search">搜索
        <input id="bag-card-search" type="text" placeholder="输入中文名称或ID" value="${this.cardKeyword}" autocomplete="off" spellcheck="false" />
      </label>
      <label class="bag-card-quality">品质
        <select id="bag-card-quality">
          <option value="">全部</option>
          ${Object.entries(CARD_QUALITY)
            .filter(([k]) => Number(k) <= 6)
            .map(([k, v]) => `<option value="${k}" ${this.cardQuality === k ? 'selected' : ''}>${v.name}</option>`)
            .join('')}
        </select>
      </label>
      <button type="button" id="bag-organize" class="bag-deck-btn">整理背包</button>
      <button type="button" id="bag-auto-organize" class="bag-deck-btn${this.autoOrganize ? ' active' : ''}">自动整理：${this.autoOrganize ? '开' : '关'}</button>
      <button type="button" id="bag-expand" class="bag-expand-btn">扩容卡牌背包</button>
      <button type="button" id="bag-test-gem" class="bag-deck-btn" title="测试用">测试+钻石</button>
      <button type="button" id="bag-deck" class="bag-deck-btn">编辑卡组</button>
      <button type="button" id="bag-smithy" class="bag-deck-btn">铁匠铺</button>
      <button type="button" id="bag-reset" class="bag-reset-btn" title="重置试玩数据">重置</button>
    `;

    toolbar.querySelectorAll('.bag-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        audio.playSfx('click');
        this.tab = btn.dataset.tab;
        this.selectedIndex = -1;
        this.refresh(root, { rebuildToolbar: false });
      });
    });
    const searchInput = toolbar.querySelector('#bag-card-search');
    searchInput.addEventListener('compositionstart', () => {
      this._imeComposing = true;
    });
    searchInput.addEventListener('compositionend', (e) => {
      this._imeComposing = false;
      this.cardKeyword = e.target.value;
      this.selectedIndex = -1;
      this.refresh(root, { rebuildToolbar: false });
    });
    searchInput.addEventListener('input', (e) => {
      this.cardKeyword = e.target.value;
      if (this._imeComposing) return;
      this.selectedIndex = -1;
      this.refresh(root, { rebuildToolbar: false });
    });
    toolbar.querySelector('#bag-card-quality').addEventListener('change', (e) => {
      this.cardQuality = e.target.value;
      this.selectedIndex = -1;
      this.refresh(root, { rebuildToolbar: false });
    });
    toolbar.querySelector('#bag-organize')?.addEventListener('click', () => this.handleOrganize(root));
    toolbar.querySelector('#bag-auto-organize')?.addEventListener('click', () => this.toggleAutoOrganize(root));
    toolbar.querySelector('#bag-expand').addEventListener('click', () => this.handleExpand(root));
    toolbar.querySelector('#bag-test-gem')?.addEventListener('click', () => this.handleTestGem(root));
    toolbar.querySelector('#bag-deck').addEventListener('click', () => {
      audio.playSfx('click');
      this.onNavigate?.('battle');
    });
    toolbar.querySelector('#bag-smithy')?.addEventListener('click', () => {
      audio.playSfx('click');
      this.onNavigate?.('smithy');
    });
    toolbar.querySelector('#bag-reset').addEventListener('click', () => this.handleReset(root));
  }

  handleOrganize(root) {
    audio.playSfx('click');
    const store = this.getActiveStore();
    let mode = 'default';
    let modeLabel = '默认排序';
    if (this.mode === 'card') {
      const modes = ['level', 'star', 'id'];
      mode = modes[this._organizeModeIndex % modes.length];
      this._organizeModeIndex = (this._organizeModeIndex + 1) % modes.length;
      modeLabel = mode === 'level' ? '等级排序' : mode === 'star' ? '星级排序' : '默认ID排序';
    }
    const res = store.organize(mode);
    if (!res.ok) { this.toast(root, res.error); return; }
    this.selectedIndex = -1;
    this.refresh(root);
    const unit = this.mode === 'card' ? '张卡牌' : '格物品';
    this.toast(root, `已整理 ${res.count} ${unit}（${modeLabel}）`);
  }

  hasFrontGaps() {
    const store = this.getActiveStore();
    const slots = store?.state?.slots ?? [];
    const lastFilled = slots.reduce((last, slot, index) => (slot ? index : last), -1);
    if (lastFilled <= 0) return false;
    return slots.slice(0, lastFilled).some((slot) => !slot);
  }

  toggleAutoOrganize(root) {
    audio.playSfx('click');
    this.autoOrganize = !this.autoOrganize;
    try { localStorage.setItem('clbwz_bag_auto_organize', this.autoOrganize ? '1' : '0'); } catch { /* ignore */ }
    this.refresh(root);
    this.toast(root, this.autoOrganize ? '已开启自动整理：背包前方有空位时自动整理' : '已关闭自动整理');
  }

  handleTestGem(root) {
    audio.playSfx('click');
    this.player.gem = (this.player.gem ?? 0) + 1000;
    this.onPlayerUpdate?.();
    this.toast(root, '已增加 1000 钻石(测试)');
  }

  handleExpand(root) {
    audio.playSfx('click');
    const store = this.getActiveStore();
    const info = store.getExpandInfo();
    if (!info) {
      this.toast(root, '背包已达最大容量');
      return;
    }
    if (this.player.gem < info.gemCost) {
      this.toast(root, `钻石不足，扩容需要 ${info.gemCost} 钻石`);
      return;
    }
    const res = store.expand();
    if (res.ok) {
      this.player.gem -= res.gemCost;
      this.onPlayerUpdate?.();
      this.toast(root, `扩容成功！当前 ${res.slotCount} 格`);
      this.refresh(root);
    }
  }

  handleReset(root) {
    const label = this.mode === 'card' ? '卡牌背包' : '道具背包';
    if (!confirm(`重置${label}试玩数据？`)) return;
    this.getActiveStore().reset();
    this.selectedIndex = -1;
    this.refresh(root);
    this.toast(root, '已恢复默认数据');
  }

  getVisibleItemSlots() {
    const slots = this.inventory.getSlots();
    if (this.tab === 'all') {
      return slots.map((slot, index) => ({ slot, index }));
    }
    const type = Number(this.tab);
    return slots
      .map((slot, index) => ({ slot, index }))
      .filter(({ slot }) => {
        if (!slot) return true;
        const item = this.itemDb.getById(slot.itemId);
        return item?.type === type;
      });
  }

  getVisibleCardSlots() {
    const kwRaw = this.cardKeyword.trim();
    const quality = this.cardQuality ? Number(this.cardQuality) : null;
    const type = this.tab === 'all' ? null : Number(this.tab);

    return this.cardInventory
      .getSlots()
      .map((slot, index) => ({ slot, index }))
      .filter(({ slot }) => {
        if (!slot) return true;
        const card = this.cardDb.getById(slot.cardId);
        if (!card) return false;
        if (this.referenceFaction === 'plant' && !isPlantCard(card)) return false;
        if (this.referenceFaction === 'monster' && !isMonsterCard(card)) return false;
        if (type != null && card.type !== type) return false;
        if (quality != null && card.quality !== quality) return false;
        if (kwRaw) {
          const label = formatCraftCardName(slot.craftQuality, card.name, slot.customName);
          return (
            card.name.includes(kwRaw) ||
            label.includes(kwRaw) ||
            String(card.id).includes(kwRaw)
          );
        }
        return true;
      });
  }

  refresh(root, { rebuildToolbar = true } = {}) {
    for (const amount of root.querySelectorAll('[data-wallet]')) {
      amount.textContent = Math.max(0, Number(this.player?.[amount.dataset.wallet]) || 0).toLocaleString('zh-CN');
    }
    root.querySelectorAll('.bag-mode-tab').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.mode === this.mode);
    });

    if (rebuildToolbar) {
      this.renderToolbar(root);
    }

    // 2026-10-09：储藏室页签 —— 用**独立容器**渲染（不再塞进 #bag-grid，
    // 否则会继承背包格子的 grid 样式，被压成一个格子、其余格子空着），
    // 同时隐藏格子区与详情栏，容器自己横跨剩余两列。
    const storagePanel = root.querySelector('#bag-storage-panel');
    if (this.mode === 'storage') {
      // 2026-10-09（）：储藏室页签把左侧「人物 + 装备」收起来，储藏室独占整行。
      root.querySelector('.bag-body')?.classList.add('bag-body-storage');
      root.querySelector('#bag-grid')?.classList.add('bag-grid-hidden');
      root.querySelector('#bag-detail')?.classList.add('bag-detail-hidden');
      if (storagePanel) {
        storagePanel.hidden = false;
        this.renderStorage(root, storagePanel);
      }
      return;
    }
    root.querySelector('.bag-body')?.classList.remove('bag-body-storage');
    if (storagePanel) storagePanel.hidden = true;
    root.querySelector('#bag-grid')?.classList.remove('bag-grid-hidden');
    root.querySelector('#bag-detail')?.classList.remove('bag-detail-hidden');

    const store = this.getActiveStore();
    const used = store.getUsedCount();
    const max = store.getSlotCount();
    root.querySelector('#bag-used').textContent = used;
    root.querySelector('#bag-max').textContent = max;
    root.querySelector('#bag-capacity-text').childNodes[0].textContent =
      this.mode === 'card' ? '卡牌 ' : '已用 ';

    const expandBtn = root.querySelector('#bag-expand');
    if (expandBtn) {
      const expandInfo = store.getExpandInfo();
      if (expandInfo) {
        expandBtn.textContent = `扩容至 ${expandInfo.nextSlots} 格(💎${expandInfo.gemCost})`;
        expandBtn.disabled = false;
      } else {
        expandBtn.textContent = '已达容量上限';
        expandBtn.disabled = true;
      }
    }

    root.querySelectorAll('.bag-tab').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === this.tab);
    });

    const grid = root.querySelector('#bag-grid');
    grid.className = `bag-grid classic-bag-grid${this.mode === 'card' ? ' bag-grid-cards' : ''}`;
    this.bindGridWheel(grid);

    if (this.mode === 'item') {
      this.renderItemGrid(root, grid);
    } else {
      // 2026-10-09：打开卡牌页先清掉已到期的体验卡。
      this.cardInventory.sweepExpired?.();
      this.renderCardGrid(root, grid);
    }

    const hint = root.querySelector('#bag-detail-hint');
    if (hint) {
      hint.textContent = this.mode === 'card' ? '点击卡牌查看详情' : '点击物品查看详情';
    }

    if (this.selectedIndex >= 0) {
      if (this.mode === 'item') this.renderItemDetail(root);
      else this.renderCardDetail(root);
    } else {
      const detail = root.querySelector('#bag-detail');
      detail.className = 'bag-detail empty';
      detail.innerHTML = `<p>${hint?.textContent ?? '点击查看详情'}</p>`;
    }
    refreshReferenceInventory(this, root);
  }

  bindItemShortcuts(root, grid) {
    const panel = root.querySelector('.classic-bag-screen');
    const close = () => panel.querySelector('.pack-shortcuts')?.remove();
    const cancel = () => {
      close();
      this._movingItem = null;
      grid.querySelector('.pack-source')?.classList.remove('pack-source');
    };
    panel.addEventListener('pointerdown', e => {
      if (!e.target.closest('.pack-shortcuts')) close();
      if (!e.target.closest('#bag-grid,.pack-shortcuts,.reference-bag-pager')) cancel();
    });
    panel.addEventListener('keydown', e => { if (e.key === 'Escape') cancel(); });
    grid.addEventListener('contextmenu', e => {
      const button = e.target.closest('.bag-slot:not(.empty)');
      if (this.mode !== 'item' || !button) return;
      e.preventDefault();
      cancel();
      const index = Number(button.dataset.index);
      const slot = this.inventory.getSlots()[index];
      const item = this.itemDb.getById(slot?.itemId);
      if (!item) return;
      const popup = document.createElement('div');
      popup.className = 'pack-shortcuts';
      popup.innerHTML = `<button type="button" data-quick-use ${this.itemUse.isUsable(item) ? '' : 'disabled'}>使用 ×1</button><button type="button" data-quick-move>✥　移动</button>`;
      panel.append(popup);
      const bounds = panel.getBoundingClientRect();
      const pos = button.getBoundingClientRect();
      popup.style.left = Math.max(0, Math.min(pos.right - bounds.left - 8, panel.clientWidth - popup.offsetWidth - 6)) + 'px';
      popup.style.top = Math.max(0, Math.min(pos.bottom - bounds.top - 14, panel.clientHeight - popup.offsetHeight - 6)) + 'px';
      popup.querySelector('[data-quick-use]').onclick = () => {
        close();
        this.useOneFromSlot(root, button, slot);
      };
      popup.querySelector('[data-quick-move]').onclick = () => {
        close();
        if (this.autoOrganize) return this.toast(root, '手动移动前，请先在背包操作中关闭自动整理');
        this._movingItem = {index, slot};
        button.classList.add('pack-source');
        this.toast(root, '点击目标格移动，按 Esc 取消');
      };
      popup.querySelector('button:enabled')?.focus();
    });
    grid.addEventListener('click', e => {
      const dest = e.target.closest('.bag-slot');
      if (this.mode !== 'item' || !this._movingItem || !dest) return;
      e.stopImmediatePropagation();
      const {index, slot} = this._movingItem;
      cancel();
      const to = Number(dest.dataset.index);
      const slots = this.inventory.getSlots();
      if (index === to || slot !== slots[index] || to < 0 || to >= slots.length) return;
      [slots[index],slots[to]] = [slots[to],slots[index]];
      this.inventory.save();
      this.selectedIndex = -1;
      this.refresh(root, {rebuildToolbar:false});
    }, true);
  }

  useOneFromSlot(root, button, slot) {
    const index = Number(button.dataset.index);
    if (!button.isConnected || this._movingItem || this.mode !== 'item' || this._usingItem ||
        slot !== this.inventory.getSlots()[index] || Number(button.dataset.itemId) !== Number(slot.itemId)) return;
    button.click();
    if (this.selectedIndex === index) root.querySelector('#bag-detail #bag-use:not(:disabled)')?.click();
  }

  renderItemGrid(root, grid) {
    if (this.autoOrganize && this.hasFrontGaps()) this.inventory.organize('default');
    const entries = this.getVisibleItemSlots();
    grid.innerHTML = entries
      .map(({ slot, index }) => {
        if (!slot) {
          return `<button type="button" class="bag-slot empty" data-index="${index}" aria-label="空格子"></button>`;
        }
        const item = this.itemDb.getById(slot.itemId);
        const q = item?.qualityInfo ?? CARD_QUALITY[1];
        const icon = this.itemIcon(item);
        return `
          <button type="button" class="bag-slot${this.selectedIndex === index ? ' selected' : ''}"
            data-index="${index}" style="--quality:${q.color}">
            <span class="bag-slot-icon">${icon}</span>
            <span class="bag-slot-count">${slot.count > 1 ? slot.count : ''}</span>
          </button>`;
      })
      .join('');

    grid.querySelectorAll('.bag-slot:not(.empty)').forEach((btn) => {
      const itemSlot = this.inventory.getSlots()[Number(btn.dataset.index)];
      btn.dataset.itemId = String(itemSlot?.itemId ?? '');
      const item = this.itemDb.getById(itemSlot?.itemId);
      bindItemHover(btn, item, itemSlot, this.itemDb.craftRegistry);
      btn.addEventListener('click', () => {
        audio.playButton('click');
        this.selectedIndex = Number(btn.dataset.index);
        this.refresh(root, { rebuildToolbar: false });
      });
    });
  }

  renderCardGrid(root, grid) {
    if (this.autoOrganize && this.hasFrontGaps()) this.cardInventory.organize('level');
    const entries = this.getVisibleCardSlots();
    grid.innerHTML = entries
      .map(({ slot, index }) => {
        if (!slot) {
          return `<button type="button" class="bag-slot empty" data-index="${index}" aria-label="空格子"></button>`;
        }
        const card = this.cardDb.getById(slot.cardId);
        const cq = resolveCraftQuality(slot.craftQuality);
        const label = formatCraftCardName(slot.craftQuality, card.name, slot.customName);
        // 2026-10-09：体验卡在格子里标剩余天数。
        const trialLeft = this.cardInventory.trialDaysLeft?.(slot) ?? 0;
        const trialBadge = trialLeft > 0 ? `<span class="bag-slot-trial">体验 ${trialLeft}天</span>` : '';
        return `
          <button type="button" class="bag-slot card-bag-slot${this.selectedIndex === index ? ' selected' : ''}"
            data-index="${index}" data-card-grade="${Math.max(1, Number(card.quality) || 1)}" style="--quality:${cq.color}" title="${label}">
            <img src="/sprites/cards/${card.spriteRes}.png" alt="" loading="lazy" />
            ${trialBadge}
            <span class="bag-slot-card-name" style="color:${cq.color}">${label}</span>
            <span class="reference-card-cost"><img src="/battle/jungle/${usesFoodCost(card) ? 'res_food_original' : 'res_sun_complete'}.png" alt="${usesFoodCost(card) ? '食物' : '阳光'}">${Number(card.cost) || 0}</span>
            ${cardStarRows(slot.star ?? slot.strengthLv ?? 0, 'bag-slot-stars')}
          </button>`;
      })
      .join('');

    grid.querySelectorAll('.bag-slot:not(.empty)').forEach((btn) => {
      btn.addEventListener('click', () => {
        audio.playClickCard();
        this.selectedIndex = Number(btn.dataset.index);
        this.refresh(root, { rebuildToolbar: false });
      });
    });
  }

  itemIcon(item) { return bagItemIcon(item); }

  bindGridWheel(grid) {
    if (!grid || grid.dataset.wheelScrollBound === 'true') return;
    grid.dataset.wheelScrollBound = 'true';
    grid.addEventListener('wheel', (event) => {
      if (grid.scrollHeight <= grid.clientHeight || !Number.isFinite(event.deltaY)) return;
      const before = grid.scrollTop;
      grid.scrollTop = Math.max(0, Math.min(
        grid.scrollHeight - grid.clientHeight,
        before + event.deltaY,
      ));
      if (grid.scrollTop !== before) event.preventDefault();
    }, { passive: false });
  }

  renderItemDetail(root) {
    const detail = root.querySelector('#bag-detail');
    const slot = this.inventory.getSlots()[this.selectedIndex];
    if (!slot) return;

    const item = this.itemDb.getById(slot.itemId);
    if (!item) return;

    const [grade, color] = itemGrades[item.quality] || ['特殊','#f2da95'];
    const canUse = this.itemUse.isUsable(item);
    const qtyMode = this.qtyMode === 'number' ? 'number' : 'slider';
    detail.className = 'bag-detail item-sheet';
    detail.innerHTML = `
      <div class="bag-detail-icon" style="--quality:${color}">${this.itemIcon(item)}</div>
      <h2>${item.name}</h2>
      <p class="bag-detail-meta">${itemKinds[item.type] || '道具'} · ${grade}</p>
      <p class="bag-detail-desc">${item.desc || '暂无描述'}</p>
      <p class="bag-detail-count">持有数量：<b>${slot.count}</b></p>
      <p class="bag-detail-sell">出售价格：${item.sellPrice} 金币</p>
      <div class="bag-batch-trade" data-batch-trade>
        <div class="bag-batch-trade-row">
          <span>数量</span>
          <input type="range" min="1" max="${slot.count}" value="1" data-trade-range class="${qtyMode === 'slider' ? '' : 'bag-qty-off'}" aria-label="数量滑块" />
          <input type="number" min="1" max="${slot.count}" value="1" data-trade-count class="${qtyMode === 'number' ? '' : 'bag-qty-off'}" aria-label="数量输入" />
          <button type="button" class="bag-action" data-trade-all>全部</button>
        </div>
        <p class="bag-batch-trade-meta">本次选择 <b data-trade-value>1</b> / ${slot.count}</p>
      </div>
      <div class="bag-detail-actions bag-actions-stack">
        <button type="button" id="bag-use" class="bag-action primary" ${canUse ? '' : 'disabled'}>${canUse ? '打开/使用' : '不可使用'}</button>
        <button type="button" id="bag-sell" class="bag-action">出售</button>
        <button type="button" id="bag-drop" class="bag-action danger">丢弃</button>
      </div>
    `;

    // 2026-10-09：使用/出售/丢弃 共用一个数量控件（滑块或填数字，见工具栏「数量输入」）。
    const useBtn = detail.querySelector('#bag-use');
    const sellBtn = detail.querySelector('#bag-sell');
    const dropBtn = detail.querySelector('#bag-drop');
    const tradeRange = detail.querySelector('[data-trade-range]');
    const tradeCount = detail.querySelector('[data-trade-count]');
    const tradeValue = detail.querySelector('[data-trade-value]');
    const ownedCount = () => Math.max(1, Math.floor(Number(slot.count) || 1));
    const syncQty = (preferred) => {
      const max = ownedCount();
      const raw = preferred == null ? Number(tradeCount?.value ?? tradeRange?.value) : Number(preferred);
      const amount = Math.max(1, Math.min(max, Math.floor(raw) || 1));
      if (tradeRange) { tradeRange.max = String(max); tradeRange.value = String(amount); }
      if (tradeCount) { tradeCount.max = String(max); tradeCount.value = String(amount); }
      if (tradeValue) tradeValue.textContent = String(amount);
      if (useBtn && canUse) useBtn.textContent = amount > 1 ? `打开/使用 ×${amount}` : '打开/使用';
      if (sellBtn) sellBtn.textContent = amount > 1 ? `出售 ×${amount}` : '出售';
      if (dropBtn) dropBtn.textContent = amount > 1 ? `丢弃 ×${amount}` : '丢弃';
      return amount;
    };
    syncQty(1);
    tradeRange?.addEventListener('input', () => syncQty(tradeRange.value));
    tradeCount?.addEventListener('input', () => syncQty());
    tradeCount?.addEventListener('change', () => syncQty());
    detail.querySelector('[data-trade-all]')?.addEventListener('click', () => syncQty(ownedCount()));

    useBtn.addEventListener('click', () => {
      if (!canUse) return;
      // 2026-09-11：改名卡（98）不改卡牌，走独立的「改游戏昵称」弹窗。
      if (Number(item.id) === 98) {
        this._openRenameDialog(root);
        return;
      }
      const amount = syncQty();
      let last = null;
      for (let i = 0; i < amount; i += 1) {
        const current = this.inventory.getSlots()[this.selectedIndex];
        if (!current || current.itemId !== item.id) break;
        const res = this.itemUse.use(item, this.selectedIndex, this.inventory, this.cardInventory, this.player);
        last = res;
        if (res.picker) {
          this._showCardPicker(item.id, this.selectedIndex, item, root);
          return;
        }
        if (!res.ok) break;
      }
      if (last?.ok) {
        this.onPlayerUpdate?.();
        if (!this.inventory.getSlots()[this.selectedIndex]) this.selectedIndex = -1;
        this.refresh(root);
      }
      this.toast(root, last?.message ?? last?.error ?? '完成');
    });

    sellBtn.addEventListener('click', () => {
      const amount = syncQty();
      const gain = item.sellPrice * amount;
      this.inventory.removeAt(this.selectedIndex, amount);
      this.player.gold += gain;
      this.onPlayerUpdate?.();
      if (!this.inventory.getSlots()[this.selectedIndex]) this.selectedIndex = -1;
      this.refresh(root);
      this.toast(root, amount > 1 ? `出售 ${amount} 个，获得 ${gain} 金币` : `出售获得 ${gain} 金币`);
    });

    dropBtn.addEventListener('click', () => {
      const amount = syncQty();
      this.inventory.removeAt(this.selectedIndex, amount);
      if (!this.inventory.getSlots()[this.selectedIndex]) this.selectedIndex = -1;
      this.refresh(root);
      this.toast(root, amount > 1 ? `已丢弃 ${amount} 个` : '已丢弃 1 个');
    });
  }

  renderCardDetail(root) {
    const detail = root.querySelector('#bag-detail');
    const slot = this.cardInventory.getSlots()[this.selectedIndex];
    if (!slot) return;

    const card = this.cardDb.getById(slot.cardId);
    if (!card) return;

    const q = card.qualityInfo;
    const cq = resolveCraftQuality(slot.craftQuality);
    const displayName = card.isExperienceCard
      ? card.name
      : formatCraftCardName(slot.craftQuality, card.name, slot.customName);
    const stats = calculateCardStats(card, slot.craftQuality, slot.star ?? slot.strengthLv, slot.attributeRoll);
    const atk = roundBattleAmount(stats.atk);
    const hp = roundBattleAmount(stats.hp);
    const owned = this.cardInventory.getOwnershipMap().get(card.id) ?? 1;
    const noCraft = card.isExperienceCard
      ? ' · 经验材料 · 不可出战'
      : card.quality >= 5 ? ' · 不可制作' : '';

    detail.className = 'bag-detail';
    detail.innerHTML = `
      <div class="bag-detail-card-thumb" style="--quality:${cq.color}">
        <img src="/sprites/cards/${card.spriteRes}.png" alt="" />
      </div>
      <h2 style="color:${cq.color}">${displayName}</h2>
      <p class="bag-detail-meta">#${card.id} · ${card.typeLabel} · 卡牌品质 ${q.name} · ${cq.baseLabel}底座(${cq.name})${noCraft}${slot.star > 0 ? ` · ${slot.star}星` : ''}${(slot.strengthLv ?? 0) > 0 ? ` · 强化+${slot.strengthLv}` : ''}</p>
      <dl class="bag-card-stats">
        <div><dt>攻击</dt><dd>${atk}</dd></div>
        <div><dt>生命</dt><dd>${hp}</dd></div>
        <div><dt>费用</dt><dd>${card.cost}</dd></div>
        <div><dt>冷却</dt><dd>${stats.cd}s</dd></div>
      </dl>
      <p class="bag-detail-desc">${card.desc || '暂无描述'}</p>
      <p class="bag-detail-count">背包内拥有 <b>${owned}</b> 张</p>
      ${(() => { const left = this.cardInventory.trialDaysLeft?.(slot) ?? 0; return left > 0 ? `<p class="bag-detail-trial">体验卡：剩余 <b>${left}</b> 天，到期后自动失效</p>` : ''; })()}
      <div class="bag-detail-actions">
        ${card.isExperienceCard ? '' : '<button type="button" id="bag-deck-go" class="bag-action primary">编辑卡组</button><button type="button" id="bag-strengthen" class="bag-action">去强化</button><button type="button" id="bag-decompose" class="bag-action">去分解</button>'}
        <button type="button" id="bag-card-drop" class="bag-action danger">移除 1 张</button>
      </div>
    `;

    detail.querySelector('#bag-deck-go').addEventListener('click', () => {
      audio.playSfx('click');
      this.onNavigate?.('battle');
    });

    detail.querySelector('#bag-strengthen').addEventListener('click', () => {
      audio.playSfx('click');
      this.onNavigate?.('smithy', { tab: 'strengthen', cardIndex: this.selectedIndex });
    });

    detail.querySelector('#bag-decompose').addEventListener('click', () => {
      audio.playSfx('click');
      this.onNavigate?.('smithy', { tab: 'decompose', cardIndex: this.selectedIndex });
    });

    detail.querySelector('#bag-card-drop').addEventListener('click', () => {
      this.cardInventory.removeAt(this.selectedIndex);
      this.selectedIndex = -1;
      this.refresh(root);
      this.toast(root, `已移除 1 张「${displayName}」`);
    });
  }

  /**
   * 2026-09-11：改名卡（道具 98）。
   * 服务端 /player/rename 会把新昵称写进数据库并扣掉 1 张改名卡（当前昵称违规时免费），
   * 成功后本地再扣 1 张保持同步。
   */
  _openRenameDialog(root) {
    document.getElementById('rename-card-overlay')?.remove();
    const current = authStore.snapshot?.profile?.nickname || authStore.user?.nickname || '玩家';
    const overlay = document.createElement('div');
    overlay.id = 'rename-card-overlay';
    overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.6);z-index:99999;display:flex;align-items:center;justify-content:center;';
    overlay.innerHTML = `<div style="width:min(420px,92vw);background:#1a1a2e;border:2px solid #8b6914;border-radius:8px;color:#fff;padding:16px;box-shadow:0 0 30px rgba(0,0,0,.8);">
      <h3 style="margin:0 0 10px;font-size:16px;">使用改名卡</h3>
      <p style="margin:0 0 10px;color:#bbb;font-size:12px;">当前昵称：<b style="color:#ffd700;">${current}</b>。新昵称 1~20 个字符，且不能包含违规词汇。</p>
      <input id="rename-card-input" maxlength="20" autocomplete="off" placeholder="输入新昵称" style="width:100%;box-sizing:border-box;padding:8px 10px;border-radius:6px;border:1px solid #555;background:#111;color:#fff;font-size:14px;" />
      <div id="rename-card-msg" style="min-height:18px;color:#ff6b6b;font-size:12px;margin-top:8px;"></div>
      <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:8px;">
        <button type="button" id="rename-card-cancel" style="padding:6px 16px;background:#555;border:0;color:#fff;border-radius:6px;cursor:pointer;">取消</button>
        <button type="button" id="rename-card-confirm" style="padding:6px 16px;background:#c8960c;border:0;color:#000;font-weight:700;border-radius:6px;cursor:pointer;">确认改名</button>
      </div>
    </div>`;
    document.body.appendChild(overlay);

    const input = overlay.querySelector('#rename-card-input');
    const msg = overlay.querySelector('#rename-card-msg');
    const confirmBtn = overlay.querySelector('#rename-card-confirm');
    const close = () => overlay.remove();
    input.focus();
    overlay.querySelector('#rename-card-cancel').addEventListener('click', close);

    confirmBtn.addEventListener('click', async () => {
      const nickname = String(input.value || '').trim();
      const check = validateNickname(nickname);
      if (!check.ok) { msg.textContent = check.message; return; }
      confirmBtn.disabled = true;
      confirmBtn.textContent = '提交中…';
      try {
        const data = await authStore.api.post('/player/rename', { nickname });
        if (data?.snapshot) authStore.snapshot = data.snapshot;
        if (authStore.snapshot?.profile) authStore.snapshot.profile.nickname = nickname;
        if (authStore.user) authStore.user.nickname = nickname;
        if (this.player) this.player.nickname = nickname;
        this.inventory.consumeAt(this.selectedIndex, 1);
        if (!this.inventory.getSlots()[this.selectedIndex]) this.selectedIndex = -1;
        this.onPlayerUpdate?.();
        close();
        this.refresh(root);
        this.toast(root, `昵称已修改为「${nickname}」`);
      } catch (error) {
        msg.textContent = error?.message || '改名失败';
        confirmBtn.disabled = false;
        confirmBtn.textContent = '确认改名';
      }
    });
  }

  _showCardPicker(itemId, slotIndex, item, root) {
    const slots = this.cardInventory.getSlots().filter(s => s && s.cardId);
    const cardQColors = {1:'#aaa',2:'#6BFF00',3:'#00BFFF',4:'#C040FF',5:'#FF8C00',6:'#FF0040'};
    const craftQColors = {1:'#888',2:'#aaa',3:'#6BFF00',4:'#00BFFF',5:'#C040FF'};
    const tierColor = {1:'#959565',2:'#238A1A',3:'#106198',4:'#7B368E',5:'#BE6C3C',6:'#CC0033'};
    const maxStars = {1:12,2:12,3:12,4:12,5:12,6:12};
    const isStarItem = itemId === 81;
    const descMap = {80:'随机改变品质(普通/精良/优秀/完美各有概率)',81:'随机升1-2星或降1星(满星不可选)',88:'重置为0星并返还强化粉',90:'为卡牌重新命名'};

    const cardGrid = slots.map((s,i)=>{
      const card = this.cardDb.getById(s.cardId);
      if(!card)return'';
      const q=s.craftQuality||1, tq=card.quality||1, star=s.strengthLv||0, ms=maxStars[tq]||5;
      const ss='★'.repeat(Math.min(5,star))+(star>5?'+'+ (star-5):'');
      const maxed=isStarItem&&star>=ms;
      const color=tierColor[card.quality||1]||'#aaa';
      // hover tooltip
      const tip=`品质:${craftQualityLabel(q)} | ${star}/${ms}星`;
      return`<button type="button" class="picker-card-slot${maxed?' locked':''}" data-idx="${i}" title="${tip}"
        style="position:relative;width:72px;height:78px;background:${color}33;border:2px solid ${color};border-radius:6px;cursor:${maxed?'not-allowed':'pointer'};opacity:${maxed?'0.4':'1'};overflow:hidden;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:2px;transition:transform 0.15s,box-shadow 0.15s;">
        ${card.spriteRes?`<img src="/sprites/cards/${card.spriteRes}.png" style="width:44px;height:44px;object-fit:contain;">`:''}
        <span style="color:${color};font-size:9px;font-weight:700;line-height:1.1;text-align:center;max-width:100%;">${craftQualityLabel(q)}的${(s.customName||card.name||'卡')}</span>
        <span style="color:#ffd700;font-size:8px;">${ss||'0★'}</span>
        ${maxed?'<span style="position:absolute;top:2px;right:2px;color:#f44;font-size:9px;">满</span>':''}
      </button>`;
    }).join('');

    document.getElementById('card-picker-overlay')?.remove();
    const overlay=document.createElement('div');
    overlay.id='card-picker-overlay';
    overlay.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,0.6);z-index:99999;display:flex;align-items:center;justify-content:center;';
    overlay.innerHTML=`<div class="picker-panel" style="position:absolute;top:10%;left:20%;width:700px;background:#1a1a2e;border:2px solid #8b6914;border-radius:8px;color:#fff;font-size:13px;box-shadow:0 0 30px rgba(0,0,0,0.8);display:flex;flex-direction:column;">
      <div class="picker-header" style="padding:10px 16px;background:#2a2a3e;border-radius:6px 6px 0 0;display:flex;justify-content:space-between;cursor:move;"><span style="font-weight:700;">使用「${item.name}」</span><button id="picker-close" style="background:none;border:none;color:#ff6b6b;font-size:18px;cursor:pointer;">✕</button></div>
      <div style="display:flex;flex:1;min-height:0;">
        <div style="flex:1;padding:10px;overflow-y:auto;max-height:420px;"><p style="color:#aaa;margin:0 0 8px 0;">${descMap[itemId]||'选择一张卡牌'}</p>
          <div style="display:flex;flex-wrap:wrap;gap:6px;justify-content:flex-start;">${cardGrid}</div></div>
        <div id="picker-card-info" style="width:240px;border-left:1px solid #333;padding:10px;overflow-y:auto;max-height:420px;color:#ccc;font-size:12px;">
          <p style="color:#666;text-align:center;">点击左侧卡牌查看详情</p></div>
      </div>
      <div id="picker-msg" style="color:#ff6b6b;font-size:12px;min-height:18px;padding:0 10px;text-align:center;"></div>
      <div style="padding:8px 16px;display:flex;justify-content:flex-end;gap:10px;border-top:1px solid #333;">
        <button id="picker-cancel" style="padding:6px 18px;background:#555;border:none;color:#fff;border-radius:4px;cursor:pointer;">取消</button>
        <button id="picker-confirm" style="padding:6px 18px;background:#c8960c;border:none;color:#000;font-weight:700;border-radius:4px;cursor:pointer;">确认使用</button></div></div>`;
    document.body.appendChild(overlay);
    if(itemId===90){
      // 命名框放在独立区域（picker-msg 上方），点击卡牌刷新详情时不会被 innerHTML 覆盖
      const nameBox=document.createElement('div');
      nameBox.id='picker-name-box';
      nameBox.style.cssText='padding:8px 16px;border-top:1px solid #333;';
      nameBox.innerHTML=`<label style='display:block'>新名称<input id='picker-name-input' maxlength='18' style='display:block;width:100%;margin-top:6px;padding:4px 8px;box-sizing:border-box;'></label>`;
      overlay.querySelector('#picker-msg').insertAdjacentElement('beforebegin',nameBox);
    }

    const panel=overlay.querySelector('.picker-panel');let d=!1,ox=0,oy=0;
    panel.addEventListener('mousedown',e=>{if(!['BUTTON','INPUT','LABEL'].includes(e.target.tagName)){d=!0;ox=e.clientX-panel.offsetLeft;oy=e.clientY-panel.offsetTop;}});
    document.addEventListener('mousemove',e=>{if(d){panel.style.left=(e.clientX-ox)+'px';panel.style.top=(e.clientY-oy)+'px';}});
    document.addEventListener('mouseup',()=>{d=!1;});
    let selectedIdx = -1;
    let transferSourceIdx = -1;
    overlay.querySelectorAll('.picker-card-slot:not(.locked)').forEach((btn,i) => {
      btn.addEventListener('click', () => {
        const clickedIdx = Number(btn.dataset.idx);
        if(itemId===89&&transferSourceIdx<0){
          transferSourceIdx=clickedIdx;
          selectedIdx=-1;
          overlay.querySelector('#picker-msg').textContent='已选择经验来源，请再选择接收经验的卡牌';
        }else{
          selectedIdx=clickedIdx;
        }
        overlay.querySelectorAll('.picker-card-slot').forEach(b => b.style.boxShadow = '');
        btn.style.boxShadow = '0 0 12px ' + (cardQColors[slots[Number(btn.dataset.idx)].craftQuality||1] || '#ffd700');
        // 更新右侧卡牌详情
        const info=overlay.querySelector('#picker-card-info'),s2=slots[Number(btn.dataset.idx)],c2=this.cardDb.getById(s2.cardId);
        if(info&&c2){const cq2=s2.craftQuality||1,ss2=s2.strengthLv||0,cc=craftQColors[cq2]||'#aaa';
          const stats = calculateCardStats(c2, cq2, s2.star ?? ss2, s2.attributeRoll);
          const a = roundBattleAmount(stats.atk);
          const h = roundBattleAmount(stats.hp);
          info.innerHTML='<div style="text-align:center;"><img src="/sprites/cards/'+c2.spriteRes+'.png" style="width:80px;height:80px;object-fit:contain;border:2px solid '+cc+';border-radius:6px;"></div>'
            +'<p style="color:'+cc+';font-weight:700;font-size:14px;text-align:center;margin:6px 0 2px;">'+(craftQualityLabel(cq2))+'的'+ (c2.name||'卡牌') +'</p>'
            +'<p style="color:#ffd700;text-align:center;font-size:12px;margin:2px 0;">'+ ('★'.repeat(Math.min(5,ss2))+(ss2>5?'+'+ (ss2-5):'0★'))+' / '+(maxStars[c2.quality||1]||5)+'★</p>'
            +'<div style="margin-top:8px;border-top:1px solid #333;padding-top:6px;">'
            +'<div style="display:flex;justify-content:space-between;"><span>攻击</span><span style="color:#f66;">'+ a +'</span></div>'
            +'<div style="display:flex;justify-content:space-between;"><span>生命</span><span style="color:#6f6;">'+ h +'</span></div>'
            +'<div style="display:flex;justify-content:space-between;"><span>冷却</span><span style="color:#6bf;">'+ stats.cd +'s</span></div>'
            +'<div style="display:flex;justify-content:space-between;"><span>费用</span><span>'+ (c2.cost||0) +'</span></div></div>'
            +'<p style="margin-top:8px;color:#aaa;font-size:11px;">'+ (c2.desc||'暂无简介') +'</p>'
            +(c2.flavor?'<p style="color:#777;font-size:11px;font-style:italic;">「'+c2.flavor+'」</p>':'');
        }
      });
    });
    const close=()=>overlay.remove();
    overlay.querySelector('#picker-close').onclick=close;
    overlay.querySelector('#picker-cancel').onclick=close;
    overlay.querySelector('#picker-confirm').onclick=()=>{
      if(selectedIdx<0){overlay.querySelector('#picker-msg').textContent='请选择一张卡牌';return;}
      const slot=slots[selectedIdx];if(!slot)return;
      const card=this.cardDb.getById(slot.cardId);
      const extra = itemId === 90 ? { name: (overlay.querySelector('#picker-name-input') || {}).value || card.name } : null;
      const functionalExtra=itemId===89?{sourceSlot:slots[transferSourceIdx]}:extra;
      const msg=this._applyCardEffect(itemId,slotIndex,slot,card,functionalExtra);
      close();this.onPlayerUpdate?.();
      if(!this.inventory.getSlots()[this.selectedIndex])this.selectedIndex=-1;
      this.refresh(root);this.toast(root,msg);
    };
  }
  _applyCardEffect(itemId,slotIndex,slot,card,extra){
    const maxStars={1:12,2:12,3:12,4:12,5:12,6:12};let m='';
    const tq=card.quality||1;
    switch(itemId){
      case 82:{
        // 品质升阶石：满品质时不允许使用（不扣道具），避免白白消耗
        const cur=normalizeCraftQuality(slot.craftQuality);
        if(cur>=5) return '该卡牌品质已达最高';
        slot.craftQuality=cur+1;
        const nm=slot.customName||card.name;
        m=`已成功将${nm}升级一级品质，当前为${craftQualityLabel(slot.craftQuality)}的${nm}`;break;
      }
      case 83:{
        const nm=slot.customName||card.name;
        slot.craftQuality=5;slot.awakened=true;
        m=`成功将${nm}品质提升至完美的`;break;
      }
      case 84:{slot.learnedSkill='attack';m='已学习攻击技能';break;}
      case 85:{slot.learnedSkill='defense';m='已学习防御技能';break;}
      case 86:{slot.learnedSkill='support';m='已学习辅助技能';break;}
      case 87:{delete slot.learnedSkill;m='已遗忘卡牌技能';break;}
      case 89:{const source=extra?.sourceSlot;if(!source||source===slot)return '请选择两张不同的卡牌';const moved=source.strengthLv||0;slot.strengthLv=Math.min(maxStars[tq]||5,(slot.strengthLv||0)+moved);slot.star=slot.strengthLv;source.strengthLv=0;source.star=0;m='已转移 '+moved+' 点强化经验';break;}
      case 90:{
        // 命名笔：空名/纯空格不消耗物品
        const rawName=sanitizeCustomCardName(extra?.name);
        if(!rawName) return '请输入新名称';
        slot.customName=rawName;
        m='卡牌已更名为「'+slot.customName+'」';break;
      }
      case 91:{slot.awakened=true;m='卡牌羁绊已觉醒';break;}
      case 80:{
        const r=Math.random();
        slot.craftQuality=r<0.08?5:r<0.23?4:r<0.43?3:r<0.68?2:1;
        m=`成功将${slot.customName||card.name}洗练为${craftQualityLabel(slot.craftQuality)}的`;break;
      }
      case 81:{
        // 属性洗练石：升星或降星（沿用原概率 +2 / +1 / -1），星级同时写入 star 与 strengthLv
        const d=Math.random()<0.35?2:Math.random()<0.70?1:-1;
        const cur=slot.strengthLv||0, ms=maxStars[tq]||5;
        const ns=Math.max(0,Math.min(ms,cur+d));
        slot.strengthLv=ns; slot.star=ns;
        const nm=slot.customName||card.name;
        m = d>0
          ? `成功将${nm}升星${d}，当前为${ns}`
          : `很遗憾，${nm}降低了${ns}`;
        break;
      }
      case 88:{const ref=Math.floor((slot.strengthLv||0)*0.6);slot.strengthLv=0;if(ref>0)this.inventory.addItem(10001+Math.min(4,Math.floor(tq/2)),ref);m='「'+card.name+'」重置为0星，返还'+ref+'强化粉';break;}
    }
    // 消耗物品；失败则回滚本次效果（物品未扣、效果不生效）
    if(!this.inventory.consumeAt(slotIndex,1)){
      if(itemId===90){delete slot.customName;}
      return '使用失败：物品不可用';
    }
    this.cardInventory.save();
    return m||'已使用';
  }

  toast(root, msg) {
    const el = root.querySelector('#bag-toast');
    el.textContent = msg;
    // 2026-10-09：重播「向上飞再淡出」动画（去掉 hidden 后强制重排，保证每次都能重播）。
    el.classList.remove('hidden', 'bag-toast-rise');
    void el.offsetWidth;
    el.classList.add('bag-toast-rise');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => el.classList.add('hidden'), 3200);
  }
}

export function bagItemIcon(item) {
  const trialCardId = Number(item?.trialCardId);
  if (Number.isInteger(trialCardId) && trialCardId > 0) {
    return `<span class="bag-item-atlas" aria-hidden="true"><i style="width:52px;height:52px;background-image:url(/sprites/cards/${trialCardId}.png);background-size:contain;background-repeat:no-repeat;background-position:center;transform:translate(-50%,-50%)"></i></span>`;
  }
  const materialImage = getCraftMaterialImage(item?.id);
  if (materialImage) {
    return '<span class=bag-item-material data-material-item-id=' + item.id
      + '><img src=' + materialImage + ' alt></span>';
  }
  const materialSprite = getCraftMaterialSprite(item?.id);
  if (materialSprite) {
    const rect = [materialSprite.x, materialSprite.y, materialSprite.width, materialSprite.height].join(',');
    return `<span class='bag-item-material' data-bag-gem-tier='${materialSprite.level}'
      data-sprite-rect='${rect}' style='${getCraftMaterialSpriteStyle(materialSprite)}'></span>`;
  }
  const extension = getItemExtensionSprite(item?.id);
  if (extension) {
    const scale = Math.min(0.5, 62 / Math.max(extension.width, extension.height));
    const rect = [extension.x, extension.y, extension.width, extension.height].join(',');
    return `<span class='bag-item-atlas bag-item-extension' data-sprite-rect='${rect}' aria-hidden='true'><i style='width:${extension.width}px;height:${extension.height}px;background-image:url(${ITEM_EXTENSION_URL});background-position:-${extension.x}px -${extension.y}px;transform:translate(-50%,-50%) scale(${scale.toFixed(4)})'></i></span>`;
  }
  // 2026-10-06：新材料（多特的巫蛊/沃里尔的铠甲/安娜的冰晶/树妖的精元/神秘技能书）
  // 是单张美术图 resources/img/<名字>.png，没有图集条目 → 先按文件名兜底。
  const named = namedItemIconUrl(item);
  if (named) {
    return `<span class="bag-item-atlas" aria-hidden="true"><i style="width:52px;height:52px;background-image:url(${named});background-size:contain;background-repeat:no-repeat;background-position:center;transform:translate(-50%,-50%)"></i></span>`;
  }
  const sprite = ITEM_ATLAS.get(String(item?.img ?? item?.id))
    ?? ITEM_ATLAS.get(String(item?.id))
    ?? ITEM_ATLAS.get('-1');
  if (!sprite) return '<span class="bag-item-fallback">物</span>';
  const width = Math.max(1, Number(sprite.width) || 45);
  const height = Math.max(1, Number(sprite.height) || 45);
  const scale = Math.min(1, 62 / Math.max(width, height));
  return `<span class="bag-item-atlas" aria-hidden="true"><i style="width:${width}px;height:${height}px;background-position:-${sprite.x}px -${sprite.y}px;transform:translate(-50%,-50%) scale(${scale.toFixed(4)})"></i></span>`;
}
