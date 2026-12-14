import { authStore } from '../core/AuthStore.js';

const CHANNEL_STORAGE_KEY = 'clbwz.chat.channel.v1';
const ONLINE_STORAGE_PREFIX = 'clbwz.chat.onlineSeconds.v1:';
const CHANNELS = new Set(['current', 'world', 'guild', 'private']);
const INSTALL_FLAG = Symbol.for('clbwzzz.chatChannelPersistence20261213');

function validChannel(value) {
  return CHANNELS.has(String(value || '').toLowerCase());
}

function readStoredChannel() {
  try {
    const value = String(localStorage.getItem(CHANNEL_STORAGE_KEY) || '').toLowerCase();
    return validChannel(value) ? value : 'world';
  } catch {
    return 'world';
  }
}

let selectedChannel = readStoredChannel();

export function getChatChannelPreference() {
  return selectedChannel;
}

/** Lobby / city / preparation room default channel is world. */
export function getLobbyChatChannel() {
  return selectedChannel === 'current' ? 'current' : selectedChannel;
}

export function setChatChannelPreference(value, { persist = true } = {}) {
  const channel = String(value || '').toLowerCase();
  if (!validChannel(channel)) return selectedChannel;
  selectedChannel = channel;
  if (persist) {
    try { localStorage.setItem(CHANNEL_STORAGE_KEY, channel); } catch {}
  }
  return selectedChannel;
}

/* Per-player online channel clock: starts when the authenticated player is
   online, pauses while offline/hidden, and is flushed only while online. */
let onlineUserId = null;
let onlineAccumulatedMs = 0;
let onlineStartedAt = 0;
let onlineTimer = null;

function currentUserId() {
  const id = Number(authStore?.user?.id);
  return Number.isFinite(id) && id > 0 ? id : null;
}

function onlineStorageKey(id) {
  return `${ONLINE_STORAGE_PREFIX}${id}`;
}

function readOnlineAccumulated(id) {
  if (!id) return 0;
  try {
    const seconds = Number(localStorage.getItem(onlineStorageKey(id)));
    return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 0;
  } catch {
    return 0;
  }
}

function canCountOnline() {
  return Boolean(currentUserId())
    && globalThis.navigator?.onLine !== false
    && globalThis.document?.visibilityState !== 'hidden';
}

function startOnlineClock() {
  if (onlineStartedAt || !canCountOnline()) return;
  onlineStartedAt = Date.now();
}

function pauseOnlineClock({ flush = true } = {}) {
  if (onlineStartedAt) {
    onlineAccumulatedMs += Math.max(0, Date.now() - onlineStartedAt);
    onlineStartedAt = 0;
  }
  if (flush) flushOnlineClock();
}

function flushOnlineClock() {
  if (!onlineUserId) return;
  const currentElapsed = onlineStartedAt ? Math.max(0, Date.now() - onlineStartedAt) : 0;
  const totalMs = onlineAccumulatedMs + currentElapsed;
  try {
    localStorage.setItem(onlineStorageKey(onlineUserId), String(Math.floor(totalMs / 1000)));
  } catch {}
}

function syncOnlineUser({ flushPrevious = true } = {}) {
  const id = currentUserId();
  if (id === onlineUserId) {
    if (canCountOnline()) startOnlineClock();
    else pauseOnlineClock();
    return;
  }
  if (flushPrevious) pauseOnlineClock();
  onlineUserId = id;
  onlineAccumulatedMs = readOnlineAccumulated(id);
  onlineStartedAt = 0;
  if (canCountOnline()) startOnlineClock();
}

export function getChatOnlineSeconds() {
  const id = currentUserId();
  if (!id) return 0;
  if (id !== onlineUserId) syncOnlineUser();
  const elapsed = onlineStartedAt ? Math.max(0, Date.now() - onlineStartedAt) : 0;
  return Math.floor((onlineAccumulatedMs + elapsed) / 1000);
}

export function resetChatOnlineClockForUser(userId) {
  const id = Number(userId);
  if (!Number.isFinite(id) || id <= 0) return;
  pauseOnlineClock({ flush: false });
  onlineUserId = id;
  onlineAccumulatedMs = 0;
  onlineStartedAt = 0;
  try { localStorage.removeItem(onlineStorageKey(id)); } catch {}
  if (canCountOnline()) startOnlineClock();
}

const HISTORY_STORAGE_PREFIX = 'clbwz.chat.history.v1:';
const CONTACTS_STORAGE_PREFIX = 'clbwz.chat.privateContacts.v1:';
const MAX_STORED_HISTORY = 80;
let historyOwnerId = null;
let historyEntries = [];
let privateContactsCache = [];
let privateTarget = null;

function storageKeyFor(prefix, id) {
  return id ? `${prefix}${id}` : null;
}

function readJsonArray(key) {
  if (!key) return [];
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeJsonArray(key, value) {
  if (!key) return;
  try { localStorage.setItem(key, JSON.stringify(value)); } catch {}
}

function ensureChatHistoryOwner() {
  const id = currentUserId();
  if (id === historyOwnerId) return;
  historyOwnerId = id;
  // Chat messages are intentionally page-session only. A browser refresh
  // must start with a clean chat box, including old private messages.
  historyEntries = [];
  if (id) writeJsonArray(storageKeyFor(HISTORY_STORAGE_PREFIX, id), []);
  privateContactsCache = readJsonArray(storageKeyFor(CONTACTS_STORAGE_PREFIX, id))
    .filter((contact) => Number(contact?.userId) > 0)
    .slice(0, 40);
  privateTarget = null;
}


function clearStoredChatHistoryOnPageLoad() {
  try {
    for (let i = localStorage.length - 1; i >= 0; i -= 1) {
      const key = localStorage.key(i);
      if (key?.startsWith(HISTORY_STORAGE_PREFIX)) localStorage.removeItem(key);
    }
  } catch {}
  historyEntries = [];
  historyOwnerId = null;
}

function historySignature(entry) {
  return String(entry?.key || `${entry?.at || ''}|${entry?.text || ''}`);
}

export function getChatHistoryEntries() {
  ensureChatHistoryOwner();
  return historyEntries.slice();
}

export function recordChatHistory(entry = {}) {
  ensureChatHistoryOwner();
  const text = String(entry.text || '').trim();
  if (!text) return false;
  const key = historySignature(entry);
  if (historyEntries.some((previous) => historySignature(previous) === key)) return false;
  const stored = {
    key,
    text,
    tone: String(entry.tone || 'normal'),
    at: Number(entry.at) || Date.now(),
  };
  historyEntries.push(stored);
  if (historyEntries.length > MAX_STORED_HISTORY) {
    historyEntries.splice(0, historyEntries.length - MAX_STORED_HISTORY);
  }
  writeJsonArray(storageKeyFor(HISTORY_STORAGE_PREFIX, historyOwnerId), historyEntries);
  return true;
}

export function clearChatHistoryEntries() {
  ensureChatHistoryOwner();
  historyEntries = [];
  writeJsonArray(storageKeyFor(HISTORY_STORAGE_PREFIX, historyOwnerId), []);
}

export function getPrivateChatContacts() {
  ensureChatHistoryOwner();
  return privateContactsCache.slice();
}

export function recordPrivateChatContact(userId, nickname = '') {
  ensureChatHistoryOwner();
  const id = Number(userId);
  if (!Number.isFinite(id) || id <= 0 || id === historyOwnerId) return null;
  const name = String(nickname || '').trim() || `玩家${id}`;
  privateContactsCache = privateContactsCache.filter((contact) => Number(contact.userId) !== id);
  privateContactsCache.unshift({ userId: id, nickname: name, at: Date.now() });
  privateContactsCache = privateContactsCache.slice(0, 40);
  writeJsonArray(storageKeyFor(CONTACTS_STORAGE_PREFIX, historyOwnerId), privateContactsCache);
  return { userId: id, nickname: name };
}

export function getPrivateChatTarget() {
  return privateTarget ? { ...privateTarget } : null;
}

export function setPrivateChatTarget(userId, nickname = '') {
  ensureChatHistoryOwner();
  const id = Number(userId);
  if (!Number.isFinite(id) || id <= 0) {
    privateTarget = null;
    return null;
  }
  privateTarget = { userId: id, nickname: String(nickname || '').trim() || `玩家${id}` };
  recordPrivateChatContact(id, privateTarget.nickname);
  return { ...privateTarget };
}

export function installChatChannelPersistence20261213() {
  if (globalThis[INSTALL_FLAG]) return;
  globalThis[INSTALL_FLAG] = true;
  // A full page load/refresh must not restore old chat lines (especially
  // private messages). UI navigation inside the same page still keeps them.
  clearStoredChatHistoryOnPageLoad();
  syncOnlineUser();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') pauseOnlineClock();
    else syncOnlineUser();
  });
  window.addEventListener('online', () => syncOnlineUser());
  window.addEventListener('offline', () => pauseOnlineClock());
  window.addEventListener('pagehide', () => pauseOnlineClock());
  onlineTimer = setInterval(() => {
    syncOnlineUser();
    flushOnlineClock();
  }, 15000);
  globalThis.__chatChannelPersistence = {
    getOnlineSeconds: getChatOnlineSeconds,
    getChannel: getChatChannelPreference,
    setChannel: setChatChannelPreference,
  };
}
