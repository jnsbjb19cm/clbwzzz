export const SESSION_REPLACED_EVENT = 'clbwz:session-replaced';
export const SESSION_REPLACED_MESSAGE = '账号已在其他设备登录，当前设备已下线';

let lastNotifyAt = 0;

/** Multiple tabs/sockets can see the kick at once; collapse them into one UI event. */
export function notifySessionReplaced(detail = {}) {
  const now = Date.now();
  if (now - lastNotifyAt < 500) return;
  lastNotifyAt = now;
  const message = typeof detail === 'string'
    ? detail
    : String(detail?.message || SESSION_REPLACED_MESSAGE);
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
  window.dispatchEvent(new CustomEvent(SESSION_REPLACED_EVENT, {
    detail: { code: 'SESSION_REPLACED', message },
  }));
}
