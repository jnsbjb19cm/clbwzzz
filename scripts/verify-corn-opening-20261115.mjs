import assert from 'node:assert/strict';
import { getPvpCardDb } from '../server/battle/PvpCardDb.js';
import { PvpBattle } from '../server/battle/PvpBattle.js';
import { BattleUnit } from '../src/battle/BattleUnit.js';
import { installPvpGameplayFinal } from '../server/battle/PvpGameplayInstall.js';

installPvpGameplayFinal();
const db = getPvpCardDb();
for (const team of ['player', 'enemy']) {
  const battle = new PvpBattle({roomId:9915,mapId:'2',db,teamBlue:[{userId:1}],teamRed:[{userId:2}]});
  const engine = battle.engine;
  engine.units = []; engine.time = 10;
  const corn = new BattleUnit({card:db.getById(70),team,lane:2,col:team==='player'?2:6});
  const target = new BattleUnit({card:db.getById(2),team:team==='player'?'enemy':'player',lane:2,col:4});
  engine.units.push(corn,target);
  engine.initUnitSpawnFade(corn,{preload:false});
  assert.equal(corn.firstAttackReadyAt,10,'Corn must not wait the generic ranged 1s on deployment');
  assert.equal(engine.tryAttack(corn),true,'First valid target starts the attack immediately');
  const shots = engine._pendingAttackReleases.filter(a=>a.sourceUid===corn.uid);
  assert.equal(shots.length,1);
  assert.equal(shots[0].at,10,'Server release calibration must not add the ordinary wind-up to the opening shot');
  assert.equal(shots[0].openingShot,true);
  const cooldown = corn.atkTimer;
  engine.initUnitSpawnFade(corn,{preload:false});
  assert.equal(corn.atkTimer,cooldown,'Preload/spawn re-entry must not reset the cooldown');
  assert.equal(engine.tryAttack(corn),false);
  assert.equal(engine._pendingAttackReleases.filter(a=>a.sourceUid===corn.uid).length,1);
  engine.time = 20; corn.atkTimer = 0; corn._attackAnimUntil = 0;
  assert.equal(engine.tryAttack(corn),true);
  const next = engine._pendingAttackReleases.filter(a=>a.sourceUid===corn.uid).at(-1);
  assert.equal(next.openingShot,false);
  assert.ok(next.at>20,'Only the opening shot bypasses normal release timing');
  console.log('PASS corn opening once and regular follow-up:',team);
}
const other = new BattleUnit({card:db.getById(17),team:'player',lane:2,col:2});
assert.equal(other.atkTimer,1,'Other ranged cards keep their existing initial wait');
console.log('PASS other ranged cards unchanged');
