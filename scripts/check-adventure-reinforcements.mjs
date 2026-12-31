import assert from 'node:assert/strict';
import { reinforceAdventure } from '../server/battle/AdventureReinforcements.js';

function run(count, act, wave, air = false, crowded = false) {
  const spawns = [];
  const engine = {
    stage: { adventure: { act } }, heroHp: 600, enemyHeroHp: 9000,
    wave: { elapsed: 12 }, waveNumber: wave, time: 12,
    getUnitsAt: () => crowded ? [{}] : [],
    units: [0, 1].map(() => ({
      lane: 2, col: 7, team: 'player', alive: true,
      isMovable: () => true, isFlying: () => air,
    })),
    spawnEnemy: entry => spawns.push([entry.card.id, entry.lane]),
  };
  const battle = { engine, members: Array(count), db: { getById: id => ({ id }) } };
  reinforceAdventure(battle);
  engine.time = 18;
  reinforceAdventure(battle);
  assert.equal(spawns.length, 0, 'Frozen wave clock must also stop reinforcements');
  engine.wave.elapsed += 3;
  reinforceAdventure(battle);
  const size = spawns.length;
  engine.wave.elapsed += 1;
  reinforceAdventure(battle);
  assert.equal(spawns.length, size, 'A subwave cannot trigger another response');
  assert.deepEqual([engine.heroHp, engine.enemyHeroHp], [600, 9000]);
  return spawns;
}

assert.deepEqual(run(1, 5, 2), []);
assert.deepEqual(run(3, 1, 2), []);
assert.deepEqual(run(3, 4, 1), []);
assert.deepEqual(run(2, 2, 3), []);
assert.deepEqual(run(2, 3, 2, true), [[20, 2]]);
assert.deepEqual(run(3, 4, 2), [[18, 2], [28, 0], [88, 2]]);
assert.deepEqual(run(3, 4, 2, true, true), []);
console.log('PASS: solo, opening, co-op responses, spawn freeze and occupied cells');
