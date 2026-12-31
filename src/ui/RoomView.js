import { installPlayerMenu } from './PlayerSocial.js';
import { getExpToNextLevel } from '../core/PlayerProgression.js';
import { HERO_MP_MAX } from '../core/SkillRegistry.js';
import { referenceCharacterMarkup } from './ReferenceInventoryLayout.js';
import { MailView } from './MailView.js';
import { TEMPLE_BOSS_IDS } from '../data/AdventureCampaign.js';
/**
 * 战斗大厅(全屏，素材1.png 样式)→ 房间 → 对战。
 *
 * 大厅：房间列表(PVP/BOSS/PVE)· 加入/观战按钮 · 快速加入/查找/创建
 * 创建弹窗：PVP(规模)或 BOSS 挑战(选 BOSS + 难度)
 * 房间简介：PVP={昵称}的房间；BOSS={BOSS名}[难度]；PVE=关卡名
 */
import { SocketClient } from '../network/SocketClient.js';
import { authStore } from '../core/AuthStore.js';
import { BattleRenderer } from '../battle/BattleRenderer.js';
import { BattleView } from './BattleView.js';
import { BattleUnit } from '../battle/BattleUnit.js';
import { calcPlayerHeroHp, LANES, COLS, CELL_W, CELL_H, cellX, cellY, FIELD_LEFT, FIELD_TOP, FIELD_BOTTOM, FIELD_W, FIELD_H } from '../battle/BattleConfig.js';
import { audio } from '../core/AudioManager.js';
import { BOSS_LIST } from '../data/bossList.js';
import { markBossCleared } from '../core/BossProgress.js';
import { resolveBattleBackground } from '../battle/BattleBackground.js';
import { DeckSelectView } from './DeckSelectView.js';
import { BagView } from './BagView.js';
import { QuestView } from './QuestView.js';

// 游戏大厅右下角菜单：只有和 resources/img 新图对得上的按钮才换图标
// （金币按钮本身导航到商城，退出按钮导航回主城，所以分别用商店/返回图）。
const LOBBY_MENU_ICONS = Object.freeze({
  gold: new URL('../../resources/img/shop.png', import.meta.url).href,
  backpack: new URL('../../resources/img/backpack.png', import.meta.url).href,
  mail: new URL('../../resources/img/mail.png', import.meta.url).href,
  settings: new URL('../../resources/img/set.png', import.meta.url).href,
  activity: new URL('../../resources/xinsucai/奖杯.png', import.meta.url).href,
  exit: new URL('../../resources/img/back.png', import.meta.url).href,
});

const SIZE_OPTIONS = [
  { size: '1v1', label: '1v1' },
  { size: '2v2', label: '2v2' },
  { size: '3v3', label: '3v3' },
];

const TYPE_LABEL = { pvp: '竞技房间', boss: 'BOSS 挑战', pve: '冒险大陆', practice: '练习房间' };

function roomCapacity(room) {
  if (room.endless) return 1;
  return Number(room.maxPlayers) || Number(room.maxTeamSize)*2
    || String(room.size||'').split('v').reduce((n,v)=>n+Number(v),0) || 6;
}

export class RoomView {
  constructor(db, {
    cardInventory,
    itemDb,
    inventory,
    player,
    heroSkills,
    createBoss,
    stageId,
    mapId,
    stageName,
    enemyRandomMode = false,
    autoCreate = false,
    onPlayerUpdate,
    onNavigate,
    onBattleResult,
  } = {}) {
    this.db = db;
    this.cardInventory = cardInventory;
    this.onNavigate = onNavigate;
    // 2026-09-11：野外冒险(PVE)联机战斗结束后，回到 App 走现有冒险结算（各自结算）。
    this.onBattleResult = onBattleResult;
    // 2026-09-12：英雄技能/天赋必须在房间内战斗里也带上，否则被动天赋（破釜沉舟/坚韧不屈/
    // 战神祝福/天使之赐）和 MP 天赋在联机房间战斗中全部不生效。
    this.heroSkills = heroSkills ?? null;
    this.createBoss = createBoss || null;
    this.itemDb = itemDb;
    this.inventory = inventory;
    this.player = player;
    this.stageId = stageId;
    this.mapId = mapId;
    this.stageName = stageName;
    this.enemyRandomMode = Boolean(enemyRandomMode);
    this.shouldAutoCreate = Boolean(autoCreate);
    this.onPlayerUpdate = onPlayerUpdate;
    this._autoCreateStarted = false;
    this.socket = new SocketClient({ getToken: () => authStore.token });
    if (typeof window !== 'undefined') window.__roomSocket = this.socket;
    this.room = null;
    this.rooms = [];
    this.snap = null;
    this.myTeam = 'blue';
    this.watchingRoomId = null;
    this.watchingRoom = null;
    this.roomBattleView = null;
    this._spectatorExitBtn = null;
    this.pendingCard = null;
    this.unsubs = [];
    this.filter = 'all';
    this.onResize = null;
  }

  render(root) {
    this.root = root;
    this._destroyed = false;
    // 刷新场景：先恢复登录态(否则 currentUserId 为空，队伍/房主判定失效)
    if (!authStore.user && authStore.isLoggedIn()) {
      void this.restoreRoomAccount(authStore.token);
      return;
    }
    this.openLobby();
  }

  async restoreRoomAccount(token, attempt = 0) {
    if (this._destroyed || token !== authStore.token) return;
    this.root.textContent = '正在读取角色信息…';
    try {
      await authStore.restore();
    } catch (error) {
      if (this._destroyed || (authStore.token && token !== authStore.token)) return;
      const canRetry = authStore.isLoggedIn() && error.status !== 401 && error.status !== 403;
      if (canRetry && attempt < 2) {
        this._entryTimer = setTimeout(() => this.restoreRoomAccount(token, attempt + 1), 450 * (attempt + 1));
        return;
      }
      this.root.textContent = error.message || '角色信息读取失败';
      const retry = document.createElement('button');
      retry.textContent = canRetry ? '重新读取' : '重新登录';
      retry.onclick = () => canRetry ? this.restoreRoomAccount(token) : window.location.reload();
      this.root.append(retry);
      return;
    }
    if (!this._destroyed && token === authStore.token && authStore.user) this.openLobby();
  }

  openLobby() {
    this.renderShell();
    this.bindEvents();
    void this.refreshRooms();
    this.autoCreateRoom();
  }

  autoCreateRoom() {
    if (this._destroyed || this.room || this._autoCreateStarted) return;
    if (!this.createBoss && !(this.shouldAutoCreate && this.stageId != null)) return;
    this._autoCreateStarted = true;
    const payload = this.createBoss
      ? { mode: 'boss', bossId: this.createBoss.bossId, difficulty: this.createBoss.difficulty }
      : { mode: 'pve', stageId: this.stageId, mapId: this.mapId, name: this.stageName };
    const token = authStore.token;
    this.socket.createRoom(payload).then(room => {
      if (this._destroyed || this.room || token !== authStore.token) return;
      this._autoCreateTries = 0;
      this.enterRoom(room);
    }, error => {
      if (token === authStore.token) this.retryAutoCreate(error);
    });
  }

  /**
   * 自动建房失败的处理（2026-09-12）。
   *
   * 玩家刷新页面 / 断线重连后立刻再进"野外冒险"时，服务端可能还挂着上一条
   * （其实已经断开的）连接，于是回一句"你已经在其他房间中" —— 原来这里直接
   * 放弃并退回大厅，界面就成了"没有邀请按钮、也看不到房间"的朴素大厅（报告的
   * "野外冒险多人战斗被覆盖消失了"）。
   * 现在：这种"连接还没回收"的失败会**重试几次**（服务端回收后就能正常接回原房间），
   * 其它错误照旧提示。
   */
  retryAutoCreate(error) {
    if (this._destroyed || this.room) return;
    const message = String(error?.message ?? error ?? '');
    const tries = (this._autoCreateTries ?? 0) + 1;
    this._autoCreateTries = tries;
    const transient = /[账帐]号信息获取失败|已经在其他房间|连接|超时|timeout|not connected|socket/i.test(message);
    if (transient && tries <= 4 && this.root) {
      const token = authStore.token;
      this._entryTimer = setTimeout(() => {
        if (this._destroyed || this.room || token !== authStore.token) return;
        this._autoCreateStarted = false;
        this.autoCreateRoom();
      }, 450 * tries);
      return;
    }
    this._autoCreateStarted = false;
    this.notice(message);
  }

  renderShell() {
    this.root.innerHTML = `
      <div class="lobby-fullscreen classic-game-hall">
        <div class="lobby-stage">
          <div class="lobby-title-bar"><span class="lobby-title">游戏大厅</span></div>
          <div class="lobby-tabs">
            ${['all', 'waiting', 'pvp', 'boss', 'pve', 'practice']
              .map((t, i) => `<button class="lobby-tab ${i === 0 ? 'active' : ''}" data-filter="${t}">${this.tabLabel(t)}</button>`)
              .join('')}
            <input id="lobby-room-query" aria-label="查找房间" type="search" placeholder="房间号或房名" maxlength="40" />
          </div>

          <div class="lobby-rooms">
            <div id="lobby-room-grid" class="lobby-room-grid"></div>
            <div class="lobby-pager">
              <button class="lobby-pg-btn">首页</button>
              <button class="lobby-pg-btn">上一页</button>
              <span class="lobby-pg-info">1/1</span>
              <button class="lobby-pg-btn">下一页</button>
              <button class="lobby-pg-btn">末页</button>
            </div>
          </div>

          <div class="lobby-player">
            <div class="lobby-player-name" id="lobby-player-name">玩家</div>
            <div class="lobby-player-rank"><span>排名</span><b id="lobby-honor"></b></div>
            <div class="lobby-hero">${referenceCharacterMarkup(this.player)}
              <b>Lv.<span id="lobby-player-level"></span></b>
            </div>
            <div class="lobby-player-stats">
              <div class="lobby-stat"><span class="lobby-stat-label">竞技积分</span><span class="lobby-stat-bar" style="--fill:#E7E54A" id="lobby-stat-honor"></span></div>
              <div class="lobby-stat"><span class="lobby-stat-label">经验</span><span class="lobby-stat-bar" style="--fill:#F4A62A" id="lobby-stat-exp"></span></div>
              <div class="lobby-stat"><span class="lobby-stat-label">生命</span><span class="lobby-stat-bar" style="--fill:#F04432;--edge:#9B2118" id="lobby-stat-hp"></span></div>
              <div class="lobby-stat"><span class="lobby-stat-label">魔力</span><span class="lobby-stat-bar" style="--fill:#16A9E8;--edge:#0879B0" id="lobby-stat-mp"></span></div>
            </div>
            <div class="lobby-player-record">
              <span>在线玩家 <b id="lobby-count"></b></span><span>等级</span>
            </div>
            <div class="hall-roster" aria-label="在线玩家及等级">正在读取在线名单…</div>
          </div>

          <div class="lobby-chat">
            <div id="lobby-chat-list" class="lobby-chat-list">
              <div class="lobby-chat-item">[系统] 欢迎来到游戏大厅，请选择房间或快速加入。</div>

            </div>
            <div class="lobby-chat-input-row">
              <input id="lobby-chat-input" type="text" maxlength="200" placeholder="输入消息…" />
              <button id="lobby-chat-send" class="btn-sm">发送</button>
            </div>
          </div>

          <button class="lobby-btn lobby-btn-quick" id="lobby-quick">快速<br>加入</button>
          <button class="lobby-btn lobby-btn-find" id="lobby-find"><svg aria-hidden="true" viewBox="0 0 80 80"><path stroke="#674124" stroke-width="14" stroke-linecap="round" d="M47 47L69 70"/><path stroke="#ffc252" stroke-width="8" stroke-linecap="round" d="M47 47L69 70"/><circle cx="32" cy="32" r="26" fill="#2babc8" stroke="#fff0af" stroke-width="6"/><path d="M15 30Q16 14 32 15" fill="none" stroke="#bdfaff" stroke-linecap="round" stroke-width="5"/></svg>查找</button>
          <button class="lobby-btn lobby-btn-create" id="lobby-create"><svg aria-hidden="true" viewBox="0 0 80 80"><path d="M11 34L40 10L69 34V70H11Z" fill="#ffdf6e" stroke="#84400d" stroke-width="3"/><path d="M5 38L40 8L75 38" stroke="#b5430b" stroke-linejoin="round" stroke-width="10" fill="none"/><path d="M30 70V43H50V70" fill="#984213"/><circle cx="40" cy="29" r="6" fill="#8fdafb" stroke="#83421a" stroke-width="3"/></svg>创建</button>
          <button class="lobby-btn lobby-btn-recharge" id="lobby-recharge">钻石充值</button>

          <div class="lobby-menu">
            <button class="lobby-menu-btn has-icon-image" data-fn="gold"><img class="lobby-menu-icon" src="${LOBBY_MENU_ICONS.gold}" alt="" aria-hidden="true" draggable="false" />商城</button>
            <button class="lobby-menu-btn has-icon-image" data-fn="activity"><img class="lobby-menu-icon" src="${LOBBY_MENU_ICONS.activity}" alt="" aria-hidden="true" draggable="false" />活动</button>
            <button class="lobby-menu-btn has-icon-image" data-fn="mail"><img class="lobby-menu-icon" src="${LOBBY_MENU_ICONS.mail}" alt="" aria-hidden="true" draggable="false" />邮件</button>
            <button class="lobby-menu-btn has-icon-image" data-fn="backpack" id="lobby-fn-backpack"><img class="lobby-menu-icon" src="${LOBBY_MENU_ICONS.backpack}" alt="" aria-hidden="true" draggable="false" />背包</button>
            <button class="lobby-menu-btn" data-fn="friend">好友</button>
            <button class="lobby-menu-btn" data-fn="quest">任务</button>
            <button class="lobby-menu-btn has-icon-image" data-fn="settings"><img class="lobby-menu-icon" src="${LOBBY_MENU_ICONS.settings}" alt="" aria-hidden="true" draggable="false" />设置</button>
            <button class="lobby-menu-btn lobby-menu-exit has-icon-image" id="lobby-exit"><img class="lobby-menu-icon" src="${LOBBY_MENU_ICONS.exit}" alt="" aria-hidden="true" draggable="false" />退出</button>
          </div>

          <!-- 创建说明(只创建 PVP，不选规模) -->
          <div id="lobby-room-inside" class="lobby-room-inside hidden"></div>
          <div id="lobby-battle" class="lobby-battle hidden"></div>
        </div>
      </div>`;
    this.bindShellEvents();
    installPlayerMenu(this.root.querySelector('.hall-roster'));
    clearInterval(this.rosterTimer);
    void this.refreshLobbyRoster();
    this.rosterTimer = setInterval(()=>this.refreshLobbyRoster(), 15000);
    this.renderRoomList();
    this.fitScale();
  }

  fitScale() {
    const stage = this.root?.querySelector('.lobby-stage');
    if (!stage) return;
    const apply = () => {
      const s = Math.min(window.innerWidth / 1632, window.innerHeight / 918);
      stage.style.transform = `scale(${s})`;
    };
    apply();
    window.removeEventListener('resize', this.onResize);
    this.onResize = apply;
    window.addEventListener('resize', this.onResize);
  }

  bindShellEvents() {
    const keepToolInsideRoom = (selector, kind) => {
      this.root.querySelector(selector)?.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopImmediatePropagation();
        this.openLobbyTool(kind);
      });
    };
    keepToolInsideRoom('#lobby-fn-backpack', 'bag');
    keepToolInsideRoom('.lobby-menu-btn[data-fn=quest]', 'quest');
    // 2026-09-11：大厅「设置」不再用旧占位面板，直接打开主城设置页（含帧率开关）。

    this.root.querySelectorAll('.lobby-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.roomPage = 0;
        this.filter = btn.dataset.filter;
        this.root.querySelectorAll('.lobby-tab').forEach((b) => b.classList.toggle('active', b === btn));
        this.renderRoomList();
      });
    });
    this.root.querySelector('#lobby-create').addEventListener('click', () => {
      // 战斗大厅只能创建 PVP 房间(不询问规模，双方人数相等即可开始)
      this.socket
        .createRoom({ mode: 'pvp' })
        .then((room) => this.enterRoom(room))
        .catch((e) => this.notice(e.message));
    });
    this.root.querySelector('#lobby-quick').addEventListener('click', () => {
      const room = this.availableRooms?.[0];
      if (!room) return this.notice('暂无可用房间');
      this.socket.joinRoom(room.id).then((r) => this.enterRoom(r)).catch((e) => this.notice(e.message));
    });
    this.root.querySelector('#lobby-room-query').oninput=()=>{this.roomPage=0;this.renderRoomList();};
    this.root.querySelector('#lobby-find').addEventListener('click', () => {
      void this.refreshRooms();
      const query=this.root.querySelector('#lobby-room-query');
      query.focus(); query.select();
    });
    this.root.querySelector('#lobby-chat-send').addEventListener('click', () => this.sendChat());
    this.root.querySelector('#lobby-chat-input').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') this.sendChat();
    });
    this.root.querySelector('#lobby-recharge').addEventListener('click', () => this.notice('充值功能开发中'));
    this.root.querySelector('.lobby-menu-btn[data-fn="gold"]')?.addEventListener('click', () => this.onNavigate?.('shop'));
    this.root.querySelector('.lobby-menu-btn[data-fn="activity"]')?.addEventListener('click', () => this.onNavigate?.('activity'));
    this.root.querySelector('#lobby-exit').addEventListener('click', () => this.onNavigate?.('main'));
    this.root.querySelector('#lobby-fn-backpack').addEventListener('click', () => this.onNavigate?.('bag'));
    this.root.querySelector('.lobby-menu-btn[data-fn="quest"]').addEventListener('click', () => this.onNavigate?.('quest'));
    // 与主城底部导航的「设置」同一入口：走主城设置页，游戏内也能开显示帧率。
    this.root.querySelector('.lobby-menu-btn[data-fn="settings"]').addEventListener('click', () => this.onNavigate?.('settings'));
    this.root.querySelector('.lobby-menu-btn[data-fn="mail"]')?.addEventListener('click', () => this.openLobbyTool('mail'));
  }

  openLobbyTool(kind) {
    this.root.querySelector('#lobby-tool-overlay')?.remove();
    const overlay = document.createElement('section');
    overlay.id = 'lobby-tool-overlay';
    overlay.style.cssText = 'position:absolute;inset:4%;z-index:100000;background:rgba(12,30,35,.94);border:2px solid #b9df67;border-radius:14px;overflow:auto;color:#fff;';
    overlay.innerHTML = `<button type='button' id='lobby-tool-close' style='position:sticky;float:right;top:10px;right:12px;z-index:2;font-size:24px'>×</button><div id='lobby-tool-content' style='min-height:100%;padding:18px'></div>`;
    this.root.append(overlay);
    Object.assign(overlay.style, {position:'fixed', inset:'0', border:'0', borderRadius:'0'});
    overlay.querySelector('#lobby-tool-content').style.cssText = 'height:100%;box-sizing:border-box;overflow:auto;';
    overlay.querySelector('#lobby-tool-close').style.position = 'absolute';
    overlay.querySelector('#lobby-tool-close')?.addEventListener('click', () => overlay.remove());
    const content = overlay.querySelector('#lobby-tool-content');

    if (kind === 'mail') {
      new MailView(this.player, this.onPlayerUpdate, this).render(content);
    } else if (kind === 'bag' && this.itemDb && this.inventory) {
      new BagView(
        this.itemDb,
        this.inventory,
        this.db,
        this.cardInventory,
        this.player,
        { onPlayerUpdate: this.onPlayerUpdate },
      ).render(content);
    } else if (kind === 'quest' && this.player) {
      new QuestView(this.db, this.cardInventory, this.player, {
        onPlayerUpdate: this.onPlayerUpdate,
        itemDb: this.itemDb,
        inventory: this.inventory,
      }).render(content);
    } else {
      content.innerHTML = '<p>该功能当前不可用。</p>';
    }
    audio.playBgm('room');
  }

  tabLabel(t) {
    return { all: '全部', waiting:'等待', pvp: '竞技', boss: 'BOSS', pve: '副本', practice: '练习' }[t] ?? t;
  }

  sendChat() {
    const input = this.root.querySelector('#lobby-chat-input');
    const text = input?.value.trim();
    if (!text) return;
    this.sendText(text);
    if (input) input.value = '';
  }

  bindEvents() {
    this.unsubs = [
      this.socket.on('rooms:list', (rooms) => {
        this.rooms = rooms ?? [];
        if (!this.room && !this.roomBattleView) this.renderRoomList();
      }),
      this.socket.on('room:snapshot', (room) => {
        if (room && this.room) {
          if (String(room.id) === String(this.room.id)) this.refreshRoom(room);
          return;
        }
        // 观战房间：更新房间状态，战斗开始后自动进入只读战场
        if (room && this.watchingRoomId && Number(room.id) === Number(this.watchingRoomId)) {
          this.watchingRoom = room;
          if (['starting', 'battling'].includes(room.status) && !this.roomBattleView) {
            this.enterSpectatorBattle(room);
          }
          return;
        }
        // 未进房间但收到快照：可能是刷新后残留的旧房间，也可能正在创建/加入(快照先于 ack 到达)
        // 延迟检查：若 600ms 后仍未进房间(非创建/加入场景)，才离开旧房间
        if (room && !this._staleCleanupScheduled) {
          this._staleCleanupScheduled = true;
          setTimeout(() => {
            this._staleCleanupScheduled = false;
            if (!this._destroyed && !this.room && !this._autoCreateStarted) this.socket.leaveRoom().catch(() => {});
          }, 600);
        }
      }),
      this.socket.on('room:starting', (payload = {}) => {
        if (this.watchingRoomId) {
          if (payload?.room) this.watchingRoom = payload.room;
          if (!this.roomBattleView) {
            this.enterSpectatorBattle(payload?.room ?? this.watchingRoom ?? { id: this.watchingRoomId });
          }
          return;
        }
        const me = payload.room?.members?.find(m => String(m.userId) === String(this.currentUserId()));
        if (payload.room && (!this.room || !me)) return;
        if (me) {
          this.room = payload.room;
          this.myTeam = me.team;
        }
        this.root?.querySelector('.room-match-layer')?.remove();
        this.enterBattle();
      }),
      this.socket.on('room:chat', (msg) => this.appendChat(msg)),
      this.socket.on('lobby:chat', (msg) => this.appendChat(msg)),
      this.socket.on('room:kicked', () => {
        this.room = null;
        this.notice('你已被房主移出房间');
        audio.playBgm('room', { fade: true });
        this.exitRoom();
      }),
      this.socket.on('pvp:snapshot', (snap) => {
        this.snap = snap;
        this.renderBattle();
      }),
      this.socket.on('pvp:end', ({ winner }) => {
        const won = winner === this.myTeam;
        this.notice(won ? '胜利！' : '失败…');
        // BattleView 已按局上报任务；旧快照战场才在这里结算，观战不计任务。
        if (!this.room || this.watchingRoomId || this.roomBattleView) return;
        QuestView.dispatch('battle_complete', { count: 1 });
        if (won) QuestView.dispatch('battle_win', { count: 1 });
        if (this.room.mode === 'pvp') {
          QuestView.dispatch('battle_pvp', { count: 1 });
          if (won) QuestView.dispatch('pvp_win', { count: 1 });
          return;
        }
        if (this.room.mode === 'boss') {
          QuestView.dispatch('boss_challenge', { bossId: this.room.bossId, count: 1 });
          if (won) {
            QuestView.dispatch('boss_defeated', { bossId: this.room.bossId, count: 1, difficulty: this.room.difficulty || '简单' });
            markBossCleared(this.room.bossId, this.room.difficulty || '简单');
          }
          return;
        }
        if (this.room.mode === 'pve') {
          QuestView.dispatch('coop_battle_complete', { count: 1 });
          const stage = this.db.stages?.find?.((s) => Number(s.stage_id ?? s.id) === Number(this.room.stageId));
          const adventure = stage?.adventure;
          if (won && adventure) QuestView.dispatch('adventure_complete', {
            count: 1,
            stageId: Number(stage.stage_id ?? stage.id) || null,
            adventureIndex: Number(adventure.index ?? 0) || null,
            route: Number(adventure.route ?? 0),
            act: Number(adventure.act ?? 0) || null,
            node: Number(adventure.node ?? 0) || null,
            difficulty: Number(adventure.difficulty ?? 0),
            challenge: Boolean(adventure.challenge),
            final: Boolean(adventure.final),
          });
        }
      }),
    ];
    this.bindRoomChat();
  }

  destroy() {
    this._destroyed = true;
    clearTimeout(this._entryTimer);
    clearInterval(this.rosterTimer);
    this.exitSpectatorBattleSilent();
    for (const off of this.unsubs) off();
    this.unsubs = [];
    if (this.chatSendHandler) { window.removeEventListener('clbwz:room-chat-send', this.chatSendHandler); this.chatSendHandler = null; }
    window.removeEventListener('resize', this.onResize);
    if (this.snap) this.exitBattle();
    else if (this.room) this.socket.leaveRoom().catch(() => {});
    this.socket.disconnect();
  }

  async refreshRooms() {
    try {
      this.rooms = await this.socket.listRooms();
      this.renderRoomList();
    } catch (e) {
      this.notice(e.message);
    }
  }

  renderRoomList() {
    const grid = this.root.querySelector('#lobby-room-grid');
    if (!grid) return;
    let list = (this.rooms ?? []).filter((r) => ['waiting', 'starting', 'battling'].includes(r.status));
    if (this.filter === 'waiting') list = list.filter(r=>r.status==='waiting');
    else if (this.filter === 'practice') list = list.filter(r=>r.mode==='practice'||r.members?.some(m=>m.isBot));
    else if (this.filter !== 'all') list = list.filter(r=>r.mode === this.filter);
    const query=this.root.querySelector('#lobby-room-query').value.trim().toLowerCase();
    if(query) list=list.filter(r=>String(r.id).padStart(3,'0').includes(query)||String(r.name).toLowerCase().includes(query));
    this.availableRooms = list.filter(r=>r.status==='waiting' && !r.endless && (r.members?.length ?? 0)<roomCapacity(r));
    const pages = Math.max(1,Math.ceil(list.length / 6));
    const page = this.roomPage = Math.max(0, Math.min(this.roomPage || 0,pages-1));
    this.root.querySelector('.lobby-pg-info').textContent = `${page+1} / ${pages}`;
    this.root.querySelectorAll('.lobby-pg-btn').forEach((button,i)=>{
      const target = [0,page-1,page+1,pages-1][i];
      button.disabled = target===page || target<0 || target>=pages;
      button.onclick = ()=>{ this.roomPage=target; this.renderRoomList(); };
    });
    const cells = [];
    for (let i = 0; i < 6; i++) {
      const room = list[page*6+i];
      if (!room) { cells.push('<div class="lobby-room-cell lobby-room-cell-empty" aria-hidden="true"><i></i></div>'); continue; }
      const count = room.members?.length ?? room.playerCount ?? 0;
      const capacity = roomCapacity(room);
      const waiting = room.status==='waiting';
      const join = waiting && (!capacity || count<capacity);
      cells.push(`<div class="lobby-room-cell ${waiting?'is-open':''}" data-room-id="${Number(room.id)}">
        <b class="lobby-room-cell-no">${String(Number(room.id)).padStart(3,'0')}</b>
        <div class="lobby-room-cell-name">${this.escapeHtml(room.name || '对战房间')}</div>
        <button type="button" class="room-watch-btn" title="${waiting?'开战后自动观战':'进入观战'}">观战</button>
        <span class="lobby-room-cell-type ${room.mode==='pvp'?'arena':''}">${TYPE_LABEL[room.mode] ?? '对战房间'}</span>
        <button type="button" title="${join?'点击加入房间':'房间状态'}" class="room-availability ${join?'room-join-btn':''}" ${join?'':'disabled'}>${join?'等待中':waiting?'已满':this.roomStatusLabel(room.status)}</button>
        <strong>${count}${capacity?'/'+capacity:' 人'}</strong></div>`);
    }
    grid.innerHTML = cells.join('');
    grid.querySelectorAll('.lobby-room-cell[data-room-id]').forEach((el) => {
      const roomId = Number(el.dataset.roomId);
      el.querySelector('.room-join-btn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.socket.joinRoom(roomId).then((r) => this.enterRoom(r)).catch((err) => this.notice(err.message));
      });
      el.querySelector('.room-watch-btn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.watchRoom(roomId);
      });
    });
    this.renderPlayerInfo();
  }

  roomStatusLabel(status) {
    if (status === 'battling') return '战斗中';
    if (status === 'starting') return '开始中';
    return '等待中';
  }

  /** 观战：订阅房间快照(只读)。等待中的房间会在开始后自动进入战斗画面。 */
  watchRoom(roomId) {
    const previous = this.watchingRoomId;
    if (previous != null && Number(previous) !== Number(roomId)) {
      this.socket.leaveSpectate(previous).catch(() => {});
      this.socket.leaveWatch().catch(() => {});
      this.exitSpectatorBattleSilent();
    }
    const room = (this.rooms ?? []).find((r) => r.id === roomId) ?? this.watchingRoom;
    this.watchingRoomId = Number(roomId);
    this.watchingRoom = room || null;
    this.socket.watchRoom(Number(roomId))
      .then((r) => {
        this.watchingRoom = r;
        if (['starting', 'battling', 'finished'].includes(r.status)) {
          this.enterSpectatorBattle(r);
        } else {
          this.notice(`正在观战房间 ${roomId}${r.name ? '「' + r.name + '」' : ''}，战斗开始后自动显示`);
        }
      })
      .catch((e) => this.notice(e.message));
  }

  /** 进入观战战场：只读渲染服务端快照，隐藏手牌/技能/部署 UI。 */
  enterSpectatorBattle(room) {
    if (!this.root || !room) return;
    this.exitSpectatorBattleSilent();
    this.watchingRoomId = Number(room.id ?? this.watchingRoomId);
    this.watchingRoom = room;

    const inside = this.root.querySelector('#lobby-room-inside');
    const panel = this.root.querySelector('#lobby-battle');
    this.root.querySelectorAll('.lobby-stage > *').forEach((el) => {
      if (!el.id || !['lobby-battle'].includes(el.id)) el.classList.add('hidden');
    });
    inside?.classList.add('hidden');
    panel?.classList.remove('hidden');
    document.body.classList.add('battle-immersive', 'pvp-battle-active', 'spectator-active');
    audio.playBgm('battle', { fade: true });

    this.roomBattleView = new BattleView(this.db, {
      cardInventory: this.cardInventory,
      // 观战不参与战斗：不能把观众自己的天赋加成套到被观战方的单位上。
      heroSkills: null,
      pvp: {
        roomId: Number(room.id),
        team: 'blue',
        spectator: true,
        mode: room.mode || 'pvp',
        mapId: room.mapId || '4',
        socket: this.socket,
        deckSlots: [],
      },
      onNavigate: this.onNavigate,
    });
    this.roomBattleView.render(panel);

    // 观战只保留战场画布 + 基地血量；移除手牌/技能/重启/关卡选择等交互 UI
    this.roomBattleView.viewRoot?.querySelectorAll?.(
      '#hand, .skill-panel, .battle-fab, #battle-skill, #settings-panel, #stage-picker, #restart-btn, #result-retry, #result-next',
    ).forEach((el) => el?.remove?.());
    this.roomBattleView.viewRoot?.querySelector?.('.battle-immersive-dock')?.classList?.add('hidden');
    this.roomBattleView.viewRoot?.querySelector?.('#place-grid-overlay')?.classList?.add('hidden');

    const exit = document.createElement('button');
    exit.id = 'pvp-exit-ov';
    exit.className = 'pvp-exit-btn spectator-exit-btn';
    exit.type = 'button';
    exit.textContent = '退出观战';
    exit.addEventListener('click', () => this.exitSpectatorBattle());
    document.body.append(exit);
    this._spectatorExitBtn = exit;
  }

  exitSpectatorBattle() {
    const roomId = this.watchingRoomId;
    this.exitSpectatorBattleSilent();
    if (roomId != null) {
      this.socket.leaveSpectate(roomId).catch(() => {});
      this.socket.leaveWatch().catch(() => {});
    }
    audio.playBgm('room', { fade: true });
    void this.refreshRooms();
  }

  exitSpectatorBattleSilent() {
    this.roomBattleView?.destroy?.();
    this.roomBattleView = null;
    this._spectatorExitBtn?.remove?.();
    this._spectatorExitBtn = null;
    document.body.classList.remove('battle-immersive', 'pvp-battle-active', 'spectator-active');
    if (this.root) {
      this.root.querySelector('#lobby-battle')?.classList.add('hidden');
      this.root.querySelector('#lobby-room-inside')?.classList.add('hidden');
      this.root.querySelectorAll('.lobby-stage > *').forEach((el) => {
        if (!el.id || !['lobby-room-inside', 'lobby-battle'].includes(el.id)) el.classList.remove('hidden');
      });
    }
    this.watchingRoomId = null;
    this.watchingRoom = null;
  }

  async refreshLobbyRoster() {
    const list = this.root?.querySelector('.hall-roster');
    if (!list?.isConnected || this.room || this.watchingRoomId || document.hidden || this.rosterRequest === list) return;
    this.rosterRequest = list;
    try {
      const data = await authStore.api.get('/social/lobby-online');
      if (!list.isConnected) return;
      if (!Array.isArray(data.players)) throw new Error('名单不可用');
      this.lobbyProfile = data.profile;
      this.renderPlayerInfo();
      this.root.querySelector('#lobby-count').textContent = '（'+data.players.length+'）';
      list.innerHTML = data.players.map(m=>`
        <div class="online-player ${Number(m.userId)===Number(this.currentUserId())?'is-self':''}">
          <i aria-hidden="true"></i><span data-player-id="${Number(m.userId)}">${this.escapeHtml(m.nickname)}</span>
          <b class="level-${Math.min(4,Math.floor((Number(m.level)||1)/10))}">${Number(m.level)||1}</b>
        </div>`).join('') || '暂无在线玩家';
    } catch {
      if (!list.querySelector('.online-player')) list.textContent='暂时无法读取在线名单，稍后自动重试';
    } finally {
      if (this.rosterRequest === list) this.rosterRequest=null;
    }
  }

  renderPlayerInfo() {
    const p = {...this.player,...authStore.snapshot?.profile,...this.lobbyProfile};
    const level = Math.max(1,Number(p.level)||1);
    const exp = Math.max(0,Number(p.exp)||0);
    const need = getExpToNextLevel(level);
    const progress = need > 0 ? Math.min(100,Math.floor(100*exp/need)) : 100;
    const set = (id, value) => {
      const el = this.root.querySelector('#lobby-'+id);
      if (el) el.textContent = value;
      return el;
    };
    set('player-name', (p.nickname || '玩家') + (p.guildName ? '　〈'+p.guildName+'〉' : ''));
    set('player-level',level);
    set('honor',Number(p.honorRank)>0?p.honorRank:'未上榜');
    set('stat-honor',p.honor ?? 0);
    const meter=set('stat-exp',progress+'%');
    if(meter) {
      meter.style.setProperty('--progress',progress+'%');
      meter.title=need>0?`${exp} / ${need}`:'已满级';
    }
    set('stat-hp',calcPlayerHeroHp(level));
    set('stat-mp',this.heroSkills?.getMpMax?.() ?? p.mp ?? HERO_MP_MAX);
  }

  appendChat(msg) {
    if (!msg) return;
    const list = this.root.querySelector('#lobby-chat-list');
    if (!list) return;
    list.innerHTML += `<div class="lobby-chat-item">${this.escapeHtml(msg.nickname || '')}：${this.escapeHtml(msg.text || '')}</div>`;
    list.scrollTop = list.scrollHeight;
    const log = this.root.querySelector('.exact-room-chat-log');
    if (log) {
      const row = document.createElement('div');
      row.className = 'exact-room-chat-message';
      row.innerHTML = `<b>${this.escapeHtml(msg.nickname || '')}：</b><span>${this.escapeHtml(msg.text || '')}</span>`;
      log.append(row);
      log.scrollTop = log.scrollHeight;
    }
  }

  // ---------------- 房间内(统一用 DeckSelectView 原选卡组界面) ----------------
  enterRoom(room) {
    this._autoCreateStarted = false;
    clearTimeout(this._entryTimer);
    this.room = room;
    this.myTeam = room.members?.find((m) => String(m.userId) === String(this.currentUserId()))?.team ?? 'blue';
    this.root.querySelectorAll('.lobby-stage > *').forEach((el) => {
      if (!el.id || !['lobby-room-inside', 'lobby-battle'].includes(el.id)) el.classList.add('hidden');
    });
    const inside = this.root.querySelector('#lobby-room-inside');
    inside.classList.remove('hidden');
    audio.playBgm('room', { fade: true });
    this.renderRoomInside();
  }

  currentUserId() {
    return authStore.snapshot?.profile?.userId ?? authStore.user?.id ?? '';
  }

  /** 房间快照更新：重新渲染房间界面(成员/规则同步) */
  refreshRoom(room) {
    if (room) this.room = room;
    if (!this.room || !this.root) return;
    this.myTeam = this.room.members?.find((m) => String(m.userId) === String(this.currentUserId()))?.team ?? this.myTeam;
    // 房主随机地图广播（room.mapId）→ 全员同步场景（2=草地、4=冰川、7=黄沙）
    if (this.room.mode === 'pvp' && typeof window !== 'undefined') {
      // 2026-10-11 ：柱子还在随机 -> 这张表只有老 3 张地图 ✗，新地图查不到导致场景飘 ✗
      const sceneByMap = {
        '2': 'grass', '4': 'ice', '7': 'rock',
        '8': 'forest', '9': 'fire', '10': 'beach', '11': 'temple',
      };
      const synced = sceneByMap[String(this.room.mapId)];
      if (synced) window.__pvpMapScene = synced;
    }
    this.renderRoomInside();
  }

  renderRoomInside() {
    const panel = this.root.querySelector('#lobby-room-inside');
    if (!panel || !this.room) return;
    // PVP 房间显示房主随机的地图（全员同步 room.mapId → 地图名）
    if (this.room.mode === 'pvp' && typeof window !== 'undefined') {
      const sceneByMap = {
        '2': '草地', '4': '冰川', '7': '黄沙',
        '8': '古老密林', '9': '火焰', '10': '沙滩', '11': '海底神殿',
      };
      const sceneKeyById = {
        '2': 'grass', '4': 'ice', '7': 'rock',
        '8': 'forest', '9': 'fire', '10': 'beach', '11': 'temple',
      };
      const synced = sceneByMap[String(this.room.mapId)];
      if (synced) window.__pvpMapScene = sceneKeyById[String(this.room.mapId)] ?? null;
    }
    const members = this.room.members ?? [];
    const meId = this.currentUserId();

    const myMember = members.find((m) => String(m.userId) === String(meId));
    const isHost = myMember?.isHost;
    const isBoss = this.room.mode === 'boss';
    const boss = BOSS_LIST.find((b) => b.id === this.room.bossId);
    const stageId = isBoss ? 1 : Number(this.room.stageId || 1);

    const startRoom = () => this.socket.startGame().catch(e => this.notice(e.message));

    // 房间内统一使用 DeckSelectView(原选卡组界面)；房间简介显示在标题
    if (!this.deckSelect) this.deckSelect = new DeckSelectView();
    this.deckSelect.render(panel, {
      db: this.db,
      cardInventory: this.cardInventory,
      deckSlots: undefined,
      stageId,
      stages: this.db.stages?.slice(0, 20) ?? [],
      mode: this.room.mode,
      playerName: myMember?.nickname || authStore.snapshot?.profile?.nickname || '玩家',
      playerLv: myMember?.level ?? authStore.snapshot?.profile?.level ?? 1,
      isOwner: Boolean(isHost),
      roomState: {
        roomId: this.room.id,
        myUserId: meId,
        stageName: this.room.name || '对战房间',
        members,
        myTeam: this.myTeam,
        allowUnbalanced: Boolean(this.room.allowUnbalanced),
        randomMatch: Boolean(this.room.randomMatch),
        match: this.room.match,
        onCancelMatch: () => this.socket.emitAck('room:cancel-match').catch(e => this.notice(e.message)),
        bossInfo: isBoss && boss ? { name: boss.name, difficulty: this.room.difficulty || boss.difficulty, hp: boss.hp } : null,
        onReady: () => this.socket.setReady(!myMember?.ready).then((r) => this.refreshRoom(r)).catch((e) => this.notice(e.message)),
        onStart: startRoom,
        onKick: id => this.socket.kick(id).then(r => this.refreshRoom(r)).catch(e => this.notice(e.message)),
        onSetRule: (v) => this.socket.setRule(v).then((r) => this.refreshRoom(r)).catch((e) => this.notice(e.message)),
        onRandomMatch: (v) => this.socket.setRandomMatch(v).then((r) => this.refreshRoom(r)).catch((e) => this.notice(e.message)),
        onChangeMap: (mapId) => this.socket.changeMap(mapId).then((r) => this.refreshRoom(r)).catch((e) => this.notice(e.message)),
        onSwitch: () => this.socket.switchTeam().then((r) => this.refreshRoom(r)).catch((e) => this.notice(e.message)),
      },
      onConfirm: startRoom,
      onBack: () => this.leaveRoom(),
    });

    // 渲染后按房间地图(room.mapId)更新随机地图按钮显示（房主/其他玩家都可见）
    if (this.room.mode === 'pvp') {
      const sceneByMap = {
        '2': { icon: '🌿', label: '草地' }, '4': { icon: '❄️', label: '冰川' }, '7': { icon: '🏜️', label: '黄沙' },
        '8': { icon: '🌳', label: '古老密林' }, '9': { icon: '🔥', label: '火焰' },
        '10': { icon: '🏖️', label: '沙滩' }, '11': { icon: '🔱', label: '海底神殿' },
      };
      const info = sceneByMap[String(this.room.mapId)];
      if (info) {
        const labelEl = panel.querySelector('.dice-label');
        if (labelEl) labelEl.textContent = `${info.label}地图`;
        const iconEl = panel.querySelector('.dice-icon');
        if (iconEl) iconEl.textContent = info.icon;
        const btn = panel.querySelector('.dice-btn');
        if (btn) btn.title = `随机地图（当前：${info.label}地图）`;
      }
    }
  }

  /** 房间内聊天：监听 BattleRoomExact 聊天框的发送事件(clbwz:room-chat-send) */
  bindRoomChat() {
    if (this.chatSendHandler) return;
    this.chatSendHandler = (e) => {
      const text = e.detail?.message;
      if (text) this.sendText(String(text));
    };
    window.addEventListener('clbwz:room-chat-send', this.chatSendHandler);
  }

  /** 发送消息：房间内走房间聊天，大厅走全局聊天 */
  sendText(text) {
    if (!text || !text.trim()) return;
    if (this.room) this.socket.sendChat(text.trim()).catch((e) => this.notice(e.message));
    else this.socket.sendLobbyChat(text.trim()).catch((e) => this.notice(e.message));
  }

  exitRoom() {
    this.room = null;
    void this.refreshLobbyRoster();
    const inside = this.root.querySelector('#lobby-room-inside');
    if (inside) { inside.classList.add('hidden'); inside.innerHTML = ''; }
    this.root.querySelectorAll('.lobby-stage > *').forEach((el) => {
      if (!el.id || !['lobby-room-inside', 'lobby-battle'].includes(el.id)) el.classList.remove('hidden');
    });
    this.root.querySelector('#lobby-room-inside')?.classList.add('hidden');
    this.root.querySelector('#lobby-battle')?.classList.add('hidden');
    void this.refreshRooms();
  }

  leaveRoomSilent() {
    this.socket.leaveRoom().catch(() => {});
  }

  leaveRoom(destination = null) {
    this.socket.leaveRoom().then(() => {
      this.room = null;
      if (destination && this.root?.isConnected) {
        this.onNavigate?.('worldmap', { destination });
        return;
      }
      audio.playBgm('room', { fade: true });
      this.exitRoom();
    }).catch((e) => this.notice(e.message));
  }

  // ---------------- 对战战场 ----------------
  enterBattle() {
    if (this.room?.mode === 'pve') {
      this.onNavigate?.('battle', {
        stageId: Number(this.room.stageId || this.stageId || 1),
        enemyRandomMode: this.enemyRandomMode,
      });
      return;
    }
    this.root.querySelector('#lobby-room-inside').classList.add('hidden');
    const panel = this.root.querySelector('#lobby-battle');
    panel.classList.remove('hidden');
    // PVP：房间容器内直接渲染野外战斗(BattleView 完整实现：背景/柱子/资源/手牌/放置/攻击，本地引擎 + 部署转发)
    if (this.room?.mode === 'pvp') {
      this.roomBattleView = new BattleView(this.db, {
        cardInventory: this.cardInventory,
        heroSkills: this.heroSkills ?? globalThis.__clbwzHeroSkills ?? null,
        player: this.player,
        pvp: { roomId: this.room.id, room: this.room, socket: this.socket },
        onNavigate: this.onNavigate,
        onQuestEvent: (event, data) => QuestView.dispatch(event, data),
      });
      this.roomBattleView.render(panel);
      this.attachPvpExit(panel);
      return;
    }
    // BOSS/PVE 快照战场（BOSS 按 BOSS 定义选场景背景）
    document.body.classList.add('battle-immersive');
    const isBossMode = this.room?.mode === 'boss';
    const roomBoss = isBossMode && this.room?.bossId ? BOSS_LIST.find((b) => b.id === this.room.bossId) : null;
    const roomBg = resolveBattleBackground({ stage_type: roomBoss ? 2 : 0 }, { bossId: this.room?.bossId || null });
    panel.innerHTML = `
      <div class="page battle-page battle-immersive-page">
        <div class="battle-stage-bar">
          <span class="battle-map-label">🗺️ ${roomBg.sceneLabel}地图</span>
        </div>
        <div class="battle-game-wrap battle-scene" style="--field-left:${FIELD_LEFT}px;--field-top:${FIELD_TOP}px;--field-bottom:${FIELD_BOTTOM}px;--bg-grass:url('${roomBg.baseUrl}');--bg-map:url('${roomBg.baseUrl}');--bg-base:url('${roomBg.baseUrl}')">
          <div class="game-container">
            <div class="top-ui">
              <span class="res-hud res-sun">☀ <b id="pvp-energy">--</b></span>
              <div id="hand" class="hand-cards"></div>
            </div>
            <div class="base-hp-slot player"><div class="base-hp-bg" aria-hidden="true"></div><div class="hp" id="orb-player-hp">--</div><div class="label">己方基地</div></div>
            <div class="base-hp-slot enemy"><div class="base-hp-bg" aria-hidden="true"></div><div class="hp" id="orb-enemy-hp">--</div><div class="label">敌方基地</div></div>
            <div class="battlefield-wrap">
              <div id="place-grid-overlay" class="place-grid-overlay"></div>
              <canvas id="battle-canvas" class="battle-canvas"></canvas>
            </div>
            <div id="deploy-tip" class="deploy-tip"></div>
            <button type="button" id="pvp-exit" class="pvp-exit-btn">退出战斗</button>
          </div>
        </div>
      </div>`;
    // 网格 cells(同野外：12×5)
    const overlay = panel.querySelector('#place-grid-overlay');
    if (overlay) {
      const cells = [];
      for (let lane = 0; lane < LANES; lane++) {
        for (let col = 0; col < COLS; col++) {
          cells.push(`<div class="place-grid-cell" data-lane="${lane}" data-col="${col}" style="left:${cellX(col)}px;top:${cellY(lane)}px;width:${CELL_W}px;height:${CELL_H}px"></div>`);
        }
      }
      overlay.innerHTML = cells.join('');
    }
    // canvas 尺寸(同野外：战场 wrap 实际尺寸 + 网格同 scale)
    const stage = panel.querySelector('.battlefield-wrap');
    const canvas = panel.querySelector('#battle-canvas');
    if (stage && canvas) {
      const w = Math.max(1, stage.clientWidth);
      const h = Math.max(1, stage.clientHeight);
      canvas.width = w;
      canvas.height = h;
      const scale = Math.min(w / FIELD_W, h / FIELD_H);
      this.renderer = new BattleRenderer(canvas);
      this.renderer.fieldScale = scale;
      if (overlay) {
        Object.assign(overlay.style, {
          width: `${FIELD_W * scale}px`,
          height: `${FIELD_H * scale}px`,
          transform: `scale(${scale})`,
          transformOrigin: '0 0',
        });
      }
    } else {
      this.renderer = new BattleRenderer(canvas);
      this.renderer.resize?.();
    }
    panel.querySelector('#pvp-exit').addEventListener('click', () => this.exitBattle());
    canvas.addEventListener('click', (e) => {
      if (!this.snap || !this.pendingCard) return;
      const rect = canvas.getBoundingClientRect();
      const col = Math.floor(((e.clientX - rect.left) / rect.width) * 12);
      const lane = Math.floor(((e.clientY - rect.top) / rect.height) * 5);
      this.socket.pvpDeploy(this.pendingCard.id, lane, col)
        .then(() => { this.pendingCard = null; this.updateDeployTip(); this.renderHand(); })
        .catch((err) => this.notice(err.message));
    });
    this.renderBattle();
  }

  /** PVP：退出战斗(离开房间回大厅) */
  attachPvpExit(panel) {
    if (!panel || panel.querySelector('#pvp-exit-ov')) return;
    const btn = document.createElement('button');
    btn.id = 'pvp-exit-ov';
    btn.textContent = '退出战斗';
    btn.className = 'pvp-exit-btn';
    btn.style.cssText = 'position:fixed;top:14px;right:16px;z-index:400;';
    btn.addEventListener('click', () => {
      this.roomBattleView?.stopLoop?.();
      this.roomBattleView?.pvpSocket?.disconnect?.();
      this.roomBattleView = null;
      this.exitBattle();
    });
    document.body.append(btn);
    this._pvpExitBtn = btn;
  }

  exitBattle() {
    document.body.classList.remove('battle-immersive');
    // 离房前记录关卡所属区域，PVP 保留大厅返回路径。
    this.renderer = null;
    this.snap = null;
    if (this.room) {
      const { mode, bossId } = this.room;
      const destination = mode === 'pve' ? 'continent'
        : mode === 'boss' ? (TEMPLE_BOSS_IDS.includes(bossId) ? 'temple' : 'forest') : null;
      this.leaveRoom(destination);
      return;
    }
    this.root.querySelector('#lobby-battle').classList.add('hidden');
    this.root.querySelector('#lobby-room-inside').classList.remove('hidden');
    this.renderRoomInside();
  }

  renderBattle() {
    if (!this.snap || !this.renderer) return;
    // 旧快照战场同样直接消费服务端柱子类型，不能每次绘制重新抽取。
    const snapshotUnits = this.snap.units ?? [];
    const fakeEngine = {
      time: this.snap.t ?? 0,
      status: this.snap.status ?? 'playing',
      units: snapshotUnits.map((u) => {
        const card = this.db.getById(u.cardId);
        const unit = new BattleUnit({ card, lane: u.lane, col: u.col, team: u.team });
        if (u.res != null) unit.res = u.res;
        unit.uid = u.uid;
        unit.hp = u.hp;
        unit.maxHp = u.maxHp;
        if (u.state === 'stun') unit.stunnedUntil = this.snap.t + 1;
        if (u.state === 'frozen') unit.frozenUntil = this.snap.t + 1;
        return unit;
      }),
      getBattleSpriteRes: () => new Set(
        snapshotUnits.map((u) => String(u.res ?? u.cardId ?? '')),
      ),
      projectiles: [], floats: [], deployEffects: [], impactFx: [], bumpFx: [], logs: [],
      heroHp: this.snap.heroHp?.blue ?? 0,
      enemyHeroHp: this.snap.heroHp?.red ?? 0,
      sunlight: this.snap.energy?.blue ?? 0,
      food: 0,
    };
    this.renderer.draw(fakeEngine);
    const orbB = this.root.querySelector('#orb-player-hp');
    if (orbB) orbB.textContent = fakeEngine.heroHp;
    const orbR = this.root.querySelector('#orb-enemy-hp');
    if (orbR) orbR.textContent = fakeEngine.enemyHeroHp;
    const en = this.root.querySelector('#pvp-energy');
    if (en) en.textContent = Math.floor(this.snap.energy?.[this.myTeam] ?? 0);
    this.renderHand();
  }

  /** 手牌：野外卡牌样式(deck-slot)，点击选卡 → 点击战场部署 */
  renderHand() {
    const hand = this.root.querySelector('#hand');
    if (!hand) return;
    hand.innerHTML = '';
    const energy = this.snap?.energy?.[this.myTeam] ?? 0;
    const candidates = this.db.cards.filter((c) => c.id < 500).slice(0, 8);
    for (const card of candidates) {
      const affordable = Number(card.costA ?? 1) <= energy;
      const selected = this.pendingCard?.id === card.id;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `deck-slot ${selected ? 'selected' : ''} ${affordable ? '' : 'unavailable'}`;
      btn.dataset.handIdx = String(card.id);
      btn.title = card.desc ?? card.name;
      btn.innerHTML = `
        <span class="slot-face">
          <img class="slot-portrait" src="/sprites/cards/${card.spriteRes}.png" alt="" draggable="false" />
        </span>
        <span class="slot-meta">
          <span class="slot-name">${this.escapeHtml(card.name)}</span>
          <span class="slot-cost">☀${card.costA ?? 1}</span>
        </span>`;
      btn.addEventListener('click', () => {
        this.pendingCard = this.pendingCard?.id === card.id ? null : card;
        this.updateDeployTip();
        this.renderHand();
      });
      hand.append(btn);
    }
  }

  /** 放置提示：选卡后提示点击战场 */
  updateDeployTip() {
    const tip = this.root.querySelector('#deploy-tip');
    if (!tip) return;
    tip.textContent = this.pendingCard
      ? `放置[${this.pendingCard.name}]→ 点击己方半场网格部署`
      : '';
    tip.classList.toggle('visible', Boolean(this.pendingCard));
  }

  escapeHtml(text) {
    return String(text ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;');
  }

  notice(text) {
    const box = this.root.querySelector('.lobby-fullscreen');
    if (!box) return;
    let toast = box.querySelector('.lobby-toast');
    if (!toast) {
      toast = document.createElement('div');
      toast.className = 'lobby-toast';
      box.append(toast);
    }
    toast.textContent = text;
    toast.classList.add('show');
    setTimeout(() => toast.classList.remove('show'), 2500);
  }
}
