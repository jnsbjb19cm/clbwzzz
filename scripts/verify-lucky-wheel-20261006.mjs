// 校验：幸运大转盘（2026-10-06）
//   ① 权重合计 100%，顶奖档合计正好 0.2%
//   ② 顶奖内部按权重分；卡奖的品质/星级、道具奖的 itemId 都在物品库/卡池里真实存在
//   ③ 扇区连续铺满 0~100；停位角度与扇区中心一致
//   ④ 每天免费 1 次 + 任务加次数（含在线时长）
//   ⑤ 统计学抽查：10 万次抽奖，顶奖命中率落在 0.2% 附近
// 用法： node scripts/verify-lucky-wheel-20261006.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DAILY_FREE_SPINS, RARE_SUBPRIZES, RARE_TIER_TOTAL, WEIGHT_SCALE, WHEEL_PRIZES, WHEEL_TASKS, WEIGHT_TOTAL,
  pickWheelPrize, resolveWheelPrize, wheelAngleFor, wheelSectors, WHEEL_SPIN_MS,
} from '../src/data/LuckyWheelPrizes.js';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const json = (p) => JSON.parse(fs.readFileSync(path.join(root, p), 'utf8'));
const cards = json('src/data/card.json');
const itemIds = new Set([
  ...json('src/data/item.json').map((r) => Number(r.item_id)),
  ...json('src/data/functionalItems.json').map((r) => Number(r.item_id)),
  ...(json('src/data/craftMaterials.json').items ?? []).map((r) => Number(r.item_id ?? r.id)),
]);

const failures = [];
function check(name, fn) {
  try { fn(); console.log(`  ok   ${name}`); } catch (error) {
    failures.push(name);
    console.log(`  FAIL ${name}\n       ${String(error.message).split('\n')[0]}`);
  }
}

console.log('=== ① 权重 ===');
const rare = WHEEL_PRIZES.filter((p) => p.tier === 'rare');
const common = WHEEL_PRIZES.filter((p) => p.tier === 'common');
check('权重刻度正确（合计 = 50000，即 100%）', () => {
  assert.equal(Number(WEIGHT_TOTAL), 50000, `实际 ${WEIGHT_TOTAL}`);
  const pct = WHEEL_PRIZES.reduce((sum, p) => sum + (p.weight / WEIGHT_TOTAL) * 100, 0);
  assert.ok(Math.abs(pct - 100) < 1e-9, `折算成百分比合计 ${pct}%`);
});
check(`顶奖档合计 = ${RARE_TIER_TOTAL}%（权重 100 / ${WEIGHT_TOTAL}）`, () => {
  const raw = rare.reduce((s, p) => s + p.weight, 0);
  assert.equal(Number(raw), 100, `顶奖权重实际 ${raw}`);
  const pct = (raw / WEIGHT_TOTAL) * 100;
  assert.ok(Math.abs(pct - RARE_TIER_TOTAL) < 1e-9, `折算 ${pct}%`);
});
check('顶奖只有 1 格（版面不碎），内部权重合计 100', () => {
  assert.equal(rare.length, 1, `顶奖格数 ${rare.length}，应为 1`);
  assert.equal(RARE_SUBPRIZES.reduce((sum, p) => sum + p.weight, 0), 100);
});
check('常规 8 格', () => assert.equal(common.length, 8, `常规格数 ${common.length}`));
check('顶奖里有完美 2/3/4 星卡', () => {
  for (const quality of [2, 3, 4]) {
    assert.ok(RARE_SUBPRIZES.some((p) => p.kind === 'card' && p.cardQuality === quality && p.star === quality), `缺完美 ${quality} 星卡`);
  }
});

console.log('=== ② 奖励可发放 ===');
check('卡奖的品质在卡池里真实存在', () => {
  for (const prize of RARE_SUBPRIZES.filter((p) => p.kind === 'card')) {
    const pool = cards.filter((c) => Number(c.card_quality) === prize.cardQuality);
    assert.ok(pool.length > 0, `${prize.label} 对应的 ${prize.cardQuality} 级卡池为空`);
  }
});
check('道具奖的 itemId 都在物品库里（含随机等级池与顶奖道具）', () => {
  const tier = WHEEL_PRIZES.filter((p) => p.kind === 'tierItem');
  const ids = [
    ...WHEEL_PRIZES.filter((p) => Number(p.itemId) > 0).map((p) => Number(p.itemId)),
    ...RARE_SUBPRIZES.filter((p) => Number(p.itemId) > 0).map((p) => Number(p.itemId)),
    ...tier.flatMap((p) => [...p.tierRoll.low, ...p.tierRoll.high]),
  ];
  const missing = ids.filter((id) => !itemIds.has(id));
  assert.equal(missing.length, 0, `缺定义: ${missing.join(', ')}`);
});
check('强化粉低阶5/高阶3；羊皮纸砍半为低阶2/高阶1', () => {
  const tier = WHEEL_PRIZES.filter((p) => p.kind === 'tierItem');
  assert.deepEqual(tier.map((p) => p.id).sort(), ['parchment', 'powder']);
  const seq = (values) => { let i = 0; return () => values[i++ % values.length]; };
  const expected = { powder: { low: 5, high: 3 }, parchment: { low: 2, high: 1 } };
  for (const prize of tier) {
    const low = resolveWheelPrize(prize, seq([0.99, 0, 0]));
    const high = resolveWheelPrize(prize, seq([0.01, 0, 0]));
    assert.equal(low.count, expected[prize.id].low, `${prize.id} 低阶数量错误`);
    assert.ok(prize.tierRoll.low.includes(low.itemId), `${prize.id} 低阶物品不在池里`);
    assert.equal(high.count, expected[prize.id].high, `${prize.id} 高阶数量错误`);
    assert.ok(prize.tierRoll.high.includes(high.itemId), `${prize.id} 高阶物品不在池里`);
  }
});
check('顶奖扇区能落成具体奖品', () => {
  const rolled = resolveWheelPrize(rare[0], () => 0.5);
  assert.ok(rolled?.kind && rolled.tier === 'rare', '顶奖没有落成具体奖品');
});
check('刻度常量 = 50000', () => assert.equal(WEIGHT_SCALE, 50000));
check('货币奖都带 currency + amount', () => {
  for (const prize of WHEEL_PRIZES.filter((p) => p.kind === 'currency')) {
    assert.ok(['gold', 'gem', 'honor'].includes(prize.currency), `${prize.label} 缺少 currency`);
    assert.ok(Number(prize.amount) > 0, `${prize.label} 缺少 amount`);
  }
});

console.log('=== ③ 转盘几何 ===');
check('扇区连续铺满 0~100%', () => {
  const sectors = wheelSectors();
  assert.equal(Number(sectors[0].from), 0);
  assert.equal(Number(sectors[sectors.length - 1].to.toFixed(6)), 100);
  for (let i = 1; i < sectors.length; i += 1) assert.equal(sectors[i].from.toFixed(6), sectors[i - 1].to.toFixed(6), '扇区之间有缝');
});
check('停位角度把扇区中心转到指针（12 点）下', () => {
  for (const prize of WHEEL_PRIZES) {
    const sector = wheelSectors().find((s) => s.prize.id === prize.id);
    const angle = wheelAngleFor(prize, 5);
    const expected = (360 - (sector.centerPct / 100) * 360) % 360;
    assert.ok(Math.abs(((angle % 360) + 360) % 360 - expected) < 1e-6, `${prize.label} 停位不准`);
  }
});

console.log('=== ④ 次数规则 ===');
check('每天免费 1 次', () => assert.equal(DAILY_FREE_SPINS, 1));
check('任务能加次数，且包含"在线 xx 分钟"', () => {
  assert.ok(WHEEL_TASKS.length >= 4, '任务太少');
  assert.ok(WHEEL_TASKS.every((t) => Number(t.spins) >= 1), '存在不加次数的任务');
  assert.ok(WHEEL_TASKS.some((t) => t.kind === 'online' && Number(t.minutes) >= 30), '缺少在线时长任务');
  assert.ok(WHEEL_TASKS.some((t) => t.kind === 'event'), '缺少行为类任务');
});

console.log('=== ⑤ 概率抽查（10 万次）===');
check('顶奖命中率 ≈ 0.2%', () => {
  const times = 100000;
  let hit = 0;
  // 固定种子的线性同余，保证可复现
  let seed = 20261006;
  const random = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  for (let i = 0; i < times; i += 1) if (pickWheelPrize(random).tier === 'rare') hit += 1;
  const rate = (hit / times) * 100;
  assert.ok(Math.abs(rate - RARE_TIER_TOTAL) < 0.08, `实测 ${rate.toFixed(3)}% 偏离 0.2% 太多`);
  console.log(`       实测顶奖率 ${rate.toFixed(3)}%（${hit}/${times}）`);
});

console.log('=== 6、服务端权威与位置 ===');
const readSrc = (f) => fs.readFileSync(path.join(root, f), 'utf8');
check('服务端路由：同一份奖池 + 每日硬上限 + 发奖写库', () => {
  const route = readSrc('server/routes/luckyWheelAuthority20261006.js');
  assert.ok(route.includes("'/lucky-wheel/spin'"), '缺少 spin 路由');
  assert.ok(route.includes("from '../../src/data/LuckyWheelPrizes.js'"), '服务端没引用同一份奖池');
  assert.ok(route.includes('pickWheelPrize('), '服务端没有自己抽奖');
  assert.ok(route.includes('MAX_SPINS_PER_DAY'), '缺少每日上限');
  assert.ok(route.includes("'/lucky-wheel/claim-task'"), '缺少领取次数接口');
  assert.ok(route.includes('deliverRewardParcel(') && route.includes('player_profiles'), '缺少附件或货币发放');
});
check('客户端抽奖走服务端（网络重试复用编号）', () => {
  const ui = readSrc('src/ui/LuckyWheel20261006.js');
  assert.ok(ui.includes("authStore.api.post('/player/lucky-wheel/spin'"), '客户端没有调用服务端抽奖');
  assert.ok(ui.includes('pendingSpin(key)') && !ui.includes('grantPrize('), '断线不能另抽或本地发奖');
});
check('扇区上显示道具（图标 + 名字）', () => {
  const ui = readSrc('src/ui/LuckyWheel20261006.js');
  assert.ok(ui.includes('function sectorLabelsMarkup()'), '缺少扇区标签渲染');
  assert.ok(ui.includes('itemIconMarkup('), '扇区没有用物品图标');
});
check('入口在主界面且避开游戏大厅坐标', () => {
  const ui = readSrc('src/ui/LuckyWheel20261006.js');
  assert.ok(ui.includes("'.classic-city-stage'"), '入口没挂到主界面');
  assert.ok(ui.includes("entry.style.left = '33%'") && ui.includes("entry.style.top = '9.5%'"), '入口坐标未设置（应在游戏大厅 46.3%/17.9% 的左上方）');
});
check('转盘只在主大厅出现（战斗/游戏大厅不注入）', () => {
  const ui = readSrc('src/ui/LuckyWheel20261006.js');
  // 战场的游戏大厅是 .classic-game-hall，不能被当作主大厅兜底匹配。
  assert.ok(!/querySelector\?\.\('[^']*classic-game-hall'\)/.test(ui), '入口查询仍在兜底 .classic-game-hall（会跑进战斗）');
  assert.ok(!/injectLuckyWheel\(this, this\.root\)/.test(ui), 'RoomView 里还在注入转盘入口');
  assert.ok(!/RoomView\.prototype\.renderShell/.test(ui), '仍在 patch RoomView.renderShell');
  assert.ok(ui.includes("'.main-city.classic-city-screen'"), '缺少主城范围守卫（应只在 .main-city.classic-city-screen 内注入）');
});
check('更新公告入口挂在试玩公告面板里', () => {
  const ui = readSrc('src/ui/LuckyWheel20261006.js');
  assert.ok(ui.includes("'.main-city-trial-bulletin'"), '更新公告没挂到试玩公告');
});

check('更新公告按钮自带点击逻辑（按钮长在试玩公告里，监听不能再挂在弹窗上）', () => {
  const ui = readSrc('src/ui/LuckyWheel20261006.js');
  assert.ok(ui.includes('function openUpdateLog()'), '缺少打开更新日志的函数');
  assert.ok(/btn\.addEventListener\('click'/.test(ui), '按钮没有绑定点击');
  assert.ok(ui.includes('luckyLogBound'), '缺少重复绑定保护');
});
check('入口图标当前用 emoji（大转盘插画留开关，未启用）', () => {
  const ui = readSrc('src/ui/LuckyWheel20261006.js');
  assert.ok(ui.includes("'<span>🎡</span>幸运大转盘'"), '入口图标没有回到 emoji');
  assert.ok(!/entry\.innerHTML = `[^`]*lucky-wheel-entry-art/.test(ui.slice(ui.indexOf('function injectLuckyWheel('))), '入口仍在用插画');
  assert.ok(/\/\/ const WHEEL_ART_URL/.test(ui), '插画开关应保留为注释，方便以后切回');
});

check('更新公告与转盘已解耦（独立面板 + 独立标题）', () => {
  const ui = readSrc('src/ui/LuckyWheel20261006.js');
  const logUi = readSrc('src/ui/UpdateLogPanel20261006.js');
  assert.ok(ui.includes("from './UpdateLogPanel20261006.js'"), '转盘没有引用独立公告面板');
  assert.ok(!ui.includes('data-lucky-log-body'), '转盘里还留着日志页（没解耦）');
  assert.ok(logUi.includes('<strong>更新公告</strong>'), '独立面板标题不是"更新公告"');
  assert.ok(logUi.includes('openUpdateLogPanel'), '缺少统一的打开出口');
});
check('指针不动、只有转盘转（指针在旋转元素之外）', () => {
  const ui = readSrc('src/ui/LuckyWheel20261006.js');
  const wheelBlock = ui.slice(ui.indexOf('lucky-wheel-wheel'), ui.indexOf('lucky-wheel-count'));
  assert.ok(wheelBlock.includes('data-lucky-disc'), '找不到旋转盘面');
  assert.ok(!wheelBlock.slice(wheelBlock.indexOf('data-lucky-disc'), wheelBlock.indexOf('</div>')).includes('lucky-wheel-pointer'), '指针还在旋转的盘面里（会跟着转）');
  assert.ok(/lucky-wheel-pointer/.test(ui), '指针元素丢了');
});
check('抽奖动画 ≥ 5 秒', () => {
  const ui = readSrc('src/ui/LuckyWheel20261006.js');
  assert.ok(ui.includes('duration: WHEEL_SPIN_MS') && ui.includes('await movement.finished'));
  assert.ok(WHEEL_SPIN_MS >= 5000, '转盘动画短于五秒');
});

console.log(failures.length ? `\n${failures.length} 项未通过` : '\n全部通过');
process.exit(failures.length ? 1 : 0);
