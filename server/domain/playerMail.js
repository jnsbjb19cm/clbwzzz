import { randomUUID } from 'node:crypto';
import { whenDatabaseReady } from '../database.js';

await whenDatabaseReady(`CREATE TABLE IF NOT EXISTS player_mail (
  id VARCHAR(36) PRIMARY KEY, recipient_id BIGINT NOT NULL, sender_id BIGINT,
  subject VARCHAR(60) NOT NULL, body TEXT NOT NULL, created_ms BIGINT NOT NULL,
  read_ms BIGINT, gold INTEGER NOT NULL DEFAULT 0, claimed_ms BIGINT,
  UNIQUE (recipient_id, created_ms, id)
)`, 'player_mail');

export async function deliverMail(conn, recipient, subject, body, { sender = null, gold = 0 } = {}) {
  if (!Number.isSafeInteger(gold) || gold < 0 || gold > 100000000 || (sender !== null && gold)) {
    throw new Error('邮件附件无效');
  }
  const id = randomUUID();
  await conn.run(
    'INSERT INTO player_mail(id,recipient_id,sender_id,subject,body,created_ms,gold) VALUES(?,?,?,?,?,?,?)',
    [id, recipient, sender, subject, body, Date.now(), gold],
  );
  return id;
}
