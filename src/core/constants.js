/** 制作品质 2–5；旧存档 0/1 统一升级为普通，不重排其它品质编号。 */
export const CRAFT_QUALITY = {
  2: { id: 1, name: '普通', color: '#fefefe', baseLabel: '白' },
  3: { id: 2, name: '精良', color: '#4caf50', baseLabel: '绿' },
  4: { id: 3, name: '优秀', color: '#2196f3', baseLabel: '蓝' },
  5: { id: 4, name: '完美', color: '#9c27b0', baseLabel: '紫' },
};

/**
 * 品质倍率 P。编号与 CRAFT_QUALITY 一致：2=普通 / 3=精良 / 4=优秀 / 5=完美。
 * 2026-10-15 定案：1.00 / 1.08 / 1.20 / 1.30；完美品质不再使用 1.40。
 * 注意：这张表同时被 CardStatFormula（战斗属性）与 AdventureCampaign（冒险敌方血量）使用 ——
 * 所以调它会让敌我一起变，不是单方面增强玩家。
 */
export const CRAFT_QUALITY_MULT = Object.freeze({
  2: 1.0,   // 普通
  3: 1.08,  // 精良
  4: 1.2,   // 优秀
  5: 1.3,   // 完美（由 1.40 下调）
});

export function normalizeCraftQuality(craftQuality) {
  const value = Number(craftQuality);
  // 旧存档 0/1（原「劣质」）统一按普通处理
  if (!Number.isFinite(value) || value <= 1) return 2;
  // 6 及以上（红卡）没有独立倍率了 → 按「完美」封顶
  if (value >= 6) return 5;
  return Object.hasOwn(CRAFT_QUALITY_MULT, value) ? value : 2;
}

export function resolveCraftQuality(craftQuality) {
  return CRAFT_QUALITY[normalizeCraftQuality(craftQuality)] ?? CRAFT_QUALITY[2];
}

/** 卡牌等级 → 手牌卡槽背景 card_bg_1~6。 */
export function getCardQualityBgPart(cardQuality) {
  const quality = Number(cardQuality);
  const background = Number.isFinite(quality) ? Math.min(6, Math.max(1, quality)) : 1;
  return `card_bg_${background}`;
}

/** 强化等级 → 现有星条素材；7星以上仍使用最高星条图。 */
export function getStrengthStarPart(strengthLv) {
  const level = Number(strengthLv) || 0;
  return `single_star_${Math.min(6, Math.max(0, level))}`;
}

export function getCraftQualityCircleColor(craftQuality) {
  return resolveCraftQuality(craftQuality).color;
}

/** @deprecated 使用 drawQualityCircle + getCraftQualityCircleColor。 */
export function getCraftQualityCircleFilter(craftQuality) {
  const id = normalizeCraftQuality(craftQuality);
  const filters = {
    1: 'grayscale(1) brightness(0.75)',
    2: 'brightness(1.15) saturate(0.35)',
    3: 'hue-rotate(270deg) saturate(1.35) brightness(1.05)',
    4: 'hue-rotate(85deg) saturate(1.4) brightness(1.05)',
    5: 'hue-rotate(20deg) saturate(1.5) brightness(1.08)',
  };
  return filters[id] ?? filters[2];
}

export function formatCraftCardName(craftQuality, cardName, customName) {
  const name = (customName || '').trim() || cardName;
  return `${resolveCraftQuality(craftQuality).name}的${name}`;
}

export const CUSTOM_CARD_NAME_MAX_LENGTH = 20;

/** 防恶意修改：仅允许安全可见字符，长度受限，去除控制符/方向符/HTML危险字符 */
export function sanitizeCustomCardName(value, maxLength = CUSTOM_CARD_NAME_MAX_LENGTH) {
  if (value == null) return '';
  if (typeof value !== 'string') return '';
  let text = value;
  text = text
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, '')
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff]/g, '')
    .replace(/[<>"'&\\`]/g, '')
    .trim();
  const chars = Array.from(text);
  if (chars.length > maxLength) text = chars.slice(0, maxLength).join('');
  return text;
}

/** 卡牌稀有度的制作限制，与实例制作品质不是同一概念。 */
export const CRAFTABLE_MAX_QUALITY = 4;
export const ASCEND_MAX_QUALITY = 5;

export function isCraftableCard(card) {
  return card?.isCollectible?.() && card.quality <= CRAFTABLE_MAX_QUALITY;
}

export const MAX_BALANCE_STARS = 12;

function clampBalanceStars(stars) {
  return Math.max(0, Math.min(MAX_BALANCE_STARS, Number(stars) || 0));
}

/** 第四轮 T1：1~4 / 5~8 / 9~11 / 12 分段；12 星为额外突破。 */
function getT1Growth(stars, rates, growthCoeff = 1) {
  const s = clampBalanceStars(stars);
  const n1 = Math.min(s, 4);
  const n2 = Math.min(Math.max(s - 4, 0), 4);
  const n3 = Math.min(Math.max(s - 8, 0), 3);
  const n12 = s >= 12 ? 1 : 0;
  return rates[0] * n1
    + growthCoeff * (rates[1] * n2 + rates[2] * n3 + rates[3] * n12);
}

export function getCardGrowthCoefficient(card, kind = 'attack') {
  const raw = kind === 'attack'
    ? (card?.attackGrowthCoeff ?? card?.atkGrowthCoeff ?? card?.balanceAttackCoeff ?? 1)
    : (card?.hpGrowthCoeff ?? card?.healthGrowthCoeff ?? card?.balanceHpCoeff ?? 1);
  const value = Number(raw);
  return Math.max(0.8, Math.min(1.2, Number.isFinite(value) ? value : 1));
}

export function getInstanceStatMultiplier(craftQuality = 2, strengthLv = 0, growthCoeff = 1) {
  const quality = normalizeCraftQuality(craftQuality);
  const P = CRAFT_QUALITY_MULT[quality];
  return P + getT1Growth(strengthLv, [0.10, 0.045, 0.015, 0.025], growthCoeff);
}

/**
 * 防御生命成长只按卡牌职责/明确 ID 判定；不能根据 0 攻/血厚猜测。
 * #2 核桃卫兵、#11 松果战士、#21 巨盾核桃卫兵、#88 魔法冰盾、#90 火图腾。
 */
export const DEFENSE_GROWTH_CARD_IDS = new Set([2, 11, 21, 88, 90]);
export function isDefenseGrowthCard(card) {
  const id = Number(card?.card_id ?? card?.cardId ?? card?.id);
  return Number.isInteger(id) && DEFENSE_GROWTH_CARD_IDS.has(id);
}

export function getInstanceHpMultiplier(craftQuality, stars, defense = false, defenseBonus = 0, growthCoeff = 1) {
  const P = CRAFT_QUALITY_MULT[normalizeCraftQuality(craftQuality)];
  const rates = defense ? [0.08, 0.04, 0.015, 0.035] : [0.07, 0.03, 0.01, 0.035];
  return P + getT1Growth(stars, rates, growthCoeff);
}

/** 第四轮 T1 取消全部固定攻击奖励。 */
export function getStarAtkBonus(_stars) {
  return 0;
}

/** 2星、4星各减少1秒部署CD，最低6秒。 */
export function getStarCdReduce(baseCd, stars) {
  const cooldown = Math.max(0, Number(baseCd) || 0);
  if (cooldown <= 6) return 0;
  const value = clampBalanceStars(stars);
  let reduction = 0;
  if (value >= 2) reduction += 1;
  if (value >= 4) reduction += 1;
  return Math.min(2, reduction);
}

/** 防御加成V仅有2星和4星两个里程碑。 */
export function getStarDefBonus(stars) {
  const value = clampBalanceStars(stars);
  let bonus = 0;
  if (value >= 2) bonus += 1;
  if (value >= 4) bonus += 1;
  return bonus;
}

export const DEFENSE_CARD_IDS = new Set([2, 11, 21, 34, 88, 90]);

/**
 * 第四轮 T1 核心公式（不含洗练）：
 *   n1=min(s,4), n2=min(max(s-4,0),4), n3=min(max(s-8,0),3), n12=s>=12
 *   atk = card_atk × [P + 0.10n1 + Ka(0.045n2 + 0.015n3 + 0.025n12)]
 *   hp  = card_hp × [P + 0.07n1 + Kh(0.03n2 + 0.01n3 + 0.035n12)]  普通
 *   hp  = card_hp × [P + 0.08n1 + Kh(0.04n2 + 0.015n3 + 0.035n12)] 防御
 *   固定攻击 R=0；CD 2/4星各-1，最低6秒。
 */
function ceilCardStatValue(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 0;
  const snapped = Math.round(n * 10 * 1e6) / 1e6;
  return Math.ceil(snapped - 1e-9) / 10;
}

export function calcCardStats(card, craftQuality, stars) {
  const Q = clampBalanceStars(stars);
  const quality = normalizeCraftQuality(craftQuality);
  const P = CRAFT_QUALITY_MULT[quality];
  const baseAtk = Math.max(0, Number(card?.atk ?? card?.card_atk) || 0);
  const baseHp = Math.max(0, Number(card?.hp ?? card?.card_hp) || 0);
  const baseCd = Math.max(0, Number(card?.cooldown ?? card?.card_cd) || 0);
  const attackCoeff = getCardGrowthCoefficient(card, 'attack');
  const hpCoeff = getCardGrowthCoefficient(card, 'hp');
  const M = getStarCdReduce(baseCd, Q);
  const mult = getInstanceStatMultiplier(quality, Q, attackCoeff);
  const defense = isDefenseGrowthCard(card);
  const hpMult = getInstanceHpMultiplier(quality, Q, defense, 0, hpCoeff);
  const R = 0;
  return {
    atk: ceilCardStatValue(baseAtk * mult),
    hp: ceilCardStatValue(baseHp * hpMult),
    cd: Math.max(6, ceilCardStatValue(baseCd - M)),
    atkBase: baseAtk,
    hpBase: baseHp,
    cdBase: baseCd,
    qualityP: P,
    stars: Q,
    atkBonus: R,
    cdReduce: M,
    defV: 0,
    hpMult,
    mult,
    attackGrowthCoeff: attackCoeff,
    hpGrowthCoeff: hpCoeff,
  };
}

/** 卡牌自身稀有度。1，2，3，4，5等级卡 */
export const CARD_QUALITY = {
  1: { id: 1, name: '1级卡', color: '#9e9e9e' },
  2: { id: 2, name: '2级卡', color: '#4caf50' },
  3: { id: 3, name: '3级卡', color: '#2196f3' },
  4: { id: 4, name: '4级卡', color: '#9c27b0' },
  5: { id: 5, name: '5级卡', color: '#ff9800' },
  6: { id: 6, name: '6级卡', color: '#f44336' },
  999: { id: 999, name: '特殊', color: '#607d8b' },
};

export const CARD_TYPE = {
  1: '攻击',
  2: '辅助',
  3: '陷阱',
  4: '主动技能',
};

export const ATK_STYLE = {
  1: '纯防御',
  2: '远程',
  3: '对空远程',
  5: '抛物线',        // 玉米炮手/幼小玉米：抛物线弹道，但不对空
  4: '吞噬',
  6: '钻地',
  7: '近战',
  9: '地刺',
  10: '主动技能',
  11: '吸走',
  14: '雷电',
  15: '地雷',
  17: '范围喷吐',
  18: '燃烧瓶',
  19: '冻结法术',
  8: '预留',        // 预留空档（暂无卡使用，留给以后的机制，避免再蹭公共档位）
};

export const VIEW_TYPE = {
  1: '远程',
  2: '近战',
  3: '盾牌',
  4: '光环',
  5: '地刺/陷阱',
  6: '飞行',
  7: '钻地',
  9: '技能卡',
};

export const BAG_MAX_STACK = 9999;
export const TRIAL_ITEM_SLOT_COUNT = 60;
