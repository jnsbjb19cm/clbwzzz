/**
 * 大厅 · 幸运大转盘 + 更新公告（2026-10-06）
 *
 * 规则（按需求）：
 *   · 位置：大厅左上角一个悬浮按钮，点开转盘。
 *   · 每天免费 1 次；做"转盘任务"还能加次数（在线时长、完成战斗、强化、材料加工）。
 *   · 顶奖合计 0.2%：完美 2~4 星卡 + 其他稀有道具，在这 0.2% 里按权重分。
 *   · 其余 99.8% 是常规奖励（金币、粉、材料、卡蛋、钻石、荣誉）。
 *
 * 抽奖用真实权重随机；中奖后按类型发放（卡 → 卡牌背包；道具 → 道具背包；货币 → 玩家）。
 */
import './LuckyWheel20261006.css';
import { MainCityView } from './MainCityView.js';
import { QuestView } from './QuestView.js';
import { authStore } from '../core/AuthStore.js';
import { itemIconMarkup } from './ItemIcon.js';
import { openUpdateLogPanel } from './UpdateLogPanel20261006.js';
import {
  DAILY_FREE_SPINS, RARE_TIER_TOTAL, WHEEL_PRIZES, WEIGHT_TOTAL, WHEEL_TASKS,
  pickWheelPrize, WHEEL_SPIN_MS, wheelAngleFor, wheelSectors,
} from '../data/LuckyWheelPrizes.js';

const PATCH_FLAG = Symbol.for('clbwz.luckyWheel20261006');
const TROPHY_ACTIVITY_URL = new URL('../../resources/xinsucai/奖杯.png', import.meta.url).href;

// 备用：resources/img/大转盘.png（1448x1086 整幅插画）。说先不用，留个开关。
// const WHEEL_ART_URL = new URL('../../resources/img/大转盘.png', import.meta.url).href;
const STORAGE_KEY = 'clbwz_lucky_wheel_v1';

function todayKey(now = new Date()) {
  const d = new Date(now);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function emptyState(now) {
  return { date: todayKey(now), usedToday: 0, extraSpins: 0, claimedTasks: [], eventCounts: {}, onlineSeconds: 0 };
}

function loadState(now = new Date()) {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (!parsed || typeof parsed !== 'object') return emptyState(now);
    if (parsed.date !== todayKey(now)) return emptyState(now); // 跨天重置
    return { ...emptyState(now), ...parsed };
  } catch {
    return emptyState(now);
  }
}

function saveState(state) {
  try { globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(state)); } catch { /* 存不下就算了，不影响本次抽奖 */ }
}

function onlineMinutes(state) {
  return Math.floor(Math.max(0, Number(state.onlineSeconds) || 0) / 60);
}

let state = null;

let serverSpins = null;   // 服务端返回的剩余次数，优先于本地推算
let claimsGeneration = 0; // 每次领取请求开始/返回都 +1，旧 GET 结果不能覆盖已领取次数
let claimsInFlight = 0;   // 还有任务领取请求未返回时，GET 状态一律不覆盖
let lastPanel = null;     // 最近一次渲染的面板，用于服务端状态回来后再刷一次
const failedTaskClaims = new Set(); // 领取失败的任务，本次打开期间不反复重试
let lastOnlineMinuteShown = -1;
let taskClaimQueue = Promise.resolve(); // 任务领取串行执行，避免多个请求的 spinsLeft 回包乱序

/** 从服务端同步次数与任务状态（拿不到就继续用本地的） */
async function syncServerState() {
  const generation = claimsGeneration;
  const inFlightAtStart = claimsInFlight;
  try {
    const data = await authStore.api.get('/player/lucky-wheel/state');
    // 请求期间领过任务，或领取请求尚未返回：这次 GET 可能是旧值，直接丢掉，
    // 否则会把刚领到的次数又压回领取之前的值。
    if (data && generation === claimsGeneration && inFlightAtStart === 0 && claimsInFlight === 0) {
      if (Number.isFinite(Number(data.spinsLeft))) serverSpins = Number(data.spinsLeft);
      const st = state ?? (state = loadState());
      if (Array.isArray(data.claimedTasks)) {
        st.claimedTasks = [...new Set([...(st.claimedTasks || []).map(String), ...data.claimedTasks.map(String)])];
        for (const id of data.claimedTasks) failedTaskClaims.delete(String(id));
      }
      if (Number.isFinite(Number(data.extraSpins))) {
        st.extraSpins = Math.max(Number(st.extraSpins || 0), Number(data.extraSpins));
      }
      saveState(st);
    }
  } catch { /* 离线时忽略 */ }
  return serverSpins;
}

/** 把"完成任务"同步给服务端换真实次数；离线时忽略（本地照记） */
function pushTaskClaims(taskIds) {
  claimsGeneration += 1;
  claimsInFlight += 1;
  taskClaimQueue = taskClaimQueue.then(async () => {
    let changed = false;
    for (const taskId of taskIds) {
      try {
        const data = await authStore.api.post('/player/lucky-wheel/claim-task', { taskId });
        claimsGeneration += 1; // 迟到/更早发出的 GET 状态不能覆盖这次结果
        if (data && Number.isFinite(Number(data.spinsLeft))) { serverSpins = Number(data.spinsLeft); changed = true; }
        failedTaskClaims.delete(taskId);
        if (data) {
          const st = state ?? (state = loadState());
          if (Array.isArray(data.claimedTasks)) {
            st.claimedTasks = [...new Set([...(st.claimedTasks || []).map(String), ...data.claimedTasks.map(String)])];
          }
          if (Number.isFinite(Number(data.extraSpins))) {
            st.extraSpins = Math.max(Number(st.extraSpins || 0), Number(data.extraSpins));
          }
          saveState(st);
        }
      } catch {
        // 领取失败（断网/服务异常）：撤回本地已领取标记，下次打开面板可以重试，避免白吞一次次数。
        failedTaskClaims.add(taskId);
        const st = state ?? (state = loadState());
        if (Array.isArray(st.claimedTasks) && st.claimedTasks.includes(taskId)) {
          st.claimedTasks = st.claimedTasks.filter((id) => id !== taskId);
          const task = WHEEL_TASKS.find((entry) => entry.id === taskId);
          st.extraSpins = Math.max(0, Number(st.extraSpins || 0) - Number(task?.spins || 1));
          saveState(st);
          changed = true;
        }
      }
    }
    return changed;
  }).then((changed) => { if (changed) refresh(lastPanel); }).catch(() => {}).finally(() => {
    claimsInFlight = Math.max(0, claimsInFlight - 1);
  });
  return taskClaimQueue;
}

function spinsLeft() {
  if (serverSpins != null) return Math.max(0, Number(serverSpins));
  const st = state ?? (state = loadState());
  return Math.max(0, DAILY_FREE_SPINS + Number(st.extraSpins || 0) - Number(st.usedToday || 0));
}

function describeGranted(granted, data = {}) {
  if (!granted) return data.label ? `获得 ${data.label}` : '已发放';
  if (granted.type === 'item') {
    const name = app()?.itemDb?.getById?.(Number(granted.itemId))?.name ?? data.label ?? '道具';
    return `获得 ${name} ×${granted.count}`;
  }
  if (granted.type === 'currency') {
    const unit = granted.currency === 'gem' ? '钻石' : granted.currency === 'honor' ? '荣誉' : '金币';
    return `获得 ${unit} ×${granted.amount}`;
  }
  if (granted.type === 'card') {
    const name = app()?.db?.getById?.(Number(granted.cardId))?.name ?? `卡牌 ${granted.cardId}`;
    return `获得 ${name}（完美 ${granted.star} 星）`;
  }
  return '已发放';
}

function taskDone(task) {
  const st = state ?? (state = loadState());
  if (task.kind === 'online') return onlineMinutes(st) >= Number(task.minutes || 0);
  const got = Number(st.eventCounts?.[task.event] || 0);
  return got >= Number(task.count || 1);
}

/** 结算"转盘任务"，把完成的换成额外次数；返回本次新领取的任务 id */
function settleTasks() {
  const st = state ?? (state = loadState());
  const newly = [];
  for (const task of WHEEL_TASKS) {
    if ((st.claimedTasks || []).includes(task.id)) continue;
    if (failedTaskClaims.has(task.id)) continue;
    if (!taskDone(task)) continue;
    st.claimedTasks = [...(st.claimedTasks || []), task.id];
    st.extraSpins = Number(st.extraSpins || 0) + Number(task.spins || 0);
    newly.push(task.id);
  }
  if (newly.length) {
    saveState(st);
    // 2026-10-07：只记在本地不够 —— 在线时 spinsLeft() 优先用服务端的次数，
    // 不同步过去任务就等于白做（报的"转盘任务不计入计数"）。
    void pushTaskClaims(newly);
  }
  return newly;
}

function app() {
  return globalThis.__clbwzAppInstance ?? null;
}

// 在收到确切结果前保留同一个编号。刷新或网络中断后，重试也只扣一次。
const pendingSpins = new Map();
function pendingKey() {
  return 'wheel:pending:' + authStore.user?.id;
}
function pendingSpin(key) {
  let id = pendingSpins.get(key);
  try { id ||= sessionStorage.getItem(key); } catch {}
  return id && Date.now() - Number(id.split('-')[0]) < 86400000 ? id : null;
}
function savePending(key, id) {
  if (id) pendingSpins.set(key, id);
  else pendingSpins.delete(key);
  try {
    if (id) sessionStorage.setItem(key, id);
    else sessionStorage.removeItem(key);
  } catch {}
}

// ────────────────────────── 界面 ──────────────────────────

function wheelGradient() {
  const stops = wheelSectors().map(({ prize, from, to }, index) => {
    const color = prize.tier === 'rare' ? '#ffd466' : index % 2 ? '#207363' : '#114d4e';
    return `#ecc977 ${from}% ${from+.18}%, ${color} ${from+.18}% ${to}%`;
  });
  return `conic-gradient(${stops.join(',')})`;
}

function prizeListMarkup() {
  const rare = WHEEL_PRIZES.filter((p) => p.tier === 'rare');
  const common = WHEEL_PRIZES.filter((p) => p.tier === 'common');
  const line = p => `<li><b>${p.label.replace('（随机等级）','')}</b><span>${Number((p.weight/WEIGHT_TOTAL*100).toFixed(2))}%</span><em>${p.desc}</em></li>`;
  return `
    <div class="lucky-wheel-prizes">
      <h4>奖励概率 <small>奖格大小不代表中奖概率</small></h4>
      <ul class="lucky-wheel-rare">${rare.map(line).join('')}</ul>
      <h4>常规奖励 <small>合计 ${(100 - RARE_TIER_TOTAL).toFixed(1)}%</small></h4>
      <ul>${common.map(line).join('')}</ul>
    </div>`;
}

function tasksMarkup() {
  const st = state ?? (state = loadState());
  return `
    <div class="lucky-wheel-tasks">
      <h4>今日任务 <small>每完成一项，多抽 1 次</small></h4>
      <ul>${WHEEL_TASKS.map((task) => {
        const claimed = (st.claimedTasks || []).includes(task.id);
        const complete = taskDone(task);
        const progress = task.kind === 'online'
          ? `${Math.min(onlineMinutes(st), task.minutes)}/${task.minutes} 分钟`
          : `${Math.min(Number(st.eventCounts?.[task.event] || 0), task.count)}/${task.count}`;
        const ratio = task.kind === 'online' ? onlineMinutes(st)/task.minutes : Number(st.eventCounts?.[task.event] || 0)/task.count;
        return `<li class="${claimed ? 'is-done' : ''}" style="--progress:${claimed||complete?100:Math.min(100,ratio*100)}%"><b>${task.label}</b><span>${claimed ? '已领取' : complete ? '待领取' : progress}</span></li>`;
      }).join('')}</ul>
    </div>`;
}

function sectorIconMarkup(prize) {
  const id = prize.itemId || prize.tierRoll?.high?.[0];
  if (id) return itemIconMarkup(id, 30);
  if (prize.id === 'gold' || prize.id === 'gem') {
    const src = prize.id === 'gold' ? new URL('../../resources/img/activity-icon-gold.png',import.meta.url) : new URL('../../resources/img/activity-icon-diamond.png',import.meta.url);
    return `<img src="${src.href}" width="30" height="30" alt="">`;
  }
  return `<span class="lucky-wheel-sector-emoji">${prize.icon ?? '★'}</span>`;
}

function sectorLabelsMarkup() {
  return wheelSectors().map(({ prize, centerPct }) => {
    const deg = (centerPct / 100) * 360;
    const short = String(prize.label).replace(/^随机等级/, '').replace(/（.*?）/, '').replace(/ ×\d+$/, '').trim();
    return `<span class="lucky-wheel-sector" data-sector="${prize.id}" style="transform:translate(-50%,-50%) rotate(${deg}deg) translateY(-100px)"><span class="wheel-reward" style="--upright:${-deg}deg">${sectorIconMarkup(prize)}<b>${short}</b></span></span>`;
  }).join('');
}

function wheelMarkup() {
  return `
    <div class="lucky-wheel-mask" data-lucky-mask hidden>
      <section class="lucky-wheel-panel" role="dialog" aria-label="幸运大转盘">
        <header class="lucky-wheel-head">
          <strong>幸运大转盘</strong>
          <div class="lucky-wheel-head-actions">
            <button type="button" class="lucky-wheel-log-btn" data-lucky-log>更新公告</button>
            <button type="button" class="lucky-wheel-close" data-lucky-close aria-label="关闭">×</button>
          </div>
        </header>
        <div class="lucky-wheel-body" data-lucky-body>
          <div class="lucky-wheel-stage">
            <div class="lucky-wheel-wheel">
              <div class="lucky-wheel-disc" data-lucky-disc style="background:${wheelGradient()}">
                ${sectorLabelsMarkup()}
              </div>
              <i class="lucky-wheel-pointer" aria-hidden="true"></i>
              <button class="lucky-wheel-hub" type="button" data-lucky-hub aria-label="转动转盘">转</button>
            </div>
            <p class="lucky-wheel-count" data-lucky-count></p>
            <button type="button" class="lucky-wheel-spin" data-lucky-spin>开始抽奖</button>
            <p class="lucky-wheel-result" data-lucky-result role="status"></p>
          </div>
          <aside class="lucky-wheel-side">
            ${tasksMarkup()}
            ${prizeListMarkup()}
          </aside>
        </div>
      </section>
    </div>`;
}

function refresh(panel) {
  if (!panel) return;
  lastPanel = panel;
  settleTasks();
  const count = panel.querySelector('[data-lucky-count]');
  if (count) count.innerHTML = `今日剩余 <b>${spinsLeft()}</b> 次　每日免费 ${DAILY_FREE_SPINS} 次`;
  const retry = pendingSpin(pendingKey());
  panel.querySelector('[data-lucky-spin]').textContent = spinning ? '转动中…' : retry ? '重试抽奖' : '开始抽奖';
  panel.querySelectorAll('[data-lucky-spin],[data-lucky-hub]').forEach(btn => { btn.disabled = spinning || (!retry && spinsLeft() <= 0); });
  const tasks = panel.querySelector('.lucky-wheel-tasks');
  if (tasks) tasks.outerHTML = tasksMarkup();
  lastOnlineMinuteShown = onlineMinutes(state ?? (state = loadState()));
}

// 2026-10-09：抽奖进行中锁 —— 一次点击只允许发一次 /spin（服务端每次请求就 +1 次机会）
let spinning = false;

async function rotateToPrize(disc, sector) {
  const previous = Number(disc.dataset.angle || 0);
  const target = wheelAngleFor(sector, 0);
  const angle = previous + 5 * 360 + (target - previous % 360 + 360) % 360;
  const timing = {duration: WHEEL_SPIN_MS, easing: 'cubic-bezier(.22,.06,.17,1)'};
  // 盘面与图标同时反向旋转，让文字始终朝上。指针独立于盘面。
  function rotate(element, from, to) {
    const start = `rotate(${from}deg)`, end = `rotate(${to}deg)`;
    element.style.transform = end;
    return element.animate([{transform:start}, {transform:end}], timing);
  }
  const movement = rotate(disc, previous, angle);
  for (const label of disc.querySelectorAll('.wheel-reward')) {
    const offset = parseFloat(label.style.getPropertyValue('--upright'));
    rotate(label, offset - previous, offset - angle);
  }
  // 最终样式已写入，即使面板被关闭，取消动画也不会撤销服务器已发的奖。
  await movement.finished.catch(() => {});
  disc.dataset.angle = String(angle);
  await new Promise(resolve => requestAnimationFrame(resolve));
}

async function spin(panel) {
  if (!panel || spinning) return;
  const key = pendingKey();
  const token = authStore.token;
  const retry = pendingSpin(key);
  if (!retry && spinsLeft() <= 0) return refresh(panel);
  const requestId = retry || Date.now() + '-' + (globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2));
  savePending(key, requestId);
  spinning = true;
  panel.setAttribute('aria-busy', 'true');
  const result = panel.querySelector('[data-lucky-result]');
  result.textContent = '正在抽奖…';
  const disc = panel.querySelector('[data-lucky-disc]');
  disc.querySelector('.is-winner')?.classList.remove('is-winner');
  refresh(panel);
  const generation = ++claimsGeneration;
  try {
    let data;
    try {
      data = await authStore.api.post('/player/lucky-wheel/spin', {requestId});
    } catch (error) {
      if (token !== authStore.token) return;
      if (error?.status === 400) {
        savePending(key, null);
        result.textContent = error.message || '抽奖未成功';
        await syncServerState();
      } else {
        result.textContent = '暂未确认结果，请重试本次抽奖，不会重复扣次数。';
      }
      return;
    }
    const sector = WHEEL_PRIZES.find(entry => entry.id === data?.sectorId);
    if (!sector || !data.granted) {
      result.textContent = '暂未确认奖励，请重试本次抽奖。';
      return;
    }
    await rotateToPrize(disc, sector);
    if (token !== authStore.token) return;
    savePending(key, null);
    disc.querySelector(`[data-sector="${sector.id}"]`)?.classList.add('is-winner');
    result.textContent = (sector.tier === 'rare' ? '★ 顶奖　' : '') + describeGranted(data.granted, data)
      + (data.granted.delivery === 'mail' ? '，已寄至邮箱' : '');
    if (generation === claimsGeneration) serverSpins = Number(data.spinsLeft);
    else void syncServerState().then(() => refresh(panel));
    void authStore.api.get('/player/snapshot').catch(() => {
      if (token === authStore.token && generation === claimsGeneration && !spinning && !pendingSpin(key)) result.textContent += '（已发放，背包待同步）';
    });
    QuestView.dispatch('lucky_wheel', { count: 1 });
    return sector;
  } finally {
    if (token !== authStore.token) result.textContent = '';
    spinning = false;
    panel.removeAttribute('aria-busy');
    panel.dispatchEvent(new Event('wheel-settled'));
    refresh(panel);
  }
}

function openUpdateLog() {
  // 更新公告已经解耦成独立面板：这里只负责把它打开，不再借用转盘弹窗的标题。
  return openUpdateLogPanel();
}

function mountNoticeLogEntry(root) {
  // 2026-10-06：更新公告挂在**试玩公告**面板里（主城那块"试玩公告 / 功能总览"）。
  // 注意：点击逻辑必须绑在按钮自己身上 —— 它长在试玩公告里，不在转盘弹窗里，
  // 之前在弹窗里 querySelector('[data-lucky-log-entry]') 是查不到的，于是点了没反应。
  const doc = typeof document !== 'undefined' ? document : null;
  const scope = root?.querySelector?.('.main-city-trial-bulletin') ?? doc?.querySelector('.main-city-trial-bulletin');
  if (!scope) return;
  const existing = scope.querySelector('[data-lucky-log-entry]');
  if (existing) {
    if (existing.dataset.luckyLogBound !== '1') {
      existing.dataset.luckyLogBound = '1';
      existing.addEventListener('click', (event) => { event.preventDefault(); openUpdateLog(); });
    }
    return;
  }
  const host = scope.querySelector('.trial-bulletin-head') ?? scope;
  const btn = doc.createElement('button');
  btn.type = 'button';
  btn.className = 'lucky-wheel-log-entry';
  btn.dataset.luckyLogEntry = '1';
  btn.dataset.luckyLogBound = '1';
  btn.textContent = '更新公告';
  btn.addEventListener('click', (event) => { event.preventDefault(); openUpdateLog(); });
  host.append(btn);
}


function mountActivityEntry(view, hall) {
  const doc = typeof document !== 'undefined' ? document : null;
  if (!doc || !hall) return;
  let entry = hall.querySelector('[data-activity-city-entry]');
  if (!entry) {
    entry = doc.createElement('button');
    entry.type = 'button';
    entry.className = 'lucky-wheel-entry activity-center-entry';
    entry.dataset.activityCityEntry = '1';
    entry.setAttribute('aria-label', '打开森林活动中心');
    entry.innerHTML = `<img class="lucky-wheel-entry-art" src="${TROPHY_ACTIVITY_URL}" alt="" draggable="false" /><span>活动</span>`;
    entry.style.left = '40.8%';
    entry.style.top = '9.5%';
    hall.append(entry);
  }
  if (entry.dataset.bound !== '1') {
    entry.dataset.bound = '1';
    entry.addEventListener('click', () => view.onNavigate?.('activity'));
  }
}

function injectLuckyWheel(view, root) {
  // 2026-10-06：幸运大转盘只属于主城。禁止向房间大厅/准备房/战斗界面注入。
  const city = root?.querySelector?.('.main-city.classic-city-screen');
  const stage = city?.querySelector?.('.classic-city-stage');
  if (!stage) return;
  const hall = stage;
  mountActivityEntry(view, hall);
  if (hall.querySelector('[data-lucky-entry]')) { mountNoticeLogEntry(root); return; }

  const entry = document.createElement('button');
  entry.type = 'button';
  entry.className = 'lucky-wheel-entry';
  entry.dataset.luckyEntry = '1';
  entry.innerHTML = '<span>🎡</span>幸运大转盘';
  // 2026-10-06：位置=主大厅内、"游戏大厅"文字左侧再往上一些（游戏大厅在 46.3% / 17.9%）
  entry.style.left = '33%';
  entry.style.top = '9.5%';
  hall.append(entry);
  // 面板挂到 body：主界面/大厅来回切也不会被重渲染冲掉
  const host = (typeof document !== 'undefined' ? document.body : hall);
  if (!host.querySelector('.lucky-wheel-mask')) host.insertAdjacentHTML('beforeend', wheelMarkup());
  mountNoticeLogEntry(root);

  const panel = host.querySelector('.lucky-wheel-mask');
  entry.addEventListener('click', () => {
    failedTaskClaims.clear(); // 每次打开面板允许重试之前失败的任务领取
    state = loadState();
    settleTasks();
    syncServerState().then(() => refresh(panel));
    panel.hidden = false;
    refresh(panel);
  });
  // 2026-10-09
  // 面板挂在 body 上只建一次，而主城每次重渲染都会重新走到这里 —— 原来会给**同一个抽奖按钮**
  // 反复 addEventListener('click')，点一次就发 N 次 /spin，服务端每次 +1 → 一次点击扣 N 次机会。
  // 这里改成只绑一次（面板上的监听器生命周期跟随面板本身）。
  if (panel.dataset.bound !== '1') {
    panel.dataset.bound = '1';
    panel.querySelector('[data-lucky-close]')?.addEventListener('click', () => { panel.hidden = true; });
    panel.querySelector('[data-lucky-mask]')?.addEventListener('click', () => { panel.hidden = true; });
    panel.addEventListener('click', (event) => { if (event.target === panel) panel.hidden = true; });
    panel.querySelectorAll('[data-lucky-spin],[data-lucky-hub]').forEach(button => button.addEventListener('click', () => spin(panel)));
    panel.querySelector('[data-lucky-log]')?.addEventListener('click', () => { openUpdateLog(); });
  }
  refresh(panel);
}

export function installLuckyWheel20261006() {
  if (globalThis[PATCH_FLAG]) return;
  globalThis[PATCH_FLAG] = true;

  state = loadState();

  // 在线时长：每秒累加，切走页面不累计
  if (typeof document !== 'undefined') {
    setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      state = state ?? loadState();
      state.onlineSeconds = Number(state.onlineSeconds || 0) + 1;
      saveState(state);
      if (lastPanel && !lastPanel.hidden) {
        const minute = onlineMinutes(state);
        if (minute !== lastOnlineMinuteShown) {
          lastOnlineMinuteShown = minute;
          refresh(lastPanel);
        }
      }
    }, 1000);
  }

  // 转盘任务用的行为计数：挂在任务事件分发上（同一份事件，quests 也在用）
  const originalDispatch = QuestView.dispatch;
  QuestView.dispatch = function dispatchWithWheelTasks20261006(event, data = {}) {
    const result = originalDispatch.call(this, event, data);
    try {
      if (WHEEL_TASKS.some((task) => task.kind === 'event' && task.event === event)) {
        state = state ?? loadState();
        const key = String(event);
        state.eventCounts = state.eventCounts || {};
        state.eventCounts[key] = Number(state.eventCounts[key] || 0) + Math.max(1, Number(data?.count || 1));
        saveState(state);
        if (lastPanel && !lastPanel.hidden) refresh(lastPanel);
      }
    } catch { /* 计数失败不影响任务本身 */ }
    return result;
  };

  // 主界面：转盘入口
  const previousMainRender = MainCityView.prototype.render;
  MainCityView.prototype.render = function renderWithLuckyWheel20261006(root, ...args) {
    const result = previousMainRender.call(this, root, ...args);
    try { injectLuckyWheel(this, root); } catch { /* 注入失败不影响主界面 */ }
    return result;
  };


  if (typeof window !== 'undefined') {
    window.__verifyLuckyWheel20261006 = () => ({
      prizes: WHEEL_PRIZES.length,
      weightTotal: WEIGHT_TOTAL,
      rareTotal: WHEEL_PRIZES.filter((p) => p.tier === 'rare').reduce((s, p) => s + p.weight, 0) / WEIGHT_TOTAL * 100,
      spinsLeft: spinsLeft(),
      tasks: WHEEL_TASKS.length,
      pick: (roll) => pickWheelPrize(typeof roll === 'number' ? () => roll : Math.random),
      simulate: (times = 100000, random = Math.random) => {
        const counts = {};
        for (let i = 0; i < times; i += 1) { const p = pickWheelPrize(random); counts[p.id] = (counts[p.id] || 0) + 1; }
        return counts;
      },
    });
  }
}
