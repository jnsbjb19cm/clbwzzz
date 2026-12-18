// 测试服金币表。只按配方、当前主卡星级和原料等级计费。
export const smithyFee = Object.freeze({
  craft: level => 100 * Math.min(4, Math.max(1, Number(level) || 1)),
  upgrade: star => 100 * (1 + Math.max(0, Number(star) || 0)),
  combine: level => 50 * Math.max(1, Number(level) || 1),
});
