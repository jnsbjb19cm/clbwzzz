// 当前发行版本是测试服。前端构建和服务器启动时使用同一个 VITE_GAME_CHANNEL。
export const TEST_EXP_GIFT_ID = 60022;
export const TEST_EXP_GIFT_AMOUNT = 5000;
function gameChannel() {
  // 服务端在模块加载后才可能完成环境配置，使用时再读取。
  return import.meta.env?.VITE_GAME_CHANNEL ?? globalThis.process?.env?.VITE_GAME_CHANNEL ?? 'test';
}

export function isGiftAvailable(itemId, channel = gameChannel()) {
  return Number(itemId) !== TEST_EXP_GIFT_ID || channel === 'test';
}
