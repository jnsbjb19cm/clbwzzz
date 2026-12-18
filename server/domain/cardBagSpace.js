// 旧账号可能没有容量记录，或沿用扩容前的小背包。客户端和补发均从 200 格起算。
export async function freeCardSlots(conn, userId, count) {
  await conn.run('UPDATE player_card_bags SET slot_count=200 WHERE user_id=? AND slot_count<200', [userId]);
  const bag = await conn.get('SELECT slot_count AS slots FROM player_card_bags WHERE user_id=?', [userId]);
  const capacity = Math.max(200, Math.min(500, Number(bag?.slots) || 200));
  const rows = await conn.all('SELECT slot_index AS idx FROM player_cards WHERE user_id=?', [userId]);
  const occupied = new Set(rows.map(row => Number(row.idx)));
  const free = [];
  for (let i = 0; i < capacity && free.length < count; ++i) {
    if (!occupied.has(i)) free.push(i);
  }
  return free;
}
