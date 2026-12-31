export const CARD_EGG_IDS = Object.freeze({ 1: 93, 2: 94, 3: 95, 4: 96, 5: 97 });

export const QUEST_ITEM_IDS = Object.freeze({
  powder: { 1: 10001, 2: 10002, 3: 10003, 4: 10004, 5: 10005 },
  parchment: { 1: 50001, 2: 50002, 3: 50003, 4: 50004 },
  gem: { 1: 50011, 2: 50012, 3: 50013, 4: 50014 },
  charm: { 1: 50021, 2: 50022, 3: 50023, 4: 50024 },
  dna: { 1: 50031, 2: 50032, 3: 50033, 4: 50034 },
  reverse: 50041,
  rerollQuality: 80,
  rerollStat: 81,
  qualityStone: 82,
  skillBookAttack: 84,
  // 2026-10-06：悲伤密林 BOSS 材料（击败对应 BOSS 概率掉落）。任务"以毒攻毒/铠甲的研发/海德的请求/神秘的魔法"用它们做目标。
  bossMaterial: { dot: 53001, gravo: 53002, ice: 53003, forest: 53004 },
  bossSkillBook: 53005,
});

const PARCHMENT_ITEM_IDS = new Set(Object.values(QUEST_ITEM_IDS.parchment));

function clampTier(value, max = 5) {
  return Math.max(1, Math.min(max, Math.floor(Number(value) || 1)));
}

function pushItem(items, id, count = 1) {
  const itemId = Number(id);
  const qty = Math.max(1, Math.floor(Number(count) || 1));
  if (!Number.isFinite(itemId) || itemId <= 0) return;
  const old = items.find((it) => Number(it.id) === itemId);
  if (old) old.count += qty;
  else items.push({ id: itemId, count: qty });
}

const PROFILE_BASE = Object.freeze({
  main_step:       { gold: [420,620,850,1100,1400], exp: [140,210,300,400,520], honor: [0,8,14,20,28], gem: [0,0,0,2,3] },
  main_checkpoint: { gold: [800,1150,1550,2050,2700], exp: [260,380,520,680,860], honor: [10,18,28,40,55], gem: [0,2,3,5,8] },
  main_boss:       { gold: [1400,2100,3000,4100,5400], exp: [420,600,820,1050,1350], honor: [30,45,65,90,120], gem: [3,5,8,12,18] },
  main_final:      { gold: [6500,6500,6500,6500,6500], exp: [1800,1800,1800,1800,1800], honor: [260,260,260,260,260], gem: [50,50,50,50,50] },
  side:            { gold: [320,480,680,900,1200], exp: [90,130,180,240,320], honor: [0,0,8,12,18], gem: [0,0,0,0,2] },
  // 2026-10-06：主线补充（"小水"）任务专用 —— 金币/经验都很轻，主要靠给材料。
  filler:          { gold: [60,90,120,150,190], exp: [40,55,70,90,110], honor: [0,0,4,6,8], gem: [0,0,0,0,1] },
  side_growth:     { gold: [380,560,760,980,1300], exp: [100,150,210,280,360], honor: [0,6,10,16,24], gem: [0,0,0,2,3] },
  side_social:     { gold: [400,600,800,1050,1350], exp: [90,130,180,230,300], honor: [12,20,30,42,58], gem: [0,0,2,3,5] },
  daily:           { gold: [220,280,340,400,460], exp: [55,70,85,100,120], honor: [0,0,0,0,0], gem: [0,0,0,0,0] },
  weekly:          { gold: [1000,1300,1600,2000,2600], exp: [220,280,350,450,580], honor: [15,20,30,40,55], gem: [0,0,2,3,5] },
  achievement:     { gold: [1000,1800,3000,4800,7500], exp: [0,0,0,0,0], honor: [35,65,110,180,300], gem: [3,6,10,18,30] },
  challenge:       { gold: [1200,2000,3200,4800,6800], exp: [300,450,650,900,1200], honor: [35,60,95,145,220], gem: [3,6,10,16,25] },
  challenge_boss:  { gold: [1800,2700,3900,5400,7200], exp: [420,600,820,1080,1400], honor: [55,80,120,170,240], gem: [5,8,12,18,28] },
});

function profileBase(profile, tier) {
  const row = PROFILE_BASE[profile] || PROFILE_BASE.side;
  const i = clampTier(tier) - 1;
  return {
    gold: row.gold[i] || 0,
    exp: row.exp[i] || 0,
    honor: row.honor[i] || 0,
    gem: row.gem[i] || 0,
  };
}

function themedItems(theme, tier, profile) {
  const t = clampTier(tier);
  const mt = clampTier(t, 4);
  const weekly = profile === 'weekly';
  const daily = profile === 'daily';
  const items = [];
  const ids = QUEST_ITEM_IDS;

  // 普通任务只给“一小步”养成资源，不再按数组位置自动发大礼包。
  if (theme === 'adventure') {
    const powderTier = daily ? (t === 2 ? 2 : 1) : t;
    const powderCount = daily ? 1 : (weekly ? 1 + t : 2 + t);
    pushItem(items, ids.powder[powderTier], powderCount);
  } else if (theme === 'strengthen') {
    const powderTier = daily ? (t === 2 ? 2 : 1) : t;
    const powderCount = daily ? 1 : (weekly ? 1 + t : 3 + t * 2);
    pushItem(items, ids.powder[powderTier], powderCount);
    if (t >= 3 && !profile.startsWith('daily') && !weekly) pushItem(items, ids.charm[Math.min(4, t - 1)], 1);
  } else if (theme === 'craft') {
    // 2026-12-17：日常任务不再给羊皮纸，也不再用宝石占位；周常仍只给 1 张羊皮纸。
    if (daily) {
      // 日常卡牌制作不产出羊皮纸/替代宝石
    } else {
      const craftTier = mt;
      pushItem(items, ids.parchment[craftTier], weekly ? 1 : 2);
      pushItem(items, ids.gem[craftTier], weekly ? 2 : 3);
      if (t >= 4) pushItem(items, ids.dna[craftTier], 1);
    }
  } else if (theme === 'material') {
    const sourceTier = Math.max(1, mt - 1);
    if (daily) {
      // 日常材料加工不产出羊皮纸/替代宝石
    } else {
      const amount = weekly ? 3 + t : 5 + t;
      pushItem(items, ids.parchment[sourceTier], weekly ? 1 : amount);
      pushItem(items, ids.gem[sourceTier], amount);
    }
  } else if (theme === 'boss') {
    pushItem(items, ids.dna[mt], weekly ? 1 : 1 + Math.ceil(t / 2));
    pushItem(items, ids.charm[mt], 1);
  } else if (theme === 'collection') {
    // 收集任务不给同类材料，改给强化粉，避免“交材料又返同材料”的空转。
    const powderTier = daily ? (t === 2 ? 2 : 1) : t;
    const powderCount = daily ? 1 : (weekly ? 1 + t : 2 + t);
    pushItem(items, ids.powder[powderTier], powderCount);
  } else if (theme === 'workshop') {
    const powderTier = daily ? (t === 2 ? 2 : 1) : t;
    const powderCount = daily ? 1 : (weekly ? 1 + t : 2 + t);
    pushItem(items, ids.powder[powderTier], powderCount);
    if (!daily) pushItem(items, ids.parchment[mt], weekly ? 1 : 1 + Math.floor(t / 2));
  }

  // 日常只保留轻量补给；周常和大节点才可能给额外物品。
  if (profile === 'daily' && items.length > 1) return items.slice(0, 1);
  return items;
}

function mergeItems(...groups) {
  const out = [];
  for (const group of groups) for (const item of group || []) pushItem(out, item.id, item.count);
  return out;
}

function defaultProfile(category) {
  return ({
    main: 'main_step',
    side: 'side',
    daily: 'daily',
    weekly: 'weekly',
    achievement: 'achievement',
    challenge: 'challenge',
  })[category] || 'side';
}

/**
 * 2026-10-09：卡片奖励支持带制作品质（txt 里「精良的寒冰椰子」「完美的花生射手」）。
 * 兼容两种写法：`12` 或 `{ id: 12, craftQuality: 3 }`。
 */
function normalizeRewardCards(entries) {
  const out = [];
  for (const raw of entries || []) {
    const id = Math.floor(Number(raw?.id ?? raw));
    if (!Number.isInteger(id) || id <= 0) continue;
    const craftQuality = raw && typeof raw === 'object'
      ? Math.max(1, Math.min(5, Math.floor(Number(raw.craftQuality) || 1)))
      : 1;
    out.push(craftQuality > 1 ? { id, craftQuality } : id);
  }
  return out;
}

/** 任务里明确写出的道具奖励：原样采用，不再叠加 profile 主题材料。 */
function exactRewardItems(entries) {
  const out = [];
  for (const raw of entries || []) {
    pushItem(out, raw?.id ?? raw?.itemId, raw?.count ?? 1);
  }
  return out;
}

// Preserve the level-10 tutorial gate and one-off side rewards. Apply this
// once to both fixed and generated rewards, before UI and server read them.
function questExperience(entry, category, amount) {
  if (category === 'main' && /^mq\d+$/.test(entry.id) && Number(entry.id.slice(2)) >= 24) {
    return Math.round(amount * 0.75);
  }
  if (category === 'challenge') return Math.round(amount * 0.8);
  if (category === 'daily' || category === 'weekly') return Math.round(amount * 0.85);
  return amount;
}

export function balanceQuestReward(entry, category) {
  const profile = entry.rewardProfile || defaultProfile(category);
  const tier = clampTier(entry.rewardTier || 1);
  const base = profileBase(profile, tier);
  const theme = entry.rewardTheme || (
    entry.bossId ? 'boss'
      : (entry.event === 'card_strengthen' || entry.event === 'card_strengthen_attempt') ? 'strengthen'
      : entry.event === 'card_craft' ? 'craft'
      : entry.event === 'material_combine' ? 'material'
      : ['adventure_complete','battle_complete','battle_win','battle_nodeath','battle_duration'].includes(entry.event) ? 'adventure'
      : entry.event === 'item_gain' ? 'collection'
      : entry.event === 'card_upgrade' ? 'workshop'
      : null
  );
  // exactReward：任务已按规格写死奖励，写明的金币/道具原样发，经验作为调整前基数，只有完全没写的项回落到 profile 平衡。
  const exact = entry.exactReward === true;
  const themed = themedItems(theme, tier, profile);
  const items = exact && Array.isArray(entry.items)
    ? exactRewardItems(entry.items)
    : mergeItems(themed, entry.items);

  // 2026-12-17：日常任务完全不给羊皮纸；周常只保留极少量（每项最多 1 张）。
  const dailyScope = profile === 'daily' || category === 'daily';
  const weeklyScope = profile === 'weekly' || category === 'weekly';
  if (dailyScope) {
    for (let index = items.length - 1; index >= 0; index -= 1) {
      if (PARCHMENT_ITEM_IDS.has(Number(items[index].id))) items.splice(index, 1);
    }
  } else if (weeklyScope) {
    for (const item of items) {
      if (PARCHMENT_ITEM_IDS.has(Number(item.id))) item.count = 1;
    }
  }

  return {
    ...entry,
    gold: entry.gold ?? base.gold,
    exp: questExperience(entry, category, entry.exp ?? base.exp),
    honor: entry.honor ?? base.honor,
    gem: entry.gem ?? base.gem,
    cards: Array.isArray(entry.cards) ? normalizeRewardCards(entry.cards) : [],
    items,
  };
}

/** Daily powder cap: level1=6, level2=3, level3+=0 (2026-12-17). */
export function limitDailyPowderTotals(quests, { level1 = 6, level2 = 3 } = {}) {
  const groups = { 1: [], 2: [] };
  for (const quest of quests || []) {
    const items = Array.isArray(quest.items) ? quest.items : (quest.items = []);
    for (let index = items.length - 1; index >= 0; index -= 1) {
      const id = Number(items[index]?.id);
      if (id === 10001) groups[1].push({ quest, items, index });
      else if (id === 10002) groups[2].push({ quest, items, index });
      else if (id >= 10003 && id <= 10005) items.splice(index, 1);
    }
  }
  const applyTarget = (entries, target) => {
    for (const entry of entries) entry.items[entry.index].count = 1;
    if (entries.length > target) {
      for (const entry of entries.slice(target)) entry.items.splice(entry.index, 1);
      return;
    }
    let remaining = Math.max(0, target - entries.length);
    for (let i = 0; remaining > 0 && entries.length > 0; i = (i + 1) % entries.length, remaining -= 1) {
      entries[i].items[entries[i].index].count += 1;
    }
  };
  applyTarget(groups[1], Math.max(0, Number(level1) || 0));
  applyTarget(groups[2], Math.max(0, Number(level2) || 0));
  return quests;
}

function levelTier(lv) {
  if (lv <= 10) return 1;
  if (lv <= 20) return 2;
  if (lv <= 30) return 3;
  if (lv <= 40) return 4;
  return 5;
}

// 2026-10-06：等级奖励分散给卡 —— 低等级给低品质卡，高等级给相对高级的卡，**最高不超过 4 级**。
// 每 5 级一张；Lv.50 收官给两张。品质：Lv.5~10 → 1级卡，Lv.15~20 → 2级卡，Lv.25~30 → 3级卡，Lv.35+ → 4级卡。
const LEVEL_CARD_AWARDS = Object.freeze({
  5:  [4],       // 仙人掌（1级）
  10: [7],       // 西瓜太郎（1级）
  15: [15],      // 地刺（2级）
  20: [16],      // 菠萝勇士（2级）
  25: [18],      // 花生神射手（3级）
  30: [22],      // 蒲公英医生（3级）
  35: [32],      // 嗜血稻草人（4级）
  40: [36],      // 蒲公英精灵（4级）
  45: [38],      // 外星哨兵（4级）
  50: [41,43],   // 地道工兵 + 钻地大蒜（4级，收官两张）
});

export function levelReward(lv) {
  const tier = levelTier(lv);
  const mt = clampTier(tier, 4);
  const milestone = lv % 5 === 0;
  const major = lv % 10 === 0;
  const items = [];

  // 每级只给轻量成长补给，避免等级奖励本身压过关卡掉落。
  pushItem(items, QUEST_ITEM_IDS.powder[tier], 2 + tier + (milestone ? 2 : 0));

  if (milestone) {
    const eggTier = lv <= 10 ? 1 : lv <= 20 ? 2 : lv <= 30 ? 3 : lv <= 40 ? 4 : 5;
    pushItem(items, CARD_EGG_IDS[eggTier], lv === 50 ? 2 : 1);
    pushItem(items, QUEST_ITEM_IDS.parchment[mt], 2);
    pushItem(items, QUEST_ITEM_IDS.gem[mt], 3);
  }

  // 十级节点给真正有辨识度的功能道具，而不是继续堆普通材料。
  if (lv === 20) pushItem(items, QUEST_ITEM_IDS.rerollStat, 1);
  if (lv === 30) pushItem(items, QUEST_ITEM_IDS.rerollQuality, 1);
  if (lv === 40) pushItem(items, QUEST_ITEM_IDS.skillBookAttack, 1);
  if (lv === 50) pushItem(items, QUEST_ITEM_IDS.qualityStone, 1);

  return {
    id: `lv${lv}`,
    lv,
    goal: lv,
    name: `等级 ${lv}`,
    desc: `角色达到 Lv.${lv}`,
    story: milestone
      ? `达到 Lv.${lv}。这是一个阶段节点，领取对应的成长补给。`
      : '等级提升后可领取一份基础补给。',
    gold: 180 + lv * 55 + (milestone ? 500 + lv * 20 : 0),
    gem: major ? 8 + Math.floor(lv / 5) : (milestone ? 3 + Math.floor(lv / 10) : 0),
    honor: milestone ? 20 + lv * 2 : 0,
    exp: 0,
    cards: LEVEL_CARD_AWARDS[lv] ? [...LEVEL_CARD_AWARDS[lv]] : [],
    items,
  };
}
