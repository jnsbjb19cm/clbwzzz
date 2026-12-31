import { mergeQuestState } from '../../src/data/QuestStateMerge.js';
import { Router } from 'express';
import { db, withTransaction, databaseStatus } from '../database.js';
import { requireAuth } from '../middleware/auth.js';
import { migrateTalentState } from '../../src/core/TalentTreeMigration20261013.js';
import { TALENT_TREE_REVISION } from '../../src/core/TalentRegistry.js';

export const playerStateDocumentRouter20260908 = Router();
playerStateDocumentRouter20260908.use(requireAuth);

const ALLOWED_KEYS = new Set([
  'quest',
  'hero_skills',
  'boss_progress',
  'worldmap',
  'player_meta',
  'lobby_music_intro',
  'activity',
]);
const MAX_STATE_JSON_BYTES = 256 * 1024;
let readyPromise = null;

export async function ensureTable() {
  if (!readyPromise) {
    readyPromise = db.run(`CREATE TABLE IF NOT EXISTS player_state_documents (
      user_id BIGINT NOT NULL,
      state_key VARCHAR(64) NOT NULL,
      state_json TEXT NOT NULL,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY(user_id, state_key)
    )`).catch((error) => {
      readyPromise = null;
      throw error;
    });
  }
  await readyPromise;
}

function validKey(value) {
  const key = String(value || '').trim();
  return ALLOWED_KEYS.has(key) ? key : null;
}

function mergeActivityState(previous = {}, update = {}) {
  const old = previous && typeof previous === 'object' && !Array.isArray(previous) ? previous : {};
  const next = update && typeof update === 'object' && !Array.isArray(update) ? update : {};
  const out = { ...old, ...next };
  const unionNumbers = (a, b) => [...new Set([...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : [])]
    .map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  out.bossClaimed = unionNumbers(old.bossClaimed, next.bossClaimed);
  out.commissionsClaimed = [...new Set([
    ...(Array.isArray(old.commissionsClaimed) ? old.commissionsClaimed : []),
    ...(Array.isArray(next.commissionsClaimed) ? next.commissionsClaimed : []),
  ].map(String))];
  const daily = { ...(old.dailyEventClaims || {}) };
  for (const [id, day] of Object.entries(next.dailyEventClaims || {})) {
    if (String(day || '') > String(daily[id] || '')) daily[id] = String(day);
  }
  out.dailyEventClaims = daily;
  out.testServerClaimed = Boolean(old.testServerClaimed || next.testServerClaimed);
  out.enhanceExpClaimed = Boolean(old.enhanceExpClaimed || next.enhanceExpClaimed);
  // Sign-in progress must never move backwards because an older tab/tab-switch
  // PUT arrived after a newer claim. Newer date wins; same date keeps the higher day.
  const oldDate = String(old.lastSignDate || '');
  const newDate = String(next.lastSignDate || '');
  const periodOf = (value) => String(value?.signPeriod || String(value?.lastSignDate || '').slice(0, 7) || '');
  const oldPeriod = periodOf(old);
  const newPeriod = periodOf(next);
  if (newDate > oldDate) {
    out.lastSignDate = newDate;
    out.signDay = Math.max(0, Math.min(14, Number(next.signDay) || 0));
    out.signClaimed = unionNumbers(next.signClaimed, []).filter((day) => day <= out.signDay).sort((a, b) => a - b);
  } else if (newDate && newDate === oldDate) {
    out.lastSignDate = oldDate;
    out.signDay = Math.max(0, Math.min(14, Math.max(Number(old.signDay) || 0, Number(next.signDay) || 0)));
    out.signClaimed = unionNumbers(old.signClaimed, next.signClaimed).filter((day) => day <= out.signDay).sort((a, b) => a - b);
  } else if (oldDate) {
    out.lastSignDate = oldDate;
    out.signDay = Math.max(0, Math.min(14, Number(old.signDay) || 0));
    out.signClaimed = unionNumbers(old.signClaimed, []).filter((day) => day <= out.signDay).sort((a, b) => a - b);
  }
  // Monthly sign-in period belongs to the winning (newest) sign date and must not be rolled back by a stale tab.
  if (newDate > oldDate) out.signPeriod = newPeriod || newDate.slice(0, 7);
  else if (oldDate) out.signPeriod = oldPeriod || oldDate.slice(0, 7);
  else out.signPeriod = [oldPeriod, newPeriod].filter(Boolean).sort().pop() || '';
  return out;
}

function normalizeState(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('状态数据格式无效');
  }
  const json = JSON.stringify(value);
  if (Buffer.byteLength(json, 'utf8') > MAX_STATE_JSON_BYTES) {
    throw new Error('状态数据过大');
  }
  return json;
}

playerStateDocumentRouter20260908.get('/state/:key', async (req, res) => {
  const key = validKey(req.params.key);
  if (!key) return res.status(400).json({ message: '状态类型无效' });
  await ensureTable();
  const row = await db.get(
    'SELECT state_json AS stateJson, updated_at AS updatedAt FROM player_state_documents WHERE user_id=? AND state_key=?',
    [Number(req.user.id), key],
  );
  if (!row) return res.json({ ok: true, key, state: null, updatedAt: null });
  try {
    const oldState = JSON.parse(String(row.stateJson || '{}'));
    let state = key === 'hero_skills' ? migrateTalentState(oldState) : oldState;
    if (state !== oldState) {
      await db.run(
        'UPDATE player_state_documents SET state_json=?, updated_at=CURRENT_TIMESTAMP WHERE user_id=? AND state_key=? AND state_json=?',
        [JSON.stringify(state), Number(req.user.id), key, row.stateJson],
      );
      // Another tab may already have migrated and spent points. Return the saved
      // winner instead of a stale, empty tree that could erase its new choices.
      const current = await db.get('SELECT state_json AS stateJson FROM player_state_documents WHERE user_id=? AND state_key=?', [Number(req.user.id), key]);
      if (current?.stateJson) state = migrateTalentState(JSON.parse(current.stateJson));
    }
    return res.json({ ok: true, key, state, updatedAt: row.updatedAt });
  } catch {
    return res.status(500).json({ message: '数据库状态损坏' });
  }
});

playerStateDocumentRouter20260908.put('/state/:key', async (req, res) => {
  const key = validKey(req.params.key);
  if (!key) return res.status(400).json({ message: '状态类型无效' });
  try {
    let json = normalizeState(req.body?.state);
    await ensureTable();
    await withTransaction(async (conn) => {
      if (key === 'quest') {
        // Lock an existing row even when this is the first quest document for this player.
        if (databaseStatus().client === 'mysql') await conn.get('SELECT id FROM users WHERE id=? FOR UPDATE', [Number(req.user.id)]);
        const old = await conn.get('SELECT state_json AS stateJson FROM player_state_documents WHERE user_id=? AND state_key=?', [Number(req.user.id), key]);
        json = normalizeState(mergeQuestState(old ? JSON.parse(old.stateJson) : {}, req.body.state));
      }
      if (key === 'activity') {
        if (databaseStatus().client === 'mysql') await conn.get('SELECT id FROM users WHERE id=? FOR UPDATE', [Number(req.user.id)]);
        const old = await conn.get('SELECT state_json AS stateJson FROM player_state_documents WHERE user_id=? AND state_key=?', [Number(req.user.id), key]);
        json = normalizeState(mergeActivityState(old ? JSON.parse(old.stateJson) : {}, req.body.state));
      }
      if (key === 'hero_skills') {
        const previous = await conn.get('SELECT state_json AS stateJson FROM player_state_documents WHERE user_id=? AND state_key=?', [Number(req.user.id),key]);
        const stored = previous?.stateJson ? JSON.parse(previous.stateJson) : null;
        if (Number(stored?.talentRevision) >= TALENT_TREE_REVISION && Number(req.body.state.talentRevision || 0) < TALENT_TREE_REVISION) {
          throw new Error('天赋树已升级，请刷新后重新分配天赋。');
        }
        const state = migrateTalentState(req.body.state);
        if (stored) state.talentPointCredit = migrateTalentState(stored).talentPointCredit ?? 0;
        json = normalizeState(state);
      }
      await conn.run('DELETE FROM player_state_documents WHERE user_id=? AND state_key=?', [Number(req.user.id), key]);
      await conn.run(
        'INSERT INTO player_state_documents(user_id,state_key,state_json,updated_at) VALUES(?,?,?,CURRENT_TIMESTAMP)',
        [Number(req.user.id), key, json],
      );
    });
    return res.json({ ok: true, key });
  } catch (error) {
    return res.status(400).json({ message: error?.message || '保存状态失败' });
  }
});
