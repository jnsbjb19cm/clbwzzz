import { gameConfirm, gameNotice } from './GameFeedback.js';
import { rememberApplication, confirmApplication } from './SocialApplications.js';
import { authStore } from '../core/AuthStore.js';
import { emitQuestEvent } from '../core/QuestEventBus.js';
import { CardDatabase } from '../core/CardDatabase.js';
import { openCardAlbum } from './FriendAlbum.js';

const db = new CardDatabase();

function esc(text) {
  return String(text ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}


export class FriendView {
  constructor() {
    this.api = authStore.api;
  }

  async render(root) {
    root.innerHTML = `
      <div class="friend-view" style="max-width:900px;margin:10px auto;padding:16px;color:#fff;font-family:inherit;">
        <header><h2>好友</h2><nav class="friends-tabs">
          <button data-scope="all">全部好友</button><button data-scope="online">在线</button><button data-scope="requests">好友申请</button>
        </nav></header>
        <div style="display:flex;gap:8px;margin-bottom:14px;">
          <input id="friend-search" type="text" placeholder="输入昵称/名查找玩家" style="flex:1;padding:8px;border-radius:8px;border:1px solid #7aa75a;background:#1c2a1c;color:#fff;" />
          <button id="friend-search-btn" type="button" style="padding:8px 16px;border-radius:8px;border:0;background:#4a7a3a;color:#fff;cursor:pointer;">搜索</button>
        </div>
        <div id="friend-list" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:10px;"></div>
        <div id="friend-detail" style="margin-top:16px;"></div>
      </div>`;
    this.root = root;
    this.scope='all';
    root.querySelectorAll('[data-scope]').forEach(btn=>btn.onclick=()=>{
      this.scope=btn.dataset.scope;
      root.querySelector('#friend-search').value='';
      root.querySelector('#friend-detail').replaceChildren();
      this.renderFriends();
    });
    await this.refresh();
    root.querySelector('#friend-search-btn')?.addEventListener('click', () => this.searchFriend());
    root.querySelector('#friend-search')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') this.searchFriend();
    });
  }

  async apiGet(path) {
    return this.api.get(path);
  }

  async refresh() {
    const data = await this.apiGet('/social/friends').catch((e) => ({ ok: false, message: e.message, friends: [] }));
    const requests = await this.apiGet('/social/requests').catch(() => ({ requests: [] }));
    this.friends = data.friends ?? [];
    this.pendingIds = new Set(data.pendingIds ?? []);
    for (const friend of this.friends) confirmApplication('friend_add', friend.userId);
    this.requests = requests.requests ?? [];
    this.renderFriends();
  }

  async renderFriends() {
    const list = this.root?.querySelector('#friend-list');
    if (!list) return;
    const online = this.friends.filter(f=>f.online);
    const friends = this.scope==='online' ? online : this.scope==='requests' ? [] : this.friends;
    const requests = this.scope==='requests' ? this.requests : [];
    const counts={all:this.friends.length,online:online.length,requests:this.requests.length};
    this.root.querySelectorAll('[data-scope]').forEach(btn=>{
      btn.dataset.count=counts[btn.dataset.scope];
      btn.setAttribute('aria-pressed',String(btn.dataset.scope===this.scope));
    });
    const rows = friends.map((f) => `
      <div style="background:#14261a;border:1px solid ${f.online ? '#7aa75a' : '#334d3a'};border-radius:10px;padding:10px;display:flex;flex-direction:column;gap:6px;">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <strong>${esc(f.nickname || f.username || '玩家')}</strong>
          <span style="color:${f.online ? '#8bff9b' : '#888'};font-size:12px;">${f.online ? '在线' : '离线'}</span>
        </div>
        <div style="font-size:12px;color:#bbb;">Lv.${f.level ?? 1} · 荣誉 ${f.honor ?? 0}</div>
        <div style="display:flex;gap:6px;">
          <button type="button" data-friend-profile="${f.userId}" style="flex:1;padding:5px;border-radius:6px;border:0;background:#3a5a3a;color:#fff;cursor:pointer;">查看卡牌</button>
          <button type="button" data-friend-remove="${f.userId}" style="flex:1;padding:5px;border-radius:6px;border:0;background:#6a3a3a;color:#fff;cursor:pointer;">删除</button>
        </div>
      </div>`).join('');

    const requestRows = requests.map((r) => `
      <div style="background:#241f12;border:1px solid #a58a4a;border-radius:10px;padding:10px;display:flex;justify-content:space-between;align-items:center;">
        <div><strong>${esc(r.nickname || r.username || '玩家')}</strong><span style="color:${r.online ? '#8bff9b' : '#888'};font-size:12px;margin-left:8px;">${r.online ? '在线' : '离线'}</span></div>
        <button type="button" data-friend-accept="${r.requestId}" style="padding:5px 12px;border-radius:6px;border:0;background:#4a7a3a;color:#fff;cursor:pointer;">接受</button>
      </div>`).join('');

    list.innerHTML = `
      ${requests.length ? `<div style="grid-column:1/-1;margin-bottom:6px;"><h3 style="margin:0 0 6px;">好友申请</h3>${requestRows}</div>` : ''}
      ${rows || (requests.length?'':`<div class="friends-empty">${this.scope==='requests'?'暂无好友申请':this.scope==='online'?'暂时没有好友在线':'暂无好友，可以搜索昵称添加。'}</div>`)}
    `;

    list.querySelectorAll('[data-friend-profile]').forEach((btn) => btn.addEventListener('click', () => this.showProfile(Number(btn.dataset.friendProfile))));
    list.querySelectorAll('[data-friend-remove]').forEach((btn) => btn.addEventListener('click', () => this.removeFriend(Number(btn.dataset.friendRemove))));
    list.querySelectorAll('[data-friend-accept]').forEach((btn) => btn.addEventListener('click', () => this.acceptRequest(Number(btn.dataset.friendAccept))));
  }

  async searchFriend() {
    const input = this.root?.querySelector('#friend-search');
    const q = input?.value.trim();
    if (!q) return this.renderFriends();
    const data = await this.apiGet(`/social/search?q=${encodeURIComponent(q)}`).catch((e) => ({ results: [] }));
    const list = this.root?.querySelector('#friend-list');
    if (!list) return;
    if (input.value.trim()!==q) return;
    this.root.querySelectorAll('[data-scope]').forEach(btn=>btn.setAttribute('aria-pressed','false'));
    const results = data.results ?? [];
    list.innerHTML = results.length
      ? results.map((r) => `
        <div style="background:#14261a;border:1px solid #4a7a3a;border-radius:10px;padding:10px;">
          <div><strong>${esc(r.nickname || r.username || '玩家')}</strong>
            <span style="color:${r.online ? '#8bff9b' : '#888'};font-size:12px;margin-left:6px;">${r.online ? '在线' : '离线'}</span></div>
          <div style="font-size:12px;color:#bbb;">Lv.${r.level ?? 1} · 荣誉 ${r.honor ?? 0}</div>
          <button type="button" data-friend-add="${r.userId}" style="margin-top:6px;padding:5px 12px;border-radius:6px;border:0;background:#4a7a3a;color:#fff;cursor:pointer;" ${this.pendingIds?.has(Number(r.userId)) ? 'disabled' : ''}>${this.pendingIds?.has(Number(r.userId)) ? '等待对方同意' : '加好友'}</button>
        </div>`).join('')
      : '<div style="grid-column:1/-1;color:#999;">没有找到该玩家。</div>';
    list.querySelectorAll('[data-friend-add]').forEach((btn) => btn.addEventListener('click', () => this.addFriend(Number(btn.dataset.friendAdd))));
  }

  async addFriend(userId) {
    const button = this.root.querySelector(`[data-friend-add="${Number(userId)}"]`);
    if (button?.disabled) return;
    if (button) button.disabled = true;
    try {
      const res = await this.api.post('/social/friends/request', { userId });
      emitQuestEvent('friend_request_sent', { count: 1 });
      if (res.accepted === true) {
        confirmApplication('friend_add', userId, true);
        gameNotice('双方已成为好友');
        await this.refresh();
      } else {
        rememberApplication('friend_add', userId);
        this.pendingIds?.add(Number(userId));
        if (button) { button.disabled = true; button.textContent = '等待对方同意'; }
      }
    } catch (e) {
      if (button) button.disabled = false;
      gameNotice(e.message);
    }
  }

  async acceptRequest(requestId) {
    try {
      await this.api.post('/social/friends/accept', { requestId });
      emitQuestEvent('friend_add', { count: 1 });
      await this.refresh();
    } catch (e) {
      gameNotice(e.message);
    }
  }

  async removeFriend(userId) {
    if (!await gameConfirm('确定将这名玩家移出好友列表？', '移除')) return;
    try {
      await this.api.delete(`/social/friends/${userId}`);
      await this.refresh();
    } catch (e) {
      gameNotice(e.message);
    }
  }

  async showProfile(userId) {
    try {
      const data = await this.apiGet('/social/players/' + userId);
      if (this.root?.isConnected) openCardAlbum(this.root, data, db, userId);
    } catch (e) {
      gameNotice(e.message);
    }
  }
}
