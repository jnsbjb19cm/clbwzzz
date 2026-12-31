import levelRows from '../data/levelConfig.json' with { type: 'json' };
export const PLAYER_LEVEL_CAP = 50;

// lvup_exp is the cost of entering hero_level, not a lifetime total.
const costs = new Map(levelRows.map(row => [row.hero_level, row.lvup_exp]));

export function getExpToNextLevel(level) {
  const current = Math.max(1, Math.trunc(Number(level)) || 1);
  if (current >= PLAYER_LEVEL_CAP) return 0;
  const cost = costs.get(current + 1);
  if (!Number.isSafeInteger(cost) || cost <= 0) throw new Error(`Invalid XP cost for level ${current + 1}`);
  return cost;
}

export function getExpToReachLevel(player, targetLevel) {
  const level = Math.max(1, Math.trunc(Number(player?.level)) || 1);
  const target = Math.min(PLAYER_LEVEL_CAP, Math.trunc(Number(targetLevel)) || 1);
  let needed = 0;
  for (let lv = level; lv < target; lv++) needed += getExpToNextLevel(lv);
  return Math.max(0, needed - Math.max(0, Number(player?.exp) || 0));
}

export function grantPlayerExp(player, amount) {
  const beforeLevel = Math.max(1, Math.min(PLAYER_LEVEL_CAP, Number(player.level) || 1));
  player.level = beforeLevel;
  player.exp = Math.max(0, Number(player.exp) || 0) + Math.max(0, Number(amount) || 0);
  let levelsGained = 0;
  while (player.level < PLAYER_LEVEL_CAP) {
    const need = getExpToNextLevel(player.level);
    if (player.exp < need) break;
    player.exp -= need;
    player.level += 1;
    levelsGained += 1;
  }
  if (player.level >= PLAYER_LEVEL_CAP) {
    player.level = PLAYER_LEVEL_CAP;
    player.exp = 0;
  }
  return { beforeLevel, level: player.level, levelsGained, exp: player.exp };
}

export function getBattleRewards(stage, won) {
  if (!won) return { exp: 20, gold: 15 };
  const chapter = Math.max(1, Number(stage?.map_id) || 1);
  const stageNum = Math.max(1, Number(stage?.stage_num) || 1);
  return {
    exp: 80 + chapter * 20 + stageNum * 5,
    gold: 60 + chapter * 15 + stageNum * 4,
  };
}
