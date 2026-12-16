import { Router } from 'express';
import { db, withTransaction, databaseStatus } from '../database.js';
import { requireAuth } from '../middleware/auth.js';
import { grantPlayerExp } from '../../src/core/PlayerProgression.js';
import { SIGN_REWARDS, normalizeSignClaimed, signProgressFor } from '../../src/data/ActivitySignRewards.js';

export const activityCenterAuthorityRouter20261215 = Router();
activityCenterAuthorityRouter20261215.use(requireAuth);

const STATE_KEY = 'activity';
let tableReady = null;

async function ensureActivityTable() {
  if (!tableReady) {
    tableReady = db.run(`CREATE TABLE IF NOT EXISTS player_state_documents (
      user_id BIGINT NOT NULL,
      state_key VARCHAR(64) NOT NULL,
      state_json TEXT NOT NULL,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY(user_id, state_key)
    )`).catch((error) => {
      tableReady = null;
      throw error;
    });
  }
  await tableReady;
}

function chinaDateKey(now = Date.now()) {
  return new Date(now + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function parseState(raw) {
  try {
    const value = JSON.parse(String(raw || '{}'));
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}

async function readActivityState(conn, userId) {
  const row = await conn.get(
    'SELECT state_json AS stateJson FROM player_state_documents WHERE user_id=? AND state_key=?',
    [userId, STATE_KEY],
  );
  return parseState(row?.stateJson);
}

async function readProfile(userId) {
  return db.get(`
    SELECT user_id AS userId, nickname, level, exp, hp, gold,
           diamond, honor, arena, selected_deck_no AS selectedDeckNo
    FROM player_profiles WHERE user_id=?
  `, [userId]);
}

activityCenterAuthorityRouter20261215.post('/activity/sign-in', async (req, res) => {
  const userId = Number(req.user.id);
  try {
    await ensureActivityTable();
    const result = await withTransaction(async (conn) => {
      if (databaseStatus().client === 'mysql') {
        await conn.get('SELECT id FROM users WHERE id=? FOR UPDATE', [userId]);
      }
      const profile = await conn.get('SELECT level, exp, gold, diamond FROM player_profiles WHERE user_id=?', [userId]);
      if (!profile) throw new Error('玩家资料不存在');

      const activity = await readActivityState(conn, userId);
      const today = chinaDateKey();
      const yesterday = chinaDateKey(Date.now() - 24 * 60 * 60 * 1000);
      const progress = signProgressFor(activity, today, yesterday);
      if (!progress.canClaim) {
        const error = new Error(progress.complete ? '本期签到已完成' : '今日已签到');
        error.alreadyClaimed = true;
        error.activity = activity;
        throw error;
      }

      const reward = SIGN_REWARDS[progress.day - 1];
      if (!reward) throw new Error('签到奖励配置缺失');
      const player = {
        level: Math.max(1, Number(profile.level) || 1),
        exp: Math.max(0, Number(profile.exp) || 0),
      };
      const levelResult = reward.exp > 0 ? grantPlayerExp(player, Number(reward.exp) || 0) : { levelsGained: 0 };
      await conn.run(`
        UPDATE player_profiles
        SET gold=gold+?, diamond=diamond+?, level=?, exp=?, updated_at=CURRENT_TIMESTAMP
        WHERE user_id=?
      `, [
        Math.max(0, Number(reward.gold) || 0),
        Math.max(0, Number(reward.gem) || 0),
        player.level,
        player.exp,
        userId,
      ]);

      const nextState = {
        ...activity,
        lastSignDate: today,
        signDay: progress.day,
        signClaimed: normalizeSignClaimed([...progress.claimed, progress.day], progress.day),
      };
      await conn.run(
        'DELETE FROM player_state_documents WHERE user_id=? AND state_key=?',
        [userId, STATE_KEY],
      );
      await conn.run(
        'INSERT INTO player_state_documents(user_id,state_key,state_json,updated_at) VALUES(?,?,?,CURRENT_TIMESTAMP)',
        [userId, STATE_KEY, JSON.stringify(nextState)],
      );
      return {
        day: progress.day,
        reward,
        levelsGained: Math.max(0, Number(levelResult?.levelsGained) || 0),
        activity: nextState,
      };
    });

    return res.json({
      ok: true,
      ...result,
      profile: await readProfile(userId),
    });
  } catch (error) {
    if (error?.alreadyClaimed) {
      return res.status(409).json({
        ok: false,
        message: error.message || '今日已签到',
        alreadyClaimed: true,
        activity: error.activity ?? null,
      });
    }
    return res.status(400).json({ ok: false, message: error?.message || '签到失败' });
  }
});