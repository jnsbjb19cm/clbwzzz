import { questPeriodKey } from './QuestPeriods.js';

function mergeCounters(previous = {}, update = {}) {
  const result = { ...previous };
  for (const [key, value] of Object.entries(update)) {
    const old = previous[key];
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      result[key] = mergeCounters(old || {}, value);
    } else if (typeof value === 'number') result[key] = Math.max(Number(old) || 0, value);
    else if (typeof value === 'boolean') result[key] = Boolean(old || value);
    else if (key === 'lastLoginDate' && old > value) result[key] = old;
    else result[key] = value;
  }
  return result;
}

export function mergeQuestState(previous = {}, update = {}, now = new Date()) {
  const result = { ...previous, ...update, _extra: mergeCounters(previous._extra, update._extra) };
  if (previous._lastPlayerLevel != null || update._lastPlayerLevel != null) {
    result._lastPlayerLevel = Math.max(Number(previous._lastPlayerLevel) || 0, Number(update._lastPlayerLevel) || 0);
  }
  for (const group of ['main','side','achievement','challenge','level','daily','weekly']) {
    let a = previous, b = update;
    if (group === 'daily' || group === 'weekly') {
      const key = group + 'Date';
      result[key] = questPeriodKey(group, now);
      if (a[key] !== result[key]) a = {};
      if (b[key] !== result[key]) b = {};
    }
    const claims = group + 'Claimed';
    result[claims] = [...new Set([...(a[claims] || []), ...(b[claims] || [])])];
    if (group !== 'level') {
      const progress = group + 'Progress';
      result[progress] = mergeCounters(a[progress], b[progress]);
    }
  }
  return result;
}
