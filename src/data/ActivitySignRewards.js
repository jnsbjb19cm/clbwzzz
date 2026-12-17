// Shared by client activity center and the server-authoritative sign-in claim.
export const SIGN_REWARDS = Object.freeze([
  Object.freeze({ day: 1, gold: 1000 }),
  Object.freeze({ day: 2, gold: 1500, gem: 10 }),
  Object.freeze({ day: 3, gold: 2000 }),
  Object.freeze({ day: 4, gold: 2500, gem: 15 }),
  Object.freeze({ day: 5, gem: 15 }),
  Object.freeze({ day: 6, gold: 3000, gem: 20 }),
  Object.freeze({ day: 7, gold: 5000, gem: 40 }),
  Object.freeze({ day: 8, gold: 3500 }),
  Object.freeze({ day: 9, gold: 4000, gem: 25 }),
  Object.freeze({ day: 10, gem: 25 }),
  Object.freeze({ day: 11, gold: 4500, gem: 30 }),
  Object.freeze({ day: 12, gem: 35 }),
  Object.freeze({ day: 13, gold: 6000 }),
  Object.freeze({ day: 14, gold: 10000, gem: 80 }),
]);

export const SIGN_MAX_DAYS = SIGN_REWARDS.length;

/** Beijing-time date key (YYYY-MM-DD) used by both client and server. */
export function chinaDateKey(now = Date.now()) {
  return new Date(Number(now) + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** Monthly sign-in period key (YYYY-MM). */
export function signPeriodKey(today = '') {
  const match = String(today || '').match(/^(\d{4})-(\d{2})/);
  return match ? `${match[1]}-${match[2]}` : '';
}

export function normalizeSignClaimed(raw, fallbackDay = 0) {
  const source = Array.isArray(raw)
    ? raw
    : Array.from({ length: Math.min(SIGN_MAX_DAYS, Math.max(0, Number(fallbackDay) || 0)) }, (_, i) => i + 1);
  return [...new Set(source.map(Number).filter((day) => Number.isInteger(day) && day >= 1 && day <= SIGN_MAX_DAYS))].sort((a, b) => a - b);
}

/** Shared progress rule: same day blocks, consecutive day advances, missed day resets to day 1. */
export function signProgressFor(state, today, yesterday) {
  const period = signPeriodKey(today);
  const priorPeriod = String(state?.signPeriod || '').trim() || signPeriodKey(state?.lastSignDate || '');
  // A new month always starts a fresh 14-day run.
  if (period && priorPeriod && priorPeriod !== period) {
    return { day: 1, claimed: [], canClaim: true, complete: false, period };
  }
  const rawDay = Math.max(0, Math.min(SIGN_MAX_DAYS, Number(state?.signDay) || 0));
  const claimed = normalizeSignClaimed(state?.signClaimed, rawDay);
  const completed = rawDay >= SIGN_MAX_DAYS || claimed.includes(SIGN_MAX_DAYS);
  const last = String(state?.lastSignDate || '');
  if (last === today) {
    const day = Math.max(1, Math.min(SIGN_MAX_DAYS, rawDay || 1));
    return { day, claimed, canClaim: false, complete: completed, period };
  }
  if (last === yesterday) {
    if (completed) return { day: SIGN_MAX_DAYS, claimed, canClaim: false, complete: true, period };
    const next = rawDay + 1;
    if (next > SIGN_MAX_DAYS) return { day: SIGN_MAX_DAYS, claimed, canClaim: false, complete: true, period };
    return { day: Math.min(SIGN_MAX_DAYS, next), claimed, canClaim: true, complete: false, period };
  }
  // Once the 14-day run is finished this month, stay completed until next month.
  if (completed) return { day: SIGN_MAX_DAYS, claimed, canClaim: false, complete: true, period };
  // A missed day restarts the run from day 1 within the month.
  return { day: 1, claimed: [], canClaim: true, complete: false, period };
}
