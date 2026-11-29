// Zero-based battlefield columns, from the front line toward the enemy base.
const GUARDS = new Set([2, 21]);
const REAR = new Set([22, 36, 70, 82, 106, 107]);

export const BOSS_FORMATION_CARDS = [2, 21, 32, 18, 25, 54, 20, 16, 28, 41, 43, 45, 22, 36, 70];

// Every sixth wave beyond Worrier brings a mobile assault down the damage column.
const ASSAULT_ROTATION = [16, 45, 43, 41]; // 菠萝勇士、幻飞行忍者、钻地大蒜、地道工兵
export function postWorrierAssaultCard(boss, wave) {
  if (!(boss.region === 'temple' || boss.order > 2) || wave < 6 || wave % 6 !== 0) return null;
  return ASSAULT_ROTATION[(wave / 6 - 1) % ASSAULT_ROTATION.length];
}

export function bossGuardCard(bossId, wave) {
  return bossId === 'boss_dot' || bossId === 'boss_gravo' || (bossId === 'boss_ice' && wave <= 3) ? 2 : 21;
}

export function bossDeploymentColumn(card) {
  const id = Number(card.id);
  if (GUARDS.has(id)) return 8;
  if (REAR.has(id)) return 11;
  if (Number(card.viewType) === 4) return 9;
  return 10;
}

export function bossDeploymentCells(battle, card, firstLane) {
  if (!card) return [];
  const col = bossDeploymentColumn(card);
  const units = [...battle.engine.units, ...(battle.pendingMinions ?? [])].filter(unit =>
    unit.alive && !unit.pvpNeutral && !unit.isBoss && !unit.pvpBoss && !unit.bossCommanderOnly);
  const empty = [], shared = [];
  for (let i = 0; i < 5; i++) {
    const lane = (firstLane + i) % 5;
    const occupants = units.filter(unit => unit.lane === lane && Math.round(unit.col) === col);
    if (!occupants.length) { empty.push({lane, col}); continue; }
    // Prefer an empty lane. Allies may share a cell if at most one of them is stationary.
    if (occupants.every(unit => unit.team === 'enemy')
      && (Number(card.moveSpeed) > 0 || occupants.every(unit => unit.isMovable?.()))) {
      shared.push({lane, col});
    }
  }
  return empty.concat(shared);
}

export function bossDeploymentCell(battle, card, firstLane) {
  return bossDeploymentCells(battle, card, firstLane)[0] ?? null;
}
