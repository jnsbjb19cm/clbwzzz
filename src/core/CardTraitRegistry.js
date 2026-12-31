/**
 * 卡牌图鉴特性表。这里只保存规则数据，战斗执行统一由 BattleEngine 处理。
 * 不能再用一个 special_atk_effect 数字推断所有行为：原始数据里同值会复用。
 */

export const SUICIDE_CARD_IDS = new Set([40, 61, 65]);

export const ATTACK_PATTERNS = new Map([
  [130, { kind: 'single_bounce', cells: 2, splashFactor: 0.4 }],
  [16, { kind: 'forward', cells: 2 }],
  [18, { kind: 'row_splash', radius: 1 }],
  [48, { kind: 'forward', cells: 6 }],
  [54, { kind: 'square', radius: 1, splashFactor: 0.5, splashGroundOnly: true }],
  [55, { kind: 'forward', cells: 2 }],
  [56, { kind: 'forward', cells: 3, addResources: true }],
  [57, { kind: 'forward', cells: 2 }],
  [58, { kind: 'all' }],
  [62, { kind: 'square_self', radius: 1 }],
  [64, { kind: 'col_splash', radius: 1 }],
  // 2026-10-09（要求）：玉米炮手(70) 移除溅射，溅射数值与晕眩移植到新卡玉米迫击炮(106)。
  [106, { kind: 'square', radius: 1, splashFactor: 0.3 }],
  // 长矛哥布林(129)：长矛贯穿同一路前方两格，主目标全额、后续目标 70%。
  [129, { kind: 'forward', cells: 2, splashFactor: 0.7 }],
  [72, { kind: 'x', radius: 1 }],
  [73, { kind: 'rect', laneRadius: 1, colBack: 0, colForward: 1 }],
  [74, { kind: 'forward', cells: 2 }],
  [75, { kind: 'forward', cells: 2 }],
  [76, { kind: 'forward', cells: 2 }],
  // 2026-10-09（要求）：幼小玉米是单体抛物线，移除 3x3 溅射（图鉴描述本来就是单体）
  [92, { kind: 'forward', cells: 4 }],
  [95, { kind: 'forward', cells: 2 }],
  [100, { kind: 'forward', cells: 3 }],
  [101, { kind: 'square_self', radius: 1 }],
  [113, { kind: 'cross', radius: 1 }],
  [116, { kind: 'square_self', radius: 1 }],
  [118, { kind: 'square', radius: 1 }],
]);

export const CARD_TRAITS = new Map([
  [9, { preferFlying: true, antiAir: true }],
  [14, { shots: 2 }],
  [15, { contactThorns: true }],
  [17, { slowSec: 4, groundOnly: true }],
  [20, { preferFlying: true, slowSec: 4, antiAir: true }],
  // 2026-10-09（要求）：巨盾核桃卫兵(21) 只反弹**直线子弹**，不再反弹近战伤害。
  [21, { projectileReflectChance: 0.35, reflectRatio: 0.5 }],
  [23, { firstHitStunSec: 1.5 }],
  [27, { projectileReflectChance: 0.35, reflectRatio: 1 }],
  [34, { swallowLowQualitySec: 10 }],
  [35, { executeLowQuality: true }],
  [38, { absorbLowQualitySec: 5, enemyBasePlacement: true }],
  [46, { farthestInLane: true }],
  [52, { contactThorns: true }],
  [53, { charmLowQuality: true }],
  [54, { slowSec: 4, groundOnly: true, splashSlowAtkFactor: 0.6, splashSlowMoveFactor: 0.7 }],
  [55, { healOnHitRatio: 0.2 }],
  [63, { poisonChance: 0.35, poisonDps: 3, poisonSec: 5 }],
  [70, { stunChance: 0.3, stunSec: 1.5 }],
  // 玉米迫击炮：4 级卡，攻击更高更贵，保留 30% 3x3 溅射 + 晕眩
  [106, { stunChance: 0.3, stunSec: 1.5, antiAir: true }],
  [71, { stealResource: 1 }],
  [72, { forceParabola: true, groundOnly: true }],
  [73, { stunChance: 0.3, stunSec: 1.5 }],
  [75, { poisonChance: 0.3, poisonDps: 3, poisonSec: 5, poisonRadius: 1 }],
  [76, { whiteSlashChance: 0.3 }],
  [77, { freezeChance: 0.3, freezeSec: 1.5, slowSec: 4 }],
  [83, { farthestInLane: true }],
  [84, { slowSec: 4 }],
  [86, { stunChance: 0.3, stunSec: 1.5 }],
  [87, { meleeReflectChance: 0.35, reflectRatio: 0.5 }],
  [88, { freezeMeleeSec: 1.5, slowSec: 4, blockProjectiles: true }],
  [90, { burnMelee: true, burnDps: 3, burnSec: 5 }],
  [91, { shots: 2, rootChance: 0.35, rootSec: 2.5 }],
  [97, { lifestealRatio: 0.3 }],
  [98, { lifestealRatio: 0.3 }],
  [101, { poisonChance: 1, poisonDps: 3, poisonSec: 5 }],
  [105, { doubleVsDefender: true }],
  [107, { healMaxHpOnHit: 0.15, healEveryHits: 3 }],
  [110, { doubleVsRanged: true }],
  [116, { stunChance: 0.3, stunSec: 1.5 }],
  [118, { stunChance: 0.3, stunSec: 1.5 }],
  [125, { farthestInLane: true }],
  [128, { woundedStrikeThreshold: 0.5, woundedStrikeBonus: 0.25, attackOnKillBonus: 2, attackOnKillMaxStacks: 5 }],
  // 长矛哥布林(129)：贯穿命中的敌人流血 3 秒，每秒受攻击力 20% 伤害，最多叠 2 层。
  [129, { bleedRatio: 0.2, bleedSec: 3, bleedMaxStacks: 2 }],
  // 铁锤侏儒(131)：每第三锤重砸地面，主目标额外 +80% 并眩晕 1.5 秒，周围 3×3 受 60% 伤害。
  [131, { hammerThirdDamageBonus: 0.8, hammerThirdStunSec: 1.5, hammerThirdSplashRadius: 1, hammerThirdSplashFactor: 0.6 }],
]);

export function getCardTraits(cardOrId) {
  const id = Number(cardOrId?.cardId ?? cardOrId?.id ?? cardOrId);
  return CARD_TRAITS.get(id) ?? {};
}

export function getAttackPattern(cardOrId) {
  const id = Number(cardOrId?.cardId ?? cardOrId?.id ?? cardOrId);
  return ATTACK_PATTERNS.get(id) ?? null;
}

export function isSuicideCard(cardOrId) {
  const id = Number(cardOrId?.cardId ?? cardOrId?.id ?? cardOrId);
  return SUICIDE_CARD_IDS.has(id);
}
