import { Router } from 'express';
import { db, withTransaction } from '../database.js';
import { requireAuth } from '../middleware/auth.js';
import { isOnline } from '../online.js';
import { createRequire } from 'node:module';
import { deliverMail } from '../domain/playerMail.js';

const require = createRequire(import.meta.url);
const itemNames = new Map([...require('../../src/data/item.json'), ...require('../../src/data/functionalItems.json')]
  .map(item => [Number(item.item_id), item.item_name]));

export const auctionRouter = Router();
auctionRouter.use(requireAuth);

const changed = result => Number(result.changes ?? result.affectedRows) === 1;
const invalid = (message, status = 400) => Object.assign(new Error(message), { status });
function integer(value, max = Number.MAX_SAFE_INTEGER) {
  return Number.isSafeInteger(value) && value >= 1 && value <= max;
}

async function addNonBoundItem(conn, userId, itemId, count) {
  if (!Number.isInteger(itemId) || itemId <= 0 || count <= 0) return;
  const existing = await conn.get(
    'SELECT * FROM player_items WHERE user_id=? AND item_id=? AND is_bound=0',
    [userId, itemId],
  );
  if (existing) {
    await conn.run('UPDATE player_items SET count=count+? WHERE user_id=? AND item_id=? AND is_bound=0', [count, userId, itemId]);
  } else {
    await conn.run('INSERT INTO player_items(user_id,item_id,count,is_bound) VALUES(?,?,?,0)', [userId, itemId, count]);
  }
}

// Only the transaction that removes an active listing can return its contents.
async function takeBack(conn, row) {
  const result = await conn.run("DELETE FROM auction_listings WHERE id=? AND seller_id=? AND status='active'", [row.id, row.seller_id]);
  if (!changed(result)) return false;
  await addNonBoundItem(conn, row.seller_id, row.item_id, row.count);
  return true;
}

export async function returnExpiredListings() {
  const rows = await db.all("SELECT * FROM auction_listings WHERE status='active' AND expires_at<=? ORDER BY expires_at LIMIT 200", [Date.now()]);
  for (const row of rows) await withTransaction(conn => takeBack(conn, row));
}

auctionRouter.use(async (req, res, next) => {
  try { await returnExpiredListings(); next(); } catch (error) { next(error); }
});

const inventory = userId => db.all(
  'SELECT item_id AS itemId, count FROM player_items WHERE user_id=? AND is_bound=0 AND count>0 ORDER BY item_id',
  [userId],
);

// Existing clients assume all prices are gold. Only the new market shows both currencies.
auctionRouter.get(['/', '/market'], async (req, res) => {
  const modern = req.path === '/market';
  const now = Date.now();
  const rows = await db.all(`
    SELECT a.id AS listingId, a.item_id AS itemId, a.count, a.price, a.currency,
           a.created_at AS createdAt, a.expires_at AS expiresAt,
           a.seller_id AS sellerId, p.nickname AS sellerName, p.level AS sellerLevel
    FROM auction_listings a JOIN player_profiles p ON p.user_id=a.seller_id
    WHERE a.status='active' AND (a.expires_at IS NULL OR a.expires_at>?)
    ${modern ? '' : "AND a.currency='gold'"}
    ORDER BY a.id DESC ${modern ? '' : 'LIMIT 100'}
  `, [now]);
  if (!modern) return res.json({ok:true, listings:rows.map(row => ({...row, sellerOnline:isOnline(row.sellerId)}))});
  const wallet = await db.get('SELECT user_id AS userId, gold, diamond FROM player_profiles WHERE user_id=?', [req.user.id]);
  return res.json({ok:true, listings:rows, wallet, items:await inventory(req.user.id), now});
});

auctionRouter.get('/mine', async (req, res) => {
  const listings = await db.all(`
    SELECT id AS listingId, item_id AS itemId, count, price, currency, status,
           created_at AS createdAt, expires_at AS expiresAt
    FROM auction_listings WHERE seller_id=? AND status<>'cancelled' ORDER BY id DESC
  `, [req.user.id]);
  res.json({ok:true, listings});
});

auctionRouter.get('/my-items', async (req, res) => res.json({ok:true, items:await inventory(req.user.id)}));

auctionRouter.post('/', async (req, res) => {
  const {itemId, count, price, currency='gold', hours=12} = req.body;
  if (!integer(itemId, 100_000) || !integer(count, 10_000) || !integer(price, 1_000_000_000)
      || !['gold','diamond'].includes(currency) || ![8,12,48].includes(hours)) {
    return res.status(400).json({message:'请检查物品、数量、一口价、币种和寄售时限'});
  }
  const expiresAt = Date.now() + hours * 3600000;
  const listingId = await withTransaction(async conn => {
    const taken = await conn.run(
      'UPDATE player_items SET count=count-? WHERE user_id=? AND item_id=? AND is_bound=0 AND count>=?',
      [count, req.user.id, itemId, count],
    );
    if (!changed(taken)) throw invalid('你的非绑定道具不足');
    const result = await conn.run(
      "INSERT INTO auction_listings(seller_id,item_id,count,price,currency,expires_at,status) VALUES(?,?,?,?,?,?,'active')",
      [req.user.id, itemId, count, price, currency, expiresAt],
    );
    return result.lastInsertRowid ?? result.insertId;
  });
  res.json({ok:true, listingId, expiresAt});
});

auctionRouter.post('/buy', async (req, res) => {
  const {listingId, currency='gold', price} = req.body;
  if (!integer(listingId)) throw invalid('请选择在售物品');
  await withTransaction(async conn => {
    const row = await conn.get("SELECT * FROM auction_listings WHERE id=? AND status='active'", [listingId]);
    if (!row) throw invalid('寄售已结束，请刷新',404);
    if (Number(row.seller_id) === Number(req.user.id)) throw invalid('不能购买自己的物品');
    if (!['gold','diamond'].includes(currency) || currency !== row.currency || (price !== undefined && price !== Number(row.price))) {
      throw invalid('币种或一口价不符，请刷新');
    }
    const purchased = await conn.run(
      "UPDATE auction_listings SET status='sold' WHERE id=? AND status='active' AND (expires_at IS NULL OR expires_at>?)",
      [listingId, Date.now()],
    );
    if (!changed(purchased)) throw invalid('寄售已结束，请刷新',409);
    const paid = await conn.run(
      `UPDATE player_profiles SET ${currency}=${currency}-?, updated_at=CURRENT_TIMESTAMP WHERE user_id=? AND ${currency}>=?`,
      [row.price, req.user.id, row.price],
    );
    if (!changed(paid)) throw invalid(currency === 'diamond' ? '钻石不足' : '金币不足');
    const credited = await conn.run(
      `UPDATE player_profiles SET ${currency}=${currency}+?, updated_at=CURRENT_TIMESTAMP WHERE user_id=?`,
      [row.price, row.seller_id],
    );
    if (!changed(credited)) throw invalid('卖家账户不可用');
    await addNonBoundItem(conn, req.user.id, row.item_id, row.count);
    const name = itemNames.get(Number(row.item_id)) || '道具 #' + row.item_id;
    const proceeds = row.price + (currency === 'diamond' ? ' 钻石' : ' 金币');
    await deliverMail(conn, row.seller_id, '拍卖行 · 寄售成功',
      `你寄售的「${name}」× ${row.count} 已售出。\n\n成交金额 ${proceeds}，已直接存入你的账户。\n寄售编号 #${listingId}`);
  });
  res.json({ok:true, message:'购买成功'});
});

auctionRouter.delete('/:id', async (req, res) => {
  const row = await db.get("SELECT * FROM auction_listings WHERE id=? AND seller_id=? AND status='active'", [Number(req.params.id), req.user.id]);
  if (!row || !await withTransaction(conn => takeBack(conn,row))) throw invalid('寄售已结束或无法取消',404);
  res.json({ok:true});
});

auctionRouter.use((error, req, res, next) => {
  if (error.status) return res.status(error.status).json({message:error.message});
  next(error);
});
