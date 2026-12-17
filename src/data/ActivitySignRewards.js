// Shared by client activity center and the server-authoritative sign-in claim.
export const SIGN_REWARDS = Object.freeze([
  Object.freeze({ day: 1, gold: 1000, exp: 500 }),
  Object.freeze({ day: 2, gold: 1500, gem: 10 }),
  Object.freeze({ day: 3, gold: 2000, exp: 1000 }),
  Object.freeze({ day: 4, gold: 2500, gem: 15 }),
  Object.freeze({ day: 5, gem: 15, exp: 1500 }),
  Object.freeze({ day: 6, gold: 3000, gem: 20 }),
  Object.freeze({ day: 7, gold: 5000, gem: 40, exp: 3000 }),
  Object.freeze({ day: 8, gold: 3500, exp: 2000 }),
  Object.freeze({ day: 9, gold: 4000, gem: 25 }),
  Object.freeze({ day: 10, gem: 25, exp: 2500 }),
  Object.freeze({ day: 11, gold: 4500, gem: 30 }),
  Object.freeze({ day: 12, gem: 35, exp: 3000 }),
  Object.freeze({ day: 13, gold: 6000, exp: 4000 }),
  Object.freeze({ day: 14, gold: 10000, gem: 80, exp: 5000 }),
]);

export const SIGN_MAX_DAYS = SIGN_REWARDS.length;

export function normalizeSignClaimed(raw, fallbackDay = 0) {
  const source = Array.isArray(raw)
    ? raw
    : Array.from({ length: Math.min(SIGN_MAX_DAYS, Math.max(0, Number(fallbackDay) || 0)) }, (_, i) => i + 1);
  return [...new Set(source.map(Number).filter((day) => Number.isInteger(day) && day >= 1 && day <= SIGN_MAX_DAYS))].sort((a, b) => a - b);
}

/** Shared progress rule: same day blocks, consecutive day advances, missed day resets to day 1. */
export function signProgressFor(state, today, yesterday) {
  const rawDay = Math.max(0, Math.min(SIGN_MAX_DAYS, Number(state?.signDay) || 0));
  const claimed = normalizeSignClaimed(state?.signClaimed, rawDay);
  const last = String(state?.lastSignDate || '');
  if (last === today) {
    const day = Math.max(1, Math.min(SIGN_MAX_DAYS, rawDay || 1));
    return { day, claimed, canClaim: false, complete: day >= SIGN_MAX_DAYS };
  }
  if (last === yesterday) {
    const next = rawDay + 1;
    if (next > SIGN_MAX_DAYS) return { day: SIGN_MAX_DAYS, claimed, canClaim: false, complete: true };
    return { day: Math.min(SIGN_MAX_DAYS, next), claimed, canClaim: true, complete: false };
  }
  return { day: 1, claimed: [], canClaim: true, complete: false };
}