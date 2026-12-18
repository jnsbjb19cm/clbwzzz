import { Router } from 'express';
import { db, withTransaction } from '../database.js';
import { requireAuth } from '../middleware/auth.js';
import { collectParcel, expireMail, MailError, sendLetter } from '../domain/mailDelivery.js';
import { readCardInventory } from './cardInventoryPersistence20260906.js';
import { readPlayerItems20260908 } from '../domain/playerInventoryAuthority20260908.js';

export const mailRouter = Router();
mailRouter.use(requireAuth);
const changed = result => Number(result.changes ?? result.affectedRows) === 1;
const unavailable = res => res.status(404).json({ message: '邮件不存在或已处理' });
const action = handler => async (req,res,next) => {
  try { return await handler(req,res); }
  catch (err) {
    if (err instanceof MailError) return res.status(400).json({message:err.message});
    return next(err);
  }
};

mailRouter.get('/', action(async (req, res) => {
  const offset = Math.min(1000000, Math.max(0, Math.trunc(Number(req.query.offset) || 0)));
  await expireMail(req.user.id);
  const rows = await db.all(`SELECT m.id, m.subject, m.body, m.gold, m.created_ms AS sentAt,
    m.read_ms AS readAt, m.claimed_ms AS claimedAt, m.sender_id AS senderId, p.nickname,
    d.price, d.parcel, d.expires_ms AS expiresAt
    FROM player_mail m LEFT JOIN player_profiles p ON m.sender_id=p.user_id
    LEFT JOIN mail_delivery d ON d.mail_id=m.id
    WHERE m.recipient_id=? AND (d.expires_ms IS NULL OR d.expires_ms>?)
    ORDER BY m.created_ms DESC, m.id DESC LIMIT 21 OFFSET ?`,[req.user.id,Date.now(),offset]);
  const messages = rows.slice(0,20).map(({parcel,...m}) => {
    const goods = parcel && JSON.parse(parcel);
    if (goods) delete goods.extra;
    return {...m,attachment:goods};
  });
  res.json({ok:true,messages,more:rows.length>20,now:Date.now()});
}));

mailRouter.get('/available', action(async (req,res) => {
  const id = req.user.id;
  const [inventory,items,profile] = await Promise.all([readCardInventory(id),readPlayerItems20260908(id),
    db.get('SELECT gold FROM player_profiles WHERE user_id=?',[id])]);
  res.json({gold:profile.gold,items:items.filter(i=>!i.bound),cards:inventory.cards.filter(c=>!c.bound && !c.expiresAt)});
}));

mailRouter.post('/send', action(async (req,res) => res.json(await sendLetter(req.user.id, req.body || {}))));

mailRouter.post('/read', action(async (req, res) => {
  const args = [req.user.id, String(req.body?.id ?? '')];
  const result = await db.run('UPDATE player_mail SET read_ms=? WHERE recipient_id=? AND id=? AND read_ms IS NULL', [Date.now(), ...args]);
  if (!changed(result) && !await db.get('SELECT id FROM player_mail WHERE recipient_id=? AND id=?', args)) return unavailable(res);
  res.json({ ok: true });
}));

mailRouter.post('/claim', action(async (req, res) => {
  const user = req.user.id;
  const id = String(req.body?.id ?? '');
  await expireMail(user);
  const result = await withTransaction(async conn => {
    const parcel = await collectParcel(conn,user,id);
    if (parcel) return parcel;
    const now = Date.now();
    const update = await conn.run(`UPDATE player_mail SET claimed_ms=?, read_ms=COALESCE(read_ms,?)
      WHERE recipient_id=? AND id=? AND sender_id IS NULL AND gold>0 AND claimed_ms IS NULL`, [now,now,user,id]);
    if (!changed(update)) return null;
    const {gold} = await conn.get('SELECT gold FROM player_mail WHERE recipient_id=? AND id=?',[user,id]);
    await conn.run('UPDATE player_profiles SET gold=gold+?, updated_at=CURRENT_TIMESTAMP WHERE user_id=?',[gold,user]);
    const profile = await conn.get('SELECT gold FROM player_profiles WHERE user_id=?',[user]);
    if (!profile) throw new MailError('找不到收件人');
    return {ok:true,amount:gold,gold:profile.gold};
  });
  if (!result) return unavailable(res);
  res.json(result);
}));

mailRouter.post('/delete', action(async (req, res) => {
  const id = String(req.body?.id ?? '');
  const removed = await withTransaction(async conn => {
    const result = await conn.run(`DELETE FROM player_mail WHERE recipient_id=? AND id=? AND
      (claimed_ms IS NOT NULL OR (gold=0 AND NOT EXISTS
        (SELECT 1 FROM mail_delivery WHERE mail_id=? AND parcel IS NOT NULL)))`,[req.user.id,id,id]);
    if (!changed(result)) return false;
    await conn.run('DELETE FROM mail_delivery WHERE mail_id=?',[id]);
    return true;
  });
  if (!removed) return res.status(409).json({message:'请先领取附件，或刷新收件箱'});
  res.json({ok:true});
}));
