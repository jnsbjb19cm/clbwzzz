import { balanceQuestReward, limitDailyPowderTotals, levelReward, CARD_EGG_IDS, QUEST_ITEM_IDS } from './QuestRewardBalance.js';

import { practiceQuests, fieldQuests } from './CardPractice.js';

export const MAX_PLAYER_LEVEL = 50;

/**
 * 2026-10-09：任务目录整体重写 —— 依据策划 txt《丛林保卫战主线支线任务》，
 * 主线 1~59（txt 里两条都写「58」，按确认拆成 58 挑战 / 59 击败）+ 支线 1~11。
 *
 * 奖励规则：金币、道具和卡牌按规格发放，经验按规格基数与任务类别调整，
 * 没写的项回落到 QuestRewardBalance 的档位公式（见 balanceQuestReward）。
 */

// 名称 → id 速查（来源：src/data/card.json / item.json / functionalItems.json / craftMaterials.json）。
// 解析失败不抛错，登记到 CATALOG_PROBLEMS 供验证脚本断言，避免线上崩。
const ID = Object.freeze({
  card: {
    大耳怪: 8, 跑鞋怪: 3, 飞行忍者: 12, 地刺: 15, 蒲公英医生: 22, 喷喷怪: 62, 巨头怪: 5, 稻草人: 19,
    寒冰椰子: 17, 花生射手: 1, 猕猴桃剑客: 69, 小臭鼬: 92, 幼小玉米: 82,
    西瓜太郎: 7, 真西瓜大郎: 30, 真西瓜太郎: 30, 幻·飞行忍者: 45,
  },
  item: {
    一级羊皮纸: 50001, 二级羊皮纸: 50002, 三级羊皮纸: 50003, 四级羊皮纸: 50004,
    一级宝石: 50011, 二级宝石: 50012, 三级宝石: 50013, 四级宝石: 50014,
    一级保护符: 50021, 二级保护符: 50022, 三级保护符: 50023, 四级保护符: 50024,
    一级DNA: 50031, 二级DNA: 50032, 三级DNA: 50033, 四级DNA: 50034,
    一级强化粉: 10001, 二级强化粉: 10002, 三级强化粉: 10003, 四级强化粉: 10004, 五级强化粉: 10005,
    金币礼盒: 1, 道具礼盒: 9,
    随机2级卡蛋: 94,
    新手礼包: 60100, 新手大礼包: 60101, 五级礼包: 60102, 十级礼包: 60103,
    神秘的蛋I: 60104, 神秘的卡蛋III: 60105, 神秘包裹: 60106, 神秘福袋: 60107,
    奇珍礼盒: 60108, 悲伤密林的情报: 60109,
    远古召唤卷: 60017,
    三头仙人掌DNA: 30006, 怪物面包机DNA: 30002, 战盔巨头怪DNA: 30007,
    蒲公英精灵DNA: 30018, 玉米炮手DNA: 30013, 真西瓜大郎DNA: 30009, 真西瓜太郎DNA: 30009,
    多特的巫蛊: 53001,
    // 2026-10-09：体验卡（支线4 奖励）。
    '真·西瓜大郎体验卡（7天）': 60200, '幻·飞行忍者体验卡（7天）': 60201,
  },
});

const CATALOG_PROBLEMS = [];

function it(name, count = 1) {
  const id = ID.item[name];
  if (!id) CATALOG_PROBLEMS.push(`item:${name}`);
  return { id, count: Math.max(1, Math.floor(Number(count) || 1)) };
}

function card(name, craftQuality) {
  const id = ID.card[name];
  if (!id) CATALOG_PROBLEMS.push(`card:${name}`);
  return craftQuality ? { id, craftQuality: Math.max(1, Math.min(5, craftQuality)) } : id;
}

export function catalogProblems() {
  return [...CATALOG_PROBLEMS];
}

function mainChapter(n) {
  if (n <= 9) return '序幕 · 新兵手册';
  if (n <= 23) return '第一章 · 反击的开始';
  if (n <= 36) return '第二章 · 铁匠与情报';
  if (n <= 48) return '第三章 · 深入密林';
  return '终章 · 悲伤密林';
}

/**
 * 主线行：[名称, 目标次数, 事件, 额外字段]
 * - desc  : 任务目标（面板「任务目标」栏）
 * - story : 任务说明（面板「任务说明」栏）
 * - items : [['道具名', 数量], ...]     cards: ['卡名' | ['卡名', 制作品质], ...]
 */
const MAIN_ROWS = [
  // ===== 序幕 · 新兵手册（1~9）=====
  ['完成新手教程', 1, 'tutorial_complete', {
    desc: '完成新手教程（跳过也算）。',
    story: '欢迎来到丛林前线，新兵。先跟着教官走一遍基础操作，再上战场。',
    cards: ['大耳怪'], items: [['一级羊皮纸', 2], ['一级宝石', 3], ['三头仙人掌DNA', 1], ['新手礼包', 1]],
  }],
  ['制作一张卡牌', 1, 'card_craft', {
    desc: '成功制作一张卡牌。',
    story: '手里有材料就别闲着 —— 去铁匠铺做一张真正属于你的卡。',
    cards: ['飞行忍者'], gold: 350, exp: 200,
  }],
  ['完成冒险 1-1', 1, 'adventure_complete', {
    desc: '完成冒险模式 1-1（任意线）。',
    adventureIndex: 1, rewardTier: 1,
    cards: ['地刺'], items: [['一级强化粉', 10]], gold: 200, exp: 330,
  }],
  ['强化粉的加工', 1, 'material_combine', {
    desc: '完成一次强化粉的加工。',
    story: '十个一级粉换一个二级粉，仓库就是这么清出来的。',
    materialKind: 'powder', rewardTier: 1,
    cards: ['跑鞋怪'], items: [['一级强化粉', 5]], gold: 40, exp: 260,
  }],
  ['强化卡牌', 1, 'card_strengthen_attempt', {
    desc: '强化卡牌 1 次，成功或失败都算。',
    rewardTier: 1,
    items: [['一级羊皮纸', 3], ['一级DNA', 2], ['一级宝石', 4]], gold: 500, exp: 400,
  }],
  ['完成冒险 1-2', 1, 'adventure_complete', {
    desc: '通过冒险模式 1-2（任意线）。',
    adventureIndex: 2, rewardTier: 1, gold: 300, exp: 500,
  }],
  ['学习一个技能', 1, 'skill_learn', {
    desc: '学习一个英雄技能。',
    story: '技能点攒着不会自己变成战力，去天赋界面点亮第一个技能。',
    rewardTier: 1, items: [['随机2级卡蛋', 1]], gold: 20, exp: 100,
  }],
  ['商场采购', 1, 'shop_buy', {
    desc: '从商场购买任意一件道具。',
    rewardTier: 1, items: [['随机2级卡蛋', 1], ['五级礼包', 1]],
  }],
  ['初入竞技场', 1, 'battle_pvp', {
    desc: '尝试一局 PVP（输赢均可）。',
    cumulativeKey: 'totalPvpBattles',
    rewardTier: 1, gold: 200, exp: 300, gem: 100,
  }],

  // ===== 第一章 · 反击的开始（10~23）=====
  ['西瓜也会用双刀？', 1, 'adventure_complete', {
    desc: '通过植物线 1-4。',
    route: 0, adventureIndex: 4, rewardTier: 1,
    cards: ['蒲公英医生'], gold: 500, exp: 600,
  }],
  ['大大的脑袋！', 1, 'adventure_complete', {
    desc: '通过怪物线 1-4。',
    route: 1, adventureIndex: 4, rewardTier: 1,
    cards: ['喷喷怪'], gold: 500, exp: 600,
  }],
  ['垂耳兔也会忧郁吗', 1, 'adventure_complete', {
    desc: '通关怪物线 2-1。',
    route: 1, adventureIndex: 5, rewardTier: 2, gold: 600, exp: 800,
  }],
  ['强化不能停 II', 4, 'card_strengthen_attempt', {
    desc: '强化卡牌 4 次，成功或失败都算。',
    rewardTier: 2, gold: 800, exp: 90,
  }],
  null, // mq14 已移至支线 sq32，保留编号，避免旧存档错位。
  ['寒冷的椰子？', 1, 'adventure_attempt', {
    desc: '尝试通关植物线 2-1（没有通关也可以领取）。',
    route: 0, adventureIndex: 5, rewardTier: 2,
    cards: [['寒冰椰子', 3]], gold: 300, exp: 500,
  }],
  ['你这瓜保熟吗', 5, 'kill_card', {
    desc: '累计击败 5 个西瓜太郎或真·西瓜大郎。',
    killCardIds: [7, 30], rewardTier: 2,
    items: [['真西瓜大郎DNA', 1]], gold: 150, exp: 300,
  }],
  ['玉米大作战 I', 1, 'card_obtain', {
    desc: '合成或从卡蛋中获得 1 张「幼小玉米」。',
    obtainCardId: 82, rewardTier: 2,
    items: [['一级强化粉', 15], ['一级保护符', 2]], gold: 300, exp: 125,
  }],
  ['玉米大作战 II', 3, 'card_use', {
    desc: '在战斗中累计使用 3 次「幼小玉米」。',
    useCardId: 82, rewardTier: 2,
    items: [['三级羊皮纸', 1]], gold: 600, exp: 150,
  }],
  ['"神射手"华生', 1, 'adventure_complete', {
    desc: '通关植物线 2-2。',
    route: 0, adventureIndex: 6, rewardTier: 2, gold: 600, exp: 230,
  }],
  ['强化不能停 III', 10, 'card_strengthen_attempt', {
    desc: '强化任意卡牌 10 次，成功或失败都算。',
    rewardTier: 2, items: [['三级羊皮纸', 1]], exp: 300,
  }],
  ['冒失的铁匠', 5, 'monster_line_clear', {
    desc: '在怪物线战场找回 5 块精密铁矿（每打赢一次怪物线任意关卡/难度得 1 块）。',
    story: '你好，%玩家名%，我是埃戎·史密斯。上次的保卫战里，我不小心把精密铁矿遗失在了前线上 —— 那种铁矿十分珍贵，能帮我再找一些回来吗？万分感谢！当然，报酬是少不了的。',
    rewardTier: 3, items: [['三级羊皮纸', 1]], gold: 2000, exp: 200,
  }],
  ['制造不能停 II', 6, 'card_craft', {
    desc: '制造 6 张卡牌。',
    rewardTier: 3, items: [['神秘包裹', 1]], gold: 400, exp: 800,
  }],
  ['升至 10 级', 10, 'level', {
    desc: '角色等级达到 Lv.10。',
    rewardTier: 2, gold: 1000, exp: 666,
  }],

  // ===== 第二章 · 铁匠与情报（24~36）=====
  ['反弹子弹？', 1, 'adventure_complete', {
    desc: '通关怪物线 2-4。',
    story: '据情报，蒙斯特族的铁匠师造出了一种特殊头盔，有概率反弹掉直线攻击的子弹，许多植物都因此受伤 —— 小心他们。',
    route: 1, adventureIndex: 8, rewardTier: 2,
    items: [['战盔巨头怪DNA', 1]], gold: 500, exp: 800,
  }],
  ['艾米丽的请求', 2, 'adventure_complete', {
    desc: '通关 2 次怪物线 2-4。',
    story: '你好，勇士 %玩家名%，我是艾米丽·亨特，卡尔医生的助手。我最近在寻找一种特殊的草药红冬蛇菰，但它只长在巨头怪的领地附近；最近伤员太多，我实在走不开，而最后一批草药又快用光了。能帮我采集一些回来吗？万分感激！',
    route: 1, adventureIndex: 8, rewardTier: 3,
    items: [['蒲公英精灵DNA', 1]], gold: 2000, exp: 900,
  }],
  ['好运来', 10, 'playtime', {
    desc: '累计在线等待 10 分钟（挂机也算）。',
    cumulativeKey: 'totalPlayMinutes', rewardTier: 2,
    items: [['神秘福袋', 1]],
  }],
  ['以牙还牙', 1, 'adventure_complete', {
    desc: '通关植物线 2-4。',
    story: '可恶的埃尔夫族，居然也研发出了反弹子弹的盾牌，并安装在了核桃卫兵上。士兵，无妨 —— 击溃他们！',
    route: 0, adventureIndex: 8, rewardTier: 2,
    items: [['二级DNA', 1]], gold: 750, exp: 700,
  }],
  ['仙人指路', 1, 'adventure_complete', {
    desc: '完成植物线 3-1。',
    story: '指挥官，我们收到情报：仙人掌可以攻击三路目标；而且在三头仙人掌不足一格距离内，三路子弹会全部打在面前的单位上，造成三倍伤害。请小心对待。',
    route: 0, adventureIndex: 9, rewardTier: 3,
    items: [['三头仙人掌DNA', 1]], gold: 800, exp: 700,
  }],
  ['强化不能停 IV', 10, 'card_strengthen_attempt', {
    desc: '强化 10 次卡牌（成功失败均可）。',
    cumulativeKey: 'totalStrengthenAttempts', rewardTier: 3, gold: 800, exp: 1000,
  }],
  ['大蒜也会遁地？', 1, 'adventure_complete', {
    desc: '通关植物线 3-2。',
    story: '据情报，埃尔夫族派出了钻地大蒜进行突击 —— 它能从地面下钻出，然后「背刺」。用蘑菇怪可以有效防御它们。',
    route: 0, adventureIndex: 10, rewardTier: 3, exp: 1000,
  }],
  ['结伴而行', 1, 'guild_request_sent', {
    desc: '向任意公会提交 1 次申请，无需等待审批。',
    story: '选一个感兴趣的公会，递上申请就好。已经有公会的伙伴也算完成。',
    rewardTier: 3, exp: 300,
  }],
  ['熊猫还是猫熊？', 1, 'adventure_complete', {
    desc: '通关怪物线 3-1。',
    story: '情报：蒙斯特族的熊猫捶手和熊猫猎手都是熊猫家族的成员。捶手力量更大，可以攻击两格内的目标；猎手更善于弓箭射击，箭矢命中后有概率让我方卡牌中毒。勇士，请谨慎对待他们。',
    route: 1, adventureIndex: 9, rewardTier: 3,
    cards: ['小臭鼬'], gold: 500, exp: 900,
  }],
  ['战斗的艺术', 10, 'skill_cast', {
    desc: '累计释放 10 次技能。',
    cumulativeKey: 'totalSkillCasts', rewardTier: 3, gold: 100, exp: 600,
  }],
  ['会飞的水蜜桃', 1, 'adventure_complete', {
    desc: '通关植物线 3-3。',
    story: '情报：飞行水蜜桃是飞行单位，尤其喜欢用火药研究一些奇怪的东西 —— 碰到空中单位后会直接拉出火药引爆，然后自己逃离现场。实在太可恶了。',
    route: 0, adventureIndex: 11, rewardTier: 3,
    items: [['怪物面包机DNA', 1]],
  }],
  ['强化粉的加工 II', 5, 'material_combine', {
    desc: '加工 5 次强化粉。',
    materialKind: 'powder', rewardTier: 3,
  }],
  ['玉米炮？', 1, 'adventure_complete', {
    desc: '通关植物线 3-4。',
    story: '前线传来最新情报：埃尔夫族派出了玉米炮手 —— 抛物线弹道，发射的玉米炮弹有概率将集中的目标眩晕。',
    route: 0, adventureIndex: 12, rewardTier: 3,
    items: [['玉米炮手DNA', 1]], gold: 800, exp: 1500,
  }],

  // ===== 第三章 · 深入密林（37~48）=====
  ['地道战', 1, 'adventure_complete', {
    desc: '通关怪物线 3-2。',
    story: '蒙斯特族得知我们派出了钻地大蒜，也加急训练了一批地道兵 —— 他们会从我方基地出土，向后发动突袭。不过我们也有对应手段：黑铁土豆雷就是用来招呼他们的。',
    route: 1, adventureIndex: 10, rewardTier: 3,
    items: [['四级强化粉', 5]],
  }],
  ['蘑菇也会吐泡泡吗', 1, 'adventure_complete', {
    desc: '完成植物线 4-1。',
    story: '情报：蘑菇仙人可攻击场上所有非我方单位卡牌并造成伤害。（PS：蘑菇仙人的小蘑菇还会不灵不灵地动。）',
    route: 0, adventureIndex: 13, rewardTier: 4,
    items: [['三级羊皮纸', 1]],
  }],
  ['冒险不能停 I', 1, 'adventure_complete', {
    desc: '通关怪物线 3-3。',
    route: 1, adventureIndex: 11, rewardTier: 4,
    cards: [['花生射手', 5]], exp: 1000,
  }],
  ['冒险不能停 II', 1, 'adventure_complete', {
    desc: '通关植物线 4-2。',
    route: 0, adventureIndex: 14, rewardTier: 4,
    items: [['四级强化粉', 10], ['三级强化粉', 20], ['二级强化粉', 30], ['一级强化粉', 30]], exp: 2000,
  }],
  ['面包の诱惑', 1, 'adventure_complete', {
    desc: '通关怪物线 3-4。',
    story: '谁会拒绝一片面包呢？什么叫对面向我们往空中扔面包？浪费粮食可耻！不过好在对面的幻·飞行忍者还会回收面包片。（情报：幻·飞行忍者落地或血量小于 50% 时会分身四个；怪物面包机会投掷面包片造成减速，优先攻击空中目标。可以用南瓜投手等卡牌将其击落，或利用暴风雪冰冻期间直接令其死亡 —— 这样他就没有时间分身了。）',
    route: 1, adventureIndex: 12, rewardTier: 4, gold: 6666,
  }],
  ['这是 KIWI？', 1, 'adventure_attempt', {
    desc: '尝试通关植物线 4-3（没通过也可以领取）。',
    story: '猕猴桃剑客死亡时会自爆，眩晕所在格子的所有敌方单位。（PS：爆汁了。）',
    route: 0, adventureIndex: 15, rewardTier: 4,
    cards: ['猕猴桃剑客'],
  }],
  ['冒险不能停 III', 1, 'adventure_complete', {
    desc: '通关怪物线 4-1。',
    route: 1, adventureIndex: 13, rewardTier: 4,
    items: [['四级DNA', 1]], gold: 600, exp: 800,
  }],
  ['狂暴的法师', 1, 'adventure_complete', {
    desc: '通关怪物线 4-2。',
    story: '情报：狂暴法师命中目标后有概率眩晕目标，并对目标范围内 3×3 所有敌方单位造成伤害。',
    route: 1, adventureIndex: 14, rewardTier: 4, gold: 1200, exp: 1800,
  }],
  ['会跑的大树？', 1, 'adventure_complete', {
    desc: '通关植物线 4-4。',
    story: '埃尔夫族派出了战争古树，可真是大手笔啊。指挥官，我们立刻前往前线击溃他们！（附带战争古树情报：可攻击两格内的所有目标，造成的伤害 20% 恢复为体力值。）',
    route: 0, adventureIndex: 16, rewardTier: 4,
  }],
  ['冒险不能停 IV', 1, 'adventure_complete', {
    desc: '通关怪物线 4-2。',
    route: 1, adventureIndex: 14, rewardTier: 4,
    items: [['三级强化粉', 10]], gold: 900, exp: 1800,
  }],
  ['冒险不能停 V', 1, 'adventure_complete', {
    desc: '通关怪物线 4-3。',
    route: 1, adventureIndex: 15, rewardTier: 4,
    items: [['三级强化粉', 15]], gold: 1000, exp: 1800,
  }],
  ['龙，可是帝王之征啊', 1, 'adventure_complete', {
    desc: '通关怪物线 4-4。',
    story: '蒙斯特族居然把火龙都请来助战了，这要花费多少金银财宝啊……勇士，请小心些！（火龙情报：向前方三格吐出火焰，攻击三格内所有敌方单位，且造成的伤害为敌方两个资源的总和。）',
    route: 1, adventureIndex: 16, rewardTier: 5,
    items: [['五级强化粉', 20]], gold: 3350, exp: 2000,
  }],

  // ===== 终章 · 悲伤密林（49~59）=====
  ['终极混战', 1, 'adventure_complete', {
    desc: '通关冒险大陆最终关「大混战」。',
    finalOnly: true, rewardTier: 5,
    items: [['神秘的卡蛋III', 1]], gold: 50000, exp: 2000,
  }],
  ['片刻喘息', 1, 'auto', {
    desc: '无需操作 —— 完成大混战后自动达成。',
    story: '经历了大混战后，埃尔夫族和蒙斯特族仍然没有分出胜负，于是双方约定休战。',
    rewardTier: 3, gold: 5000, exp: 900,
  }],
  ['悲伤密林', 1, 'visit_area', {
    desc: '前往悲伤密林。',
    story: '勇士，最近我们的法师检测到悲伤密林附近的魔法能量有异常波动，请你去查看一下，万分感谢！',
    areaId: 'painforest', rewardTier: 4,
    items: [['远古召唤卷', 1]], gold: 850, exp: 1500,
  }],
  ['痴情的多特', 1, 'boss_challenge', {
    desc: '挑战一次痴情的多特（无论输赢）。',
    story: '西北地区有不明魔力波动……而且有一股……曼陀罗的味道？',
    bossId: 'boss_dot', rewardTier: 4, gold: 1600, exp: 1200,
  }],
  ['痴情的多特 II', 1, 'boss_defeated', {
    desc: '击败痴情的多特（任意难度）。',
    story: '是多特！他正在攻击魔法石阵 —— 那是上古时期大法师封印邪灵的巨大法阵，一旦被破坏就会放出邪灵！快阻止他！',
    bossId: 'boss_dot', rewardTier: 4,
    items: [['多特的巫蛊', 1]], gold: 1800, exp: 1600,
  }],
  ['愤怒的沃里尔', 1, 'boss_challenge', {
    desc: '挑战愤怒的沃里尔（任意难度）。',
    bossId: 'boss_gravo', rewardTier: 4, gold: 800, exp: 900,
  }],
  ['愤怒的沃里尔 II', 1, 'boss_defeated', {
    desc: '击败愤怒的沃里尔（任意难度）。',
    bossId: 'boss_gravo', rewardTier: 4, gold: 1700, exp: 800,
  }],
  ['疯狂的安娜', 1, 'boss_challenge', {
    desc: '挑战疯狂的安娜（任意难度）。',
    bossId: 'boss_ice', rewardTier: 4, gold: 800, exp: 900,
  }],
  ['疯狂的安娜 II', 1, 'boss_defeated', {
    desc: '击败疯狂的安娜（任意难度）。',
    bossId: 'boss_ice', rewardTier: 4, gold: 1900, exp: 1800,
  }],
  ['树妖萝莉塔', 1, 'boss_challenge', {
    desc: '挑战树妖萝莉塔（任意难度）。',
    bossId: 'boss_forest', rewardTier: 4, gold: 1700, exp: 800,
  }],
  ['树妖萝莉塔 II', 1, 'boss_defeated', {
    desc: '击败树妖萝莉塔（任意难度）。',
    bossId: 'boss_forest', rewardTier: 4, gold: 1700, exp: 801,
  }],
];

// 序幕结束后，两条线各自推进，穿插的制作、强化等任务归入所在路线。
const mainId = n => 'mq' + String(n).padStart(2, '0');
const mainTracks = [
  { label: '植物线', steps: [10,15,16,17,18,19,20,27,28,29,30,31,34,35,36,38,40,42,45] },
  { label: '怪物线', steps: [11,12,13,21,22,23,24,25,26,32,33,37,39,41,43,44,46,47,48] },
];
const MAIN_QUESTS = MAIN_ROWS.map((row, index) => {
  if (!row) return null;
  const n = index + 1;
  const { items, cards, ...rest } = row[3] || {};
  const id = mainId(n);
  const track = mainTracks.find(line => line.steps.includes(n));
  let prev = n > 1 ? mainId(n - 1) : null;
  if (track) prev = mainId(track.steps[track.steps.indexOf(n) - 1] ?? 9);
  if (n === 49) prev = mainTracks.map(line => mainId(line.steps.at(-1)));
  return {
    id,
    name: row[0],
    goal: row[1],
    event: row[2],
    desc: rest.desc || row[0],
    chapter: rest.chapter || mainChapter(n),
    ...(prev ? { requires: prev } : {}),
    ...(track ? { track: track.label } : {}),
    exactReward: true,
    ...rest,
    ...(items ? { items: items.map((e) => it(e[0], e[1])) } : {}),
    ...(cards ? { cards: cards.map((c) => (Array.isArray(c) ? card(c[0], c[1]) : card(c))) } : {}),
  };
}).filter(Boolean);

// ==================== 支线 ====================
/**
 * 2026-10-09（要求）：原本在「等级奖励」页的 10 档固定金币，挪到支线当委托。
 * lv → 金币：2/6/7/8/9/10/13/15/18/21 → 1000/1200/1800/2400/4000/4500/5000/5100/5300/5500。
 */
const LEVEL_TIER_GOLD = Object.freeze({
  2: 1000, 6: 1200, 7: 1800, 8: 2400, 9: 4000, 10: 4500, 13: 5000, 15: 5100, 18: 5300, 21: 5500,
});

const LEVEL_TIER_GOLD_SIDE_ROWS = Object.entries(LEVEL_TIER_GOLD).map(([lv, gold]) => ([
  `等级成长补给 · Lv.${lv}`, Number(lv), 'level', {
    desc: `角色达到 Lv.${lv}。`,
    story: `达到 Lv.${lv} 后，可以领一份等级成长补给（${gold} 金币）。`,
    requiresMain: 'mq01', rewardTier: 1, exactReward: true, gold: Number(gold), exp: 0, items: [],
  },
]));

const SIDE_ROWS = [
  ['强化不能停 I', 4, 'card_strengthen_attempt', {
    desc: '累计强化卡牌 4 次，成功或失败都算。', requiresMain: 'mq01', rewardTier: 1,
    cumulativeKey: 'totalStrengthenAttempts',
    items: [['金币礼盒', 1]], exp: 80,
  }],
  ['制造不能停 I', 2, 'card_craft', {
    desc: '累计成功制造 2 张卡牌。', requiresMain: 'mq01', rewardTier: 1, cumulativeKey: 'totalCrafts',
    items: [['神秘的蛋I', 1]],
  }],
  ['经验之谈', 8, 'battle_complete', {
    desc: '完成 8 场战斗。', requiresMain: 'mq03', rewardTier: 2,
    items: [['二级羊皮纸', 1], ['二级宝石', 1], ['一级保护符', 1], ['道具礼盒', 5]],
  }],
  ['好友问候', 1, 'friend_request_sent', {
    desc: '发送1次好友申请。', requiresMain: 'mq06', rewardTier: 2,
    // 2026-10-09：txt 写「真·西瓜大郎体验卡 / 幻·飞行忍者体验卡 各 7 天」，
    // 体验卡系统已实装（function 64）：使用后给对应卡牌一张 7 天限时副本，到期自动失效。
    items: [['真·西瓜大郎体验卡（7天）', 1], ['幻·飞行忍者体验卡（7天）', 1]],
  }],
  ['挑战自己 I', 1, 'adventure_complete', {
    desc: '完成冒险大陆任意线 1-3（任意难度）。',
    story: '条件：本场不使用任何防御类卡牌。（当前版本尚未接入「防御类」判定，先只校验通关。）',
    requiresMain: 'mq06', adventureIndex: 3, noDefenseOnly: true, rewardTier: 2,
  }],
  ['你好，世界', 1, 'world_chat', {
    desc: '在世界频道发送一次信息。', requiresMain: 'mq07', rewardTier: 2,
    items: [['新手大礼包', 1]],
  }],
  ['强化不能停 II', 12, 'card_strengthen_attempt', {
    desc: '累计强化卡牌 12 次，成功或失败都算。', requiresMain: 'mq10', rewardTier: 3, gold: 660,
    requires: 'sq1', cumulativeKey: 'totalStrengthenAttempts',
  }],
  ['制造不能停 II', 8, 'card_craft', {
    desc: '累计成功制造 8 张卡牌。', requiresMain: 'mq10', rewardTier: 3, gold: 660,
    requires: 'sq2', cumulativeKey: 'totalCrafts',
  }],
  ['加工不能停', 6, 'material_combine', {
    desc: '累计完成 6 次材料加工。', requiresMain: 'mq10', materialKind: null, rewardTier: 3, gold: 660,
  }],
  ['游行商人 · 买下情报', 1, 'auto', {
    desc: '给皮埃尔 9999 金币，买下他的奇珍异宝。',
    story: '你好 %玩家名%，我是皮埃尔。我这里有许多奇珍异宝 —— 各类羊皮纸、宝石、卡牌，甚至还有密林的情报。价格嘛，也非常美丽，只需要 9999 金币。',
    requiresMain: 'mq32', exclusiveGroup: 'parade_merchant', consumeGold: 9999, rewardTier: 4,
    items: [['奇珍礼盒', 1]],
  }],
  ['游行商人 · 婉拒', 1, 'auto', {
    desc: '放弃这次交易；皮埃尔还是资助了你一些资源。',
    story: '没有关系，如果你觉得这些道具不太适合你，看在我们这么有缘的份上，我资助你一些资源。',
    requiresMain: 'mq32', exclusiveGroup: 'parade_merchant', rewardTier: 4,
    items: [['三级羊皮纸', 1], ['三级宝石', 1]], exp: 800,
  }],
  ['神秘的援助', 1, 'auto', {
    desc: '完成大混战后自动达成。',
    story: '远方飞来一片叶子，那叶子似乎散发着奇异的光线。你出于好奇拾了起来 —— 居然是一份远古羊皮纸！同时有一个声音在脑海里响起（阻止…灵…）。',
    requiresMain: 'mq49', rewardTier: 5,
    items: [['四级羊皮纸', 1], ['四级保护符', 2], ['四级宝石', 4]],
  }],
  // 2026-10-09（要求）：原来的「等级奖励 10 档金币」从等级页挪到支线，等级页恢复成每级一份成长补给。
  ...LEVEL_TIER_GOLD_SIDE_ROWS,
  ['前线补员 · 花生射手', 2, 'battle_complete', {
    desc: '完成2场战斗，领取一张普通花生射手。', requiresMain: 'mq01', gold: 150, exp: 150, cards: [['花生射手', 2]],
  }],
  ['巡逻搭档 · 大耳怪', 3, 'adventure_complete', {
    desc: '完成3次野外冒险，领取一张普通大耳怪。', requiresMain: 'mq03', gold: 200, exp: 240, cards: [['大耳怪', 2]],
  }],
  ['园艺练习 · 巨头怪', 3, 'card_craft', {
    desc: '完成3次卡牌制作，领取一张普通巨头怪。', requiresMain: 'mq02', gold: 200, exp: 300, cards: [['巨头怪', 2]],
  }],
  ['救护补给 · 稻草人', 5, 'battle_win', {
    desc: '获得5场战斗胜利，领取一张普通稻草人。', requiresMain: 'mq03', gold: 250, exp: 400, cards: [['稻草人', 2]],
  }],
  ['扎稳阵脚 · 寒冰椰子', 6, 'card_strengthen_attempt', {
    desc: '强化卡牌 6 次（成败均可），领取一张普通寒冰椰子。', requiresMain: 'mq05', gold: 300, exp: 500, cards: [['寒冰椰子', 2]],
  }],
];

/**
 * 2026-10-23（要求）：恢复 2026-10-06 的 4 条「秘境材料」支线（10-09 目录重写时被整组替换掉了）。
 *  - 目标材料由悲伤密林 BOSS 掉落（首次通关 10 个，之后 70% 概率 3~8 个）；
 *  - 领奖时提交材料（consumeItems，服务端校验数量不足会报错回滚）；
 *  - 解锁条件用现目录里对应的主线「击败 BOSS」任务（mq53/55/57/59），不再重复加 4 条「讨伐」支线任务；
 *  - id 追加在现有支线末尾（sq28~sq31），不移动 sq1~sq27，避免旧存档的已领取 id 错位；
 *  - lifetimeItemId 让进度读「累计获得 + 背包现有」两侧，老玩家不用重新攒。
 */
const SIDE_MATERIAL_QUESTS = [
  {
    id: 'sq28', name: '以毒攻毒', goal: 50, event: 'item_gain',
    desc: '收集50个多特的巫蛊。', arc: '秘境材料',
    story: '我是卡尔医师！多特的毒术果然高明，但也不是无药可医。我们正在研究一种能抵御多特毒术的药物，眼下需要大量毒蛊做试验，想从里面找出以毒攻毒的路子。勇者，你愿意帮我们吗？当然，不会让你白跑一趟。',
    requiresMain: 'mq53', itemId: QUEST_ITEM_IDS.bossMaterial.dot, lifetimeItemId: QUEST_ITEM_IDS.bossMaterial.dot,
    consumeItems: [{ id: QUEST_ITEM_IDS.bossMaterial.dot, count: 50 }],
    rewardProfile: 'side_social', rewardTier: 3, rewardTheme: 'boss', exactReward: true,
    gold: 1200, exp: 600, cards: [75],
    items: [{ id: QUEST_ITEM_IDS.dna[3], count: 3 }, { id: QUEST_ITEM_IDS.charm[3], count: 1 }, { id: QUEST_ITEM_IDS.bossMaterial.dot, count: 1 }],
  },
  {
    id: 'sq29', name: '铠甲的研发', goal: 100, event: 'item_gain',
    desc: '收集100个沃里尔的铠甲。', arc: '秘境材料',
    story: '你好勇士，我是莱曼将军！据调查，沃里尔的战斗力之所以如此强大，是因为他身穿那件用神秘材料制作的铠甲。据说这种材料不光异常坚硬，还能散发一种神奇的力量，让人变得英勇善战。我们现在需要一批沃里尔的铠甲碎片用来研究，希望你能协助我们。',
    requiresMain: 'mq55', itemId: QUEST_ITEM_IDS.bossMaterial.gravo, lifetimeItemId: QUEST_ITEM_IDS.bossMaterial.gravo,
    consumeItems: [{ id: QUEST_ITEM_IDS.bossMaterial.gravo, count: 100 }],
    rewardProfile: 'side_social', rewardTier: 3, rewardTheme: 'strengthen', exactReward: true,
    gold: 1500, exp: 800, cards: [76],
    items: [{ id: QUEST_ITEM_IDS.powder[3], count: 9 }, { id: QUEST_ITEM_IDS.charm[2], count: 1 }, { id: QUEST_ITEM_IDS.rerollStat, count: 1 }],
  },
  {
    id: 'sq30', name: '海德的请求', goal: 100, event: 'item_gain',
    desc: '收集100个安娜的冰晶。', arc: '秘境材料',
    story: '年轻人，我是来自遥远国度的商人海德。我的国家正面临一场巨大的灾难，已经沉睡了百年的火山即将喷发，破坏力惊人，甚至将吞噬整个国家。据说这里有位名叫安娜的大魔法师，她提炼出的冰晶有神奇的降温作用，我国国王命我不惜一切代价获得它。',
    requiresMain: 'mq57', itemId: QUEST_ITEM_IDS.bossMaterial.ice, lifetimeItemId: QUEST_ITEM_IDS.bossMaterial.ice,
    consumeItems: [{ id: QUEST_ITEM_IDS.bossMaterial.ice, count: 100 }],
    rewardProfile: 'side_social', rewardTier: 4, rewardTheme: 'boss', exactReward: true,
    gold: 1500, exp: 800, cards: [77],
    items: [{ id: QUEST_ITEM_IDS.dna[4], count: 3 }, { id: QUEST_ITEM_IDS.charm[4], count: 1 }],
  },
  {
    id: 'sq31', name: '神秘的魔法', goal: 100, event: 'item_gain',
    desc: '收集100个树妖的精元。', arc: '秘境材料',
    story: '我是魔法师麦伦。咳咳，年纪大了，身体也大不如前，想让魔法能力再进一步，实在有些力不从心。我听说从树妖身上可以得到一种精元，不仅能让人重返年轻，还能让魔法功力大增。咳咳，年轻人，能帮我拿来一些吗？作为交换，我会教你一个强大的魔法技能。',
    requiresMain: 'mq59', itemId: QUEST_ITEM_IDS.bossMaterial.forest, lifetimeItemId: QUEST_ITEM_IDS.bossMaterial.forest,
    consumeItems: [{ id: QUEST_ITEM_IDS.bossMaterial.forest, count: 100 }],
    rewardProfile: 'side_social', rewardTier: 5, rewardTheme: 'boss', exactReward: true,
    gold: 2000, exp: 1000,
    items: [{ id: QUEST_ITEM_IDS.dna[4], count: 4 }, { id: QUEST_ITEM_IDS.charm[4], count: 1 }, { id: QUEST_ITEM_IDS.bossSkillBook, count: 1 }],
  },
];

const SIDE_QUESTS = [
  ...SIDE_ROWS.map(([name, goal, event, extra], index) => {
    const { items, cards, ...rest } = extra || {};
    return {
      id: `sq${index + 1}`,
      name, goal, event,
      chapter: '支线委托',
      desc: rest.desc || name,
      exactReward: true,
      ...rest,
      ...(items ? { items: items.map((e) => it(e[0], e[1])) } : {}),
      ...(cards ? { cards: cards.map((c) => (Array.isArray(c) ? card(c[0], c[1]) : card(c))) } : {}),
    };
  }),
  ...SIDE_MATERIAL_QUESTS,
  {
    id: 'sq32', name: '大转盘', chapter: '支线委托', goal: 1, event: 'lucky_wheel',
    desc: '进行一次大转盘抽奖。', story: '大转盘奥一百块钱一次（假的）谁玩谁合适。',
    requiresMain: 'mq01', cumulativeKey: 'totalWheelSpins', exactReward: true,
    rewardTier: 2, gold: 200, exp: 300, honor: 8,
  },
  {
    id: 'sq33', name: '三张牌的妙用', chapter: '战术演练', goal: 1, event: 'battle_variety',
    desc: '单场只打出 1～3 种卡牌并获胜。同一种牌可以反复打出，没打出的牌不计。',
    story: '大耳怪跟我打赌，说你只用三种牌肯定赢不了。看见它手边那袋花生了吗？赢了咱俩分！',
    requiresMain: 'mq03', minDistinctCards: 1, maxDistinctCards: 3,
    exactReward: true, gold: 300, exp: 0, items: [{ id: QUEST_ITEM_IDS.powder[1], count: 3 }],
  },
  {
    id: 'sq34', name: '五路驰援', chapter: '战术演练', goal: 1, event: 'battle_lane_spread',
    desc: '单场在至少 5 条路线上出牌并获胜。同一路线重复出牌只算 1 条。',
    story: '五条小路都升起了求援的烟火！我刚跑到东边，西边的哨兵又吹响了号角。快帮我把援兵分派到各条路上吧！',
    requiresMain: 'mq06', minLanes: 5,
    exactReward: true, gold: 450, exp: 0, items: [{ id: QUEST_ITEM_IDS.parchment[2], count: 2 }],
  },
  {
    id: 'sq35', name: '闪电接力', chapter: '战术演练', goal: 1, event: 'battle_variety',
    desc: '单场打出至少 4 种不同的卡牌，并在开战后 120 秒内获胜。',
    story: '大耳怪抱着沙漏来了，非要亲自计时。它刚把沙漏翻过来就喊了一声：“四位选手，一个都不能少！”快，让它见识一下咱们的配合！',
    requiresMain: 'mq09', minDistinctCards: 4, maxDuration: 120,
    exactReward: true, gold: 600, exp: 0, items: [{ id: QUEST_ITEM_IDS.charm[2], count: 1 }],
  },
];

// 各组固定起始编号，避免以后插入任务时挪动存档里的领奖键。工坊两组沿用原来的 I、II。
const SIDE_RANKS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
const SIDE_GOLD = [250, 450, 700, 850, 1000, 1200, 1450, 1700, 2000, 2500];
function addSideSeries({ firstId, previous, name, goals, requiresMain, event, counter, describe, story, material }) {
  goals.forEach((goal, i) => {
    const rank = (previous ? 2 : 0) + i;
    const tier = 1 + Math.floor(rank / 3);
    SIDE_QUESTS.push({
      id: `sq${firstId + i}`, name: `${name} ${SIDE_RANKS[rank]}`, chapter: '长期委托',
      goal, event, ...counter, desc: describe(goal), story, requiresMain,
      requires: i === 0 ? previous : `sq${firstId + i - 1}`,
      exactReward: true, gold: SIDE_GOLD[rank], exp: 0, gem: 0, honor: 0,
      items: [{ id: material[tier], count: rank === 9 ? 3 : 1 + rank % 3 }],
    });
  });
}

addSideSeries({
  firstId: 36, previous: 'sq7', name: '强化不能停', goals: [25, 40, 60, 90, 130, 180, 250, 350],
  requiresMain: 'mq10', event: 'card_strengthen_attempt', counter: { cumulativeKey: 'totalStrengthenAttempts' },
  describe: n => `累计强化卡牌 ${n} 次，成功或失败都算。`,
  story: '铁匠在炉边挂了块小黑板。每次开炉，他都要画上一笔，哪怕这次没能升星。',
  material: QUEST_ITEM_IDS.charm,
});
addSideSeries({
  firstId: 44, previous: 'sq8', name: '制造不能停', goals: [15, 25, 40, 60, 85, 115, 150, 200],
  requiresMain: 'mq10', event: 'card_craft', counter: { cumulativeKey: 'totalCrafts' },
  describe: n => `累计成功制造 ${n} 张卡牌。`,
  story: '工坊的订单又堆满了桌子。去铁匠铺造卡吧，同一种卡牌做上好几张也算数。',
  material: QUEST_ITEM_IDS.gem,
});
addSideSeries({
  firstId: 52, name: '擂台常胜客', goals: [1, 3, 6, 10, 15, 25, 40, 60, 85, 120],
  requiresMain: 'mq03', event: 'pvp_win', counter: { cumulativeKey: 'totalPvpWins' },
  describe: n => `累计赢得 ${n} 场 PVP 对战。`,
  story: '擂台边的松鼠把每场胜利都刻在木牌上。中途输一场也没关系，赢过的场次一直算数。',
  material: QUEST_ITEM_IDS.dna,
});
addSideSeries({
  firstId: 62, name: '集粉成山', goals: [10, 25, 50, 80, 120, 180, 250, 350, 450, 600],
  requiresMain: 'mq01', event: 'item_gain',
  counter: { itemId: QUEST_ITEM_IDS.powder[1], lifetimeItemId: QUEST_ITEM_IDS.powder[1], gainsOnly: true },
  describe: n => `累计获得 ${n} 份一级强化粉。`,
  story: '铁匠只看入库的账本，不收走你的粉末。拿去强化或加工都行，用掉的也算。',
  material: QUEST_ITEM_IDS.parchment,
});

SIDE_QUESTS.push(...practiceQuests, ...fieldQuests);

// ==================== 日常 / 周常 / 成就 / 挑战 ====================
// 2026-10-09：本次只重写主线与支线；日常、周常、成就、挑战沿用原目录。
const q=(id,name,desc,story,goal,event,extra={})=>({id,name,desc,story,goal,event,...extra});
const R=(rewardProfile,rewardTier=1,rewardTheme=null,extra={})=>({
  rewardProfile,rewardTier,...(rewardTheme?{rewardTheme}:{}),...extra,
});

const DAILY_QUESTS=[
  q('dq1','两趟巡逻','完成2个野外冒险关卡。','',2,'adventure_complete',{...R('daily',1,'adventure')}),
  q('dq2','每日操练','完成3场战斗。','',3,'battle_complete',{...R('daily',1,'adventure')}),
  q('dq3','小试身手','获得2场战斗胜利。','',2,'battle_win',{...R('daily',2,'adventure')}),
  q('dq4','清剿','击败20名敌对单位。','',20,'kill_enemy',{...R('daily',1,'adventure')}),
  q('dq5','切磋琢磨','成功造卡或尝试强化卡牌，共 1 次。','',1,'card_upgrade',{...R('daily',2,'workshop')}),
  q('dq6','多多益善','获得8件道具或材料。','',8,'item_gain',{...R('daily',1,'collection')}),
  q('dq7','强化能手','强化卡牌 1 次，成功或失败都算。','',1,'card_strengthen_attempt',{...R('daily',5,null,{gold:400,gem:1,exp:80,items:[],exactReward:true})}),
  q('dq8','技能演练','释放3次技能。','',3,'skill_cast',{...R('daily',2,null)}),
  q('dq9','商店常客','购买1次商品。','',1,'shop_buy',{...R('daily',2,null)}),
  q('dq10','转盘手气','参与1次大转盘。','',1,'lucky_wheel',{...R('daily',3,null)}),
  q('dq11','材料加工','加工1次材料。','',1,'material_combine',{...R('daily',2,null)}),
  q('dq12','卡牌制作','制作1张卡牌。','',1,'card_craft',{...R('daily',3,null)}),
  q('dq14','全员平安','零阵亡获得1场战斗胜利。','',1,'battle_nodeath',{...R('daily',2,null)}),
  q('dq15','冒险试探','尝试1次野外冒险。','',1,'adventure_attempt',{...R('daily',2,null)}),
  q('dq16','初试擂台','完成1场竞技对战，胜负均可。','守门的松鼠已经把擂台扫干净了，就差两支战团上场。',1,'battle_pvp',R('daily',2,'strengthen')),
  q('dq17','三路开花','单场在至少3条路线上出牌并获胜。','三条小径都亮起了信号，别让任何一处孤军奋战。',1,'battle_lane_spread',{...R('daily',3,'craft'),minLanes:3}),
  q('dq18','换个阵容','单场打出至少4种不同卡牌并获胜。','让平时坐冷板凳的伙伴也露一手吧。',1,'battle_variety',{...R('daily',3,'adventure'),minDistinctCards:4}),
  q('dq19','战团点兵','战斗中累计打出12张卡牌。','每一次召唤都算数，同一位伙伴也可以多次出场。',12,'card_use',R('daily',1,'collection')),
  q('dq20','林间游园','领取1次翻牌或点灯的每日奖励。','活动中心的灯已经点好了，带一枚印章回来吧。',1,'fair_stamp',R('daily',1,'material')),
];

const WEEKLY_QUESTS=[
  q('wq1','战斗训练','本周完成20场战斗。','',20,'battle_complete',{...R('weekly',2,'adventure')}),
  q('wq2','探索专家','本周完成12个野外冒险关卡。','',12,'adventure_complete',{...R('weekly',2,'adventure')}),
  q('wq3','常胜将军','本周获得10场胜利。','',10,'battle_win',{...R('weekly',3,'adventure')}),
  q('wq4','本周两百人斩','本周击败200名敌对单位。','',200,'kill_enemy',{...R('weekly',2,'adventure')}),
  q('wq5','千锤百炼','本周成功造卡或尝试强化卡牌，共 5 次。','',5,'card_upgrade',{...R('weekly',3,'workshop')}),
  q('wq6','迎战强敌','本周挑战任意BOSS 2次。','',2,'boss_challenge',{...R('weekly',2,'boss')}),
  q('wq7','技能连发','本周释放30次技能。','',30,'skill_cast',{...R('weekly',3,null)}),
  q('wq8','周常采购','本周购买5次商品。','',5,'shop_buy',{...R('weekly',3,null)}),
  q('wq9','转盘常客','本周参与3次大转盘。','',3,'lucky_wheel',{...R('weekly',2,null)}),
  q('wq10','加工流水线','本周加工5次材料。','',5,'material_combine',{...R('weekly',3,null)}),
  q('wq12','并肩作战','本周完成3场合作战斗。','',3,'coop_battle_complete',{...R('weekly',2,null)}),
  q('wq13','擂台回响','本周赢得2场竞技对战。','擂台边的观众想再看一次你的拿手好戏。',2,'pvp_win',R('weekly',3,'strengthen')),
  q('wq14','一鼓作气','本周在180秒内获胜3次。','林间的沙漏只够流三分钟，抓紧机会结束战斗。',3,'battle_duration',{...R('weekly',3,'adventure'),maxDuration:180}),
  q('wq15','新卡出炉','本周制作3张卡牌。','工坊收到了新订单，三位新伙伴正在等你。',3,'card_craft',R('weekly',2,'craft')),
  q('wq16','百次集结','本周战斗中累计打出100张卡牌。','远征队的点名册又翻过了一页。',100,'card_use',R('weekly',3,'collection')),
  q('wq17','追萤人','本周从林间翻翻乐或萤火灯阵收集5枚印章。','沿着萤火的光去找藏在树叶下的伙伴。',5,'fair_stamp',R('weekly',3,'workshop')),
];

const ACHIEVEMENT_QUESTS=[
  q('aq1','初窥门径','达到Lv.10。','',10,'level',{...R('achievement',1,null)}),
  q('aq2','登堂入室','达到Lv.20。','',20,'level',{...R('achievement',2,null)}),
  q('aq3','独当一面','达到Lv.30。','',30,'level',{...R('achievement',3,null,{items:[{id:QUEST_ITEM_IDS.rerollStat,count:1}]})}),
  q('aq4','一方强者','达到Lv.40。','',40,'level',{...R('achievement',4,null,{items:[{id:QUEST_ITEM_IDS.rerollQuality,count:1}]})}),
  q('aq5','满级','达到Lv.50。','',50,'level',{...R('achievement',5,null,{items:[{id:QUEST_ITEM_IDS.qualityStone,count:1}]})}),
  q('aq6','百人斩','累计击败100名敌对单位。','',100,'kill_total',{...R('achievement',1,null)}),
  q('aq7','五百人斩','累计击败500名敌对单位。','',500,'kill_total',{...R('achievement',2,null)}),
  q('aq8','千人斩','累计击败1000名敌对单位。','',1000,'kill_total',{...R('achievement',3,null)}),
  q('aq9','微小的一步，成功的一大步','累计完成50场战斗。','',50,'battle_total',{...R('achievement',2,null)}),
  q('aq10','身经百战','累计完成200场战斗。','',200,'battle_total',{...R('achievement',4,null)}),
  q('aq11','初露锋芒','累计获得25场战斗胜利。','',25,'battle_win_total',{...R('achievement',2,null)}),
  q('aq12','百战百胜','累计获得100场战斗胜利。','',100,'battle_win_total',{...R('achievement',4,null)}),
  q('aq13','广度遍历者','累计完成34个野外冒险关卡。','',34,'adventure_total',{...R('achievement',3,null)}),
  q('aq14','深度遍历者','累计完成100个野外冒险关卡。','',100,'adventure_total',{...R('achievement',5,null)}),
  q('aq15','十全十美','拥有10张卡牌。','',10,'card_total',{...R('achievement',1,null)}),
  q('aq16','双倍「十全十美」','拥有20张卡牌。','',20,'card_total',{...R('achievement',2,null)}),
  q('aq17','三十而立','拥有30张卡牌。','',30,'card_total',{...R('achievement',3,null,{items:[{id:CARD_EGG_IDS[3],count:1}]})}),
  q('aq18','强化不能停 I','累计强化卡牌 20 次，成功或失败都算。','',20,'strengthen_total',{...R('achievement',2,null)}),
  q('aq19','强化不能停 II','累计强化卡牌 50 次，成功或失败都算。','',50,'strengthen_total',{...R('achievement',4,null,{items:[{id:QUEST_ITEM_IDS.reverse,count:1}]})}),
  q('aq20','初具规模','累计成功制作10张卡牌。','',10,'craft_total',{...R('achievement',2,null)}),
  q('aq21','炉火纯青','累计成功制作30张卡牌。','',30,'craft_total',{...R('achievement',4,null,{items:[{id:QUEST_ITEM_IDS.rerollQuality,count:1}]})}),
  q('aq22','所向披靡','累计击败4次BOSS。','',4,'boss_defeat_total',{...R('achievement',3,null,{items:[{id:CARD_EGG_IDS[3],count:1}]})}),
  q('aq23','战无不胜','累计击败20次BOSS。','',20,'boss_defeat_total',{...R('achievement',5,null,{items:[{id:QUEST_ITEM_IDS.qualityStone,count:1}]})}),
  q('aq24','积少成多','累计获得10场PVP胜利。','',10,'pvp_win_total',{...R('achievement',3,null)}),
  q('aq25','老战友','累计完成20场多人PVE。','',20,'coop_total',{...R('achievement',3,null)}),
];

const CHALLENGE_QUESTS=[
  q('cq1','痴情的多特','击败悲伤密林BOSS「痴情的多特」。','小心！多特的毒术很厉害，已经有很多的战士因此受伤了。',1,'boss_defeated',{bossId:'boss_dot',bossDefeatId:'boss_dot',...R('challenge_boss',2,'boss')}),
  q('cq2','愤怒的沃里尔','击败悲伤密林BOSS「愤怒的沃里尔」。','沃里尔的指挥非常出色，尽量多带治疗卡牌，防止他突破防线。',1,'boss_defeated',{requires:'cq1',bossId:'boss_gravo',bossDefeatId:'boss_gravo',...R('challenge_boss',3,'boss')}),
  q('cq3','疯狂的安娜','击败悲伤密林BOSS「疯狂的安娜」。','那些可恶的家伙，居然这么对待安娜……但现在不是哀悼的时候。勇士，请你制止住安娜疯狂的行为。',1,'boss_defeated',{requires:'cq2',bossId:'boss_ice',bossDefeatId:'boss_ice',...R('challenge_boss',4,'boss')}),
  q('cq4','树妖萝莉塔','击败悲伤密林BOSS「树妖萝莉塔」。','萝莉塔的根会缠住你的前排。带一张清场的卡，别让它长起来。',1,'boss_defeated',{requires:'cq3',bossId:'boss_forest',bossDefeatId:'boss_forest',...R('challenge_boss',5,'boss')}),
  // 2026-10-23：海底神殿 5 条原先写 requiresMain:'mf01'（旧目录的「主线终章」id，重写后不存在）——
  // questComplete 对不存在的任务返回 true，导致这 5 条从开局就可见。旧 id 对应现目录的主线终章
  // 「大混战」mq49，改为 mq49：完成大混战后再解锁海底神殿挑战。
  q('cq5','狂暴的刀牙','击败海底神殿BOSS「狂暴的刀牙」。','它能把倒下的兵整队拉回来！别给它复苏的机会，一波压死！',1,'boss_defeated',{requiresMain:'mq49',bossId:'boss_shark',bossDefeatId:'boss_shark',...R('challenge_boss',4,'boss')}),
  q('cq6','龙虾战士','击败海底神殿BOSS「龙虾战士」。','它一突袭就能咬穿前排！手里留一张卡，随时补位！',1,'boss_defeated',{requiresMain:'mq49',bossId:'boss_lobster',bossDefeatId:'boss_lobster',...R('challenge_boss',4,'boss')}),
  q('cq7','失控的蓝贝贝','击败海底神殿BOSS“失控的蓝贝贝”。','它会开海之门放小怪，还会布幻境！先堵住门口，别被幻影骗了！',1,'boss_defeated',{requiresMain:'mq49',bossId:'boss_bluebaby',bossDefeatId:'boss_bluebaby',...R('challenge_boss',4,'boss')}),
  q('cq8','龟老师','击败海底神殿BOSS“龟老师”。','铁壳功一开，输出全白打！等它技能间隙再压上去！',1,'boss_defeated',{requiresMain:'mq49',bossId:'boss_turtle',bossDefeatId:'boss_turtle',...R('challenge_boss',5,'boss')}),
  q('cq9','琴音','在困难难度击败海底神殿BOSS「人鱼公主琴音」。','她的歌声会让你的卡停手！困难难度下更要留好关键卡，别一次全摆上去！',1,'boss_defeated',{requiresMain:'mq49',bossId:'boss_princess',bossDefeatId:'boss_princess',bossDifficulty:'困难',...R('challenge_boss',5,'boss',{items:[{id:CARD_EGG_IDS[5],count:1}]})}),
  q('cq10','战争与和平','累计完成5场零阵亡战斗。','大家都要活下去啊。',5,'battle_nodeath',{cumulativeKey:'totalNoDeath',...R('challenge',3,'adventure')}),
  q('cq11','「闪」击战','完成3场120秒内结束的胜利。','两分钟？！我突破防线都要五分钟，你怎么做到的？？？',3,'battle_duration',{maxDuration:120,...R('challenge',4,'adventure')}),
  q('cq12','首领猎手','累计击败15次BOSS。','今天要「特殊照顾」哪位呢？',15,'boss_defeated',{cumulativeKey:'totalBossDefeats',...R('challenge',5,'boss',{items:[{id:CARD_EGG_IDS[4],count:1},{id:QUEST_ITEM_IDS.reverse,count:2}]})}),
  q('cq13','技能大师','累计释放500次技能。','',500,'skill_cast',{cumulativeKey:'totalSkillCasts',...R('challenge',4,null)}),
  q('cq14','购物达人','累计购买100次商品。','',100,'shop_buy',{cumulativeKey:'totalShopBuys',...R('challenge',4,null)}),
  q('cq15','转盘老手','累计参与50次大转盘。','',50,'lucky_wheel',{cumulativeKey:'totalWheelSpins',...R('challenge',4,null)}),
  q('cq16','社交达人','累计添加10名好友。','',10,'friend_add',{cumulativeKey:'totalFriendAdds',...R('challenge',3,null)}),
  q('cq17','合作先锋','累计完成30场合作战斗。','',30,'coop_battle_complete',{cumulativeKey:'totalCoopBattles',...R('challenge',3,null)}),
  q('cq18','公会成员','累计加入1次公会。','',1,'guild_join',{cumulativeKey:'totalGuildJoins',gold:800,...R('challenge',2,null)}),
  q('cq19','勤奋学徒','累计学习20次技能。','',20,'skill_learn',{cumulativeKey:'totalSkillLearns',...R('challenge',3,null)}),
  q('cq20','冒险常客','累计成功通关60个野外冒险关卡。','',60,'adventure_complete',{cumulativeKey:'totalAdventures',...R('challenge',4,null)}),
];

const QUEST_GROUPS={
  main:MAIN_QUESTS,
  side:SIDE_QUESTS,
  // 日常任务禁止出现添加好友目标；好友类任务只保留在支线「好友问候」。
  daily:DAILY_QUESTS.filter((quest)=>quest.event!=='friend_add'),
  weekly:WEEKLY_QUESTS,
  achievement:ACHIEVEMENT_QUESTS,
  challenge:CHALLENGE_QUESTS,
};

const CATEGORIES=[
  {id:'main',label:'主线任务',subtitle:'新手手册 → 双线推进 → 悲伤密林'},
  {id:'side',label:'支线任务',subtitle:'强化、制造、加工与游行商人'},
  {id:'daily',label:'日常任务',subtitle:'当天随手做'},
  {id:'weekly',label:'周常任务',subtitle:'一周慢慢完成'},
  {id:'achievement',label:'成就',subtitle:'长期记录'},
  {id:'challenge',label:'挑战',subtitle:'BOSS和高难条件'},
  {id:'level',label:'等级奖励',subtitle:'每级一份成长补给'},
];

/**
 * 2026-10-09（二轮）：
 *  - 等级奖励**恢复到之前的「每级一份成长补给」**（QuestRewardBalance.levelReward，Lv1~50）。
 *  - 但**去掉技能书**：明确「不要给技能」，所以过滤 skillBook* 类道具（Lv.40 原本发技能书·攻击）。
 *  - 曾经短暂上线的「10 档固定金币」已改为支线委托（LEVEL_TIER_GOLD_SIDE_ROWS）。
 */
const SKILL_ITEM_IDS = new Set([
  QUEST_ITEM_IDS.skillBookAttack,
  QUEST_ITEM_IDS.skillBookDefense,
  QUEST_ITEM_IDS.skillBookSupport,
].filter((value) => value != null));

const stripSkillRewards = (reward) => ({
  ...reward,
  items: (reward.items ?? []).filter((row) => !SKILL_ITEM_IDS.has(Number(row.id))),
});

const LEVEL_REWARDS = Array.from(
  { length: MAX_PLAYER_LEVEL },
  (_, index) => stripSkillRewards(levelReward(index + 1)),
);

for(const [category,quests] of Object.entries(QUEST_GROUPS)){
  quests.forEach((quest)=>Object.assign(quest,balanceQuestReward(quest,category)));
  if(category==='daily') limitDailyPowderTotals(quests);
}

// 2026-10-23：前置引用体检 —— 2026-10-09 重写时海底神殿挑战写成了旧目录的 'mf01'，
// questComplete() 对不存在的任务返回 true，导致这 5 条从开局就可见（链路上的静默断点）。
// 这里在模块加载时把死引用登记进 CATALOG_PROBLEMS，验证脚本断言它为空，以后同类问题会直接报出来。
const requirementIdsOf = (requires) => (!requires ? [] : (Array.isArray(requires) ? requires : [requires]));
(()=>{
  for(const [category,quests] of Object.entries(QUEST_GROUPS)){
    const owned=new Set(quests.map((quest)=>String(quest.id)));
    const mainIds=new Set(QUEST_GROUPS.main.map((quest)=>String(quest.id)));
    for(const quest of quests){
      for(const id of requirementIdsOf(quest.requires)){
        if(!owned.has(String(id))) CATALOG_PROBLEMS.push(`requires:${category}:${quest.id}->${id}`);
      }
      for(const id of requirementIdsOf(quest.requiresMain)){
        if(!mainIds.has(String(id))) CATALOG_PROBLEMS.push(`requiresMain:${category}:${quest.id}->${id}`);
      }
    }
  }
})();

export {QUEST_GROUPS,ACHIEVEMENT_QUESTS,CATEGORIES,LEVEL_REWARDS};

export function findQuestReward(category,questId){
  const entries=category==='level'?LEVEL_REWARDS:QUEST_GROUPS[category];
  return entries?.find(entry=>String(entry.id)===String(questId))??null;
}
