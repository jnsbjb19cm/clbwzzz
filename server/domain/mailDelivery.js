import { db, whenDatabaseReady, withTransaction } from '../database.js';
import { deliverMail } from './playerMail.js';
import { freeCardSlots } from './cardBagSpace.js';
import { roomManager } from '../rooms/RoomManager.js';
import { MAIL_DAYS, MAIL_POSTAGE, MAX_PRICE } from '../../src/core/MailRules.js';

// 与旧信件分表，已有系统信和金币附件保持有效。
await whenDatabaseReady(`CREATE TABLE IF NOT EXISTS mail_delivery (
  mail_id VARCHAR(36) PRIMARY KEY, sender BIGINT NOT NULL, recipient BIGINT NOT NULL,
  expires_ms BIGINT, price INTEGER NOT NULL, parcel TEXT, state VARCHAR(12) NOT NULL,
  UNIQUE (state, expires_ms, mail_id)
)`, 'mail_delivery');
await whenDatabaseReady(`CREATE TABLE IF NOT EXISTS player_item_bags (
  user_id BIGINT PRIMARY KEY, slot_count INTEGER NOT NULL DEFAULT 120
)`, 'player_item_bags');

const changed = r => Number(r.changes ?? r.affectedRows) === 1;
export class MailError extends Error {}
function requireMail(condition, message) {
  if (!condition) throw new MailError(message);
}
async function debit(conn, id, amount) {
  const result = await conn.run('UPDATE player_profiles SET gold=gold-? WHERE user_id=? AND gold>=?', [amount,id,amount]);
  requireMail(changed(result), '金币不足，需要 ' + amount + ' 金币');
}
async function takeParcel(conn, user, input) {
  if (input == null) return null;
  if (input.kind === 'item') {
    const { itemId, count } = input;
    requireMail(Number.isSafeInteger(itemId) && itemId > 0 && Number.isSafeInteger(count) && count > 0 && count <= 9999, '道具或数量无效');
    const args = [user, itemId];
    const removed = await conn.run('UPDATE player_items SET count=count-? WHERE user_id=? AND item_id=? AND is_bound=0 AND count>=?', [count,...args,count]);
    requireMail(changed(removed), '未绑定的道具数量不足');
    await conn.run('DELETE FROM player_items WHERE user_id=? AND item_id=? AND is_bound=0 AND count=0', args);
    return {kind:'item', itemId, count};
  }
  requireMail(input.kind === 'card' && Number.isSafeInteger(input.slotIndex) && input.slotIndex >= 0, '请选择有效卡牌');
  const room = roomManager.getRoomByUser(user);
  requireMail(!room || room.status === 'waiting', '战斗期间不能寄出卡牌');
  const args = [user, input.slotIndex];
  const card = await conn.get(`SELECT c.card_id AS cardId,c.star,c.craft_quality AS craftQuality,s.state_json AS extra
    FROM player_cards c LEFT JOIN player_card_instance_state s ON c.user_id=s.user_id AND c.slot_index=s.slot_index
    WHERE c.user_id=? AND c.slot_index=?`, args);
  requireMail(card && card.cardId === input.cardId && card.star === input.star && card.craftQuality === input.craftQuality, '卡牌有变动，请重新选择');
  const extra = JSON.parse(card.extra || '{}');
  requireMail(!extra.bound && !Number(extra.expiresAt), '绑定卡和限时卡不能寄出');
  const deleted = await conn.run('DELETE FROM player_cards WHERE user_id=? AND slot_index=? AND card_id=? AND star=? AND craft_quality=?', [...args,card.cardId,card.star,card.craftQuality]);
  requireMail(changed(deleted), '卡牌已变动');
  await conn.run('DELETE FROM player_card_instance_state WHERE user_id=? AND slot_index=?',args);
  return {kind:'card', ...card, extra};
}

async function tryGiveParcel(conn, user, parcel) {
  if (parcel.kind === 'item') {
    const args = [user, parcel.itemId];
    const updated = await conn.run('UPDATE player_items SET count=count+? WHERE user_id=? AND item_id=? AND is_bound=0', [parcel.count,...args]);
    if (changed(updated)) return true;
    const bag = await conn.get('SELECT slot_count AS slots FROM player_item_bags WHERE user_id=?',[user]);
    const used = await conn.get('SELECT COUNT(*) AS n FROM player_items WHERE user_id=? AND count>0',[user]);
    if (used.n >= Math.max(120, Number(bag?.slots)||0)) return false;
    await conn.run('INSERT INTO player_items(user_id,item_id,count,is_bound) VALUES(?,?,?,0)',[...args,parcel.count]);
    return true;
  }
  const [index] = await freeCardSlots(conn,user,1);
  if (index == null) return false;
  await conn.run('INSERT INTO player_cards(user_id,slot_index,card_id,star,craft_quality) VALUES(?,?,?,?,?)',
    [user,index,parcel.cardId,parcel.star,parcel.craftQuality]);
  await conn.run('DELETE FROM player_card_instance_state WHERE user_id=? AND slot_index=?',[user,index]);
  await conn.run('INSERT INTO player_card_instance_state(user_id,slot_index,state_json) VALUES(?,?,?)',
    [user,index,JSON.stringify({...parcel.extra,bound:false})]);
  return true;
}

// 只有容量不足才改发永久系统附件。其他写入错误交给外层事务回滚。
export async function deliverRewardParcel(conn, user, parcel, subject) {
  if (await tryGiveParcel(conn, user, parcel)) return 'bag';
  const id = await deliverMail(conn, user, subject, '背包已满，奖励已保留。请腾出空间后领取，附件永久有效。');
  await conn.run(`INSERT INTO mail_delivery(mail_id,sender,recipient,expires_ms,price,parcel,state)
    VALUES(?,?,?,NULL,0,?,'pending')`, [id,user,user,JSON.stringify(parcel)]);
  return 'mail';
}

export async function sendLetter(sender, data) {
  const { recipient, days = 3, price = 0, attachment } = data;
  const subject = String(data.subject ?? '').trim();
  const body = String(data.body ?? '').trim();
  requireMail(Number.isSafeInteger(recipient) && sender !== recipient && subject && (body || attachment)
    && subject.length <= 60 && body.length <= 500, '请选择好友，填写标题和正文或添加附件');
  requireMail(MAIL_DAYS.includes(days), '邮件时效无效');
  requireMail(Number.isSafeInteger(price) && price >= 0 && price <= MAX_PRICE && (!price || attachment), '只有带附件的邮件可以设置取件费');
  return withTransaction(async conn => {
    await debit(conn,sender,MAIL_POSTAGE);
    if (attachment?.kind === 'card') await conn.run('UPDATE player_card_bags SET slot_count=slot_count WHERE user_id=?',[sender]);
    requireMail(await conn.get('SELECT 1 AS ok FROM friends WHERE user_id=? AND friend_id=?',[sender,recipient]), '只能给好友寄信');
    const last = await conn.get('SELECT MAX(created_ms) AS t FROM player_mail WHERE recipient_id=? AND sender_id=?',[recipient,sender]);
    requireMail(Date.now() - Number(last.t) >= 5000, '请稍等几秒再发送');
    const parcel = await takeParcel(conn,sender,attachment);
    const id = await deliverMail(conn, recipient, subject, body, {sender});
    await conn.run(`INSERT INTO mail_delivery(mail_id,sender,recipient,expires_ms,price,parcel,state)
      VALUES(?,?,?,?,?,?,'pending')`,[id,sender,recipient,Date.now()+days*86400000,price,parcel ? JSON.stringify(parcel) : null]);
    return {ok:true,id,postage:MAIL_POSTAGE};
  });
}

// 领取和退件竞争同一条 pending 记录；背包已满、金币不足等异常回滚整笔操作。
export async function collectParcel(conn,user,id) {
  await conn.run('UPDATE player_card_bags SET slot_count=slot_count WHERE user_id=?',[user]);
  const row = await conn.get('SELECT * FROM mail_delivery WHERE mail_id=? AND recipient=?',[id,user]);
  if (!row) return null;
  const now = Date.now();
  requireMail(row.parcel && changed(await conn.run(`UPDATE mail_delivery SET state='claimed'
    WHERE mail_id=? AND state='pending' AND (expires_ms IS NULL OR expires_ms>?)`,[id,now])), '附件已领取或邮件已过期');
  if (row.price > 0) {
    await debit(conn,user,row.price);
    const credited = await conn.run('UPDATE player_profiles SET gold=gold+? WHERE user_id=?',[row.price,row.sender]);
    requireMail(changed(credited),'寄件人不存在');
    await deliverMail(conn,row.sender,'取件款已到账','对方已取件，收到 ' + row.price + ' 金币。');
  }
  const parcel = JSON.parse(row.parcel);
  requireMail(await tryGiveParcel(conn, user, parcel), (parcel.kind === 'item' ? '道具' : '卡牌') + '背包已满，请先清理');
  await conn.run('UPDATE player_mail SET claimed_ms=?, read_ms=COALESCE(read_ms,?) WHERE id=? AND recipient_id=?',[now,now,id,user]);
  const {gold} = await conn.get('SELECT gold FROM player_profiles WHERE user_id=?',[user]);
  return {ok:true,gold,paid:row.price,parcel:true};
}

export async function expireMail(user = null, now = Date.now()) {
  const filter = user == null ? '' : ' AND (recipient=? OR sender=?)';
  const rows = await db.all(`SELECT mail_id AS id FROM mail_delivery WHERE state IN ('pending','claimed')
    AND expires_ms<=?` + filter + ' ORDER BY expires_ms LIMIT 100', user == null ? [now] : [now,user,user]);
  for (const {id} of rows) await withTransaction(async conn => {
    const pending = changed(await conn.run("UPDATE mail_delivery SET state='expired' WHERE mail_id=? AND state='pending' AND expires_ms<=?",[id,now]));
    if (!pending && !changed(await conn.run("UPDATE mail_delivery SET state='expired' WHERE mail_id=? AND state='claimed' AND expires_ms<=?",[id,now]))) return;
    const row = await conn.get('SELECT * FROM mail_delivery WHERE mail_id=?',[id]);
    if (pending && row.parcel) {
      const original = await conn.get('SELECT subject FROM player_mail WHERE id=?',[id]);
      const back = await deliverMail(conn,row.sender,'过期退件','「' + original.subject + '」未被领取，附件已退回，请取回物品。');
      await conn.run(`INSERT INTO mail_delivery(mail_id,sender,recipient,expires_ms,price,parcel,state)
        VALUES(?,?,?,NULL,0,?,'pending')`,[back,row.sender,row.sender,row.parcel]);
    }
    await conn.run('DELETE FROM player_mail WHERE id=?',[id]);
    await conn.run('DELETE FROM mail_delivery WHERE mail_id=?',[id]);
  });
}
