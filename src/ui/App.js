import { battleDeckIdentity } from '../core/BattleDeckIdentity.js';
import { MailView } from './MailView.js';
import { LevelUpCelebration } from './LevelUpCelebration.js';
import { CardDatabase } from '../core/CardDatabase.js';
import { nightmareGoldExpMult, scaleRewardsForNightmare } from '../data/NightmareReward20261011.js';
import { installClassicCardTooltip } from './ClassicCardTooltip.js';
import { installSkillTooltip } from './SkillTooltip.js';
import { ItemDatabase, InventoryStore } from '../core/ItemDatabase.js';
import { CardInventoryStore } from '../core/CardInventoryStore.js';
import { HeroSkillStore } from '../core/HeroSkillStore.js';
import { audio } from '../core/AudioManager.js';
// 2026-10-09（要求）：大厅音乐可在设置里二选一（音乐A / 音乐B）。
import { lobbyMusicSrc } from '../core/BattleClientFlags20260910.js';
// 首次进大厅的一次性试听选择弹窗。
import { maybeShowLobbyMusicIntro } from './LobbyMusicIntro20261009.js';
import { authStore } from '../core/AuthStore.js';
import { SESSION_REPLACED_EVENT, SESSION_REPLACED_MESSAGE } from '../core/SessionReplaced.js';
import { CardGallery } from './CardGallery.js';
import { getCraftMaterialImage, getCraftMaterialAtlasSprite } from './SmithyMaterialArtwork.js';
import { BattleView } from './BattleView.js';
import { MainCityView } from './MainCityView.js';
import { bindClassicChat, classicChatMarkup } from './ClassicCityChrome.js';
import { BagView } from './BagView.js';
import { ActivityCenterView } from './ActivityCenterView.js';
import { SmithyView } from './SmithyView.js';
import { TrainingView } from './TrainingView.js';
import { TalentView } from './TalentView.js';
import { PlaceholderView } from './PlaceholderView.js';
import { QuestView } from './QuestView.js';
import { FriendView } from './FriendView.js';
import { HallView } from './HallView.js';
import { GuildView } from './GuildView.js';
import { AuctionView } from './AuctionView.js';
import { SettingsView } from './SettingsView.js';
import { enforceNicknameCompliance20260911 } from './ForcedRename20260911.js';
import { ShopView } from './ShopView.js';
import { WorldMapView, markWorldStageCleared } from './WorldMapView.js';
import { EndlessAdventureView } from './EndlessAdventureView.js';
import { RoomView } from './RoomView.js';
import { LoginView } from './LoginView.js';
import { getBattleRewards, grantPlayerExp } from '../core/PlayerProgression.js';

// 底部导航图标：只有和 resources/img 新图一一对应的按钮才用图片，
// 其余按钮继续沿用 scene.png 图集（保持原有按钮与视觉不变）。
// 用字面量 URL 才能让 Vite 在打包时收集资源。
const NAV_ICONS = Object.freeze({
  shop: new URL('../../resources/img/shop.png', import.meta.url).href,
  bag: new URL('../../resources/img/backpack.png', import.meta.url).href,
  smithy: new URL('../../resources/img/smithy.png', import.meta.url).href,
  mail: new URL('../../resources/img/mail.png', import.meta.url).href,
  gallery: new URL('../../resources/img/handbook.png', import.meta.url).href,
  worldmap: new URL('../../resources/img/wildadventure.png', import.meta.url).href,
  settings: new URL('../../resources/img/set.png', import.meta.url).href,
  main: new URL('../../resources/img/back.png', import.meta.url).href,
  activity: new URL('../../resources/xinsucai/奖杯.png', import.meta.url).href,
});

const BOTTOM_NAV = [
  { id: 'shop', label: '\u5546\u57CE', icon: NAV_ICONS.shop },
  { id: 'bag', label: '\u80CC\u5305', icon: NAV_ICONS.bag },
  { id: 'quest', label: '\u4EFB\u52A1' },
  { id: 'smithy', label: '\u6253\u9020', icon: NAV_ICONS.smithy },
  { id: 'mail', label: '\u90AE\u4EF6', icon: NAV_ICONS.mail },
  { id: 'gallery', label: '\u56FE\u9274', icon: NAV_ICONS.gallery },
  { id: 'social', label: '\u597D\u53CB' },
  // 2026-09-12：底部「大厅」改为进**多人大厅（游戏大厅 = 房间列表）**；原来 id='battle' 会直接 new BattleView 进单机战斗页。
  { id: 'room', label: '\u5927\u5385' },
  { id: 'worldmap', label: '\u66F4\u591A', icon: NAV_ICONS.worldmap },
  { id: 'settings', label: '\u8BBE\u7F6E', icon: NAV_ICONS.settings },
  { id: 'main', label: '\u8FD4\u56DE', icon: NAV_ICONS.main },
];                                                   /*UI索引值  */

const PLACEHOLDER_MODULES = new Set(['guild', 'social', 'hall', 'auction']);
const CITY_OVERLAY_ROUTES = new Set(['gallery', 'quest', 'worldmap', 'social', 'hall', 'auction', 'settings', 'bag', 'shop', 'mail', 'activity']);

const CITY_BGM_ROUTES = new Set([
  'main',
  'gallery',
  'bag',
  'smithy',
  'talent',
  'shop',
  'guild',
  'quest',
  'worldmap',
  'social',
  'mail',
  'activity',
]);

export class App {
  constructor(root) {
    this.root = root;
    this.db = new CardDatabase();
    this.itemDb = new ItemDatabase();
    this.route = 'main';
    this.stats = this.db.getStats();
    this.resetPlayerState();
    this.pendingLoginNotice = '';
    this._lastSessionReplacedAt = 0;
    if (typeof window !== 'undefined') {
      window.addEventListener(SESSION_REPLACED_EVENT, (event) => {
        this.handleSessionReplaced(event?.detail);
      });
    }
  }

  /**
   * 2026-10-10：重建「属于某个账号」的运行时对象。
   *
   * 修玩家反馈的「换号串数据」：App 实例是复用的（登出只做了 authStore.logout() + mount()），
   * 原来构造函数里建的 inventory / cardInventory / heroSkills / player 一直留着上一个号的数据，
   * 换号登录后看到的还是旧对象 —— 光隔离 localStorage 不够，内存里这份也必须重建。
   * 登录成功后、登出后各调一次。
   */
  resetPlayerState() {
    this.levelUpCelebration?.clear();
    this.levelUpCelebration = null;
    this.inventory = new InventoryStore(this.itemDb);
    this.cardInventory = new CardInventoryStore(this.db);
    // 2026-10-10（要求）：新号只给「花生射手 + 核桃卫兵」两张卡。
    // 原来是 grantAllCollectibleCards()：空背包直接发全部可收集卡（带 5 品质 / 2 强化）。
    if (this.cardInventory.getUsedCount() === 0) this.cardInventory.grantStarterCards();
    this.heroSkills = new HeroSkillStore(this.db);
    this.player = this.loadPlayer();
    this.views = {};
  }

  /** 同一账号在别处登录：清掉本设备的登录态并带着提示回到登录页。 */
  handleSessionReplaced(detail = {}) {
    const now = Date.now();
    if (now - this._lastSessionReplacedAt < 500) return;
    this._lastSessionReplacedAt = now;
    this.pendingLoginNotice = String(detail?.message || SESSION_REPLACED_MESSAGE);
    authStore.logout();
    this.resetPlayerState();
    // 清掉可能挂在 body 上的弹窗，避免挡住登录页。
    document.querySelectorAll('dialog[open], .lobby-music-intro, .new-player-tutorial-choice').forEach((node) => node.remove());
    this.mount();
  }

  mount() {
    // 登录门：未登录先注册/登录(取名)，登录后才进入主城
    if (!authStore.isLoggedIn()) {
      this.root.innerHTML = '';
      const initialNotice = this.pendingLoginNotice || '';
      this.pendingLoginNotice = '';
      const login = new LoginView({
        initialNotice,
        onSuccess: () => {
          this.root.innerHTML = '';
          // 2026-10-10：换号后必须重建玩家运行时对象，否则看到的还是上一个号的背包/卡牌/任务。
          this.resetPlayerState();
          this.bootstrap();
        },
      });
      login.render(this.root);
      return;
    }
    // 已有 token：刷新页面后恢复/快照(否则 currentUserId 为空，房主判定失效)
    if (!authStore.user) {
      authStore.restore().then((result) => {
        if (!result) return this.mount();
        this.resetPlayerState();
        this.bootstrap();
      }).catch((error) => {
        if (error?.name === 'AbortError') return;
        if (error?.data?.code === 'SESSION_REPLACED') {
          this.handleSessionReplaced({ message: error.message });
          return;
        }
        if (!authStore.isLoggedIn()) this.mount();
        else this.root.textContent = '恢复账号数据失败，请刷新重试。';
      });
      return;
    }
    this.bootstrap();
  }

  bootstrap() {
    // The login snapshot has been applied. Only subsequent gains should animate.
    this.levelUpCelebration?.clear();
    this.levelUpCelebration = new LevelUpCelebration(this.player.level, authStore.user?.id);
    this.root.innerHTML = '';
    this.root.append(this.renderShell());
    this.bindInteractionGuards();
    this.bindGlobalNotices();
    this.navigate('main');
    this.bindNav();
    // 2026-09-11：上线检查昵称，违规立即要求整改（不修改则自动改名）。
    enforceNicknameCompliance20260911();
  }

  bindInteractionGuards() {
    if (this._guardsBound) return;
    this._guardsBound = true;

    document.addEventListener(
      'dragstart',
      (e) => {
        const t = e.target;
        if (t instanceof HTMLImageElement) {
          e.preventDefault();
          return;
        }
        if (t instanceof HTMLCanvasElement && !t.closest('#drag-ghost')) {
          e.preventDefault();
        }
      },
      true,
    );

    document.addEventListener('contextmenu', (e) => {
      const t = e.target;
      if (
        t instanceof HTMLImageElement ||
        t instanceof HTMLCanvasElement ||
        t?.closest?.('.game-container')
      ) {
        e.preventDefault();
      }
    });

    document.addEventListener('selectstart', (e) => {
      const t = e.target;
      if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement) return;
      if (t?.closest?.('.game-container, .battle-page, .deck-slot, .drag-ghost')) {
        e.preventDefault();
      }
    });
  }

  renderShell() {
    const el = document.createElement('div');
    el.className = 'app-shell';
    el.innerHTML = `
      <div id="view-root" class="view-root"></div>
      <div id="global-notice" class="global-notice hidden"><div><h2 id="global-notice-title"></h2><p id="global-notice-desc"></p><button type="button" id="global-notice-close">\u786E\u5B9A</button></div></div>
      <nav class="bottom-nav">${BOTTOM_NAV.map((n) => `<button type="button" class="bottom-nav-btn${n.icon ? ' has-icon-image' : ''}" data-route="${n.id}" title="${n.label}">${n.icon ? `<img class="bottom-nav-icon" src="${n.icon}" alt="" aria-hidden="true" draggable="false" />` : ''}<span>${n.label}</span></button>`).join('')}
        <button type="button" class="bottom-nav-btn bottom-nav-logout" data-route="__logout" title="切换账号">登出</button>
      </nav>
    `;
    return el;
  }

  bindNav() {
    this.root.querySelectorAll('.bottom-nav-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        audio.playSfx('click');
        if (btn.dataset.route === '__logout') {
          authStore.logout();
          // 2026-10-10：登出也重建（authStore.logout 已把存储命名空间切回未登录态）。
          this.resetPlayerState();
          this.mount();
          return;
        }
        this.navigate(btn.dataset.route);
      });
    });
  }

  static PLAYER_STORAGE_KEY = 'clbwz_player_v1';

  static DEFAULT_PLAYER = { level: 1, exp: 0, hp: 1000, gold: 12800, gem: 50, honor: 120, arena: 80 };

  loadPlayer() {
    try {
      const raw = localStorage.getItem(App.PLAYER_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return { ...App.DEFAULT_PLAYER, ...parsed };
      }
    } catch {  }
    return { ...App.DEFAULT_PLAYER };
  }

  savePlayer() {
    try {
      localStorage.setItem(App.PLAYER_STORAGE_KEY, JSON.stringify(this.player));
    } catch {  }
  }

  syncMuteDisplay() {} // deprecated - no more top HUD

  updateResourceDisplay(sun, food) {
    const sunEl = this.root.querySelector('#ui-sun');
    const foodEl = this.root.querySelector('#ui-food');
    if (sunEl) sunEl.textContent = sun ?? '--';
    if (foodEl) foodEl.textContent = food ?? '--';
  }

  updateHeroHpBar(hp, maxHp) {
    const bar = this.root.querySelector('.hero-hp-bar div');
    if (!bar || hp == null || !maxHp) return;
    bar.style.width = `${Math.max(0, Math.min(100, (hp / maxHp) * 100))}%`;
  }

  updatePlayerDisplay() {
    const goldEl = this.root.querySelector('#ui-gold');
    const gemEl = this.root.querySelector('#ui-gem');
    const levelEl = this.root.querySelector('#ui-level');
    if (goldEl) goldEl.textContent = this.player.gold;
    if (gemEl) gemEl.textContent = this.player.gem;
    if (levelEl) levelEl.textContent = `Lv.${this.player.level}`;
    // 2026-10-23：等级变化 → 任务系统（主线「升至10级」/支线等级补给/等级成就）。
    // 放在 updatePlayerDisplay 里，单机结算、服务端快照、任务领奖加经验等所有来源都能覆盖。
    const level = Math.max(1, Math.floor(Number(this.player.level) || 1));
    this.levelUpCelebration?.sync(level, authStore.user?.id);
    if (level > Number(this._questLevelReported || 0)) {
      this._questLevelReported = level;
      try { QuestView.dispatch('level', { level }); } catch (error) { console.warn('[quest] 等级同步失败', error); }
    }
    this.savePlayer();
  }

  bindGlobalNotices() {
    if (this._noticesBound) return;
    this._noticesBound = true;
    installClassicCardTooltip(this);
    installSkillTooltip(this);
    const refreshQuestGlow = () => {
      const count = QuestView.claimableRewardCount(this.player?.level);
      document.documentElement.dataset.questRewardReady = String(count > 0);
      document.querySelectorAll('.city-quest-arrow').forEach((node) => {
        node.textContent = '可领奖';
      });
    };
    // 2026-10-11 ：「有任务已经完成但是没领取的时候，任务图标要有红色闪烁标志（右下角那个）」。
    // 红色闪烁样式其实早就有了（ClassicCardTooltip.css 的 html[data-quest-reward-ready="true"]），
    // 但这里**只监听 clbwz:quest-state**；而任务进度推进时 QuestView.dispatch 发的是
    // **clbwz:quest-progress** → 打完一局/完成条件后徽章不亮（这才是"没有闪烁"的原因）。
    // 现在三类事件都听：progress（进度变化）/ state / claimed（领取），再加兜底刷新。
    for (const eventName of ['clbwz:quest-progress', 'clbwz:quest-state', 'clbwz:quest-claimed']) {
      window.addEventListener(eventName, refreshQuestGlow);
    }
    window.addEventListener('storage', refreshQuestGlow);
    window.addEventListener('focus', refreshQuestGlow);
    refreshQuestGlow();
    if (!this._questGlowTimer) {
      this._questGlowTimer = window.setInterval(refreshQuestGlow, 1000);   // 低频兜底（开销很小）
    }
    this.root.addEventListener('click', (event) => {
      if (event.target.closest('#global-notice-close')) {
        this.dismissGlobalNotice();
      }
    });
    window.addEventListener('clbwz:quest-complete', (event) => {
      const quest = event.detail?.quest;
      this.showGlobalNotice('Quest complete', quest?.name ?? 'Quest complete');
    });
  }

  showGlobalNotice(title, desc) {
    const notice = this.root.querySelector('#global-notice');
    if (!notice) return;
    this._noticeQueue = this._noticeQueue ?? [];
    if (!notice.classList.contains('hidden')) {
      this._noticeQueue.push({ title, desc });
      return;
    }
    notice.querySelector('#global-notice-title').textContent = title;
    notice.querySelector('#global-notice-desc').innerHTML = desc;
    notice.classList.remove('hidden');
  }

  dismissGlobalNotice() {
    const notice = this.root.querySelector('#global-notice');
    if (!notice) return;
    notice.classList.add('hidden');
    const next = this._noticeQueue?.shift();
    if (next) this.showGlobalNotice(next.title, next.desc);
  }

  handleBattleResult({ won, stage, drops = [], durationMs = 0, mode = 'pve', inlineRewards = false }) {
    // PVP 任务由 BattleView 按局上报；房间奖励由服务器结算并刷新快照。
    if (mode === 'pvp' || mode === 'boss') return;
    if (authStore.isLoggedIn()) {
      const rewardToken = authStore.token;
      // Only the server snapshot grants online rewards. Optimistic local grants
      // used to disappear when the response replaced the inventory.
      const carried = battleDeckIdentity(this.views.battle?.engine);
      return authStore.api.post('/player/stage-result', {
        carried,
        stageId: stage?.stage_id ?? stage?.id ?? null, won, durationMs,
        bestStars: stage?.stars ?? 1,
        drops: drops.map(drop => ({ itemId: Number(drop?.itemId), count: Number(drop?.count) || 1 })),
      }).then(async result => {
        if (authStore.token !== rewardToken) return { ok: false, accountChanged: true };
        if (!result?.ok) throw new Error('结算未完成');
        if (result.firstClear || carried.length || result.pityItemId) {
          // First-clear rewards may include cards, absent from stage-result's
          // item snapshot. A refresh failure must not retry an already paid reward.
          try { await authStore.api.get('/player/snapshot'); }
          catch (error) { console.warn('[battle-rewards] 奖励已入库，卡牌快照暂未刷新', error); }
          if (authStore.token !== rewardToken) return { ok: false, accountChanged: true };
        }
        if (won) markWorldStageCleared(stage.stage_id ?? stage.id);
        if (won) this._pendingBoss = null;
        QuestView.dispatch('gold_gain', { amount: Number(result.goldGain) || 0 });
        this.updatePlayerDisplay();
        if (!inlineRewards) this.showGlobalNotice(won ? '冒险胜利' : '战斗结束',
          `金币 +${Number(result.goldGain) || 0}；经验 +${Number(result.expGain) || 0}。奖励已入库。`);
        return result;
      }).catch(error => {
        if (authStore.token !== rewardToken) return { ok: false, accountChanged: true };
        if (!inlineRewards) this.showGlobalNotice('奖励结算失败', '奖励尚未确认入库，请保留本局结果并检查连接。');
        console.warn('[battle-rewards] settlement failed', error);
        return { ok: false };
      });
    }
    // 2026-10-11：噩梦档单机结算也要 x2.5（与服务端 PveStageSettlement 一致，避免"联机给、单机不给"）
    const reward = getBattleRewards(stage, won);
    const nmMult = nightmareGoldExpMult(stage);
    let totalGold = Math.round(reward.gold * nmMult);
    let totalExp = Math.round(reward.exp * nmMult);
    const special = won ? markWorldStageCleared(stage.stage_id ?? stage.id) : { firstClear: false, rewards: [] };
    // 2026-10-11：噩梦档首通奖励也要 x2.5/x1.6（单机结算与服务端保持一致）
    if (special.firstClear) special.rewards = scaleRewardsForNightmare(special.rewards, stage);
    const specialText = [];
    const persistedDrops = [], rewardNotes = [];
    const dropTotals = new Map();
    for (const drop of Array.isArray(drops) ? drops : []) {
      const itemId = Number(drop?.itemId);
      const count = Math.max(1, Math.min(99, Math.floor(Number(drop?.count) || 1)));
      if (!this.itemDb.getById(itemId)) continue;
      dropTotals.set(itemId, (dropTotals.get(itemId) ?? 0) + count);
    }
    for (const [itemId, count] of dropTotals) {
      const item = this.itemDb.getById(itemId);
      const img = getCraftMaterialImage(itemId);
      // 2026-10-10：专属 DNA 的通用图返回 null（那是"通用 DNA 图"，指出用错了），
      // 这里改用图集里它**自己**的那一格（如 带刀侍卫DNA → 30015）。
      const dnaSprite = img ? null : getCraftMaterialAtlasSprite(itemId);
      const iconHtml = img
        ? `<img src="${img}" alt="" style="width:34px;height:34px;vertical-align:middle;margin-right:6px;border-radius:6px;background:#243b24;">`
        : dnaSprite
          ? `<span style="display:inline-block;width:34px;height:34px;vertical-align:middle;margin-right:6px;border-radius:6px;background:#243b24 url('${dnaSprite.image}') -${dnaSprite.x}px -${dnaSprite.y}px no-repeat;transform:scale(${Math.min(1, 34 / Math.max(dnaSprite.width, dnaSprite.height)).toFixed(3)});"></span>`
          : '';
      if (this.inventory.addItem(itemId, count)) {
        persistedDrops.push({itemId,count});
        specialText.push(`<div style="text-align:left;margin:4px 0;">${iconHtml}战斗掉落：${item.name} ×${count}</div>`);
      } else {
        rewardNotes.push(`背包已满，未获得${item.name} ×${count}`);
        specialText.push(`<div style="text-align:left;margin:4px 0;">${iconHtml}掉落未拾取（背包已满）：${item.name} ×${count}</div>`);
      }
    }
    if (special.firstClear) {
      for (const entry of special.rewards) {
        if (entry.type === 3) {
          totalGold += entry.amount;
          specialText.push(`\u9996\u901a\u91d1\u5e01 +${entry.amount}`);
        } else if (entry.type === 27) {
          totalExp += entry.amount;
          specialText.push(`\u9996\u901a\u7ecf\u9a8c +${entry.amount}`);
        } else if (entry.type === 2) {
          const result = this.cardInventory.addCard(entry.amount, 0, { craftQuality: 1 });
          if (result.ok) {
            rewardNotes.push('首通卡牌 · ' + (this.db.getById(entry.amount)?.name ?? entry.amount));
            specialText.push(`\u9996\u901a\u5361\u724c\uff1a ${this.db.getById(entry.amount)?.name ?? entry.amount}`);
            QuestView.dispatch('card_collect', { count: 1 });
          }
        } else if (entry.type === 1) {
          if (this.inventory.addItem(entry.amount, 1)) persistedDrops.push({itemId:entry.amount,count:1});
          specialText.push(`\u9996\u901a\u9053\u5177\uff1a ${entry.amount}`);
        }
      }
    }
    if (won && this._pendingBoss) { this._pendingBoss = null; }
    this.player.gold = (Number(this.player.gold) || 0) + totalGold;
    const progress = grantPlayerExp(this.player, totalExp);
    QuestView.dispatch('gold_gain', { amount: totalGold });
    this.updatePlayerDisplay();
    const levelText = progress.levelsGained > 0 ? `\uff0c\u7b49\u7ea7 ${progress.level}` : '';
    if (inlineRewards) return {ok:true, goldGain:totalGold, expGain:totalExp, firstClear:special.firstClear,
      persistedDrops, rewardNotes, levelGained:progress.levelsGained > 0 ? progress.level : null};
    const dropHtml = specialText.length ? `<div style="margin-top:8px;">${specialText.join('')}</div>` : '';
    this.showGlobalNotice(
      won ? '\u5192\u9669\u80dc\u5229' : '\u6218\u6597\u7ed3\u675f',
      `<div>\u91d1\u5e01 +${totalGold}; \u7ecf\u9a8c +${totalExp}${levelText}</div>${dropHtml}`,
    );
  }

  syncRouteBgm(route, prevRoute) {
    if (route === 'battle') return;
    // 房间(含房间 PVP 编队/等待)：房间专属音乐 gameRoom.mp3
    if (route === 'room') {
      audio.playBgm('room', { fade: prevRoute === 'battle' });
      return;
    }
    if (!CITY_BGM_ROUTES.has(route)) return;
    const fromBattle = prevRoute === 'battle';
    const firstBoot = audio.getBgmKey() == null;
    // 2026-10-09（要求）：大厅音乐按设置取地址（音乐A = 新大厅曲，音乐B = 原主城曲）。
    audio.playBgm('city', { fade: fromBattle || firstBoot, src: lobbyMusicSrc() });
    // 首次进大厅弹一次「选择大厅音乐（可试听）」，选完记在设置里，之后不再弹（设置页仍可改）。
    maybeShowLobbyMusicIntro();
  }

  renderAdventureScene(root) {
    root.innerHTML = `<section class="adventure-scene"><div class="adventure-scene-map"></div>${classicChatMarkup({ messages: [] })}</section>`;
    const wm = new WorldMapView(this.player, this.db, this.cardInventory, this.inventory, {
      onPlayerUpdate: () => this.updatePlayerDisplay(),
      onNavigate: (route, opts) => this.navigate(route, opts),
      onReturnToPort: () => this.navigate('worldmap', { returnToPort: true }),
    });
    wm.selectedMap = this.adventureDestination;
    wm.render(root.querySelector('.adventure-scene-map'));
    this._adventureChatCleanup = bindClassicChat(root.querySelector('.adventure-scene'));
  }

  navigateFromPanel(route, opts) {
    if (route === 'main' && this._guildPanelActive) return this.navigate('guild', opts);
    return this.navigate(route === 'main' && this.adventureDestination ? 'worldmap' : route, opts);
  }

  navigate(route, opts = {}) {
    const prevRoute = this.route;
    this.views.bag?.talents?.destroy();
    this.views.bag = null;
    this.views.talent?.destroy();
    this.views.talent = null;
    this.views.endless?.destroy();
    this.views.endless = null;
    this.views.guild?.destroy();
    this.views.guild = null;
    if (prevRoute === 'guild' && CITY_OVERLAY_ROUTES.has(route)) this._guildPanelActive = true;
    if (['guild', 'main', 'worldmap', 'battle', 'room'].includes(route)) this._guildPanelActive = false;
    this.views.gallery?.destroy();
    this.views.gallery = null;
    this._adventureChatCleanup?.();
    this._adventureChatCleanup = null;
    if (route === 'main' || opts.returnToPort) this.adventureDestination = null;
    if (route === 'worldmap' && ['continent', 'forest', 'temple'].includes(opts.destination)) this.adventureDestination = opts.destination;
    const independentAdventure = route === 'worldmap' && Boolean(this.adventureDestination);

    if (this.views.battle) {
      this.views.battle.destroy();
      this.views.battle = null;
    }
    if (this.views.room) {
      this.views.room.destroy();
      this.views.room = null;
    }
    document.body.classList.toggle('battle-immersive', route === 'battle');

    this.route = route;
    this.routeOpts = opts;
    this.root.querySelectorAll('.bottom-nav-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.route === route);
    });

    const viewRoot = this.root.querySelector('#view-root');
    viewRoot.innerHTML = '';
    let renderRoot = viewRoot;
    if (CITY_OVERLAY_ROUTES.has(route) && !independentAdventure) {
      if (this._guildPanelActive) {
        const guild = new GuildView({player:this.player, inventory:this.inventory, onNavigate:(next) => this.navigate(next)});
        this.views.guild = guild;
        guild.render(viewRoot);
      } else if (this.adventureDestination) this.renderAdventureScene(viewRoot);
      else {
        const city = new MainCityView((nextRoute) => this.navigate(nextRoute));
        city.render(viewRoot);
      }
      const overlay = document.createElement('section');
      overlay.className = 'city-modal-overlay';
      overlay.innerHTML = `<div class="city-modal-window"><button type="button" class="city-modal-close" aria-label="\u5173\u95ed">X</button><div class="city-modal-content"></div></div>`;
      overlay.querySelector('.city-modal-close').addEventListener('click', () => this.navigate(this._guildPanelActive ? 'guild' : this.adventureDestination ? 'worldmap' : 'main'));
      viewRoot.append(overlay);
      renderRoot = overlay.querySelector('.city-modal-content');
    }

    if (route === 'main') {
      const city = new MainCityView((r) => this.navigate(r));
      city.render(renderRoot);
      this.updateResourceDisplay('--', '--');
    } else if (route === 'gallery') {
      // 传入背包，图鉴才能标出「已拥有 / 未获得」（设置里可切换未获得卡是否显示剪影）。
      const gallery = new CardGallery(this.db, { inventory: this.cardInventory });
      this.views.gallery = gallery;
      gallery.render(renderRoot);
      this.updateResourceDisplay('--', '--');
    } else if (route === 'bag') {
      const bag = new BagView(
        this.itemDb,
        this.inventory,
        this.db,
        this.cardInventory,
        this.player,
        {
          heroSkills: this.heroSkills,
          onPlayerUpdate: () => this.updatePlayerDisplay(),
          onNavigate: (r, o) => this.navigateFromPanel(r, o),
        },
      );
      this.views.bag = bag;
      bag.render(renderRoot);
      this.updateResourceDisplay('--', '--');
    } else if (route === 'training') {
      const training = new TrainingView(
        this.db,
        this.cardInventory,
        this.player,
        { onNavigate: (r, o) => this.navigate(r, o) },
      );
      training.render(renderRoot);
      this.updateResourceDisplay('--', '--');
    } else if (route === 'smithy') {
      const smithy = new SmithyView(
        this.db,
        this.itemDb,
        this.inventory,
        this.cardInventory,
        this.player,
        {
          onPlayerUpdate: () => this.updatePlayerDisplay(),
          onQuestEvent: (event, data) => QuestView.dispatch(event, data),
          initialTab: opts.tab,
          initialCardIndex: opts.cardIndex,
        },
      );
      smithy.render(renderRoot);
      this.updateResourceDisplay('--', '--');
    } else if (route === 'endless') {
      const endless = new EndlessAdventureView(this.db, this.cardInventory, {
        mode: opts.mode, onNavigate: (r, o) => this.navigate(r, o),
      });
      this.views.endless = endless;
      endless.render(renderRoot);
      this.updateResourceDisplay('--', '--');
    } else if (route === 'worldmap') {
      if (independentAdventure) this.renderAdventureScene(renderRoot);
      else {
        const wm = new WorldMapView(
          this.player, this.db, this.cardInventory, this.inventory,
          { onPlayerUpdate: () => this.updatePlayerDisplay(), onNavigate: (r, o) => this.navigate(r, o), onDepart: destination => this.navigate('worldmap', { destination }) },
        );
        wm.render(renderRoot);
      }
      this.updateResourceDisplay('--', '--');
    } else if (route === 'activity') {
      const activity = new ActivityCenterView({
        player: this.player,
        inventory: this.inventory,
        cardInventory: this.cardInventory,
        onPlayerUpdate: () => this.updatePlayerDisplay(),
        onNavigate: (nextRoute, nextOpts) => this.navigateFromPanel(nextRoute, nextOpts),
      });
      activity.render(renderRoot);
      this.updateResourceDisplay('--', '--');
    } else if (route === 'quest') {
      const quest = new QuestView(this.db, this.cardInventory, this.player, {
        onPlayerUpdate: () => this.updatePlayerDisplay(),
        itemDb: this.itemDb,
        inventory: this.inventory,
      });
      quest.render(renderRoot);
      this.updateResourceDisplay('--', '--');
    } else if (route === 'shop') {
      const shop = new ShopView(
        this.itemDb, this.inventory, this.db, this.cardInventory, this.player,
        {
          onPlayerUpdate: () => this.updatePlayerDisplay(),
          onNavigate: (nextRoute) => this.navigateFromPanel(nextRoute),
        },
      );
      shop.render(renderRoot, BOTTOM_NAV.filter(n =>
        ['bag', 'quest', 'smithy', 'mail', 'social', 'settings', 'main'].includes(n.id)));
      this.updateResourceDisplay('--', '--');
    } else if (route === 'talent') {
      const talent = new TalentView(this.db, this.heroSkills, this.player, {
        onPlayerUpdate: () => this.updatePlayerDisplay(),
        onNavigate: (nextRoute) => this.navigate(nextRoute),
      });
      this.views.talent = talent;
      talent.render(renderRoot);
      this.updateResourceDisplay('--', '--');
    } else if (route === 'battle') {
      const battle = new BattleView(this.db, {
        cardInventory: this.cardInventory,
        heroSkills: this.heroSkills,
        player: this.player,
        onResourceChange: (sun, food) => this.updateResourceDisplay(sun, food),
        onHeroHpChange: (hp, maxHp) => this.updateHeroHpBar(hp, maxHp),
        onQuestEvent: (event, data) => QuestView.dispatch(event, data),
        onBattleResult: (result) => this.handleBattleResult(result),
        onNavigate: (route, opts) => this.navigate(route, opts),
        pvp: this.routeOpts?.pvp,
        stageId: this.routeOpts?.stageId,
        enemyRandomMode: this.routeOpts?.enemyRandomMode ?? false,
        boss: this.routeOpts?.boss || null,
        training: this.routeOpts?.training ?? false,
        trainingFreeRes: this.routeOpts?.trainingFreeRes ?? true,
        trainingMap: this.routeOpts?.trainingMap ?? (this.routeOpts?.training ? 'grass' : null),
        deckSlots: this.routeOpts?.deckSlots,
        tryCard: this.routeOpts?.tryCard,
        tryUsage: this.routeOpts?.tryUsage,
      });
      battle.render(renderRoot);
      this.views.battle = battle;
    } else if (route === 'room') {
      const room = new RoomView(this.db, {
        cardInventory: this.cardInventory,
        itemDb: this.itemDb,
        inventory: this.inventory,
        player: this.player,
        // 2026-09-12：房间内战斗（PVP / BOSS / 野外联机）也要带上英雄技能与天赋，
        // 否则被动天赋与 MP 天赋在联机房间战斗中不生效。
        heroSkills: this.heroSkills,
        createBoss: opts?.createBoss,
        stageId: opts?.stageId,
        mapId: opts?.mapId,
        stageName: opts?.stageName,
        enemyRandomMode: opts?.enemyRandomMode ?? false,
        autoCreate: opts?.autoCreate,
        onPlayerUpdate: () => this.updatePlayerDisplay(),
        onNavigate: (r, o) => this.navigate(r, o),
        onBattleResult: (result) => this.handleBattleResult(result),
      });
      room.render(renderRoot);
      this.views.room = room;
    } else if (route === 'social') {
      const friend = new FriendView();
      friend.render(renderRoot);
      this.updateResourceDisplay('--', '--');
    } else if (route === 'hall') {
      const hall = new HallView();
      hall.render(renderRoot);
      this.updateResourceDisplay('--', '--');
    } else if (route === 'guild') {
      const guild = new GuildView({ player:this.player, inventory:this.inventory, onNavigate: (next) => this.navigate(next) });
      this.views.guild = guild;
      guild.render(renderRoot);
      this.updateResourceDisplay('--', '--');
    } else if (route === 'auction') {
      const auction = new AuctionView();
      auction.render(renderRoot);
      this.updateResourceDisplay('--', '--');
    } else if (route === 'settings') {
      const settings = new SettingsView(this.levelUpCelebration);
      settings.render(renderRoot);
      this.updateResourceDisplay('--', '--');
    } else if (route === 'mail') {
      new MailView(this.player, () => this.updatePlayerDisplay(), this).render(renderRoot);
      this.updateResourceDisplay('--', '--');
    } else if (PLACEHOLDER_MODULES.has(route)) {
      new PlaceholderView(route).render(renderRoot);
      this.updateResourceDisplay('--', '--');
    }

    this.syncRouteBgm(route, prevRoute);
    this.syncMuteDisplay();
  }
}
