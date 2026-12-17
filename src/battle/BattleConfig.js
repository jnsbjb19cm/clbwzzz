/**
 * 基地列在血池球处，不计入此 12 列)
 * 左 5 列我方 | 6–7 列缓冲 | 8–12 列敌方
 */
export const LANES = 5;
export const COLS = 12;
export const MELEE_CONTACT_COL_DISTANCE = 0.75;

export const PLAYER_PLACE_MIN = 0;
export const PLAYER_PLACE_MAX = 4;
export const PLAYER_MOVABLE_MAX_COL = 2;
export const BUFFER_COLS = [5, 6];
export const ENEMY_PLACE_MIN = 7;
export const ENEMY_PLACE_MAX = 11;
export const ENEMY_MOVABLE_MIN_COL = 9;

export const GAME_W = 1248;
export const GAME_H = 832;
export const FIELD_LEFT = 135;
export const FIELD_TOP = 105;
export const BOTTOM_BAR_H = 56;
export const FIELD_BOTTOM = 25;
export const FIELD_W = GAME_W - FIELD_LEFT * 2;
export const FIELD_H = GAME_H - FIELD_TOP - FIELD_BOTTOM;

/**
 * 12×5 方格区：更改意见.png 蓝框 + 顶对齐均分(scripts/render-user-grid-feedback.mjs)
 * 蓝框 field Y=81 顶满宽；12 列(5+2+5) × 5 行正方形，首行贴蓝框顶 vPad=0
 */
export const PLAYER_TREE_BEARD_BOTTOM_GAME_Y = 192;
export const PLAYER_TREE_BEARD_LEFT_FIELD_X = 0;
export const BOTTOM_ROOT_TOP_FIELD_Y = 645;

/** 蓝框(更改意见.png 手绘，非脚本推断的 YouTube 框) */
export const GRID_BOX_TOP_FIELD_Y = 81;
export const GRID_BOX_INNER_W = 977;
export const GRID_BOX_INNER_H = 574;

export const GRID_ORIGIN_X = 0;
export const GRID_ORIGIN_Y = GRID_BOX_TOP_FIELD_Y;
export const GRID_GAP = 3;

export const CELL_SIZE = Math.min(
  (GRID_BOX_INNER_W - GRID_GAP * (COLS - 1)) / COLS,
  (GRID_BOX_INNER_H - GRID_GAP * (LANES - 1)) / LANES,
);
export const CELL_W = CELL_SIZE;
export const CELL_H = CELL_SIZE;

export const GRID_BODY_W = COLS * CELL_SIZE + (COLS - 1) * GRID_GAP;
export const GRID_BODY_H = LANES * CELL_SIZE + (LANES - 1) * GRID_GAP;
/** 顶对齐：首行 = 蓝框顶，不用走廊全高居中 */
export const GRID_V_PAD = 0;
export const GRID_RIGHT_MARGIN = Math.max(0, FIELD_W - GRID_ORIGIN_X - GRID_BODY_W);

/** 标定元数据 */
export const BATTLE_GRID = {
  originX: GRID_ORIGIN_X,
  originY: GRID_ORIGIN_Y,
  boxTop: GRID_BOX_TOP_FIELD_Y,
  boxInnerW: GRID_BOX_INNER_W,
  boxInnerH: GRID_BOX_INNER_H,
  bodyW: GRID_BODY_W,
  bodyH: GRID_BODY_H,
  gap: GRID_GAP,
  cellW: CELL_W,
  cellH: CELL_H,
  vPad: GRID_V_PAD,
  beardLeftField: PLAYER_TREE_BEARD_LEFT_FIELD_X,
  rightMargin: GRID_RIGHT_MARGIN,
  rootTop: BOTTOM_ROOT_TOP_FIELD_Y,
  row4Bottom: GRID_ORIGIN_Y + GRID_V_PAD + GRID_BODY_H,
};

export function cellX(col) {
  return GRID_ORIGIN_X + col * (CELL_W + GRID_GAP);
}

export function cellY(lane) {
  return GRID_ORIGIN_Y + GRID_V_PAD + lane * (CELL_H + GRID_GAP);
}

export function cellCenterX(col) {
  return cellX(col) + CELL_W / 2;
}

export function cellCenterY(lane) {
  return cellY(lane) + CELL_H / 2;
}

/** 血池槽 UI(与 style.css .base-hp-slot 一致)，基地判定对齐槽中心 */
export const BASE_HP_SLOT_W = 197;
export const BASE_HP_SLOT_H = 43;
export const BASE_HP_SLOT_EDGE = 14;
/** @deprecated 兼容旧引用 */
export const BASE_ORB_MARGIN = BASE_HP_SLOT_EDGE;
export const BASE_ORB_SIZE = BASE_HP_SLOT_W;
export const PLAYER_BASE_FIELD_X =
  BASE_HP_SLOT_EDGE + BASE_HP_SLOT_W / 2 - FIELD_LEFT;
export const ENEMY_BASE_FIELD_X =
  GAME_W - BASE_HP_SLOT_EDGE - BASE_HP_SLOT_W / 2 - FIELD_LEFT;

export function fracColToCenterX(fracCol) {
  return GRID_ORIGIN_X + fracCol * (CELL_W + GRID_GAP) + CELL_W / 2;
}

export function centerXToFracCol(x) {
  return (x - GRID_ORIGIN_X - CELL_W / 2) / (CELL_W + GRID_GAP);
}

export const PLAYER_BASE_FRAC = centerXToFracCol(PLAYER_BASE_FIELD_X);
export const ENEMY_BASE_FRAC = centerXToFracCol(ENEMY_BASE_FIELD_X);

/** 攻基地时单位停住的渲染位置(最后一格边缘，不跳到球心) */
export const PLAYER_GRID_EDGE_FRAC = centerXToFracCol(cellX(0));
export const ENEMY_GRID_EDGE_FRAC = centerXToFracCol(cellX(COLS - 1) + CELL_W);

export function getBaseFracCol(team) {
  return team === 'player' ? PLAYER_BASE_FRAC : ENEMY_BASE_FRAC;
}

export function getOpponentBaseFracCol(attackerTeam) {
  return attackerTeam === 'player' ? ENEMY_BASE_FRAC : PLAYER_BASE_FRAC;
}

export function getOpponentBaseFieldX(attackerTeam) {
  return attackerTeam === 'player' ? ENEMY_BASE_FIELD_X : PLAYER_BASE_FIELD_X;
}

/** 近战卡(atk_style=7 或 view_type=2) */
export function isMeleeCard(card) {
  return card.atkStyle === 7 || card.viewType === 2;
}

export function adjustMeleeAtk(atk) {
  const a = Number(atk) || 0;
  if (a <= 200) return a;
  if (a >= 400) return Math.floor(a * 0.75);
  if (a > 300) return a - 50;
  if (a > 250) return a - 30;
  return a - 20;
}


/** 弹道命中：目标格靠射手一侧的前沿(避免飞到格尾才结算) */
export function getProjectileHitFrac(attackerTeam, targetCol) {
  const tc = Math.max(0, Math.min(COLS - 1, Math.round(targetCol)));
  const edgeX = attackerTeam === 'player' ? cellX(tc) : cellX(tc) + CELL_W;
  return centerXToFracCol(edgeX);
}

/** 基地在网格外，射程需补偿球心超出最后一格的列距 */
export const BASE_RANGE_SLACK = 1.5;

/** 按列距判定是否可攻击对方基地(基地 frac 在网格外，与 REMOTE_RANGE 一致) */
export function canUnitHitBase(unit) {
  if (unit.attackingBase) return true;
  const baseFrac = getOpponentBaseFracCol(unit.team);
  const colDist = Math.abs(baseFrac - unit.col);
  return colDist <= unit.range + BASE_RANGE_SLACK;
}

/** 含格子间隙在内的点击判定，避免点不中 */
export function pointerToCol(x) {
  if (x < 0 || x >= FIELD_W) return -1;
  for (let c = COLS - 1; c >= 0; c--) {
    if (x >= cellX(c) - GRID_GAP * 0.5) return c;
  }
  return -1;
}

export function pointerToLane(y) {
  if (y < 0 || y >= FIELD_H) return -1;
  for (let l = LANES - 1; l >= 0; l--) {
    if (y >= cellY(l) - GRID_GAP * 0.5) return l;
  }
  return -1;
}

export function colFracToX(fracCol) {
  return fracColToCenterX(fracCol);
}

export function laneFracToY(fracLane, arcOffset = 0) {
  const l0 = Math.max(0, Math.min(LANES - 1, Math.floor(fracLane)));
  const f = fracLane - l0;
  return cellY(l0) + CELL_H * f - arcOffset * CELL_H;
}

export const JUNGLE_ASSETS = {
  resSun: '/battle/jungle/res_sun_complete.png',
  resFood: '/battle/jungle/res_food_original.png', // resources/img/items.png → coin-power
};

export const BATTLE_UI_PARTS = {
  topBarBg: '/sprites/parts/HeroHP_big_bg.png',
  cardBarBg: '/sprites/parts/battle_card_bg.png',
  hpSlotLeft: '/sprites/parts/HeroHP_left_bg.png',
  hpSlotRight: '/sprites/parts/HeroHP_right_bg.png',
};

/** 顶栏 874×95(对齐 155721；透明槽，不用 cardslot 贴图) */
export const TOP_UI_W = 874;
export const TOP_UI_H = 95;
export const TOP_UI_LEFT = 171;
const CSX = TOP_UI_W / 3104;
const CSY = TOP_UI_H / 336;

export const RES_SUN_ICON = {
  left: Math.round(72 * CSX),
  top: Math.round(28 * CSY),
  size: 34,
};
export const RES_FOOD_ICON = {
  left: Math.round(72 * CSX),
  top: Math.round(168 * CSY),
  size: 34,
};
export const RES_SUN_NUM = {
  left: Math.round(168 * CSX),
  top: Math.round(95 * CSY),
};
export const RES_FOOD_NUM = {
  left: Math.round(168 * CSX),
  top: Math.round(210 * CSY),
};

/**
 * 手牌透明槽：155721 标定(缩放到顶栏 874×95)，槽占顶栏 ~98% 高
 */
export const HAND_SLOT_COUNT = 10;
export const HAND_SLOTS_LEFT = 113;
export const HAND_SLOTS_TOP = 33;
// 2026-10-11 ：「这个条宽度调细一些」——
// 这是手牌卡槽宽度的**唯一真源头**：BattleView 会把它写成 #hand 的内联样式
// (--hand-slot-w:74px)，内联样式**任何 CSS 都压不过**，所以只能改这里。
// 2026-10-11 给了参考图（2026-10-10 22:01 的截图）当宽度基准：
//   实测两张图的卡槽周期几乎一致（参考 133px / 当前(74) 132px）→ 参考图就是 74 的效果，
//   所以这里**还原为 74**（匹配给的参考），我之前的 46 撤销。
// 注意：这是手牌卡槽宽度的唯一真源头（BattleView 写成 #hand 的内联样式 --hand-slot-w，
//       所以任何 CSS 覆盖都无效）。想改就改这一个数字。
export const HAND_SLOT_W = 74;   // 唯一真源头（BattleView 写成 #hand 内联样式）
export const HAND_SLOT_GAP = 0;
export const HAND_SLOTS_WIDTH = HAND_SLOT_COUNT * HAND_SLOT_W;
export const HAND_SLOTS_HEIGHT = 48;
export const HAND_SLOT_FACE_INSET = { top: 0, right: 0, bottom: 0, left: 0 };

export const REMOTE_RANGE = 12;
export const TICK_INTERVAL = 0.155;
export const MAX_RESOURCE = 40;
export const RESOURCE_START = 10;
export const RESOURCE_REGEN = 1;
export const RESOURCE_REGEN_INTERVAL = 1.6;

export const WAVE_FIRST_DELAY = 5;
export const WAVE_INTERVAL = 10;

/** 训练场：选卡界面 value="training" */
export const TRAINING_STAGE_VALUE = 'training';
export const TRAINING_ENEMY_BASE_HP = 9_999_999;
export const TRAINING_PLAYER_BASE_HP = 9_999_999;
export const TRAINING_RESOURCE = 9999;

export const STARTER_DECK = [1, 2, 4, 15, 19, 25, 22, 17, 11, 3];

/** 战斗数值全局缩放(缓解数值膨胀) */
/**
 * 普通掉落概率全局系数（2026-12-17：所有难度再次下降；2026-10-09 为 0.75）。
 * 1 = 原值；0.5 = 原版基础概率的一半。**Boss 专属掉落不走这个系数**（那些表在别处，未改）。
 * 作用于战斗内的普通掉落：强化粉掉落、制作材料（羊皮纸/宝石/DNA）掉落。
 */
export const DROP_RATE_SCALE = 0.5;

/** 每场战斗最多产生的战斗掉落数量（普通掉落 + 额外制作材料 + DNA 合计）。 */
export const BATTLE_LOOT_DROP_CAP = 6;

/** 普通击杀掉落触发概率：敌人品质越高反而越低（1~5级：8%/6.5%/5%/3.5%/2%）。 */
export function normalDropChanceForQuality(quality) {
  const level = Math.max(1, Math.min(5, Math.floor(Number(quality) || 1)));
  return Math.max(0, 0.16 - (level - 1) * 0.03) * DROP_RATE_SCALE;
}

/** 额外制作材料触发概率：品质越高越低（1~4级：5.5%/4.25%/3%/1.75%）。 */
export function craftMaterialDropChanceForQuality(quality) {
  const tier = Math.max(1, Math.min(4, Math.floor(Number(quality) || 1)));
  return Math.max(0, 0.11 - (tier - 1) * 0.025) * DROP_RATE_SCALE;
}

export const BATTLE_STAT_SCALE = 0.75;

/** 伤害/治疗数值：保留两位小数 */
export function roundBattleAmount(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return 0;
  return Math.round(v * 100) / 100;
}

/** 飘字显示：整数不带小数，否则最多两位并去掉末尾 0 */
export function formatBattleAmount(n) {
  // 2026-10-15 定案：不取整；整数不带小数，有小数则**保留 1 位（四舍五入）**。
  // 例：10 -> "10"、10.08 -> "10.1"、5.5 -> "5.5"、12.96 -> "13"、0.4 -> "0.4"。
  const v = Number(n);
  if (!Number.isFinite(v)) return '0';
  if (Number.isInteger(v)) return String(v);
  // 追加要求：**不四舍五入，直接进位（向上取整到 1 位小数）**。
  // 这里直接从原值进位，不能先 round 到两位，否则 10.3001 会被错误显示成 10.3。
  const one = Math.ceil((v - 1e-9) * 10) / 10;
  return Number.isInteger(one) ? String(one) : one.toFixed(1);
}

/** 带符号的伤害/治疗飘字(+治疗 / -伤害) */
export function formatBattleDelta(amount) {
  const v = roundBattleAmount(amount);
  const body = formatBattleAmount(Math.abs(v));
  if (v > 0) return `+${body}`;
  if (v < 0) return `-${body}`;
  return '0';
}

export function scaleBattleHp(hp) {
  return Math.max(1, Math.floor((Number(hp) || 1) * BATTLE_STAT_SCALE));
}

export function scaleBattleAtk(atk) {
  return roundBattleAmount(Math.max(0, (Number(atk) || 0) * BATTLE_STAT_SCALE));
}

export function calcHeroHp(stageHp) {
  return Math.max(400, Math.floor(Number(stageHp) * 50 * BATTLE_STAT_SCALE));
}

/** 玩家等级决定的战场英雄生命：1级 200，此后每级 +30。 */
export function calcPlayerHeroHp(playerLevel) {
  const level = Math.max(1, Math.floor(Number(playerLevel) || 1));
  return 200 + (level - 1) * 30;
}

export function getMoveEvery(moveSpeed) {
  if (!moveSpeed || moveSpeed <= 0) return 99;
  if (moveSpeed <= 1) return 20;
  if (moveSpeed <= 2) return 15;
  if (moveSpeed <= 3) return 13;
  return 10;
}

/** 每帧平滑移动：列/秒，对齐原 moveEvery × TICK_INTERVAL 节奏 */
export function getMoveColPerSec(moveSpeed) {
  const value = Number(moveSpeed) || 0;
  if (value <= 0) return 0;
  // 第四轮平衡：允许卡面直接使用 0.40 / 0.43 / 0.45 这类精确格/秒值。
  if (value < 1) return value;
  const map = { 1: 0.30, 2: 0.43, 3: 0.5, 4: 0.65, 5: 0.85 };
  return map[Math.min(5, Math.max(1, value))] ?? 0.43;
}

/**
 * 2026-10-21 ：飞鞋怪(23) / 跳跃大耳怪(31) 的移速分两段——
 * 「首次攻击」触发前 0.65 格/秒（移动档位 4），触发后 0.5 格/秒（档位 3 = 卡面现值）。
 * 卡面 move_speed 仍写 3，避免影响"可移动/不可移动"判定和卡面移速显示；
 * 实际移动档位由 getUnitMoveBucket 动态取。
 */
export const FIRST_ATTACK_MOVE_BUCKETS = Object.freeze({
  23: Object.freeze({ beforeFirstAttack: 4, afterFirstAttack: 3 }), // 飞鞋怪
  31: Object.freeze({ beforeFirstAttack: 4, afterFirstAttack: 3 }), // 跳跃大耳怪
});

/** 单位当前移动档位：仅上面两张卡在首次攻击前用提速档，其余直接取卡面 move_speed。 */
export function getUnitMoveBucket(unit) {
  const rule = unit ? FIRST_ATTACK_MOVE_BUCKETS[Number(unit.cardId)] : null;
  if (!rule) return Number(unit?.moveSpeed) || 0;
  return unit._firstAttackTriggered ? rule.afterFirstAttack : rule.beforeFirstAttack;
}

/** 记录"首次攻击已触发"：飞鞋怪的首次接触击晕、跳跃大耳怪的首次跳跃、或普通首次出手都会调用。 */
export function markFirstAttackTriggered(unit) {
  if (!unit || unit._firstAttackTriggered) return;
  if (!FIRST_ATTACK_MOVE_BUCKETS[Number(unit.cardId)]) return;
  unit._firstAttackTriggered = true;
}

/**
 * 图鉴用：卡牌的移速选项。
 * 双移速卡（飞鞋怪/跳跃大耳怪）返回「首次攻击前 / 首次攻击后」两档，供图鉴雷达图切换；
 * 普通卡返回 null（直接按卡面 move_speed 显示一档）。
 */
export function getCardMoveSpeedOptions(card) {
  const cardId = Number(card?.id ?? card?.cardId ?? card?.card_id);
  const rule = Number.isFinite(cardId) ? FIRST_ATTACK_MOVE_BUCKETS[cardId] : null;
  if (!rule) return null;
  return [
    { key: 'beforeFirstAttack', label: '首次攻击前', bucket: rule.beforeFirstAttack, colPerSec: getMoveColPerSec(rule.beforeFirstAttack) },
    { key: 'afterFirstAttack', label: '首次攻击后', bucket: rule.afterFirstAttack, colPerSec: getMoveColPerSec(rule.afterFirstAttack) },
  ];
}

export function unitSlowRate(unit, time) {
  const regular = unit.slowedUntil > time ? Math.max(0, Math.min(1, unit.slowAtkFactor ?? 0.5)) : 1;
  return unit.resetTorrentUntil > time ? Math.min(regular, 0.5) : regular;
}

/**
 * 减速同时作用于战斗计时器和精灵动画：
 * - 攻击动画使用慢攻速系数
 * - moving / underMoving / jump 使用慢移速系数
 * - default 待机动画也使用较慢的那个系数，避免角色被减速却仍在正常速度呼吸/摆动
 * 冰冻/眩晕/死亡不在这里处理，冰冻仍由现有 frameDelta=0 路径完全暂停。
 */
export function unitAnimationSpeed(unit, time, state = 'default') {
  if (!unit || !(Number(unit.slowedUntil) > Number(time))) return 1;
  const atk = Math.max(0.1, Math.min(1, Number(unit.slowAtkFactor ?? 0.5)));
  const move = Math.max(0.1, Math.min(1, Number(unit.slowMoveFactor ?? 0.45)));
  const key = String(state || 'default');
  if (key === 'death' || key === 'frozen' || key === 'stun') return 1;
  if (key === 'attacking' || key.startsWith('attacking_') || key.startsWith('attack_') || key === 'secondAttackStatus') return atk;
  if (key === 'moving' || key === 'underMoving' || key === 'toGround' || key === 'jump' || key === 'flying') return move;
  return Math.min(atk, move);
}

export function getAttackCooldown(atkSpeed) {
  // 攻速等级 → 攻击间隔(秒)，基准至少 2s；0=不攻击，1~6 递增攻速
  const map = {
    0: 99,
    1: 8.6,
    2: 5.0,
    3: 4.2,
    4: 3.8,
    5: 3.5,
    6: 3.0,
  };
  const speed = Math.max(0, Number(atkSpeed) || 0);
  if (speed > 6) return 2.0; // 特殊攻速(18/20/50)，普通 6 档仍按表取 3 秒
  return map[speed] ?? 2.1;
}

/**
 card_category"字段为0的卡牌
  0=植物，1=怪物，2=主动技能，3=被动技能，4=功能卡牌


 */
/** 卡牌阵营与用途只允许通过 card_category 判断。 */
export const CARD_CATEGORY = Object.freeze({
  PLANT: 0,
  MONSTER: 1,
  ACTIVE_SKILL: 2,
  PASSIVE_SKILL: 3,
  SPECIAL: 4,
});

export function getCardCategory(card) {
  const rawCategory = card?.card_category ?? card?.category;
  if (rawCategory == null) return null;
  const value = Number(rawCategory);
  return Number.isInteger(value) && value >= CARD_CATEGORY.PLANT && value <= CARD_CATEGORY.SPECIAL
    ? value
    : null;
}

export function isMonsterCard(card) {
  return getCardCategory(card) === CARD_CATEGORY.MONSTER;
}

export function isPlantCard(card) {
  return getCardCategory(card) === CARD_CATEGORY.PLANT;
}

export function usesFoodCost(card) {
  return isMonsterCard(card);
}

export function isProtectorCard(card) {
  return card.atkStyle === 1 && (card.type === 2 || card.id === 2 || card.id === 21);
}

export function getCellZone(col) {
  if (col >= PLAYER_PLACE_MIN && col <= PLAYER_MOVABLE_MAX_COL) return 'player-movable';
  if (col >= PLAYER_PLACE_MIN && col <= PLAYER_PLACE_MAX) return 'player-fixed';
  if (BUFFER_COLS.includes(col)) return 'buffer';
  if (col >= ENEMY_PLACE_MIN && col <= ENEMY_PLACE_MAX) return 'enemy';
  return 'void';
}

export function canPlayerPlaceCol(col, isMovable) {
  if (col < PLAYER_PLACE_MIN || col > PLAYER_PLACE_MAX) return false;
  if (isMovable && col > PLAYER_MOVABLE_MAX_COL) return false;
  return true;
}
