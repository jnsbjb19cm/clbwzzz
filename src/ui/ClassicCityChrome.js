import { authStore } from '../core/AuthStore.js';
import { containsBlockedWord, maskBlockedWords } from '../core/ContentFilter.js';
import { SocketClient } from '../network/SocketClient.js';
import { emitQuestEvent } from '../core/QuestEventBus.js';
import {
  clearChatHistoryEntries,
  getChatHistoryEntries,
  getLobbyChatChannel,
  getPrivateChatContacts,
  getPrivateChatTarget,
  recordChatHistory,
  recordPrivateChatContact,
  setChatChannelPreference,
  setPrivateChatTarget,
} from './ChatChannelPersistence20261213.js';

const DEFAULT_MESSAGES = [
  { tone: 'system', text: '欢迎进入丛林保卫战！' },
  { tone: 'system', text: '系统公告：强化与造卡成功信息会显示在这里。' },
  { tone: 'guild', text: '[公会] 森林守卫：今天也要守住我们的基地。' },
];

const DEFAULT_BROADCASTS = [
  '欢迎进入丛林保卫战，选择你要前往的区域。',
  '铁匠铺开放中：选择上方木牌进行造卡、强化、加工或拆解。',
];

const CHAT_CHANNELS = Object.freeze([
  { id: 'current', label: '当前' },
  { id: 'world', label: '世界' },
  { id: 'guild', label: '公会' },
  { id: 'private', label: '私聊' },
]);

function normalizeChatChannel(value) {
  return CHAT_CHANNELS.some((channel) => channel.id === value) ? value : 'current';
}

function chatChannelLabel(value) {
  return CHAT_CHANNELS.find((channel) => channel.id === normalizeChatChannel(value))?.label ?? '当前';
}

const chatRoots = new Set();
let lobbySocket = null;
let lobbyChatUnsubscribe = null;

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function appendChatLineElement(root, text, tone = 'normal') {
  const log = root?.querySelector?.('[data-classic-chat-log]');
  if (!log) return;
  const follow = log.scrollHeight - log.scrollTop - log.clientHeight < 24;
  const line = document.createElement('p');
  line.className = `is-${tone}`;
  line.textContent = maskBlockedWords(String(text ?? ''));
  log.append(line);
  while (log.children.length > 80) log.firstElementChild?.remove();
  if (follow) log.scrollTop = log.scrollHeight;
}

export function appendChatLine(root, text, tone = 'normal') {
  appendChatLineElement(root, text, tone);
}

function broadcastChatHistory(entry) {
  for (const root of [...chatRoots]) {
    if (!root?.isConnected) {
      chatRoots.delete(root);
      continue;
    }
    const chat = root.querySelector?.('.classic-chat');
    if (!chat || chat.offsetParent === null || chat.getClientRects().length === 0) continue;
    appendChatLineElement(root, entry.text, entry.tone);
  }
}

function applyPrivateTargetToRoot(root, target) {
  if (!target) return;
  const input = root?.querySelector?.('[data-classic-chat-input]');
  if (input) {
    input.dataset.privateTarget = String(target.userId);
    input.dataset.privateTargetName = String(target.nickname || '');
  }
  const button = root?.querySelector?.('[data-classic-chat-private-target]');
  const label = button?.querySelector?.('[data-classic-private-target-label]');
  if (label) label.textContent = target.nickname || `玩家${target.userId}`;
  if (button) button.title = `发送给 ${target.nickname || `玩家${target.userId}`}`;
  root?.querySelectorAll?.('[data-classic-private-contact]').forEach((entry) => {
    entry.classList.toggle('active', Number(entry.dataset.privateContact) === Number(target.userId));
  });
}

function renderPrivateContactList(root, state = {}) {
  const menu = root?.querySelector?.('[data-classic-private-menu]');
  if (!menu) return;
  const open = state.open === true;
  menu.hidden = !open;
  if (!open) return;
  const target = state.target ?? getPrivateChatTarget();
  const contacts = getPrivateChatContacts();
  menu.replaceChildren();
  if (!contacts.length) {
    const empty = document.createElement('span');
    empty.className = 'classic-private-list-empty';
    empty.textContent = '暂无联系人';
    menu.append(empty);
    return;
  }
  for (const contact of contacts) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.classicPrivateContact = String(contact.userId);
    button.dataset.privateName = contact.nickname;
    button.className = 'classic-private-contact';
    button.classList.toggle('active', Number(target?.userId) === Number(contact.userId));
    button.textContent = contact.nickname;
    button.addEventListener('click', () => {
      const next = setPrivateChatTarget(contact.userId, contact.nickname);
      applyPrivateTargetToRoot(root, next);
      renderPrivateContactList(root, { open: false, target: next });
    });
    menu.append(button);
  }
}

function getLobbySocket() {
  if (lobbySocket) {
    // 登出/被顶号时连接会被统一断开；再次进入主城时用当前 token 重连。
    if (authStore?.isLoggedIn?.()) {
      try { lobbySocket.connect(); } catch { /* ignore */ }
    }
    return lobbySocket;
  }
  lobbySocket = new SocketClient({ getToken: () => authStore.token });
  if (typeof window !== 'undefined') window.__lobbySocket = lobbySocket;
  lobbyChatUnsubscribe = lobbySocket.on('lobby:chat', (payload = {}) => {
    const nickname = payload.nickname ?? payload.username ?? payload.sender ?? '玩家';
    const message = payload.text ?? payload.message ?? '';
    if (!message) return;
    const tone = ['guild','private','world'].includes(payload.channel) ? payload.channel : 'normal';
    const text = `[${chatChannelLabel(payload.channel)}] ${nickname}：${message}`;
    // 同一账号可能有多个 socket 连接；服务端会向所有连接投递同一条私聊/公会消息。
    // 用 at+sender+channel+text 去重，保证发送者自己只看到一条。
    const key = `${payload.at ?? ''}|${payload.senderId ?? ''}|${payload.channel ?? ''}|${message}`;
    const entry = { key, text, tone, at: payload.at ?? Date.now() };
    if (!recordChatHistory(entry)) return;
    broadcastChatHistory(entry);

    const senderId = Number(payload.senderId);
    const selfId = Number(authStore?.user?.id);
    if (payload.channel === 'private' && Number.isFinite(senderId) && senderId > 0 && senderId !== selfId) {
      const target = setPrivateChatTarget(senderId, nickname);
      for (const root of [...chatRoots]) {
        if (!root?.isConnected) continue;
        applyPrivateTargetToRoot(root, target);
        renderPrivateContactList(root, { open: false, target });
      }
    }
  });
  return lobbySocket;
}

export function classicBroadcastMarkup(messages = DEFAULT_BROADCASTS) {
  const items = (messages?.length ? messages : DEFAULT_BROADCASTS)
    .map((message) => `<b class="classic-broadcast-item">${escapeHtml(message)}</b>`)
    .join('<i aria-hidden="true">◆</i>');
  return `
    <div class="classic-system-broadcast" role="status" aria-label="系统广播">
      <span class="classic-broadcast-label">📣 系统广播</span>
      <span class="classic-broadcast-window">
        <span class="classic-broadcast-track">${items}<i aria-hidden="true">◆</i>${items}</span>
      </span>
    </div>`;
}

export function classicChatMarkup({ channel = '世界', messages = DEFAULT_MESSAGES } = {}) {
  const stored = getChatHistoryEntries();
  const visibleMessages = stored.length
    ? stored
    : (Array.isArray(messages) && messages.length ? messages : DEFAULT_MESSAGES);
  return `
    <section class="classic-chat" aria-label="聊天栏">
      <div class="classic-chat-tools" aria-hidden="true">
        <button type="button" tabindex="-1">▲</button>
        <button type="button" tabindex="-1">▼</button>
        <button type="button" tabindex="-1">↧</button>
      </div>
      <div class="classic-chat-body">
        <div class="classic-chat-log" data-classic-chat-log>
          ${visibleMessages.map((message) => `<p class="is-${message.tone ?? 'normal'}">${escapeHtml(message.text)}</p>`).join('')}
        </div>
      </div>
      <div class="classic-chat-compose">
        <button type="button" class="classic-chat-channel" data-classic-chat-channel>${escapeHtml(channel)}</button>
        <div class="classic-chat-compose-left">
          <button type="button" class="classic-chat-private-target" data-classic-chat-private-target hidden>
            <span data-classic-private-target-label>私聊对象</span>
          </button>
          <button type="button" class="classic-chat-clear" data-classic-chat-clear title="清空聊天记录">🧹</button>
          <div class="classic-chat-contact-menu" data-classic-private-menu hidden></div>
        </div>
        <input type="text" maxlength="120" aria-label="聊天内容" placeholder="请输入聊天内容" data-classic-chat-input />
        <button type="button" class="classic-chat-send" data-classic-chat-send aria-label="发送">↵</button>
        <button type="button" class="classic-chat-mini" aria-label="好友">♙</button>
        <button type="button" class="classic-chat-mini" aria-label="表情">☺</button>
      </div>
    </section>`;
}

export function bindClassicChat(root, { onSend } = {}) {
  if (!root) return () => {};
  if (root.__classicChatBound === true && root.querySelector('.classic-chat-channel-menu')) {
    return () => {};
  }
  root.__classicChatBound = true;
  chatRoots.add(root);
  const input = root.querySelector('[data-classic-chat-input]');
  const legacyChannel = root.querySelector('[data-classic-chat-channel]');
  const channelMenu = document.createElement('div');
  channelMenu.className = 'classic-chat-channel-menu';
  const initialChannel = getLobbyChatChannel();
  for (const channel of CHAT_CHANNELS) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'classic-chat-channel';
    button.dataset.classicChatChannel = channel.id;
    button.textContent = channel.label;
    button.classList.toggle('active', channel.id === initialChannel);
    channelMenu.append(button);
  }
  legacyChannel?.replaceWith(channelMenu);
  if (input) input.dataset.channel = initialChannel;
  const clearButton = root.querySelector('[data-classic-chat-clear]');
  const privateTargetButton = root.querySelector('[data-classic-chat-private-target]');
  const channelButtons = [...channelMenu.querySelectorAll('[data-classic-chat-channel]')];

  const pickPrivateTarget = async () => {
    const existing = input?.dataset?.privateTarget ? Number(input.dataset.privateTarget) : null;
    if (Number.isFinite(existing) && existing > 0) return existing;
    const friendData = await authStore.api.get('/social/friends').catch(() => ({ friends: [] }));
    const friends = friendData.friends ?? [];
    return new Promise((resolve) => {
      const picker = document.createElement('div');
      picker.className = 'classic-private-picker';
      picker.style.cssText = 'position:fixed;right:220px;bottom:86px;z-index:99999;max-width:280px;max-height:260px;overflow:auto;background:#10261a;border:1px solid #7a5ac8;border-radius:10px;padding:8px;box-shadow:0 8px 24px rgba(0,0,0,.6);color:#fff;';
      if (!friends.length) {
        picker.innerHTML = '<div style="padding:8px;color:#aaa;">你还没有好友</div>';
      } else {
        picker.innerHTML = `<div style="font-weight:700;color:#c77dff;margin-bottom:6px;">选择私聊对象</div>${friends.map((f) => `
          <button type="button" data-private-user="${f.userId}" style="display:block;width:100%;text-align:left;margin:3px 0;padding:6px 8px;border-radius:6px;border:0;background:#1c2a1c;color:#fff;cursor:pointer;">
            ${escapeHtml(f.nickname || f.username)} <small style="color:#888;">Lv.${f.level ?? 1} ${f.online ? '· 在线' : '· 离线'}</small>
          </button>`).join('')}`;
      }
      const dismiss = () => { picker.remove(); resolve(null); };
      picker.querySelectorAll('[data-private-user]').forEach((btn) => btn.addEventListener('click', () => {
        const userId = Number(btn.dataset.privateUser);
        if (Number.isFinite(userId) && userId > 0) {
          const name = btn.textContent.trim().split('Lv.')[0].trim();
          const target = setPrivateChatTarget(userId, name);
          applyPrivateTargetToRoot(root, target);
          renderPrivateContactList(root, { open: false, target });
          picker.remove();
          resolve(userId);
        }
      }));
      const closeBtn = document.createElement('button');
      closeBtn.textContent = '×';
      closeBtn.style.cssText = 'position:sticky;top:0;float:right;font-size:18px;background:transparent;border:0;color:#fff;cursor:pointer;';
      picker.prepend(closeBtn);
      closeBtn.addEventListener('click', dismiss);
      document.body.append(picker);
      setTimeout(() => {
        if (picker.isConnected) { picker.remove(); resolve(null); }
      }, 12000);
    });
  };

  const selectChannel = async (event) => {
    const channel = normalizeChatChannel(event.currentTarget.dataset.classicChatChannel);
    if (input) input.dataset.channel = channel;
    setChatChannelPreference(channel);
    channelButtons.forEach((button) => button.classList.toggle(
      'active',
      button.dataset.classicChatChannel === channel,
    ));
    const target = getPrivateChatTarget();
    if (privateTargetButton) privateTargetButton.hidden = channel !== 'private';
    renderPrivateContactList(root, { open: false, target });
    if (channel === 'private') {
      if (target) {
        applyPrivateTargetToRoot(root, target);
      } else {
        renderPrivateContactList(root, { open: true, target: null });
      }
    }
  };
  channelButtons.forEach((button) => button.addEventListener('click', selectChannel));
  const initialTarget = getPrivateChatTarget();
  if (initialTarget) applyPrivateTargetToRoot(root, initialTarget);
  const initialActive = channelButtons.find((button) => button.classList.contains('active'));
  if (privateTargetButton) privateTargetButton.hidden = initialActive?.dataset?.classicChatChannel !== 'private';
  renderPrivateContactList(root, { open: false, target: initialTarget });
  const targetButtonHandler = (event) => {
    event.preventDefault();
    event.stopPropagation();
    const menu = root.querySelector('[data-classic-private-menu]');
    renderPrivateContactList(root, { open: Boolean(menu?.hidden), target: getPrivateChatTarget() });
  };
  privateTargetButton?.addEventListener('click', targetButtonHandler);

  const clearHandler = (event) => {
    event?.preventDefault?.();
    event?.stopPropagation?.();
    clearChatHistoryEntries();
    for (const chatRoot of [...chatRoots]) {
      if (!chatRoot?.isConnected) continue;
      const log = chatRoot.querySelector('[data-classic-chat-log]');
      if (log) log.innerHTML = '<p class="is-system">聊天记录已清空</p>';
      renderPrivateContactList(chatRoot, { open: false, target: getPrivateChatTarget() });
    }
  };
  clearButton?.addEventListener('click', clearHandler);
  const socket = getLobbySocket();
  const diagnostics = window.__classicLobbyChatDiagnostics ?? {
    transport: 'lobby:chat',
    sendAttempts: 0,
    sendFailures: 0,
  };
  diagnostics.transport = 'lobby:chat';
  window.__classicLobbyChatDiagnostics = diagnostics;

  const send = async () => {
    const value = input?.value?.trim();
    if (!value) return;
    // 2026-09-11：发送前拦截违规词（服务端还有一层同样的校验）。
    if (containsBlockedWord(value)) {
      appendChatLine(root, '消息包含违规词汇，已拦截', 'system');
      return;
    }
    const channel = normalizeChatChannel(input?.dataset.channel);
    input.value = '';
    diagnostics.sendAttempts += 1;
    diagnostics.channel = channel;
    onSend?.(value, channel);
    let targetId = null;
    if (channel === 'private') {
      targetId = input?.dataset?.privateTarget ? Number(input.dataset.privateTarget) : null;
      if (!Number.isFinite(targetId) || targetId <= 0) targetId = await pickPrivateTarget();
      if (!Number.isFinite(targetId) || targetId <= 0) return;
    }
    try {
      await socket.sendLobbyChat(value, channel, targetId);
      // 2026-10-09（报「世界频道发了任务不涨」）：
      // 主城聊天走的是这一条（ClassicCityChrome 的 send → sendLobbyChat），
      // 之前只在房间聊天（LobbyChatPatch / RoomChatMerge）里上报，所以主城发言永远不计数。
      if (channel === 'world') emitQuestEvent('world_chat', { count: 1 });
    } catch (error) {
      diagnostics.sendFailures += 1;
      appendChatLine(root, `发送失败：${error?.message ?? '网络未连接'}`, 'system');
    }
  };

  const sendButton = root.querySelector('[data-classic-chat-send]');
  const keyHandler = (event) => {
    if (event.key === 'Enter') send();
  };
  sendButton?.addEventListener('click', send);
  input?.addEventListener('keydown', keyHandler);

  return () => {
    root.__classicChatBound = false;
    chatRoots.delete(root);
    channelButtons.forEach((button) => button.removeEventListener('click', selectChannel));
    sendButton?.removeEventListener('click', send);
    input?.removeEventListener('keydown', keyHandler);
    clearButton?.removeEventListener('click', clearHandler);
    privateTargetButton?.removeEventListener('click', targetButtonHandler);
  };
}

export function disposeClassicChatTransport() {
  lobbyChatUnsubscribe?.();
  lobbyChatUnsubscribe = null;
  lobbySocket?.disconnect?.();
  lobbySocket = null;
  chatRoots.clear();
}
