import assert from 'node:assert/strict';
import { ItemUseSystem } from '../src/systems/ItemUseSystem.js';
import { getExpToReachLevel } from '../src/core/PlayerProgression.js';
import { isGiftAvailable, TEST_EXP_GIFT_ID } from '../src/data/TestExperienceGift.js';

const system = new ItemUseSystem();
const gift = { id: TEST_EXP_GIFT_ID, type: 1, function: 2, showType: '礼盒' };
const player = { level: 1, exp: 0 };
let count = 2;
const inventory = {
  getSlots: () => [{ itemId: gift.id, count }],
  consumeAt: (index, amount) => { assert.equal(index, 0); count -= amount; },
};
const before = getExpToReachLevel(player, 50);
process.env.VITE_GAME_CHANNEL = 'live';
assert.equal(isGiftAvailable(5), true);
assert.equal(isGiftAvailable(gift.id), false);
assert.equal(system.use(gift, 0, inventory, null, player).ok, false);
assert.equal(count, 2);
assert.equal(getExpToReachLevel(player, 50), before);
process.env.VITE_GAME_CHANNEL = 'test';
assert.equal(isGiftAvailable(gift.id), true);
assert.ok(system.use(gift, 0, inventory, null, player).ok);
assert.equal(count, 1);
assert.equal(before - getExpToReachLevel(player, 50), 5000);
console.log('经验大礼包：正式服不消耗，测试服消耗 1 个并获得 5000 经验');
