// 战斗结算时只改绑定标记，保留自定义名称、属性、剩余时效等实例数据。
export async function bindBattleCards(conn,userId,deck,deckNo) {
  if (!(userId > 0)) return;
  await conn.run('UPDATE player_card_bags SET slot_count=slot_count WHERE user_id=?',[userId]);
  if (!Array.isArray(deck) || !deck.length) {
    if (deckNo == null) {
      const profile = await conn.get('SELECT selected_deck_group AS grp FROM player_profiles WHERE user_id=?',[userId]);
      deckNo = Number(String(profile?.grp || '').replace('team','')) || 0;
    }
    deck = await conn.all(`SELECT c.card_id AS cardId,c.craft_quality AS craftQuality,c.strength_lv AS star
      FROM deck_cards c JOIN player_decks d ON d.id=c.deck_id WHERE d.user_id=? AND d.deck_no=?`,[userId,deckNo]);
  }
  if (!deck.length) return;
  const rows = await conn.all(`SELECT c.slot_index AS slotIndex,c.card_id AS cardId,c.craft_quality AS craftQuality,
    c.star,s.state_json AS extra FROM player_cards c LEFT JOIN player_card_instance_state s
    ON c.user_id=s.user_id AND c.slot_index=s.slot_index WHERE c.user_id=? ORDER BY c.slot_index`,[userId]);
  const seen = new Set();
  for (const entry of deck.slice(0,10)) {
    if (!entry || seen.has(entry.cardId)) continue;
    const matches = rows.filter(c => c.cardId === entry.cardId && c.star === entry.star && c.craftQuality === entry.craftQuality);
    const card = matches.find(c => c.slotIndex === entry.slotIndex) || (matches.length === 1 ? matches[0] : null);
    if (!card) continue;
    seen.add(entry.cardId);
    const extra = JSON.parse(card.extra || '{}');
    if (extra.bound) continue;
    const state = JSON.stringify({...extra,bound:true});
    if (card.extra != null) await conn.run('UPDATE player_card_instance_state SET state_json=? WHERE user_id=? AND slot_index=?',[state,userId,card.slotIndex]);
    else await conn.run('INSERT INTO player_card_instance_state(state_json,user_id,slot_index) VALUES(?,?,?)',[state,userId,card.slotIndex]);
  }
}
