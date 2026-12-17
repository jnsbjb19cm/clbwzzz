import crypto from 'node:crypto';

export const SESSION_REPLACED_MESSAGE = '账号已在其他设备登录，当前设备已下线';

// userId -> { sid, at }. Only the latest login for an account keeps access.
const activeSessions = new Map();

export function startAccountSession(userId) {
  const id = Number(userId);
  if (!Number.isInteger(id) || id <= 0) throw new Error('无效的用户 ID');
  const now = Date.now();
  if (activeSessions.size > 4096) {
    for (const [key, entry] of activeSessions) {
      if (now - entry.at > 8 * 24 * 60 * 60 * 1000) activeSessions.delete(key);
    }
  }
  const sid = crypto.randomBytes(18).toString('base64url');
  activeSessions.set(id, { sid, at: now });
  return sid;
}

export function isAccountSessionCurrent(userId, sid) {
  const id = Number(userId);
  const active = activeSessions.get(id);
  // Before the first login after a server restart the in-memory table is empty;
  // keep already-issued tokens usable until that account logs in again.
  if (!active) return true;
  return Boolean(sid) && active.sid === String(sid);
}

export function resetAccountSessionsForTest() {
  activeSessions.clear();
}
