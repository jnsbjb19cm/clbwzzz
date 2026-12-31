import './ActivityCenterView.css';
import { questPeriodKey } from '../data/QuestPeriods.js';
import { ForestFair } from './ForestFair.js';
import { fairTabs } from '../data/ForestFair.js';
import { forestCommissions, expeditionStages, workshopGoals, commissionArt } from './ForestCommissions.js';
import { getExpToReachLevel, grantPlayerExp, PLAYER_LEVEL_CAP } from '../core/PlayerProgression.js';
import { playerStorageUserId } from '../core/PlayerStorage20261010.js';
import { audio } from '../core/AudioManager.js';
import { itemIconMarkup } from './ItemIcon.js';
import { authStore } from '../core/AuthStore.js';
import { SIGN_REWARDS, normalizeSignClaimed, signProgressFor, chinaDateKey } from '../data/ActivitySignRewards.js';

const STORE_KEY = 'clbwz_activity_center_v1';
const TROPHY_URL = new URL('../../resources/xinsucai/奖杯.png', import.meta.url).href;

const ART = Object.freeze({
  gift: new URL('../../resources/img/specialgift.png', import.meta.url).href,
  exp: new URL('../../resources/img/activity-icon-exp.png', import.meta.url).href,
  gold: new URL('../../resources/img/activity-icon-gold.png', import.meta.url).href,
  diamond: new URL('../../resources/img/activity-icon-diamond.png', import.meta.url).href,
  cardEgg: new URL('../../resources/img/mysteryegg5.png', import.meta.url).href,
  clover: new URL('../../resources/img/clover.png', import.meta.url).href,
});

const TAB_IDS = new Set([...fairTabs.map(([id])=>id), 'daily-play', 'daily-workshop', 'commissions', 'signin', 'boss', 'test', 'max', 'cards']);

const DAILY_EVENTS = {
  'daily-play': {
    title: '每日出勤', required: 2, reward: { gold: 800, gem: 5 },
    goals: [['dq2', 1, '完成 1 场战斗'], ['dq8', 3, '释放 3 次技能'], ['dq15', 1, '尝试 1 次野外冒险']],
  },
  'daily-workshop': {
    title: '工坊开张', required: 1, reward: { exp: 500, gem: 3 },
    goals: [['dq11', 1, '加工 1 次材料'], ['dq12', 1, '制作 1 张卡牌']],
  },
};

function dailyEventProgress(event, day) {
  try {
    const quests = JSON.parse(localStorage.getItem('clbwz_quest_v12') || '{}');
    const progress = quests.dailyDate === day ? quests.dailyProgress : {};
    return event.goals.map(([id, goal, label]) => ({
      label, done: Number(progress?.[id]) >= goal,
    }));
  } catch {
    return event.goals.map(([, , label]) => ({ label, done: false }));
  }
}

const BOSS_MILESTONES = Object.freeze([
  { kills: 5, eggId: 93, eggName: '1级卡蛋', gold: 3000, gem: 20, items: [] },
  { kills: 10, eggId: 94, eggName: '2级卡蛋', gold: 6000, gem: 40, items: [{ id: 50013, label: '3级宝石', count: 2 }] },
  { kills: 20, eggId: 95, eggName: '3级卡蛋', gold: 12000, gem: 80, items: [{ id: 50014, label: '4级宝石', count: 3 }] },
  { kills: 30, eggId: 96, eggName: '4级卡蛋', gold: 20000, gem: 120, items: [{ id: 50024, label: '4级保护符', count: 2 }] },
  { kills: 50, eggId: 97, eggName: '5级卡蛋', gold: 30000, gem: 200, items: [{ id: 53005, label: '神秘技能书', count: 1 }] },
]);

function questTotals() {
  try {
    const state = JSON.parse(localStorage.getItem('clbwz_quest_v12') || '{}');
    return state?._extra ?? {};
  } catch {
    return {};
  }
}

function bossDefeatCount() {
  return Math.max(0, Math.floor(Number(questTotals().totalBossDefeats) || 0));
}


function todayKey(date = new Date()) {
  return chinaDateKey(date.getTime());
}

function yesterdayKey() {
  const date = new Date();
  date.setDate(date.getDate() - 1);
  return todayKey(date);
}

function defaultState() {
  return {
    dailyEventClaims: {},
    lastSignDate: '',
    signPeriod: '',
    signDay: 0,
    signClaimed: [],
    bossClaimed: [],
    commissionsClaimed: [],
    testServerClaimed: false,
    enhanceExpClaimed: false,
    activeTab: 'signin',
  };
}

function normalizeClaimed(raw, fallbackDay = 0) {
  return normalizeSignClaimed(raw, fallbackDay);
}

function normalizeBossClaimed(raw) {
  return [...new Set((Array.isArray(raw) ? raw : []).map(Number).filter((kills) => BOSS_MILESTONES.some((m) => m.kills === kills)))].sort((a, b) => a - b);
}

function normalizeCommissionClaimed(value) {
  return Array.from(new Set((Array.isArray(value) ? value : []).map((id) => String(id)).filter(Boolean)));
}

function applyServerActivityPayload(view, data) {
  const activity = data?.activity;
  if (!view || !activity) return;
  if (Array.isArray(activity.bossClaimed)) view.state.bossClaimed = normalizeBossClaimed(activity.bossClaimed);
  if (Array.isArray(activity.commissionsClaimed)) view.state.commissionsClaimed = normalizeCommissionClaimed(activity.commissionsClaimed);
  if (activity.activeTab) view.activeTab = String(activity.activeTab);
  saveState(view.state);
  view.onPlayerUpdate?.();
}


function loadState() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE_KEY) || '{}');
    const signDay = Math.max(0, Math.min(14, Number(raw.signDay) || 0));
    return {
      dailyEventClaims: Object.fromEntries(Object.keys(DAILY_EVENTS).map(id => [id, String(raw.dailyEventClaims?.[id] || '')])),
      lastSignDate: String(raw.lastSignDate || ''),
      signPeriod: String(raw.signPeriod || ''),
      signDay,
      signClaimed: normalizeClaimed(raw.signClaimed, signDay),
      bossClaimed: normalizeBossClaimed(raw.bossClaimed),
      commissionsClaimed: forestCommissions.filter(event => Array.isArray(raw.commissionsClaimed) && raw.commissionsClaimed.includes(event.id)).map(event => event.id),
      testServerClaimed: raw.testServerClaimed === true,
      enhanceExpClaimed: raw.enhanceExpClaimed === true,
      activeTab: TAB_IDS.has(raw.activeTab) ? raw.activeTab : 'signin',
    };
  } catch {
    return defaultState();
  }
}

function saveState(state) {
  try {
    const latest = loadState();
    for (const id of Object.keys(DAILY_EVENTS)) {
      const savedDay = latest.dailyEventClaims[id];
      if (savedDay && savedDay > (state.dailyEventClaims[id] || '')) state.dailyEventClaims[id] = savedDay;
    }
    const saved = latest.commissionsClaimed;
    state.commissionsClaimed = [...new Set([...saved, ...state.commissionsClaimed])];
    localStorage.setItem(STORE_KEY, JSON.stringify(state));
    return true;
  } catch { return false; }
}

function getSignProgress(state) {
  return signProgressFor(state, todayKey(), yesterdayKey());
}

function rewardItemList(reward) {
  const list = [];
  if (Array.isArray(reward?.items)) list.push(...reward.items);
  if (reward?.item) list.push(reward.item);
  return list.filter((item) => item && (item.id != null || item.itemId != null));
}

function rewardText(reward) {
  const itemText = rewardItemList(reward).map((item) => {
    const count = Math.max(1, Number(item.count ?? item.amount ?? 1) || 1);
    return `${item.label ?? item.name ?? `道具${item.id ?? item.itemId}`} ×${count}`;
  });
  return [
    reward.gold && `金币 ${reward.gold}`,
    reward.gem && `钻石 ${reward.gem}`,
    reward.exp && `经验 ${reward.exp}`,
    ...itemText,
  ].filter(Boolean).join(' · ');
}

function rewardItemChip(item) {
  const id = Number(item?.id ?? item?.itemId);
  const count = Math.max(1, Number(item?.count ?? item?.amount ?? 1) || 1);
  const label = String(item?.label ?? item?.name ?? (id > 0 ? `道具${id}` : '奖励'));
  const icon = id > 0
    ? itemIconMarkup(id, 19)
    : `<img class="activity-chip-icon" src="${ART.cardEgg}" alt="" draggable="false" />`;
  return `<span class="activity-chip item" title="${label} ×${count}">${icon}<span>${label} ×${count}</span></span>`;
}

function rewardChips(reward) {
  return [
    reward.gold && `<span class="activity-chip gold" title="金币 ${Number(reward.gold).toLocaleString()}"><img class="activity-chip-icon" src="${ART.gold}" alt="" draggable="false" />${Number(reward.gold).toLocaleString()}</span>`,
    reward.gem && `<span class="activity-chip gem" title="钻石 ${Number(reward.gem).toLocaleString()}"><img class="activity-chip-icon" src="${ART.diamond}" alt="" draggable="false" />${Number(reward.gem).toLocaleString()}</span>`,
    reward.exp && `<span class="activity-chip exp" title="经验 ${Number(reward.exp).toLocaleString()}"><img class="activity-chip-icon" src="${ART.exp}" alt="" draggable="false" />${Number(reward.exp).toLocaleString()}</span>`,
    ...rewardItemList(reward).map(rewardItemChip),
  ].filter(Boolean).join('');
}

export class ActivityCenterView {
  constructor({ player, inventory, cardInventory, onPlayerUpdate, onNavigate } = {}) {
    this.player = player;
    this.inventory = inventory;
    this.cardInventory = cardInventory;
    this.onPlayerUpdate = onPlayerUpdate;
    this.onNavigate = onNavigate;
    this.state = loadState();
    this.activeTab = this.state.activeTab;
    this.toastTimer = null;
    this.fair = new ForestFair(this,rewardChips,rewardText);
  }

  grant(rewards = {}) {
    let levels = 0;
    if (Number(rewards.gold) > 0) this.player.gold = Math.max(0, Number(this.player.gold) || 0) + Number(rewards.gold);
    if (Number(rewards.gem) > 0) this.player.gem = Math.max(0, Number(this.player.gem) || 0) + Number(rewards.gem);
    if (Number(rewards.exp) > 0) levels = grantPlayerExp(this.player, Number(rewards.exp)).levelsGained;
    this.onPlayerUpdate?.();
    return levels;
  }

  toast(message) {
    const node = this.root?.querySelector('[data-activity-toast]');
    if (!node) return;
    node.textContent = message;
    node.classList.remove('hidden', 'bag-toast-rise');
    void node.offsetWidth;
    node.classList.add('bag-toast-rise');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => node.classList.add('hidden'), 3200);
  }

  playClick() {
    try { audio.playSfx('click'); } catch { /* ignore audio failure */ }
  }

  tabIcon(id) {
    if (fairTabs.some(tab=>tab[0]===id)) return this.fair.icon(id);
    if (id === 'signin') return `<span class="activity-tab-icon is-clover" style="background-image:url('${ART.clover}')"></span>`;
    if (id === 'boss') return `<img class="activity-tab-icon" src="${ART.cardEgg}" alt="" draggable="false" />`;
    if (id === 'commissions') return `<img class="activity-tab-icon" src="${TROPHY_URL}" alt="" />`;
    if (id === 'test') return `<img class="activity-tab-icon" src="${ART.gift}" alt="" draggable="false" />`;
    if (id === 'max') return `<img class="activity-tab-icon" src="${ART.exp}" alt="" draggable="false" />`;
    return `<img class="activity-tab-icon" src="${ART.cardEgg}" alt="" draggable="false" />`;
  }

  bannerFor(id, progress) {
    const fair = fairTabs.find(tab=>tab[0]===id);
    if (fair) return this.fair.banner(fair);
    const daily = DAILY_EVENTS[id];
    if (daily) return {
      title: daily.title, kicker: '每日活动', desc: `任选 ${daily.required} 项达成，领取今日奖励。`,
      meta: '每日刷新', art: `<img class="activity-banner-art" src="${ART.gift}" alt="" />`,
    };
    if (id === 'commissions') return {
      kicker: '常驻活动', title: '森林委托', desc: '完成巡防、协防与收集委托，在这里领取金币。',
      meta: `已领取 ${this.state.commissionsClaimed.length} / ${forestCommissions.length}`,
      art: `<img class="activity-banner-art" src="${TROPHY_URL}" alt="" />`,
    };
    if (id === 'boss') {
      const count = bossDefeatCount();
      return {
        kicker: '长期挑战', title: 'BOSS讨伐', desc: '累计击败任意 BOSS，领取阶段奖励。',
        meta: `已击败 ${count} 次`,
        art: `<img class="activity-banner-art" src="${ART.cardEgg}" alt="" draggable="false" />`,
      };
    }
    if (id === 'test') {
      return {
        kicker: '测试服限定', title: '测试服奖励', desc: '每个账号限领一次。',
        meta: this.state.testServerClaimed ? '状态：已领取' : '状态：可领取',
        art: `<img class="activity-banner-art" src="${ART.gift}" alt="" draggable="false" />`,
      };
    }
    if (id === 'max') {
      return {
        kicker: '一次性补偿', title: '满级经验', desc: '领取后自动补足等级经验。',
        meta: this.state.enhanceExpClaimed ? '状态：已领取' : '状态：可领取',
        art: `<img class="activity-banner-art is-exp" src="${ART.exp}" alt="" draggable="false" />`,
      };
    }
    if (id === 'cards') {
      return {
        kicker: '常驻福利', title: '补全卡', desc: '补齐账号缺少的可收藏卡。',
        meta: '每个账号均可使用',
        art: `<img class="activity-banner-art" src="${ART.cardEgg}" alt="" draggable="false" />`,
      };
    }
    return {
      kicker: '月度签到', title: '14日签到', desc: '每天签到一次，第 8 天起奖励提升，每月可完成一轮。',
      meta: progress.complete ? '本月已完成' : `本月进度 ${progress.claimed.length} / 14`,
      art: `<span class="activity-banner-clover" style="background-image:url('${ART.clover}')"></span>`,
    };
  }

  signCard(day, progress) {
    const reward = SIGN_REWARDS[day - 1];
    const claimed = progress.claimed.includes(day);
    const current = !claimed && day === progress.day && progress.canClaim;
    const locked = !claimed && !current;
    const state = claimed ? '已领取' : current ? '今日可领' : '未解锁';
    const badge = day === 8 ? '奖励提升' : day === 14 ? '最终奖励' : '';
    return `<article class="activity-sign-day ${claimed ? 'is-claimed' : current ? 'is-current' : 'is-locked'} ${day === 7 || day === 14 ? 'is-milestone' : ''}">
      <div class="activity-sign-day-head"><small>第 ${day} 天</small><i>${badge}</i></div>
      <div class="activity-sign-rewards">${rewardChips(reward)}</div>
      <span class="activity-sign-state">${state}</span>
    </article>`;
  }

  signPage(progress) {
    const day = progress.day;
    const buttonText = progress.complete ? '本月已完成' : !progress.canClaim ? '今日已签到' : `领取第 ${day} 天奖励`;
    return `<section class="activity-sign-panel">
      <div class="activity-stage-head">
        <div><span class="activity-eyebrow">签到奖励</span><h2>${progress.complete ? '本月签到已完成' : progress.canClaim ? `第 ${day} 天奖励待领取` : `第 ${day} 天奖励已领取`}</h2><p>每天 0 点刷新，每月 1 日重置；连续签到 14 天领取全部奖励。</p></div>
        <button type="button" class="activity-claim primary" data-activity-sign ${progress.canClaim ? '' : 'disabled'}>${buttonText}</button>
      </div>
      <div class="activity-sign-grid">${SIGN_REWARDS.map((item) => this.signCard(item.day, progress)).join('')}</div>
      <div class="activity-stage-foot"><span>每月可完成一轮</span><span>本月已领 ${progress.claimed.length} / 14</span></div>
    </section>`;
  }

  offerPage(id) {
    if (id === 'test') {
      const claimed = this.state.testServerClaimed;
      const testExp = getExpToReachLevel(this.player, 5);
      const testExpChip = `<span class="activity-chip exp" title="${testExp > 0 ? `经验 ${testExp.toLocaleString()}，升至5级` : '经验已达到5级'}"><img class="activity-chip-icon" src="${ART.exp}" alt="" draggable="false" />${testExp > 0 ? `+${testExp.toLocaleString()} · 升至5级` : '经验已达到5级'}</span>`;
      return `<section class="activity-offer-page">
        <div class="activity-offer-art"><img src="${ART.gift}" alt="" draggable="false" /></div>
        <div class="activity-offer-copy">
          <span class="activity-eyebrow">测试服限定 · 每号一次</span>
          <h2>测试服奖励</h2>
          <p>领取后奖励直接入账。经验补足至 5 级，每个账号只能领取一次。</p>
          <div class="activity-reward-chips">${rewardChips({ gold: 50000, gem: 500 })}${testExpChip}</div>
          <button type="button" class="activity-claim primary" data-activity-test ${claimed ? 'disabled' : ''}>${claimed ? '已领取' : '领取奖励'}</button>
        </div>
      </section>`;
    }
    if (id === 'max') {
      const claimed = this.state.enhanceExpClaimed;
      return `<section class="activity-offer-page">
        <div class="activity-offer-art is-exp"><img src="${ART.exp}" alt="" draggable="false" /></div>
        <div class="activity-offer-copy">
          <span class="activity-eyebrow">一次性补偿 · 每号一次</span>
          <h2>满级经验</h2>
          <p>领取后经验直接入账，达到满级后不再累计经验。</p>
          <div class="activity-reward-chips">${rewardChips({ exp: getExpToReachLevel(this.player, PLAYER_LEVEL_CAP) })}</div>
          <button type="button" class="activity-claim primary" data-activity-enhance-exp ${claimed ? 'disabled' : ''}>${claimed ? '已领取' : '领取奖励'}</button>
        </div>
      </section>`;
    }
    return `<section class="activity-offer-page">
      <div class="activity-offer-art"><img src="${ART.cardEgg}" alt="" draggable="false" /></div>
      <div class="activity-offer-copy">
        <span class="activity-eyebrow">常驻福利 · 不消耗材料</span>
        <h2>补全卡</h2>
        <p>补齐账号缺少的可收藏卡。只补未拥有的卡，背包已满时无法领取。</p>
        <div class="activity-card-note"><span>只补缺少卡牌</span><span>不扣材料</span><span>背包需留空位</span></div>
        <button type="button" class="activity-claim primary" data-activity-grant-cards>补全卡</button>
      </div>
    </section>`;
  }

  bossPage() {
    const count = bossDefeatCount();
    const claimed = new Set(normalizeBossClaimed(this.state.bossClaimed));
    const next = BOSS_MILESTONES.find((entry) => count < entry.kills) || BOSS_MILESTONES[BOSS_MILESTONES.length - 1];
    const pct = Math.min(100, Math.round((count / Math.max(1, next.kills)) * 100));
    const cards = BOSS_MILESTONES.map((entry) => {
      const done = claimed.has(entry.kills);
      const ready = !done && count >= entry.kills;
      const label = done ? '已领取' : ready ? '领取' : `还差 ${entry.kills - count} 次`;
      return `<article class="activity-boss-mile ${done ? 'is-claimed' : ready ? 'is-ready' : 'is-locked'}">
        <div class="activity-boss-mile-head"><b>击败 ${entry.kills} 次</b><i>${done ? '已领取' : ready ? '可领取' : '未达成'}</i></div>
        <div class="activity-boss-egg">${itemIconMarkup(entry.eggId, 62)}<strong>${entry.eggName}</strong></div>
        <div class="activity-reward-chips">${rewardChips({ gold: entry.gold, gem: entry.gem, items: entry.items })}</div>
        <button type="button" class="activity-claim wide" data-boss-claim="${entry.kills}" ${done || !ready ? 'disabled' : ''}>${label}</button>
      </article>`;
    }).join('');
    return `<section class="activity-boss-page">
      <div class="activity-boss-overview">
        <div><span class="activity-eyebrow">累计讨伐</span><h2>已击败 ${count} 次 BOSS</h2><p>击杀任意 BOSS 均计数，奖励按阶段领取。</p></div>
        <div class="activity-boss-meter"><span>${next.kills} 次档</span><b>${count} / ${next.kills}</b><i><em style="width:${pct}%"></em></i></div>
      </div>
      <div class="activity-boss-grid">${cards}</div>
      <div class="activity-stage-foot"><span>击败次数取自账号累计 BOSS 战绩</span><span>每个阶段限领一次</span></div>
    </section>`;
  }

  async claimSignIn(root, button = null) {
    if (this._signClaimPending) return;
    const progress = getSignProgress(this.state);
    if (!progress.canClaim) return this.toast(progress.complete ? '本月已完成' : '今日已签到');
    const fallbackDay = progress.day;
    const reward = SIGN_REWARDS[fallbackDay - 1];
    if (!reward) return;
    this._signClaimPending = true;
    if (button) button.disabled = true;
    try {
      if (!authStore.isLoggedIn?.()) {
        const levels = this.grant(reward);
        this.state.lastSignDate = todayKey();
        this.state.signPeriod = progress.period || todayKey().slice(0, 7);
        this.state.signDay = fallbackDay;
        this.state.signClaimed = normalizeSignClaimed([...progress.claimed, fallbackDay], fallbackDay);
        saveState(this.state);
        try { audio.playSfx('sure'); } catch { /* ignore */ }
        this.render(root);
        this.toast(`第 ${fallbackDay} 天签到成功${levels ? ` · 升 ${levels} 级` : ''}`);
        return;
      }

      const data = await authStore.api.post('/player/activity/sign-in', {});
      const activity = data?.activity;
      if (activity) {
        this.state.lastSignDate = String(activity.lastSignDate || todayKey());
        this.state.signPeriod = String(activity.signPeriod || progress.period || todayKey().slice(0, 7));
        this.state.signDay = Math.max(0, Math.min(14, Number(activity.signDay) || fallbackDay));
        this.state.signClaimed = normalizeSignClaimed(activity.signClaimed ?? [...progress.claimed, fallbackDay], this.state.signDay);
        saveState(this.state);
      }
      const profile = data?.profile;
      if (profile) {
        if (Number.isFinite(Number(profile.gold))) this.player.gold = Number(profile.gold);
        const gem = Number(profile.diamond ?? profile.gem);
        if (Number.isFinite(gem)) this.player.gem = gem;
        if (Number.isFinite(Number(profile.level))) this.player.level = Number(profile.level);
        if (Number.isFinite(Number(profile.exp))) this.player.exp = Number(profile.exp);
        this.onPlayerUpdate?.();
      }
      try { audio.playSfx('sure'); } catch { /* ignore */ }
      this.render(root);
      const day = Number(data?.day) || fallbackDay;
      const levels = Number(data?.levelsGained) || 0;
      this.toast(`第 ${day} 天签到成功${levels ? ` · 升 ${levels} 级` : ''}`);
    } catch (error) {
      const data = error?.data;
      if (error?.status === 409) {
        const activity = data?.activity;
        if (activity) {
          this.state.lastSignDate = String(activity.lastSignDate || this.state.lastSignDate);
          this.state.signPeriod = String(activity.signPeriod || progress.period || this.state.signPeriod || todayKey().slice(0, 7));
          this.state.signDay = Math.max(0, Math.min(14, Number(activity.signDay) || 0));
          this.state.signClaimed = normalizeSignClaimed(activity.signClaimed ?? this.state.signClaimed, this.state.signDay);
          saveState(this.state);
        }
        this.render(root);
        this.toast(error?.message || '今日已签到');
      } else {
        this.toast(error?.message || '签到保存失败，请检查网络后重试');
      }
    } finally {
      this._signClaimPending = false;
      if (button?.isConnected) button.disabled = false;
    }
  }

  async claimBossMilestone(kills) {
    const entry = BOSS_MILESTONES.find((item) => item.kills === Number(kills));
    if (!entry) return;
    const count = bossDefeatCount();
    const claimed = normalizeBossClaimed(this.state.bossClaimed);
    if (claimed.includes(entry.kills)) return this.toast('该阶段已领取');
    if (count < entry.kills) return this.toast(`还差 ${entry.kills - count} 次`);
    if (this._bossClaimPending) return;
    if (authStore.isLoggedIn?.()) {
      this._bossClaimPending = true;
      try {
        // 服务端权威发放：卡蛋/材料写入 player_items，背包才能正常打开。
        const data = await authStore.api.post('/player/activity/boss-claim', { kills: entry.kills });
        applyServerActivityPayload(this, data);
        try { audio.playSfx('sure'); } catch { /* ignore */ }
        this.render(this.root);
        this.toast(data?.message || `已领取击败 ${entry.kills} 次奖励`);
      } catch (error) {
        if (error?.data?.activity) applyServerActivityPayload(this, { activity: error.data.activity });
        this.render(this.root);
        this.toast(error?.message || '领取失败，请重试');
      } finally {
        this._bossClaimPending = false;
      }
      return;
    }
    const eggAdded = this.inventory?.addItem?.(entry.eggId, 1);
    if (eggAdded === false) return this.toast('背包已满');
    for (const item of entry.items) this.inventory?.addItem?.(item.id, item.count);
    this.grant({ gold: entry.gold, gem: entry.gem });
    this.state.bossClaimed = normalizeBossClaimed([...claimed, entry.kills]);
    saveState(this.state);
    try { audio.playSfx('sure'); } catch { /* ignore */ }
    this.render(this.root);
    this.toast(`已领取击败 ${entry.kills} 次奖励`);
  }

  commissionCount(event, totals, claimed = this.state.commissionsClaimed) {
    if (event.requires) return event.requires.filter(id => claimed.includes(id)).length;
    const count = event.counter ? totals[event.counter] : this.cardInventory?.getOwnedCardIds?.().length;
    return Math.min(event.goal, Math.max(0, Number(count) || 0));
  }

  commissionsPage() {
    const totals = questTotals();
    const renderCard = (event) => {
      const count = this.commissionCount(event, totals);
      const claimed = this.state.commissionsClaimed.includes(event.id);
      const locked = event.previous && !this.state.commissionsClaimed.includes(event.previous);
      const ready = !locked && count >= event.goal;
      return `<article>${commissionArt(event)}<div><h2>${event.title}</h2><p>${event.instruction}</p>
        <progress value="${count}" max="${event.goal}" aria-label="${event.title}进度"></progress>
        <small>${count} / ${event.goal}</small><div class="activity-reward-chips">${rewardChips(event)}</div>
        <button type="button" data-commission="${event.id}" class="activity-claim primary" ${claimed || !ready ? 'disabled' : ''}>${claimed ? '已领取' : ready ? '领取奖励' : locked ? '领取上一站后解锁' : '进行中'}</button></div></article>`;
    };
    return `<section class="commission-list">
      <header class="commission-heading"><h2>森林远征</h2><p>按顺序领取三站奖励，已有进度计入。</p></header>
      ${expeditionStages.map(renderCard).join('')}
      <header class="commission-heading"><h2>林地工坊</h2><p>三项筹备可以任选顺序，领齐后开放成果展奖励。</p></header>
      ${workshopGoals.map(renderCard).join('')}
      <header class="commission-heading"><h2>常驻委托</h2></header>
      ${forestCommissions.slice(expeditionStages.length + workshopGoals.length).map(renderCard).join('')}
    </section>`;
  }

  claimCommission(id) {
    const account = playerStorageUserId();
    const claim = async () => {
      if (!account || playerStorageUserId() !== account) return;
      return this.finishCommission(id);
    };
    return navigator.locks ? navigator.locks.request(`forest-commission-${account}`, claim) : claim();
  }

  async finishCommission(id) {
    const event = forestCommissions.find(entry => entry.id === id);
    const state = loadState();
    if (!event || state.commissionsClaimed.includes(id) || this.commissionCount(event, questTotals(), state.commissionsClaimed) < event.goal) return;
    if (event.previous && !state.commissionsClaimed.includes(event.previous)) return;
    if (authStore.isLoggedIn?.()) {
      if (this._commissionClaimPending) return;
      this._commissionClaimPending = true;
      try {
        // 服务端权威发放：委托奖励里的卡蛋/宝石/保护符必须落到 player_items。
        const data = await authStore.api.post('/player/activity/commission-claim', { commissionId: id });
        applyServerActivityPayload(this, data);
        this.activeTab = 'commissions';
        this.playClick();
        this.render(this.root);
        this.toast(data?.message || `已领取${event.item ? event.item.label : rewardText(event)}`);
      } catch (error) {
        if (error?.data?.activity) applyServerActivityPayload(this, { activity: error.data.activity });
        this.render(this.root);
        this.toast(error?.message || '领取失败，请重试');
      } finally {
        this._commissionClaimPending = false;
      }
      return;
    }
    if (event.item && !this.inventory?.addItem?.(event.item.id, 1)) return this.toast('背包没有空间，请整理后再领');
    state.commissionsClaimed.push(id);
    state.activeTab = 'commissions';
    if (!saveState(state)) {
      if (event.item) this.inventory.consumeItem(event.item.id, 1);
      return this.toast('领取记录保存失败，请重试');
    }
    this.state = state;
    this.grant(event);
    this.render(this.root);
    this.toast(`已领取${event.item ? event.item.label : rewardText(event)}`);
  }

  /**
   * 读取服务端已领记录；旧版本只在本地领取过的 BOSS/委托奖励在这里做一次迁移补发，
   * 让活动卡蛋真正进入服务端背包并可被打开的权威接口扣除。
   */
  async syncActivityFromServer() {
    if (this._serverActivitySyncStarted || !authStore.isLoggedIn?.()) return;
    this._serverActivitySyncStarted = true;
    const token = authStore.token;
    try {
      const data = await authStore.api.get('/player/activity/state');
      if (token !== authStore.token) return;
      const serverActivity = data?.activity || {};
      const serverBoss = normalizeBossClaimed(serverActivity.bossClaimed);
      const serverCommissions = normalizeCommissionClaimed(serverActivity.commissionsClaimed);
      const localBoss = normalizeBossClaimed(this.state.bossClaimed);
      const localCommissions = normalizeCommissionClaimed(this.state.commissionsClaimed);
      // 服务端活动文档可能已被状态桥同步了已领标记，但旧版本未发奖励到 player_items；合并后交服务端去重补发一次。
      const legacyBoss = Array.from(new Set([...localBoss, ...serverBoss]));
      const legacyCommissions = Array.from(new Set([...localCommissions, ...serverCommissions]));
      let mergedActivity = serverActivity;
      if ((legacyBoss.length || legacyCommissions.length) && serverActivity.legacySyncUsed !== true) {
        const synced = await authStore.api.post('/player/activity/sync-legacy', {
          bossClaimed: legacyBoss,
          commissionsClaimed: legacyCommissions,
        });
        if (token !== authStore.token) return;
        mergedActivity = synced?.activity || mergedActivity;
      }
      if (Array.isArray(mergedActivity.bossClaimed)) {
        this.state.bossClaimed = normalizeBossClaimed([...localBoss, ...mergedActivity.bossClaimed]);
      }
      if (Array.isArray(mergedActivity.commissionsClaimed)) {
        this.state.commissionsClaimed = normalizeCommissionClaimed([
          ...localCommissions,
          ...mergedActivity.commissionsClaimed,
        ]);
      }
      saveState(this.state);
      if (this.root?.isConnected) this.render(this.root);
    } catch {
      /* 离线或服务端未更新时继续使用本地状态 */
    }
  }

  dailyEventPage(id) {
    const event = DAILY_EVENTS[id];
    const day = questPeriodKey('daily');
    const goals = dailyEventProgress(event, day);
    const count = goals.filter(goal => goal.done).length;
    const claimed = this.state.dailyEventClaims[id] === day;
    return `<section class="activity-offer-page"><div>
      <h2>今日进度 ${Math.min(count, event.required)} / ${event.required}</h2>
      <ul>${goals.map(goal => `<li>${goal.label} · ${goal.done ? '已完成' : '待完成'}</li>`).join('')}</ul>
      <div class="activity-reward-chips">${rewardChips(event.reward)}</div>
      <button type="button" class="activity-claim primary" data-daily-event="${id}" ${claimed || count < event.required ? 'disabled' : ''}>${claimed ? '今日已领' : '领取今日奖励'}</button>
    </div></section>`;
  }

  claimDailyEvent(id) {
    const account = playerStorageUserId();
    const event = DAILY_EVENTS[id];
    if (!account || !event) return;
    const claim = () => {
      if (playerStorageUserId() !== account) return;
      const day = questPeriodKey('daily');
      const state = loadState();
      if (state.dailyEventClaims[id] === day || dailyEventProgress(event, day).filter(goal => goal.done).length < event.required) return;
      state.dailyEventClaims[id] = day;
      state.activeTab = id;
      if (!saveState(state)) return this.toast('领取记录保存失败，请重试');
      this.state = state;
      this.grant(event.reward);
      this.render(this.root);
      this.toast(`已领取 ${rewardText(event.reward)}`);
    };
    return navigator.locks ? navigator.locks.request(`forest-commission-${account}`, claim) : claim();
  }

  railStatus(id, progress) {
    if (fairTabs.some(tab=>tab[0]===id)) return this.fair.status(id);
    if (DAILY_EVENTS[id]) return this.state.dailyEventClaims[id] === questPeriodKey('daily') ? '今日已领' : '每日刷新';
    if (id === 'commissions') return `已领取 ${this.state.commissionsClaimed.length}/${forestCommissions.length}`;
    if (id === 'signin') return progress.complete ? '本月已完成' : progress.canClaim ? `第 ${progress.day} 天可领` : `已签到 ${progress.claimed.length}/14`;
    if (id === 'boss') return `${bossDefeatCount()} 次`;
    if (id === 'test') return this.state.testServerClaimed ? '已领取' : '可领取';
    if (id === 'max') return this.state.enhanceExpClaimed ? '已领取' : '可领取';
    return '常驻';
  }

  render(root) {
    this.root = root;
    if (!this._serverActivitySyncStarted) void this.syncActivityFromServer();
    const progress = getSignProgress(this.state);
    const activeTab = TAB_IDS.has(this.activeTab) ? this.activeTab : 'signin';
    const tabs = [
      ...fairTabs,
      ['daily-play', '每日出勤'],
      ['daily-workshop', '工坊开张'],
      ['signin', '签到福利'],
      ['commissions', '森林委托'],
      ['boss', 'BOSS讨伐'],
      ['test', '测试服奖励'],
      ['max', '满级经验'],
      ['cards', '补全卡'],
    ];
    const banner = this.bannerFor(activeTab, progress);
    const stage = fairTabs.some(tab=>tab[0]===activeTab) ? this.fair.page(activeTab) : DAILY_EVENTS[activeTab] ? this.dailyEventPage(activeTab) : activeTab === 'commissions' ? this.commissionsPage() : activeTab === 'signin' ? this.signPage(progress) : activeTab === 'boss' ? this.bossPage() : this.offerPage(activeTab);
    const footerStatus = activeTab === 'signin'
      ? '每天 0 点刷新'
      : activeTab === 'boss' ? '击败次数按账号累计' : activeTab === 'cards' ? '只补缺少的可收藏卡' : this.railStatus(activeTab, progress);
    const previousTab = root.querySelector('.activity-tab.active')?.dataset.activityTab;
    const stageScroll = previousTab === activeTab ? root.querySelector('.activity-stage')?.scrollTop : 0;
    const railScroll = root.querySelector('.activity-tabs')?.scrollTop ?? 0;
    const railLeft = root.querySelector('.activity-tabs')?.scrollLeft ?? 0;
    root.innerHTML = `<section class="activity-center" data-activity-center>
      <div class="activity-shell">
        <aside class="activity-rail">
          <div class="activity-brand"><img src="${TROPHY_URL}" alt="" draggable="false" /><div><b>活动</b><span>森林活动中心</span></div></div>
          <nav class="activity-tabs" aria-label="活动分类">
            ${tabs.map(([id, label]) => `<button type="button" class="activity-tab ${activeTab === id ? 'active' : ''}" data-activity-tab="${id}" ${activeTab === id ? 'aria-current="page"' : ''}>${this.tabIcon(id)}<span><b>${label}</b><small>${this.railStatus(id, progress)}</small></span></button>`).join('')}
          </nav>
          <div class="activity-rail-foot"><span>活动时间</span><b>长期开放</b></div>
        </aside>
        <main class="activity-main">
          <header class="activity-banner">
            <div class="activity-banner-copy"><span class="activity-eyebrow">${banner.kicker}</span><h1>${banner.title}</h1><p>${banner.desc}</p><span class="activity-banner-meta">${banner.meta}</span></div>
            <div class="activity-banner-visual">${banner.art}</div>
          </header>
          <div class="activity-stage">${stage}</div>
          <footer class="activity-bottom-bar">
            <button type="button" class="activity-help-btn" data-activity-help><b>!</b> 活动说明</button>
            <span class="activity-bottom-status">${footerStatus}</span>
            <button type="button" class="activity-overview-btn" data-activity-overview>奖励总览 <b>›</b></button>
          </footer>
        </main>
      </div>
      <div class="activity-dialog-mask" data-activity-dialog hidden>
        <section class="activity-dialog" role="dialog" aria-modal="true" aria-labelledby="activity-dialog-title">
          <header><h2 id="activity-dialog-title" data-activity-dialog-title></h2><button type="button" class="activity-dialog-close" data-activity-dialog-close aria-label="关闭">×</button></header>
          <div class="activity-dialog-body" data-activity-dialog-body></div>
        </section>
      </div>
      <p class="bag-toast hidden" data-activity-toast role="status" aria-live="polite"></p>
    </section>`;
    this.bindEvents();
    this.fair.bind(root,activeTab);
    root.querySelector('.activity-stage').scrollTop = stageScroll ?? 0;
    root.querySelector('.activity-tabs').scrollTop = railScroll;
    root.querySelector('.activity-tabs').scrollLeft = railLeft;
  }

  openDialog(title, body) {
    const mask = this.root?.querySelector('[data-activity-dialog]');
    if (!mask) return;
    mask.querySelector('[data-activity-dialog-title]').textContent = title;
    mask.querySelector('[data-activity-dialog-body]').innerHTML = body;
    mask.hidden = false;
  }

  closeDialog() {
    const mask = this.root?.querySelector('[data-activity-dialog]');
    if (mask) mask.hidden = true;
  }

  openConfirm(title, message, onConfirm) {
    const mask = this.root?.querySelector('[data-activity-dialog]');
    if (!mask) return;
    mask.querySelector('[data-activity-dialog-title]').textContent = title;
    mask.querySelector('[data-activity-dialog-body]').innerHTML = `<p>${message}</p><div class="activity-confirm-actions"><button type="button" class="activity-claim" data-confirm-cancel>取消</button><button type="button" class="activity-claim primary" data-confirm-ok>确认领取</button></div>`;
    mask.hidden = false;
    mask.querySelector('[data-confirm-cancel]')?.addEventListener('click', () => { this.closeDialog(); }, { once: true });
    mask.querySelector('[data-confirm-ok]')?.addEventListener('click', () => {
      this.closeDialog();
      onConfirm?.();
    }, { once: true });
  }

  helpMarkup() {
    return `<div class="activity-help-copy">
      <section><h3>游园集章</h3><p>林间翻翻乐和萤火灯阵每天各可领取一次。每周集满 2、5、8 枚印章，各选一份奖励。游园活动和任务同步于北京时间早上 8 点更新，周一更新集章册。</p></section>
      <section><h3>怎么参加</h3><p>每天签到一次，第 8 天起奖励提升；连续签到 14 天领取全部奖励。每月 1 日重置，每月可完成一轮。</p></section>
      <section><h3>奖励状态</h3><p><b class="is-current">今日可领</b>：今天可以领取；<b class="is-claimed">已领取</b>：已经领取；<b class="is-locked">未解锁</b>：后续天数，解锁后才能领取。</p></section>
      <section><h3>森林委托</h3><p>战斗和合作次数取自累计战绩，图鉴按当前拥有的不同卡牌统计。每项达标后可领取一次金币。</p></section>
      <section><h3>其他福利</h3><p>测试服奖励与满级经验每个账号限领一次；补全卡只补账号缺少的可收藏卡，不消耗材料。</p></section>
      <section><h3>签到时间</h3><p>每天 0 点更新，每月 1 日重置新一轮 14 天签到。</p></section>
    </div>`;
  }

  overviewMarkup(progress) {
    const rows = SIGN_REWARDS.map((reward) => {
      const claimed = progress.claimed.includes(reward.day);
      const current = !claimed && reward.day === progress.day && progress.canClaim;
      return `<div class="activity-overview-row ${claimed ? 'is-claimed' : current ? 'is-current' : 'is-locked'}"><b>第 ${reward.day} 天</b><span>${rewardChips(reward)}</span><i>${claimed ? '已领取' : current ? '今日可领' : '未解锁'}</i></div>`;
    }).join('');
    return `<div class="activity-overview"><p class="activity-overview-lead">签到共 14 天，本月已领 <b>${progress.claimed.length}</b> 份奖励。</p><div class="activity-overview-list">${rows}</div><div class="activity-overview-foot"><span>测试服奖励：${this.state.testServerClaimed ? '已领取' : '可领取'}</span><span>满级经验：${this.state.enhanceExpClaimed ? '已领取' : '可领取'}</span></div></div>`;
  }

  bindEvents() {
    const root = this.root;
    root.querySelectorAll('[data-activity-tab]').forEach((button) => {
      button.addEventListener('click', () => {
        const tab = button.dataset.activityTab;
        if (!TAB_IDS.has(tab) || tab === this.activeTab) return;
        this.playClick();
        this.activeTab = tab;
        this.state.activeTab = tab;
        saveState(this.state);
        this.render(root);
      });
    });

    root.querySelector('[data-activity-sign]')?.addEventListener('click', event => {
      void this.claimSignIn(root, event.currentTarget);
    });

    root.querySelector('[data-activity-test]')?.addEventListener('click', () => {
      if (this.state.testServerClaimed) return this.toast('已领取');
      const levels = this.grant({ gold: 50000, gem: 500, exp: getExpToReachLevel(this.player, 5) });
      this.state.testServerClaimed = true;
      saveState(this.state);
      try { audio.playSfx('sure'); } catch { /* ignore */ }
      this.render(root);
      this.toast(`测试服奖励已领取${levels ? ` · 升 ${levels} 级` : ''}`);
    });

    root.querySelector('[data-activity-enhance-exp]')?.addEventListener('click', () => {
      if (this.state.enhanceExpClaimed) return this.toast('已领取');
      this.openConfirm('领取满级经验', '你真的要领取这个吗？领取后无法撤销。', () => {
        const levels = this.grant({ exp: getExpToReachLevel(this.player, PLAYER_LEVEL_CAP) });
        this.state.enhanceExpClaimed = true;
        saveState(this.state);
        try { audio.playSfx('sure'); } catch { /* ignore */ }
        this.render(root);
        this.toast(`满级经验已领取${levels ? ` · 升 ${levels} 级` : ''}`);
      });
    });

    root.querySelector('[data-activity-grant-cards]')?.addEventListener('click', (event) => {
      const button = event.currentTarget;
      if (button.disabled) return;
      this.openConfirm('补全卡', '你真的要领取这个吗？领取后无法撤销。', async () => {
        button.disabled = true;
        try {
          let result = this.cardInventory?.grantAllCollectibleCards?.();
          if (!result) return this.toast('功能不可用');
          if (result.pending) {
            this.toast('补卡中');
            result = await result.completion;
          }
          if (!result) return this.toast('补卡失败');
          try { audio.playSfx('sure'); } catch { /* ignore */ }
          const added = Number(result.added) || 0;
          const skipNote = result.skipped ? '，背包已满部分未领取' : '';
          this.toast(added > 0 ? `已补全 ${added} 张卡${skipNote}` : (skipNote ? `补卡完成${skipNote}` : '没有缺少的卡牌'));
          this.onPlayerUpdate?.();
        } finally {
          button.disabled = false;
        }
      });
    });

    root.querySelector('[data-daily-event]')?.addEventListener('click', event => this.claimDailyEvent(event.currentTarget.dataset.dailyEvent));
    root.querySelectorAll('[data-commission]').forEach(button => {
      button.addEventListener('click', () => this.claimCommission(button.dataset.commission));
    });
    root.querySelectorAll('[data-boss-claim]').forEach((button) => {
      button.addEventListener('click', () => this.claimBossMilestone(button.dataset.bossClaim));
    });

    root.querySelector('[data-activity-help]')?.addEventListener('click', () => {
      this.playClick();
      this.openDialog('活动说明', this.helpMarkup());
    });
    root.querySelector('[data-activity-overview]')?.addEventListener('click', () => {
      this.playClick();
      if (fairTabs.some(tab=>tab[0]===this.activeTab)) return this.openDialog('游园奖励',this.fair.overview());
      if (DAILY_EVENTS[this.activeTab]) {
        this.openDialog('今日奖励', `<p>${rewardText(DAILY_EVENTS[this.activeTab].reward)}</p>`);
        return;
      }
      if (this.activeTab === 'commissions') {
        this.openDialog('委托奖励', forestCommissions.map(event => `<p>${event.title} · ${event.instruction} · ${event.item ? event.item.label : rewardText(event)}</p>`).join(''));
      } else this.openDialog('奖励总览', this.overviewMarkup(getSignProgress(this.state)));
    });
    root.querySelector('[data-activity-dialog-close]')?.addEventListener('click', () => {
      this.playClick();
      this.closeDialog();
    });
    root.querySelector('[data-activity-dialog]')?.addEventListener('click', (event) => {
      if (event.target === event.currentTarget) this.closeDialog();
    });
  }
}
