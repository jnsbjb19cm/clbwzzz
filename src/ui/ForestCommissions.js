// Permanent commissions for the activity center.
export const expeditionStages = [
  { id: 'expedition-scout', title: '探路', instruction: '累计尝试 3 次野外冒险', goal: 3, counter: 'totalAdventureAttempts', exp: 8000, unit: 3, terrain: 'backrock' },
  { id: 'expedition-spells', previous: 'expedition-scout', title: '练阵', instruction: '累计释放 15 次技能', goal: 15, counter: 'totalSkillCasts', gem: 40, unit: 4, terrain: 'backforest' },
  { id: 'expedition-return', previous: 'expedition-spells', title: '结伴归来', instruction: '累计完成 2 场合作战斗', goal: 2, counter: 'totalCoopBattles', item: { id: 95, label: '3级卡蛋' }, unit: 77, terrain: 'backice' },
];

export const workshopGoals = [
  { id: 'workshop-album', title: '整理图鉴', instruction: '同时拥有 15 种不同卡牌', goal: 15, item: { id: 94, label: '2级卡蛋' }, unit: 1, terrain: 'backforest' },
  { id: 'workshop-materials', title: '备齐材料', instruction: '累计合成 3 次材料', goal: 3, counter: 'totalMaterialCombines', item: { id: 50014, label: '4级宝石' }, unit: 2, terrain: 'backrock' },
  { id: 'workshop-craft', title: '试做新卡', instruction: '累计打造 1 张卡牌', goal: 1, counter: 'totalCrafts', item: { id: 50024, label: '4级保护符' }, unit: 4, terrain: 'backforest' },
];
workshopGoals.push({
  id: 'workshop-exhibition', title: '工坊成果展', instruction: '完成全部三项筹备', requires: workshopGoals.map(goal => goal.id), goal: 3,
  item: { id: 50014, label: '4级宝石' }, unit: 77, terrain: 'backice',
});

export const forestCommissions = [
  ...expeditionStages,
  ...workshopGoals,
  { id: 'spell-practice', title: '林间试法', instruction: '累计释放 20 次技能', goal: 20, counter: 'totalSkillCasts', gold: 2200, unit: 4, terrain: 'backforest' },
  { id: 'field-exploration', title: '荒野踏勘', instruction: '累计参与 5 次野外冒险', goal: 5, counter: 'totalAdventureAttempts', gold: 2600, unit: 3, terrain: 'backrock' },
  { id: 'safe-return', title: '全员归队', instruction: '累计完成 3 场零阵亡战斗', goal: 3, counter: 'totalNoDeath', gold: 3000, unit: 2, terrain: 'backforest' },
  { id: 'patrol', title: '林间巡防', instruction: '累计完成 3 场战斗', goal: 3, counter: 'totalBattles', gold: 1800, unit: 28, terrain: 'backforest' },
  { id: 'alliance', title: '冰原协防', instruction: '累计完成 2 场合作战斗', goal: 2, counter: 'totalCoopBattles', gold: 3000, unit: 77, terrain: 'backice' },
  { id: 'collection', title: '图鉴寻踪', instruction: '同时拥有 12 种不同卡牌', goal: 12, gold: 2400, unit: 58, terrain: 'backrock' },
];

export function commissionArt(event) {
  return `<span class="commission-art" aria-hidden="true" style="background-image:url('/battle/background/${event.terrain}.png')"><img src="/sprites/cards/${event.unit}.png" alt="" draggable="false"></span>`;
}
