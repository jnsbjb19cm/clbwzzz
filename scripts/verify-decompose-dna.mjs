import assert from 'node:assert/strict';
import { createServer } from 'vite';
import cards from '../src/data/card.json' with { type: 'json' };
import pieceTable from '../src/data/pieceReward.json' with { type: 'json' };

// Exercise the real smithy route with an isolated database, never a player account.
process.env.DB_CLIENT = 'sqlite';
process.env.DATABASE_PATH = ':memory:';
const { config } = await import('../server/config.js');
assert.equal(config.databasePath, ':memory:');
assert.equal(config.db.client, 'sqlite');
const { db, ensureDatabaseReady, createPlayerData } = await import('../server/database.js');
await ensureDatabaseReady();
await db.run("INSERT INTO users(id,username,password_hash) VALUES(1,'smithy_test','fixture')");
await createPlayerData(1, 'smithy_test');
const { smithyAuthorityRouter20260907: router } = await import('../server/routes/smithyAuthority20260907.js');
const handle = router.stack.find(r => r.route?.path === '/decompose').route.stack.at(-1).handle;
async function dismantle(ids, rolls) {
  const indices = ids.map((_, i) => 300 + i);
  for (const [i, cardId] of ids.entries()) {
    await db.run('INSERT INTO player_cards(user_id,slot_index,card_id,star,craft_quality) VALUES(1,?,?,2,5)', [indices[i], cardId]);
    await db.run('INSERT INTO player_card_instance_state(user_id,slot_index,state_json) VALUES(1,?,?)',
      [indices[i], JSON.stringify({ bound: i === 0 })]);
  }
  const original = Math.random;
  let result;
  try {
    Math.random = () => rolls.shift() ?? 0.99;
    await handle({ user: { id: 1 }, body: { slotIndices: [...indices, indices[0]] } },
      { status() { return this; }, json(value) { result = value; } });
  } finally { Math.random = original; }
  assert.ok(result.ok, result.message);
  assert.equal(result.rewards.count, ids.length);
  return result.rewards;
}
const balance = async (id, bound) => (await db.get(
  'SELECT count FROM player_items WHERE user_id=1 AND item_id=? AND is_bound=?', [id, bound]))?.count ?? 0;
const start = await balance(30018, 1);
const miss = await dismantle([36], [0.99, 0.99, 0.20]);
console.log('蒲公英精灵，未命中时的实际入账', await balance(30018, 1) - start);
assert.equal(miss.pieceCount, 0);
assert.equal(await balance(30018, 1), start);
const hit = await dismantle([36], [0.99, 0.99, 0.19999]);
assert.equal(hit.pieceCount, 1);
assert.equal(await balance(30018, 1), start + 1);
const unbound = await balance(30018, 0);
// Descending slots: unbound hit, then bound miss. No extra grants for duplicate indices.
const batch = await dismantle([36, 36], [0.99, 0.99, 0.1, 0.99, 0.99, 0.9]);
assert.equal(batch.pieceCount, 1);
assert.equal(await balance(30018, 0), unbound + 1);
assert.equal(await balance(30018, 1), start + 1);
const mixed = await dismantle([36, 54], [0.9, 0.9, 0.1, 0.9, 0.9, 0.1]);
assert.equal(mixed.pieceCount, 2);
assert.equal(await balance(30018, 1), start + 2);
assert.equal(await balance(30023, 0), 1);
const high = await dismantle([76, 55], Array(10).fill(0));
assert.equal(high.powderCount, 2);
assert.equal(high.pieceCount, 0);
assert.equal(high.gem, 0);
console.log('PASS server: 20% boundary, independent rolls, deduplication, binding, powder');

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, logLevel: 'error' });
try {
  const { CardDecomposeSystem } = await vite.ssrLoadModule('/src/systems/CardDecomposeSystem.js');
  const { CraftMaterialRegistry } = await vite.ssrLoadModule('/src/core/CraftMaterialRegistry.js');
  const db = { pieceTable, getById(id) {
    const c = cards.find(row => row.card_id === id);
    return { id, name: c.card_name, quality: c.card_quality };
  } };
  const system = new CardDecomposeSystem(db, new CraftMaterialRegistry());
  let eligible = 0;
  for (const raw of cards) {
    const card = db.getById(raw.card_id);
    const slot = { cardId: card.id, star: 2, craftQuality: 5, bound: true };
    const piece = pieceTable.find(row => row.card_id === card.id && card.quality <= 4);
    const pv = system.preview(slot, card);
    assert.equal(pv.pieceCount, 0, 'No guaranteed DNA in preview');
    assert.deepEqual(system.preview({ ...slot, star: 12, craftQuality: 2 }, card), pv);
    assert.equal(pv.pieceItemId, piece?.item_id ?? null);
    assert.equal(pv.pieceChance, piece ? 0.2 : 0);
    if (piece) eligible++;
    for (const [roll, expected] of [[0, piece ? 1 : 0], [0.2, 0]]) {
      const grants = [];
      const result = system.decompose({ addItem: (...args) => grants.push(args) },
        { getSlots: () => [slot], removeAt() {} }, 0, () => roll);
      assert.equal(result.rewards.pieceCount, expected);
      const dna = grants.filter(([id]) => id === piece?.item_id);
      assert.equal(dna.length, expected);
      if (expected) assert.deepEqual(dna[0], [piece.item_id, 1, { bound: true }]);
    }
  }
  console.log('PASS preview and local settlement:', cards.length, 'cards,', eligible, 'DNA mappings');
} finally { await vite.close(); }

