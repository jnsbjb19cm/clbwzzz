// 与地图共用怪物线挑战图标，植物线 1-4 的基地展示真·西瓜大郎。
export const CHALLENGE_PORTRAITS = [[7,54,25,58],[5,27,45,56]];
const portraits = [
  [7,7,7,30, 17,17,17,54, 18,18,40,25, 70,102,106,58],
  [6,8,62,5, 86,31,26,27, 63,41,23,45, 20,118,74,56],
];

export function adventurePortraitId(stage) {
  const a = stage?.adventure;
  if (!a) return null;
  if (a.final) return 58;
  if (a.route === 1 && a.node === 4) return CHALLENGE_PORTRAITS[1][a.act - 1];
  return portraits[a.route]?.[a.index - 1] ?? null;
}
