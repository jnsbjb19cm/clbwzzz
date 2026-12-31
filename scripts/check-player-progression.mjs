import assert from 'node:assert/strict';
import { register } from 'node:module';
import { getExpToNextLevel, getExpToReachLevel, grantPlayerExp, PLAYER_LEVEL_CAP } from '../src/core/PlayerProgression.js';

const milestones = new Map([
  [5, 2400], [10, 14000], [15, 50000], [18, 85000], [20, 111500],
  [25, 185000], [30, 270000], [35, 375000], [40, 505000], [45, 670000], [50, 885000],
]);
let total = 0;
let previousCost = 0;
for (let level = 1; level < PLAYER_LEVEL_CAP; level++) {
  const cost = getExpToNextLevel(level);
  assert.ok(Number.isSafeInteger(cost) && cost > previousCost);
  previousCost = cost;
  total += cost;
  if (milestones.has(level + 1)) assert.equal(total, milestones.get(level + 1));
  const existing = { level, exp: cost - 1 };
  grantPlayerExp(existing, 0);
  assert.deepEqual(existing, { level, exp: cost - 1 });
  grantPlayerExp(existing, 1);
  assert.deepEqual(existing, { level: level + 1, exp: 0 });
}
assert.equal(getExpToNextLevel(50), 0);
const player = { level: 1, exp: 0 };
assert.equal(getExpToReachLevel(player, 5), 2400);
grantPlayerExp(player, 84999);
assert.equal(player.level, 17);
assert.equal(getExpToReachLevel(player, 18), 1);

register('./verify-node-json-loader-20261007.mjs', import.meta.url);
const { CardDatabase } = await import('../src/core/CardDatabase.js');
const { installGiftBoxOpening20261009 } = await import('../src/ui/GiftBoxOpening20261009.js');
const { ItemUseSystem } = await import('../src/systems/ItemUseSystem.js');
const { ItemDatabase } = await import('../src/core/ItemDatabase.js');
const itemDb = new ItemDatabase();
const egg = itemDb.getById(60105);
assert.equal(egg.openLevel, 18);
assert.equal(itemDb.getById(60107).openLevel, 10);
const cardDb = new CardDatabase();
const added = [];
let consumed = 0;
installGiftBoxOpening20261009();
const openEgg = () => ItemUseSystem.prototype.use.call(
  { cardDb, itemDb }, egg, 0,
  { removeAt: (_, count) => { consumed += count; } },
  { addCard: id => { added.push(cardDb.getById(id).quality); return { ok: true }; } },
  player,
);
assert.equal(openEgg().ok, false);
assert.equal(consumed, 0);
assert.deepEqual(added, []);
grantPlayerExp(player, 1);
assert.equal(openEgg().ok, true);
assert.equal(consumed, 1);
assert.deepEqual(added, [5]);
assert.deepEqual(player, { level: 18, exp: 0 });
assert.equal(getExpToReachLevel(player, 5), 0);
assert.equal(getExpToReachLevel(player, 50), 800000);
grantPlayerExp(player, 800001);
assert.deepEqual(player, { level: 50, exp: 0 });
assert.equal(getExpToReachLevel(player, 50), 0);
console.log('PASS: level costs, XP carry, level 18 egg and level cap');
