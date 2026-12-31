// Zero-based battlefield columns, from the front line toward the enemy base.
// 敌方五列为 7..11。防御卡独占前两列，其他卡只能从后三列登场。
export const BOSS_GROUP_DELAY = Object.freeze({ 简单: 12, 普通: 11, 困难: 9.5 });

export function isBossGuard(card) {
  return Number(card?.viewType) === 3 || [2,11,21].includes(Number(card?.id));
}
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
  if (isBossGuard(card)) return 7;
  if (REAR.has(id) || Number(card.viewType) === 1) return 11;
  if (Number(card.viewType) === 4) return 9;
  return 10;
}

export function bossColumns(preferred = 10, card, battle) {
  if (isBossGuard(card)) return [7, 8];
  // 后两列给固定单位，留出第 9 列供移动卡持续增援。
  if (card && !(Number(card.moveSpeed) > 0) && Number(card.id) !== 73) return [11, 10];
  const first = Math.min(11, Math.max(9, Math.round(preferred)));
  return [...new Set([first, 9, 10, 11])];
}

export function bossCellFree(battle, lane, col) {
  if (col < 7 || col > 11 || lane < 0 || lane > 4) return false;
  return ![...battle.engine.units, ...(battle.pendingMinions ?? [])].some(unit =>
    unit.alive !== false && !unit.isBoss && !unit.pvpBoss && !unit.bossCommanderOnly &&
    Math.round(unit.lane) === lane && Math.round(unit.col) === col);
}

export function bossDeploymentCells(battle, card, firstLane) {
  if (!card) return [];
  const cells = [];
  for (const col of bossColumns(bossDeploymentColumn(card), card, battle)) {
    for (let i = 0; i < 5; i++) {
      const lane = (firstLane + i) % 5;
      if (bossCellFree(battle, lane, col)) cells.push({ lane, col });
    }
  }
  return cells;
}

export function bossDeploymentCell(battle, card, firstLane) {
  return bossDeploymentCells(battle, card, firstLane)[0] ?? null;
}
