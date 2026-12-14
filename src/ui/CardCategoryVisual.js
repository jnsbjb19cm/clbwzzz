import { cardFunctionIcon } from '../data/cardFunctionIcon.js';

// 表现层统一取图；不修改卡牌的攻击方式、功能分类或战斗规则。
const CATEGORY_ART = Object.freeze({
  cardType_1: 'ranged',
  cardType_2: 'melee',
  cardType_3: 'defense',
  cardType_4: 'support',
  cardType_5: 'special',
  cardType_6: 'flying',
  cardType_7: 'burrow',
});

export function cardCategoryUrl(card, fallbackFrame = 'cardType_1') {
  const frame = cardFunctionIcon(card)?.frame ?? fallbackFrame;
  return `/ui/card-categories/${CATEGORY_ART[frame] ?? 'ranged'}.svg`;
}
