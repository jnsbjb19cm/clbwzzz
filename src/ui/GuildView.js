import { gameConfirm, gameNotice } from './GameFeedback.js';
import { rememberApplication, confirmApplication } from './SocialApplications.js';
import { authStore } from '../core/AuthStore.js';
import { emitQuestEvent } from '../core/QuestEventBus.js';
import { applyItems, applyProfile } from './QuestRewardDatabaseAuthority20260908.js';
import { bindClassicChat, classicChatMarkup } from './ClassicCityChrome.js';

import {
  canApproveGuildJoin20260906,
  normalizeGuildRole20260906,
} from './GuildPermissionPolicy20260906.js';


const GUILD_UPGRADE_COST = Object.freeze({ 2: 20_000, 3: 50_000, 4: 100_000, 5: 200_000 });
const MANAGED_ROLE_ORDER = Object.freeze(['member', 'elite', 'vice_president']);

function esc(text) {
  return String(text ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export class GuildView {
  constructor({ onNavigate, player, inventory } = {}) {
    this.inventory = inventory;
    this.player = player;
    this.api = authStore.api;
    this.onNavigate = onNavigate;
    this.guild = null;
  }

  async render(root) {
    this._destroyed = false;
    root.innerHTML = `
      <div class="reference-guild-screen">
        <header class="reference-guild-title"><h2>公会俱乐部</h2><button type="button" data-guild-close aria-label="返回主城">×</button></header>
        <div id="guild-main"></div>
        <footer class="reference-guild-footer">${classicChatMarkup({messages:[]})}
          <nav class="reference-guild-navigation" aria-label="公会快捷入口">
            ${[['shop','商城'],['bag','背包'],['quest','任务'],['smithy','铁匠铺'],['social','好友'],['main','返回主城']].map(([route,label]) => `<button type="button" data-guild-route="${route}">${label}</button>`).join('')}
          </nav>
        </footer>
      </div>`;
    this.root = root;
    this._chatCleanup = bindClassicChat(root.querySelector('.reference-guild-footer'));
    root.querySelector('[data-classic-chat-channel="guild"]')?.click();
    root.querySelectorAll('[data-guild-route]').forEach(button => button.addEventListener('click', () => this.onNavigate?.(button.dataset.guildRoute)));
    root.querySelector('[data-guild-close]').addEventListener('click', () => {
      this.onNavigate?.('main');
    });
    await this.load();
  }

  destroy() { this._destroyed = true; this._panelRequest = (this._panelRequest || 0) + 1; this._chatCleanup?.(); }

  async load() {
    const data = await this.api.get('/guild/my').catch(() => ({ guild: null }));
    if (this._destroyed || !this.root?.isConnected) return;
    this.guild = data.guild || null;
    if (!data.guild) return this.renderNoGuild();
    confirmApplication('guild_join', data.guild.guildId);
    emitQuestEvent('guild_request_sent', { count: 1 });
    this.renderGuild(data.guild);
  }

  async renderNoGuild() {
    this.root.querySelector('.club-facilities')?.remove();
    const el = this.root.querySelector('#guild-main');
    const listData = await this.api.get('/guild/list').catch(() => ({ guilds: [] }));
    if (this._destroyed || !el?.isConnected) return;
    const guilds = listData.guilds ?? [];
    if (listData.pendingIds?.length) emitQuestEvent('guild_request_sent', { count: 1 });
    el.innerHTML = `
      <div class="club-create"><h3>创立公会</h3>
        <p style="margin:0 0 10px;color:#ccc;">你还没有加入公会</p>
        <div style="display:flex;gap:8px;">
          <input id="guild-name" type="text" placeholder="公会名(2-16字)" style="flex:1;padding:8px;border-radius:8px;border:1px solid #7aa75a;background:#1c2a1c;color:#fff;" />
          <button id="guild-create" type="button" style="padding:8px 14px;border-radius:8px;border:0;background:#4a7a3a;color:#fff;cursor:pointer;">创建公会</button>
        </div>
        <p style="margin:10px 0 4px;font-size:13px;color:#888;">创建后你就是会长，公会等级1默认合成/强化概率+3%。</p>
      </div>
      <div class="club-browser">
        <header><h3>公会名册</h3><input type="search" aria-label="筛选公会" placeholder="搜索公会名称" maxlength="16"></header>
        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:8px;">
          ${guilds.map((g) => `
            <div class="club-entry" data-club="${esc(g.name)}">
              <div style="font-weight:700;">${esc(g.name)} <small style="color:#888;">Lv.${g.level}</small></div>
              <div style="font-size:12px;color:#aaa;">成员 ${g.memberCount ?? 0}</div><p title="${esc(g.notice)}">${esc(g.notice || "暂无公会公告")}</p>
              <button type="button" data-join-guild="${g.guildId}" style="margin-top:6px;padding:5px 10px;border-radius:6px;border:0;background:#4a7a3a;color:#fff;cursor:pointer;" ${listData.pendingIds?.includes(Number(g.guildId)) ? 'disabled' : ''}>${listData.pendingIds?.includes(Number(g.guildId)) ? '等待审批' : '申请加入'}</button>
            </div>`).join('') || '<div style="color:#888;">暂时没有公会可加入</div>'}
        </div>
      </div>`;

    const search=el.querySelector('.club-browser input');
    const empty=document.createElement('p');
    empty.hidden=true; empty.textContent='没有匹配的公会';
    el.querySelector('.club-browser').append(empty);
    search.oninput=()=>{
      const key=search.value.trim().toLowerCase();
      for(const item of el.querySelectorAll('[data-club]')) item.hidden=!item.dataset.club.toLowerCase().includes(key);
      empty.hidden=!guilds.length || !!el.querySelector('[data-club]:not([hidden])');
    };
    el.querySelector('#guild-create').addEventListener('click', async () => {
      const name = el.querySelector('#guild-name').value.trim();
      try {
        await this.api.post('/guild/create', { name });
        // 2026-10-09：主线31「加入或创建一个公会」。
        emitQuestEvent('guild_join', { count: 1 });
        this.load();
      } catch (e) { gameNotice(e.message); }
    });
    el.querySelectorAll('[data-join-guild]').forEach((btn) => btn.addEventListener('click', async () => {
      try {
        if (btn.disabled) return;
        btn.disabled = true;
        const guildId = Number(btn.dataset.joinGuild);
        await this.api.post('/guild/join', { guildId });
        rememberApplication('guild_join', guildId);
        emitQuestEvent('guild_request_sent', { count: 1 });
        btn.textContent = '等待审批';
      } catch (e) { btn.disabled = false; gameNotice(e.message); }
    }));
  }

  renderGuild(g) {
    this.guild = g;
    this.root.querySelector('.reference-guild-title h2').textContent = '公会俱乐部';
    const el = this.root.querySelector('#guild-main');
    const bonus = Math.round((g.craftStrengthBonus ?? 0) * 100);
    const normalizedRole = normalizeGuildRole20260906(g.role);
    const nextLevel = Math.min(5, Number(g.level || 1) + 1);
    const nextUpgradeCost = GUILD_UPGRADE_COST[nextLevel] || 0;
    // 新服务端直接返回 canApprove；旧服务端/滚动发布期间则用同一规范化角色规则兜底。
    const canApprove = typeof g.canApprove === 'boolean'
      ? g.canApprove
      : canApproveGuildJoin20260906(normalizedRole);
    el.innerHTML = `
      <section class="club-board">
        <header><strong>公会等级 <b>${Number(g.level)}</b></strong><span>公会名称 <em>${esc(g.guildName)}</em></span>
          <span>合成 / 强化 <em>+${bonus}%</em></span>
          <button type="button" data-guild-orders>公会任务</button>
          ${normalizedRole === 'president' && g.level < 5 ? `<button id="guild-upgrade-btn" type="button">升级公会 · ${nextUpgradeCost} 金币</button>` : ''}
        </header>
        <section><span>会长 <em data-master>…</em></span><span>人数 <em data-total>…</em></span><span>在线 <em data-here>…</em></span>
          <span>我的职位 <em>${esc(ROLE_LABEL[normalizedRole] || normalizedRole)}</em></span>
          ${canApprove ? '<button id="guild-approve-btn" type="button">入会审批</button>' : ''}
          <button id="guild-leave-btn" type="button">退出公会</button></section>
      </section>
      <div class="reference-guild-layout"><div id="guild-detail"></div>
        <aside class="reference-guild-notice"><header class="guild-notice-bar"><button type="button" data-news="notice" aria-pressed="true">公会公告</button><button type="button" data-news="events" aria-pressed="false">公会事件</button></header>
          <section class="club-paper">${normalizedRole === 'president' ? '<button type="button" data-edit-notice>编辑公告</button>' : ''}
          <p data-notice-body>${esc(g.notice || g.announcement || '暂无公会公告。')}</p>
          ${normalizedRole === 'president' ? `<form class="guild-notice-editor" hidden><label>公告内容<textarea rows="5" maxlength="300" aria-label="公告内容"></textarea></label>
            <div><button type="submit">保存公告</button><button type="button" data-cancel-notice>取消</button></div><small>最多 300 字，留空可清除公告</small></form>` : ''}
          <span data-notice-status role="status"></span>
          </section><section class="club-paper" data-events hidden>暂无入会记录</section></aside>
      </div>`;
    el.querySelectorAll('[data-news]').forEach(tab => tab.onclick = () => {
      el.querySelectorAll('[data-news]').forEach(t => t.setAttribute('aria-pressed', t === tab));
      el.querySelector('.club-paper').hidden = tab.dataset.news !== 'notice';
      el.querySelector('[data-events]').hidden = tab.dataset.news !== 'events';
    });
    const footer = this.root.querySelector('.reference-guild-footer');
    el.querySelector('[data-guild-orders]').onclick = () => this.showOrders();
    footer.querySelector('.club-facilities')?.remove();
    const actions = document.createElement('section');
    actions.className = 'club-facilities';
    actions.innerHTML = `<button id="guild-members-btn" type="button"><img src="${new URL('../../resources/xinsucai/奖杯.png',import.meta.url).href}" alt="">公会成员</button>
      <button type="button" data-club-mail><img src="${new URL('../../resources/img/mail.png',import.meta.url).href}" alt="">邮件</button>
      <button type="button" data-club-forge><img src="${new URL('../../resources/img/smithy.png',import.meta.url).href}" alt="">铁匠铺</button>
      <button id="guild-warehouse-btn" type="button"><svg viewBox="0 0 100 75" aria-hidden="true"><g stroke="#67330f" stroke-width="3" stroke-linejoin="round"><path fill="#a64b12" d="M9 33Q8 8 25 7H74Q91 7 91 31V64L48 72 9 61Z"/><path fill="#e79023" d="M10 32Q9 11 24 9L73 8Q57 10 57 34Z"/><path fill="#69300d" d="M57 34L91 29V64L57 71Z"/><path fill="#ffce37" d="M9 29L56 34 91 28V36L56 42 9 37ZM14 29Q14 13 26 7H35Q22 13 23 30ZM48 33Q48 13 65 7H75Q58 14 57 34ZM14 38V62L23 65V39ZM48 41V70L57 71V41Z"/><rect x="27" y="31" width="17" height="18" rx="3" fill="#ffdf53"/><path d="M35 37V44"/></g></svg>公会仓库</button>`;
    footer.querySelector('nav').before(actions);
    actions.querySelector('[data-club-mail]').onclick = () => this.onNavigate?.('mail');
    actions.querySelector('[data-club-forge]').onclick = () => this.onNavigate?.('smithy');
    const edit = el.querySelector('[data-edit-notice]');
    if (edit) {
      const form = el.querySelector('.guild-notice-editor');
      const field = form.querySelector('textarea');
      const body = el.querySelector('[data-notice-body]');
      const status = el.querySelector('[data-notice-status]');
      const close = () => { form.hidden = true; edit.hidden = body.hidden = false; edit.focus(); };
      edit.onclick = () => {
        field.value = g.notice ?? g.announcement ?? '';
        status.textContent = ''; edit.hidden = body.hidden = true; form.hidden = false; field.focus();
      };
      form.querySelector('[data-cancel-notice]').onclick = close;
      form.onsubmit = async event => {
        event.preventDefault();
        if (field.disabled) return;
        for (const control of form.elements) control.disabled = true;
        try {
          const saved = await this.api.post(`/guild/${g.guildId}/notice`, { notice: field.value });
          g.notice = saved.notice;
          body.textContent = saved.notice || '暂无公会公告。';
          close(); status.textContent = '公告已保存';
        } catch (error) { status.textContent = error.message || '保存失败，请重试'; }
        finally { for (const control of form.elements) control.disabled = false; }
      };
    }

    actions.querySelector('#guild-members-btn').addEventListener('click', () => this.showMembers(g.guildId));
    el.querySelector('#guild-upgrade-btn')?.addEventListener('click', async () => {
      if (!await gameConfirm(`确定花费 ${nextUpgradeCost} 金币将公会升级到 Lv.${nextLevel}？`)) return;
      try {
        const res = await this.api.post('/guild/upgrade', {});
        gameNotice(`公会升级成功，当前 Lv.${res.level}，剩余金币 ${res.gold}`);
        this.load();
      } catch (e) { gameNotice(e.message); }
    });
    actions.querySelector('#guild-warehouse-btn').addEventListener('click', () => this.showWarehouse(g.guildId));
    el.querySelector('#guild-approve-btn')?.addEventListener('click', () => this.showJoinRequests(g.guildId));
    el.querySelector('#guild-leave-btn').addEventListener('click', async () => {
      if (!await gameConfirm('确定退出公会？')) return;
      const res = await this.api.post('/guild/leave', {}).catch((e) => { gameNotice(e.message); return null; });
      if (res) this.load();
    });
    void this.showMembers(g.guildId);
  }

  async showOrders(action = {}) {
    const panel = this.root.querySelector('#guild-detail');
    const request = this._panelRequest = (this._panelRequest || 0) + 1;
    const current = () => !this._destroyed && panel.isConnected && request === this._panelRequest;
    const token = authStore.token;
    panel.innerHTML = '<p role="status">正在取委托单…</p>';
    try {
      let receipt = '';
      if (action.claim) {
        const data = await this.api.post('/player/quests/claim-reward', {
          category:'daily',questId:action.claim,period:action.period,
        });
        if(token!==authStore.token)return;
        applyProfile(this,data.profile);
        applyItems(this,data.items);
        receipt = '奖励已领取';
      } else if (!action.swap) {
        const state = JSON.parse(localStorage.getItem('clbwz_quest_v12') || 'null');
        if (state) await this.api.put('/player/state/quest',{state});
      }
      if (!current() || token!==authStore.token) return;
      const board = await this.api.post('/player/quests/guild-board', {swap:action.swap,period:action.period});
      if (!current() || token!==authStore.token) return;
      const row = q => {
        const ready = q.done >= q.goal;
        const canSwap = !ready && !q.gift && board.swaps>0;
        return `<article class="${q.claimed?'taken':ready?'ready':''}">
          <div><strong>${esc(q.name)}</strong><span>${esc(q.desc || '完成 '+q.goal+' 张委托')}</span></div>
          <div><b>${q.done} / ${q.goal}</b><small>${q.gold} 金币${q.gift?' · '+esc(q.gift):''}</small></div>
          <button type="button" data-order="${esc(q.id)}" ${q.claimed||(!ready&&!canSwap)?'disabled':''}>${q.claimed?'已领':ready?'领取':canSwap?'换一张':'未完成'}</button>
        </article>`;
      };
      panel.innerHTML = `<section class="club-orders">
        <header><strong>公会任务　${board.total}/5</strong><span>个人委托 · 每天 8 点更新 · 还能换 ${board.swaps} 次</span>
        <button type="button" data-back-members>成员名单</button></header>
        <div>${board.rows.map(row).join('')}<h4>今日宝箱　<span role="status">${receipt}</span></h4>${board.boxes.map(row).join('')}</div>
      </section>`;
      panel.querySelector('[data-back-members]').onclick=()=>this.showMembers(this.guild.guildId);
      for (const button of panel.querySelectorAll('[data-order]')) {
        const id=button.dataset.order;
        const task=[...board.rows,...board.boxes].find(q=>q.id===id);
        button.onclick=async()=>{
          const swap=task.done<task.goal;
          if (swap && !await gameConfirm('换掉「'+task.name+'」？今天还可免费换 '+board.swaps+' 次。')) return;
          if (current()) this.showOrders({period:board.period,[swap?'swap':'claim']:id});
        };
      }
    } catch (error) {
      if (!current()) return;
      panel.innerHTML='<p role="status">'+esc(error.message || '委托单没取到')+' <button type="button">重新查看</button></p>';
      panel.querySelector('button').onclick=()=>this.showOrders();
    }
  }

  async showMembers(guildId) {
    const request = this._panelRequest = (this._panelRequest || 0) + 1;
    const data = await this.api.get(`/guild/${guildId}/members`).catch(() => ({ members: [] }));
    const el = this.root.querySelector('#guild-detail');
    if (!el || request !== this._panelRequest) return;
    const canManageRoles = normalizeGuildRole20260906(this.guild?.role) === 'president';
    const board = this.root.querySelector('.club-board');
    board.querySelector('[data-master]').textContent = data.members.find(m => normalizeGuildRole20260906(m.role) === 'president')?.nickname || '—';
    board.querySelector('[data-total]').textContent = data.members.length;
    board.querySelector('[data-here]').textContent = data.members.filter(m=>m.online).length;
    const joins = data.members.filter(m=>m.joinedAt && Number.isFinite(Date.parse(m.joinedAt))).sort((a,b)=>Date.parse(b.joinedAt)-Date.parse(a.joinedAt));
    this.root.querySelector('[data-events]').innerHTML = joins.map(m=>`<p>${new Date(m.joinedAt).toLocaleDateString('zh-CN')}　${esc(m.nickname)} 加入公会</p>`).join('') || '暂无入会记录';
    const roleControls = (member) => {
      const role = normalizeGuildRole20260906(member.role);
      if (!canManageRoles || role === 'president') return '';
      const index = MANAGED_ROLE_ORDER.indexOf(role);
      if (index < 0) return '';
      const upRole = index < MANAGED_ROLE_ORDER.length - 1 ? MANAGED_ROLE_ORDER[index + 1] : null;
      const downRole = index > 0 ? MANAGED_ROLE_ORDER[index - 1] : null;
      return `
        <span style="display:inline-flex;gap:5px;margin-left:10px;">
          ${upRole ? `<button type="button" data-guild-role-change="${member.userId}" data-guild-next-role="${upRole}" style="padding:3px 8px;border-radius:5px;border:0;background:#4a7a3a;color:#fff;cursor:pointer;">升职为${ROLE_LABEL[upRole]}</button>` : ''}
          ${downRole ? `<button type="button" data-guild-role-change="${member.userId}" data-guild-next-role="${downRole}" style="padding:3px 8px;border-radius:5px;border:0;background:#6a5a2a;color:#fff;cursor:pointer;">降职为${ROLE_LABEL[downRole]}</button>` : ''}
        </span>`;
    };
    el.innerHTML = `
      <div class="reference-guild-members">
        <div class="town-filterbar"><strong>公会成员</strong><input data-member-search type="search" aria-label="搜索成员昵称" placeholder="搜索成员昵称"><label><input data-online-only type="checkbox"> 仅看在线</label></div>
        <div class="reference-guild-table-scroll"><table><thead><tr><th>名称</th><th>职位</th><th>等级</th><th>荣誉</th><th>状态</th><th>管理</th></tr></thead><tbody>
        ${data.members.map((m) => `
          <tr><td>${esc(m.nickname || '玩家')}</td><td class="guild-rank">${esc(m.roleLabel || ROLE_LABEL[normalizeGuildRole20260906(m.role)])}</td><td>${Number(m.level) || 1}</td><td>${Number(m.honor) || 0}</td><td><span class="guild-presence${m.online ? ' online' : ''}">${m.online ? '在线' : '离线'}</span></td><td>${roleControls(m)}</td></tr>`).join('')}
        </tbody></table></div>
      </div>`;

    const search = el.querySelector('[data-member-search]');
    const online = el.querySelector('[data-online-only]');
    const empty = document.createElement('p');
    empty.className = 'town-filter-empty';
    empty.textContent = '没有匹配的成员';
    el.querySelector('.reference-guild-table-scroll').after(empty);
    const filterMembers = () => {
      let visible = 0;
      const query = search.value.trim().toLocaleLowerCase();
      el.querySelectorAll('tbody tr').forEach((row,index) => {
        row.hidden = !row.cells[0].textContent.toLocaleLowerCase().includes(query) || (online.checked && !data.members[index].online);
        if (!row.hidden) visible++;
      });
      empty.hidden = visible > 0;
    };
    search.oninput = online.onchange = filterMembers;
    filterMembers();
    el.querySelectorAll('[data-guild-role-change]').forEach((btn) => btn.addEventListener('click', async () => {
      const userId = Number(btn.dataset.guildRoleChange);
      const role = String(btn.dataset.guildNextRole || '');
      if (!userId || !role) return;
      if (!await gameConfirm(`确定将该成员职位调整为${ROLE_LABEL[role] || role}？`)) return;
      btn.disabled = true;
      try {
        await this.api.post(`/guild/${guildId}/promote`, { userId, role });
        gameNotice(`职位调整成功：${ROLE_LABEL[role] || role}`);
        await this.showMembers(guildId);
      } catch (e) {
        gameNotice(e.message);
        btn.disabled = false;
      }
    }));
  }

  async showJoinRequests(guildId) {
    const request = this._panelRequest = (this._panelRequest || 0) + 1;
    const data = await this.api.get(`/guild/${guildId}/requests`).catch(() => ({ requests: [] }));
    const el = this.root.querySelector('#guild-detail');
    if (!el || request !== this._panelRequest) return;
    el.innerHTML = `
      <div style="background:#101d10;border:1px solid #3a5a3a;border-radius:12px;padding:14px;">
        <h4 style="margin:0 0 8px;">入会申请审批</h4>
        ${(data.requests ?? []).map((r) => `
          <div style="padding:6px 0;border-bottom:1px solid #223322;display:flex;justify-content:space-between;align-items:center;">
            <span>${esc(r.nickname || '玩家')} <small style="color:#888;">Lv.${r.level} · 荣誉${r.honor}</small></span>
            <span>
              <button type="button" data-guild-approve="${r.userId}" style="padding:4px 10px;border-radius:6px;border:0;background:#4a7a3a;color:#fff;cursor:pointer;">同意</button>
              <button type="button" data-guild-reject="${r.userId}" style="padding:4px 10px;border-radius:6px;border:0;background:#6a3a3a;color:#fff;cursor:pointer;">拒绝</button>
            </span>
          </div>`).join('') || '<div style="color:#888;">暂无待审批申请</div>'}
      </div>`;
    el.querySelectorAll('[data-guild-approve]').forEach((btn) => btn.addEventListener('click', async () => {
      try {
        await this.api.post(`/guild/${guildId}/approve`, { userId: Number(btn.dataset.guildApprove), approve: true });
        this.showJoinRequests(guildId);
      } catch (e) { gameNotice(e.message); }
    }));
    el.querySelectorAll('[data-guild-reject]').forEach((btn) => btn.addEventListener('click', async () => {
      try {
        await this.api.post(`/guild/${guildId}/approve`, { userId: Number(btn.dataset.guildReject), approve: false });
        this.showJoinRequests(guildId);
      } catch (e) { gameNotice(e.message); }
    }));
  }

}

const ROLE_LABEL = {
  president: '会长',
  vice_president: '副会长',
  elite: '长老',
  member: '会员',
};
