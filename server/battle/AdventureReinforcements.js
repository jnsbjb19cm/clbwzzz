// Reinforcements share the wave clock so a spawn freeze pauses them too.
export function reinforceAdventure(battle) {
  const { engine, members, db } = battle;
  const stage = engine.stage?.adventure;
  if (!stage || members.length < 2 || !(stage.act >= 2) || engine.heroHp <= 0 || engine.enemyHeroHp <= 0) return;
  const wave = engine.waveNumber;
  if (!wave || wave < 2 || (members.length === 2 && stage.act === 2 && wave % 2 !== 0)) return;
  const clock = engine.wave.elapsed;
  if (battle.responseWave !== wave) {
    battle.responseWave = wave;
    battle.responseAt = clock + 3;
    return;
  }
  if (clock < battle.responseAt || engine.time < engine.enemySpawnHaltUntil) return;
  battle.responseAt = Infinity;
  const lanes = Array.from({ length: 5 }, (_, lane) => ({ lane, attack: 0, guards: 0, enemies: 0, air: false }));
  for (const unit of engine.units) {
    const line = lanes[unit.lane];
    if (!line || !unit.alive) continue;
    if (unit.team === 'enemy') line.enemies++;
    else if (unit.team !== 'player') continue;
    else if (unit.isMovable?.()) {
      line.attack += unit.col >= 6 ? 2 : 1;
      if (unit.isFlying?.()) line.air = true;
    } else line.guards++;
  }
  // Respond to pushes and counterattack along exposed lanes.
  const space = lanes.filter(line => line.enemies < 5);
  if (!space.length) return;
  const front = space.reduce((a, b) => a.attack >= b.attack ? a : b);
  const defend = front.attack > 0 && (stage.act >= 3 || wave % 2 === 0);
  const weak = space.reduce((a, b) => a.guards + a.enemies <= b.guards + b.enemies ? a : b);
  const deploy = (line, id, cols) => {
    const card = db.getById(id);
    const col = cols.find(c => engine.getUnitsAt(line.lane, c).length === 0);
    if (card && col != null) engine.spawnEnemy({ card, lane: line.lane, col, count: 1, waveIndex: wave });
  };
  const late = stage.act >= 3;
  const rear = [11, 10, 9];
  if (defend) {
    const counter = front.air ? 20 : front.attack >= 3 && late ? 18 : 84;
    deploy(front, counter, rear);
  }
  if (!defend || (late && members.length === 3)) {
    deploy(weak, late ? (wave % 2 ? 23 : 28) : 8, [9, 10, 11]);
  }
  // Give teams a reason to split pushes and protect their ranged back line.
  if (stage.act >= 4 && front.attack >= 3 && wave % 2 === 0) {
    deploy(front, 88, [7, 8, 9]);
  }
}
