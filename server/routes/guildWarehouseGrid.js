import { config } from '../config.js';
import { Router } from 'express';
import { db, withTransaction } from '../database.js';
import { requireAuth } from '../middleware/auth.js';

export const guildWarehouseGridRouter = Router();
guildWarehouseGridRouter.use(requireAuth);

async function requireGuildMember(req, res, guildId) {
  const row = await db.get(
    'SELECT guild_id AS guildId FROM guild_members WHERE guild_id=? AND user_id=?',
    [guildId, req.user.id],
  );
  if (!row) {
    res.status(403).json({ message: '只有本公会成员可以使用仓库' });
    return false;
  }
  return true;
}

// Membership unlocks the vault, but it belongs to the account, even after changing guilds.
// Legacy guild_warehouse rows have no owner; never expose or redistribute those rows.
guildWarehouseGridRouter.get('/:guildId/warehouse', async (req, res) => {
  if (!await requireGuildMember(req, res, Number(req.params.guildId))) return;
  const rows = await db.all(
    'SELECT item_id AS itemId, is_bound AS bound, count FROM player_guild_vault WHERE user_id=? AND count>0 ORDER BY item_id,is_bound',
    [req.user.id],
  );
  res.json({ ok: true, personal: true, items: rows.map(row => ({ ...row, bound: !!Number(row.bound) })) });
});

guildWarehouseGridRouter.get('/:guildId/warehouse/my-items', async (req, res) => {
  const guildId = Number(req.params.guildId);
  if (!await requireGuildMember(req, res, guildId)) return;
  const rows = await db.all(`
    SELECT item_id AS itemId, SUM(count) AS count
    FROM player_items
    WHERE user_id=? AND is_bound=0 AND count>0
    GROUP BY item_id
    ORDER BY item_id
  `, [req.user.id]);
  const boundItems = await db.all(`
    SELECT item_id AS itemId, SUM(count) AS count FROM player_items
    WHERE user_id=? AND is_bound=1 AND count>0 GROUP BY item_id ORDER BY item_id
  `, [req.user.id]);
  return res.json({ ok: true, items: rows, boundItems });
});

for (const action of ['deposit', 'withdraw']) {
  const deposit = action === 'deposit';
  const source = deposit ? 'player_items' : 'player_guild_vault';
  const target = deposit ? 'player_guild_vault' : 'player_items';
  guildWarehouseGridRouter.post('/:guildId/warehouse/' + action, async (req, res) => {
    const guildId = Number(req.params.guildId);
    const userId = req.user.id;
    const {itemId, count, bound = false} = req.body || {};
    if (![itemId,count,guildId].every(n => Number.isSafeInteger(n) && n > 0) || typeof bound !== 'boolean') {
      return res.status(400).json({message:'物品或数量无效'});
    }
    const key = [userId, itemId, Number(bound)];
    const result = await withTransaction(async conn => {
      const member = await conn.get('SELECT user_id FROM guild_members WHERE guild_id=? AND user_id=?' +
        (config.db.client === 'mysql' ? ' FOR UPDATE' : ''), [guildId,userId]);
      if (!member) return 403;
      const debit = await conn.run(
        `UPDATE ${source} SET count=count-? WHERE user_id=? AND item_id=? AND is_bound=? AND count>=?`,
        [count, ...key, count],
      );
      if (Number(debit.changes ?? debit.affectedRows) !== 1) return 400;
      const upsert = config.db.client === 'mysql'
        ? 'ON DUPLICATE KEY UPDATE count=count+?'
        : 'ON CONFLICT(user_id,item_id,is_bound) DO UPDATE SET count=count+?';
      await conn.run(`INSERT INTO ${target}(user_id,item_id,is_bound,count) VALUES(?,?,?,?) ${upsert}`, [...key, count, count]);
      return 200;
    });
    if (result === 403) return res.status(403).json({ message:'只有本公会成员可以使用仓库' });
    if (result === 400) return res.status(400).json({ message:'物品数量不足，请刷新后重试' });
    return res.json({ok:true});
  });
}
