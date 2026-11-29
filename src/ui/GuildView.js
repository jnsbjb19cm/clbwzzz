import { authStore } from '../core/AuthStore.js';
import { emitQuestEvent } from '../core/QuestEventBus.js';
import { bindClassicChat, classicChatMarkup } from './ClassicCityChrome.js';
import { ItemDatabase } from '../core/ItemDatabase.js';
import { getCraftMaterialImage } from './SmithyMaterialArtwork.js';
import {
  canApproveGuildJoin20260906,
  normalizeGuildRole20260906,
} from './GuildPermissionPolicy20260906.js';

const itemDb = new ItemDatabase();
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
  constructor({ onNavigate } = {}) {
    this.api = authStore.api;
    this.onNavigate = onNavigate;
    this.guild = null;
  }

  async render(root) {
    this._destroyed = false;
    root.innerHTML = `
      <div class="reference-guild-screen">
        <header class="reference-guild-title"><h2>公会</h2><button type="button" data-guild-close aria-label="返回主城">×</button></header>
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
      if (root.querySelector('.guild-warehouse-grid-shell')) this.renderGuild(this.guild);
      else this.onNavigate?.('main');
    });
    await this.load();
  }

  destroy() { this._destroyed = true; this._panelRequest = (this._panelRequest || 0) + 1; this._chatCleanup?.(); }

  async load() {
    const data = await this.api.get('/guild/my').catch(() => ({ guild: null }));
    if (this._destroyed || !this.root?.isConnected) return;
    this.guild = data.guild || null;
    if (!data.guild) return this.renderNoGuild();
    this.renderGuild(data.guild);
  }

  async renderNoGuild() {
    const el = this.root.querySelector('#guild-main');
    const listData = await this.api.get('/guild/list').catch(() => ({ guilds: [] }));
    if (this._destroyed || !el?.isConnected) return;
    const guilds = listData.guilds ?? [];
    el.innerHTML = `
      <div style="background:#101d10;border:1px solid #3a5a3a;border-radius:12px;padding:14px;max-width:520px;margin-bottom:12px;">
        <p style="margin:0 0 10px;color:#ccc;">你还没有加入公会</p>
        <div style="display:flex;gap:8px;">
          <input id="guild-name" type="text" placeholder="公会名(2-16字)" style="flex:1;padding:8px;border-radius:8px;border:1px solid #7aa75a;background:#1c2a1c;color:#fff;" />
          <button id="guild-create" type="button" style="padding:8px 14px;border-radius:8px;border:0;background:#4a7a3a;color:#fff;cursor:pointer;">创建公会</button>
        </div>
        <p style="margin:10px 0 4px;font-size:13px;color:#888;">创建后你就是会长，公会等级1默认合成/强化概率+3%。</p>
      </div>
      <div style="background:#101d10;border:1px solid #3a5a3a;border-radius:12px;padding:14px;max-width:760px;">
        <h4 style="margin:0 0 8px;">加入已有公会</h4>
        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:8px;">
          ${guilds.map((g) => `
            <div style="background:#1c2a1c;border:1px solid #3a5a3a;border-radius:8px;padding:8px;">
              <div style="font-weight:700;">${esc(g.name)} <small style="color:#888;">Lv.${g.level}</small></div>
              <div style="font-size:12px;color:#aaa;">成员 ${g.memberCount ?? 0}</div>
              <button type="button" data-join-guild="${g.guildId}" style="margin-top:6px;padding:5px 10px;border-radius:6px;border:0;background:#4a7a3a;color:#fff;cursor:pointer;">加入</button>
            </div>`).join('') || '<div style="color:#888;">暂时没有公会可加入</div>'}
        </div>
      </div>`;

    el.querySelector('#guild-create').addEventListener('click', async () => {
      const name = el.querySelector('#guild-name').value.trim();
      try {
        await this.api.post('/guild/create', { name });
        // 2026-10-09：主线31「加入或创建一个公会」。
        emitQuestEvent('guild_join', { count: 1 });
        this.load();
      } catch (e) { alert(e.message); }
    });
    el.querySelectorAll('[data-join-guild]').forEach((btn) => btn.addEventListener('click', async () => {
      try {
        await this.api.post('/guild/join', { guildId: Number(btn.dataset.joinGuild) });
        // 2026-10-09：主线31「加入或创建一个公会」。
        emitQuestEvent('guild_join', { count: 1 });
        alert('加入公会成功');
        this.load();
      } catch (e) { alert(e.message); }
    }));
  }

  renderGuild(g) {
    this.guild = g;
    this.root.querySelector('.reference-guild-title h2').textContent = '公会';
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
      <div style="background:#101d10;border:1px solid #3a5a3a;border-radius:12px;padding:14px;margin-bottom:12px;">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <h3 style="margin:0;">${esc(g.guildName)} <small style="color:#888;">Lv.${g.level}</small></h3>
          <span style="color:#8bff9b;">合成/强化概率+${bonus}%</span>
        </div>
        <p style="color:#bbb;">你的职位：${ROLE_LABEL[normalizedRole] || normalizedRole || g.role}</p>
        <button id="guild-members-btn" type="button" style="padding:6px 12px;border-radius:6px;border:0;background:#3a5a3a;color:#fff;cursor:pointer;">成员</button>
        <button id="guild-warehouse-btn" type="button" style="padding:6px 12px;border-radius:6px;border:0;background:#3a5a3a;color:#fff;cursor:pointer;">仓库</button>
        ${canApprove ? `<button id="guild-approve-btn" type="button" style="padding:6px 12px;border-radius:6px;border:0;background:#5a4a8a;color:#fff;cursor:pointer;">审批</button>` : ''}
        ${normalizedRole === 'president' && g.level < 5 ? `<button id="guild-upgrade-btn" type="button" style="padding:6px 12px;border-radius:6px;border:0;background:#6a5a2a;color:#fff;cursor:pointer;">升级公会（${nextUpgradeCost}金币）</button>` : ''}
        <button id="guild-leave-btn" type="button" style="padding:6px 12px;border-radius:6px;border:0;background:#6a3a3a;color:#fff;cursor:pointer;">退出公会</button>
      </div>
      <div class="reference-guild-layout"><div id="guild-detail"></div>
        <aside class="reference-guild-notice"><header class="guild-notice-bar"><h3>公会公告</h3>${normalizedRole === 'president' ? '<button type="button" data-edit-notice>编辑公告</button>' : ''}</header>
          <p data-notice-body>${esc(g.notice || g.announcement || '暂无公会公告。')}</p>
          ${normalizedRole === 'president' ? `<form class="guild-notice-editor" hidden><label>公告内容<textarea rows="5" maxlength="300" aria-label="公告内容"></textarea></label>
            <div><button type="submit">保存公告</button><button type="button" data-cancel-notice>取消</button></div><small>最多 300 字，留空可清除公告</small></form>` : ''}
          <span data-notice-status role="status"></span>
          <h3>公会说明</h3><p>成员可在公会仓库中存取非绑定物品；操作仍遵循当前公会权限。会长可管理成员职位并升级公会，有审批权限的成员可处理入会申请。</p></aside>
      </div>`;
    el.firstElementChild.classList.add('reference-guild-summary');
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

    el.querySelector('#guild-members-btn').addEventListener('click', () => this.showMembers(g.guildId));
    el.querySelector('#guild-upgrade-btn')?.addEventListener('click', async () => {
      if (!confirm(`确定花费 ${nextUpgradeCost} 金币将公会升级到 Lv.${nextLevel}？`)) return;
      try {
        const res = await this.api.post('/guild/upgrade', {});
        alert(`公会升级成功，当前 Lv.${res.level}，剩余金币 ${res.gold}`);
        this.load();
      } catch (e) { alert(e.message); }
    });
    el.querySelector('#guild-warehouse-btn').addEventListener('click', () => this.showWarehouse(g.guildId));
    el.querySelector('#guild-approve-btn')?.addEventListener('click', () => this.showJoinRequests(g.guildId));
    el.querySelector('#guild-leave-btn').addEventListener('click', async () => {
      if (!confirm('确定退出公会？')) return;
      const res = await this.api.post('/guild/leave', {}).catch((e) => { alert(e.message); return null; });
      if (res) this.load();
    });
    void this.showMembers(g.guildId);
  }

  async showMembers(guildId) {
    const request = this._panelRequest = (this._panelRequest || 0) + 1;
    const data = await this.api.get(`/guild/${guildId}/members`).catch(() => ({ members: [] }));
    const el = this.root.querySelector('#guild-detail');
    if (!el || request !== this._panelRequest) return;
    const canManageRoles = normalizeGuildRole20260906(this.guild?.role) === 'president';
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
        <h4>公会成员 · ${data.members.length} 人</h4>
        <div class="town-filterbar"><input data-member-search type="search" aria-label="搜索成员昵称" placeholder="搜索成员昵称"><label><input data-online-only type="checkbox"> 仅看在线</label></div>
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
      if (!confirm(`确定将该成员职位调整为${ROLE_LABEL[role] || role}？`)) return;
      btn.disabled = true;
      try {
        await this.api.post(`/guild/${guildId}/promote`, { userId, role });
        alert(`职位调整成功：${ROLE_LABEL[role] || role}`);
        await this.showMembers(guildId);
      } catch (e) {
        alert(e.message);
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
      } catch (e) { alert(e.message); }
    }));
    el.querySelectorAll('[data-guild-reject]').forEach((btn) => btn.addEventListener('click', async () => {
      try {
        await this.api.post(`/guild/${guildId}/approve`, { userId: Number(btn.dataset.guildReject), approve: false });
        this.showJoinRequests(guildId);
      } catch (e) { alert(e.message); }
    }));
  }

  async showWarehouse(guildId) {
    const data = await this.api.get(`/guild/${guildId}/warehouse`).catch(() => ({ items: [] }));
    const el = this.root.querySelector('#guild-detail');
    el.innerHTML = `
      <div style="background:#101d10;border:1px solid #3a5a3a;border-radius:12px;padding:14px;">
        <h4 style="margin:0 0 8px;">公会仓库</h4>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
          <input id="gh-item" type="number" min="1" placeholder="道具ID" style="width:110px;padding:6px;border-radius:6px;border:1px solid #7aa75a;background:#1c2a1c;color:#fff;" />
          <input id="gh-count" type="number" min="1" value="1" placeholder="数量" style="width:90px;padding:6px;border-radius:6px;border:1px solid #7aa75a;background:#1c2a1c;color:#fff;" />
          <button id="gh-deposit" type="button" style="padding:6px 12px;border-radius:6px;border:0;background:#4a7a3a;color:#fff;cursor:pointer;">存入仓库</button>
          <button id="gh-withdraw" type="button" style="padding:6px 12px;border-radius:6px;border:0;background:#6a5a2a;color:#fff;cursor:pointer;">取出仓库</button>
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(110px,1fr));gap:8px;max-height:320px;overflow-y:auto;">
          ${data.items.map((it) => `
            <div style="background:#1c2a1c;border:1px solid #3a5a3a;border-radius:8px;padding:6px;text-align:center;">
              ${itemIcon(it.itemId)}<div style="font-size:11px;margin-top:4px;">${esc(itemName(it.itemId))}</div>
              <div style="font-size:12px;color:#ffd97a;">×${it.count}</div>
            </div>`).join('') || '<div style="grid-column:1/-1;color:#888;">仓库为空</div>'}
        </div>
      </div>`;

    el.querySelector('#gh-deposit')?.addEventListener('click', async () => {
      const itemId = Number(el.querySelector('#gh-item').value);
      const count = Number(el.querySelector('#gh-count').value) || 1;
      try {
        await this.api.post(`/guild/${guildId}/warehouse/deposit`, { itemId, count });
        alert('已存入仓库');
        this.showWarehouse(guildId);
      } catch (e) { alert(e.message); }
    });
    el.querySelector('#gh-withdraw')?.addEventListener('click', async () => {
      const itemId = Number(el.querySelector('#gh-item').value);
      const count = Number(el.querySelector('#gh-count').value) || 1;
      try {
        await this.api.post(`/guild/${guildId}/warehouse/withdraw`, { itemId, count });
        alert('已从仓库取出');
        this.showWarehouse(guildId);
      } catch (e) { alert(e.message); }
    });
  }
}

function itemName(itemId) {
  return itemDb.getById(Number(itemId))?.name || `道具${itemId}`;
}

function itemIcon(itemId) {
  const src = getCraftMaterialImage(Number(itemId));
  return src
    ? `<img src="${src}" alt="" draggable="false" style="width:44px;height:44px;object-fit:contain;image-rendering:auto;" />`
    : `<div style="width:44px;height:44px;margin:0 auto;border-radius:8px;background:#263826;display:grid;place-items:center;color:#8fb08f;font-size:11px;">${esc(itemId)}</div>`;
}

const ROLE_LABEL = {
  president: '会长',
  vice_president: '副会长',
  elite: '长老',
  member: '会员',
};
