import { Router } from 'express';
import { db, withTransaction, databaseStatus } from '../database.js';
import { requireAuth } from '../middleware/auth.js';
import { readCardInventory } from './cardInventoryPersistence20260906.js';

export const cardBagExpandAuthorityRouter20261216 = Router();
cardBagExpandAuthorityRouter20261216.use(requireAuth);

const CARD_BAG_MIN_SLOTS = 200;
const CARD_BAG_MAX_SLOTS = 500;
const CARD_BAG_STEPS = Array.from({ length: 15 }, (_, i) => ({
  slots: CARD_BAG_MIN_SLOTS + (i + 1) * 20,
  cost: 10 + i * 4,
}));

async function readProfile(userId) {
  return db.get(`
    SELECT user_id AS userId, nickname, level, exp, hp, gold,
           diamond, honor, arena, selected_deck_no AS selectedDeckNo
    FROM player_profiles WHERE user_id=?
  `, [userId]);
}

cardBagExpandAuthorityRouter20261216.post('/card-inventory/expand', async (req, res) => {
  const userId = Number(req.user.id);
  try {
    const result = await withTransaction(async (conn) => {
      if (databaseStatus().client === 'mysql') {
        await conn.get('SELECT id FROM users WHERE id=? FOR UPDATE', [userId]);
      }
      const row = await conn.get('SELECT slot_count AS slotCount FROM player_card_bags WHERE user_id=?', [userId]);
      const current = Math.max(CARD_BAG_MIN_SLOTS, Math.min(CARD_BAG_MAX_SLOTS, Math.floor(Number(row?.slotCount) || CARD_BAG_MIN_SLOTS)));
      const next = CARD_BAG_STEPS.find((step) => step.slots > current);
      if (!next) throw new Error('卡牌背包已达最大容量');
      const cost = Math.max(0, Number(next.cost) || 0);
      const debit = await conn.run(
        'UPDATE player_profiles SET diamond=diamond-?, updated_at=CURRENT_TIMESTAMP WHERE user_id=? AND diamond>=?',
        [cost, userId, cost],
      );
      const affected = Number(debit?.affectedRows ?? debit?.changes ?? 0);
      if (affected !== 1) throw new Error(`钻石不足，扩容需要 ${cost} 钻石`);
      if (row) {
        await conn.run('UPDATE player_card_bags SET slot_count=? WHERE user_id=?', [next.slots, userId]);
      } else {
        await conn.run('INSERT INTO player_card_bags(user_id,slot_count) VALUES(?,?)', [userId, next.slots]);
      }
      return { slotCount: next.slots, gemCost: cost };
    });
    return res.json({
      ok: true,
      ...result,
      profile: await readProfile(userId),
      cardInventory: await readCardInventory(userId),
    });
  } catch (error) {
    return res.status(400).json({ message: error?.message || '扩容失败' });
  }
});