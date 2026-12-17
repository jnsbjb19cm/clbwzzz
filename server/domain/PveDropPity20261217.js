import { db, databaseStatus } from '../database.js';

export const PVE_PITY_TARGET_MISSES = 3;
const TABLE = 'player_pve_drop_pity';
let readyPromise = null;

export function ensurePveDropPityTable() {
  if (!readyPromise) {
    readyPromise = db.run(`CREATE TABLE IF NOT EXISTS ${TABLE} (
      user_id BIGINT PRIMARY KEY,
      miss_streak INT NOT NULL DEFAULT 0,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`).catch((error) => { readyPromise = null; throw error; });
  }
  return readyPromise;
}

// Boot the table early when the server imports settlement modules.
queueMicrotask(() => { ensurePveDropPityTable().catch(() => {}); });

const PITY_ITEM_BASE = Object.freeze({ powder: 10000, parchment: 50000, gem: 50010, dna: 50030 });
const PITY_TYPES = Object.freeze(['powder', 'parchment', 'gem', 'dna']);

/** Pity material tier follows stage difficulty: simple=1, normal=2, hard=3, nightmare=4. */
export function pityMaterialTierForStage(stage) {
  const difficulty = Number(stage?.adventure?.difficulty);
  if (Number.isFinite(difficulty)) return Math.max(1, Math.min(4, Math.floor(difficulty) + 1));
  const legacy = Number(stage?.stage_num ?? stage?.map_id ?? 1);
  return Math.max(1, Math.min(4, Math.ceil((Number.isFinite(legacy) && legacy > 0 ? legacy : 1) / 2)));
}

/** Normal materials only: powder / parchment / gem / generic DNA. No charm, clover or exclusive DNA. */
export function rollPityMaterialId(stage, random = Math.random) {
  const tier = pityMaterialTierForStage(stage);
  const index = Math.min(PITY_TYPES.length - 1, Math.floor(Math.max(0, Math.min(0.999999, Number(random()) || 0)) * PITY_TYPES.length));
  return PITY_ITEM_BASE[PITY_TYPES[index]] + tier;
}

/**
 * Consecutive valid PVE wins with zero kill drops trigger 1 pity material on the 3rd win.
 * A normal drop resets the streak; PVP must never call this helper.
 */
export async function applyPveDropPity(conn, userId, { won = false, drops = [], stage = null, valid = true } = {}) {
  if (!valid) return { missStreak: null, pityItemId: 0 };
  const id = Number(userId);
  if (!Number.isInteger(id) || id <= 0) return { missStreak: null, pityItemId: 0 };
  await ensurePveDropPityTable();
  const lock = databaseStatus()?.client === 'mysql' ? ' FOR UPDATE' : '';
  const row = await conn.get(`SELECT miss_streak AS missStreak FROM ${TABLE} WHERE user_id=?${lock}`, [id]);
  let streak = Math.max(0, Number(row?.missStreak) || 0);
  const hadDrop = Array.isArray(drops) && drops.some((drop) => Number(drop?.itemId) > 0);
  let pityItemId = 0;
  if (!won || hadDrop) {
    streak = 0;
  } else {
    streak += 1;
    if (streak >= PVE_PITY_TARGET_MISSES) {
      pityItemId = rollPityMaterialId(stage);
      streak = 0;
    }
  }
  if (row) {
    if (Number(row.missStreak) !== streak) {
      await conn.run(`UPDATE ${TABLE} SET miss_streak=?, updated_at=CURRENT_TIMESTAMP WHERE user_id=?`, [streak, id]);
    }
  } else if (streak > 0) {
    await conn.run(`INSERT INTO ${TABLE}(user_id,miss_streak) VALUES(?,?)`, [id, streak]);
  }
  return { missStreak: streak, pityItemId };
}
