import './MainCityTrialBulletin20260905.css';
import { MainCityView } from './MainCityView.js';
import { RoomView } from './RoomView.js';

const PATCH_FLAG = Symbol.for('clbwz.mainCityTrialBulletin20260905');
const NOTICE_TEXT = '活动中心已开放：签到、测试服奖励、满级经验、补全卡';
const REFILL_NOTICE_TEXT = '活动入口：大转盘旁边的奖杯图标';
const QQ_GROUP_TEXT = '玩家交流群：QQ群 1060910192';
const LOBBY_NOTICE_TEXT = `公告提示：${NOTICE_TEXT}`;

const FEATURE_GROUPS = Object.freeze([
  {
    title: '活动中心 · 试玩福利',
    items: [
      { route: 'activity', label: '森林活动中心', desc: '签到、测试服奖励、满级经验、补全卡' },
      { route: 'smithy', label: '补强化粉和材料', desc: '主城 → 铁匠铺 → 强化 → 点击「补发道具」' },
      { route: 'gallery', label: '全卡体验', desc: '补全后可在图鉴查看全部可收藏卡牌' },
    ],
  },
  {
    title: '战斗玩法',
    items: [
      { route: 'room', label: '游戏大厅', desc: 'PVP / BOSS / 副本 / 练习' },
      { route: 'worldmap', label: '野外冒险', desc: '关卡推进与战斗掉落' },
      { route: 'training', label: '训练营', desc: '新手教程与自由练习' },
    ],
  },
  {
    title: '成长与制作',
    items: [
      { route: 'quest', label: '任务', desc: '主线、日常、成就奖励' },
      { route: 'bag', label: '背包', desc: '卡牌、道具、绑定材料' },
      { route: 'gallery', label: '图鉴', desc: '查看全部卡牌' },
      { route: 'smithy', label: '铁匠铺', desc: '造卡 / 强化 / 加工 / 拆解 / 补发道具' },
      { route: 'shop', label: '商店', desc: '商城与道具' },
    ],
  },
  {
    title: '社交与交易',
    items: [
      { route: 'social', label: '好友', desc: '好友与私聊' },
      { route: 'guild', label: '公会', desc: '公会与公会仓库' },
      { route: 'auction', label: '拍卖行', desc: '非绑定物品交易' },
      { route: 'hall', label: '名人堂', desc: '排行与荣誉' },
      { route: 'settings', label: '设置', desc: '音量与游戏设置' },
    ],
  },
]);

function setClassicTrack(track, text) {
  if (!track) return;
  track.replaceChildren();
  const makeText = () => {
    const node = document.createElement('b');
    node.className = 'classic-broadcast-item';
    node.textContent = text;
    return node;
  };
  const separator = document.createElement('i');
  separator.setAttribute('aria-hidden', 'true');
  separator.textContent = '｜';
  track.append(makeText(), separator, makeText());
}

function applyIdleTrialAnnouncement() {
  if (typeof document === 'undefined') return;
  if (globalThis.__clbwzLastSystemAnnouncement) return;
  const nextNotice = `${NOTICE_TEXT}　｜　${REFILL_NOTICE_TEXT}　｜　${QQ_GROUP_TEXT}`;
  for (const bar of document.querySelectorAll('.classic-system-broadcast')) {
    bar.dataset.systemKind = 'trial-tip';
    bar.classList.remove('is-idle');
    const label = bar.querySelector('.classic-broadcast-label');
    if (label && label.textContent !== '公告提示') label.textContent = '公告提示';
    const track = bar.querySelector('.classic-broadcast-track');
    // 2026-10-06：内容没变就不重写轨道 —— 重写等于 replaceChildren，跑马灯动画会被顶回起点，
    // 从大厅来回切换时看起来就像"公告被刷新了"。（轨道被系统公告顶掉时要能重新写回，所以两个条件都要看。）
    if (bar.dataset.trialNotice === nextNotice && track?.textContent?.includes(NOTICE_TEXT)) continue;
    bar.dataset.trialNotice = nextNotice;
    setClassicTrack(track, nextNotice);
  }
}

function bulletinMarkup() {
  return `
    <aside class="main-city-trial-bulletin" data-trial-bulletin aria-label="试玩公告与功能总览">
      <div class="trial-bulletin-head">
        <strong>试玩公告 / 功能总览</strong>
        <button type="button" class="trial-bulletin-toggle" data-trial-bulletin-toggle aria-label="收起公告板">−</button>
      </div>
      <div class="trial-bulletin-body">
        <button type="button" class="trial-bulletin-important" data-trial-route="activity">
          <span>公告提示</span>
          <b>${NOTICE_TEXT}</b>
          <small>点击前往活动中心</small>
        </button>
        <div class="trial-bulletin-important trial-bulletin-qq" aria-label="玩家交流群">
          <span>玩家交流</span>
          <b>QQ群：1060910192</b>
          <small>问题反馈、联机交流与试玩讨论可加入该群</small>
        </div>
        <div class="trial-bulletin-refill-guide" aria-label="试玩补发位置">
          <button type="button" data-trial-route="activity">
            <b>试玩福利已迁入活动中心</b>
            <span>签到、测试服奖励、满级经验、<strong>补全卡</strong></span>
            <small>点击大转盘旁边的奖杯活动图标进入；补强化粉和材料仍在铁匠铺 → 强化 →「补发道具」</small>
          </button>
        </div>
        ${FEATURE_GROUPS.map((group) => `
          <section class="trial-bulletin-group">
            <h4>${group.title}</h4>
            <div class="trial-bulletin-grid">
              ${group.items.map((item) => `
                <button type="button" class="trial-bulletin-feature" data-trial-route="${item.route}" title="${item.desc}">
                  <b>${item.label}</b>
                  <span>${item.desc}</span>
                </button>
              `).join('')}
            </div>
          </section>
        `).join('')}
        <p class="trial-bulletin-binding-note">绑定材料参与制作，产物一定继承绑定；拍卖行仅允许可交易的非绑定物品。</p>
      </div>
    </aside>`;
}

function injectMainCityBulletin(view, root) {
  const stage = root?.querySelector?.('.classic-city-stage');
  if (!stage || stage.querySelector('[data-trial-bulletin]')) return;
  stage.insertAdjacentHTML('beforeend', bulletinMarkup());
  const panel = stage.querySelector('[data-trial-bulletin]');
  const toggle = panel?.querySelector('[data-trial-bulletin-toggle]');
  toggle?.addEventListener('click', () => {
    const collapsed = panel.classList.toggle('is-collapsed');
    toggle.textContent = collapsed ? '+' : '−';
    toggle.setAttribute('aria-label', collapsed ? '展开公告板' : '收起公告板');
  });
  panel?.querySelectorAll('[data-trial-route]').forEach((button) => {
    button.addEventListener('click', () => {
      const route = button.dataset.trialRoute;
      if (route) view.onNavigate?.(route);
    });
  });
}

function updateLobbyAnnouncement(view) {
  const track = view.root?.querySelector?.('.classic-game-hall .lobby-announcement-track');
  if (!track) return;
  const nextText = `${LOBBY_NOTICE_TEXT}　｜　活动入口：大转盘旁边的奖杯图标 → 活动中心　｜　补全卡/测试服奖励/签到均在活动中心　｜　补强化粉和制作材料：主城 → 铁匠铺 → 强化 →「补发道具」　｜　玩家交流群：QQ群 1060910192　｜　房间最长保留2小时，无真人玩家的房间会自动回收`;
  // 2026-10-06：内容一致就不写 —— 每次回到大厅都写一遍会让公告栏闪一下（文字被重排、动画重开）。
  if (track.textContent === nextText) return;
  track.textContent = nextText;
}

export function installMainCityTrialBulletin20260905() {
  if (globalThis[PATCH_FLAG]) return;
  globalThis[PATCH_FLAG] = true;

  const previousMainRender = MainCityView.prototype.render;
  MainCityView.prototype.render = function renderWithTrialBulletin20260905(root, ...args) {
    const result = previousMainRender.call(this, root, ...args);
    injectMainCityBulletin(this, root);
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(applyIdleTrialAnnouncement);
    } else {
      setTimeout(applyIdleTrialAnnouncement, 0);
    }
    return result;
  };

  const previousRoomRenderShell = RoomView.prototype.renderShell;
  RoomView.prototype.renderShell = function renderShellWithTrialNotice20260905(...args) {
    const result = previousRoomRenderShell.apply(this, args);
    updateLobbyAnnouncement(this);
    return result;
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('clbwz:system-announcement', (event) => {
      if (!event.detail?.clear) return;
      requestAnimationFrame(applyIdleTrialAnnouncement);
    });
    window.__verifyMainCityTrialBulletin20260905 = () => ({
      enabled: true,
      bulletin: Boolean(document.querySelector('[data-trial-bulletin]')),
      notice: NOTICE_TEXT,
      refillGuide: REFILL_NOTICE_TEXT,
      qqGroup: QQ_GROUP_TEXT,
      lobbyNotice: document.querySelector('.lobby-announcement-track')?.textContent ?? '',
    });
  }
}
