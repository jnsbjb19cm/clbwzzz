import { findQuestReward } from '../../src/data/QuestCatalog.js';
import { questClaimStorageId, questPeriodKey } from '../../src/data/QuestPeriods.js';
import { Router } from 'express';
import { db, withTransaction } from '../database.js';
import { requireAuth } from '../middleware/auth.js';
import { grantPlayerExp } from '../../src/core/PlayerProgression.js';
import { readPlayerItems20260908 } from '../domain/playerInventoryAuthority20260908.js';
import { readCardInventory } from './cardInventoryPersistence20260906.js';
import { fairTaskCount } from './activityCenterAuthority20261215.js';
import { ensureTable as ensureStateTable } from './playerStateDocument20260908.js';
import { guildBoard, readQuestState } from './guildOrders.js';
import { guildOrders, guildBoxes } from '../../src/data/GuildOrders.js';
import { requirementsMet } from '../../src/battle/QuestProgressRules.js';

export const questRewardAuthorityRouter20260908 = Router();
questRewardAuthorityRouter20260908.use(requireAuth);

const CATEGORIES = new Set(['main', 'side', 'daily', 'weekly', 'achievement', 'challenge', 'level']);
const MAX_REWARD_CURRENCY = 2_000_000;
const MAX_REWARD_EXP = 2_000_000;
const MAX_ITEM_COUNT = 9999;
let readyPromise = null;

async function ensureClaimTable() {
  if (!readyPromise) {
    readyPromise = db.run(`CREATE TABLE IF NOT EXISTS player_quest_reward_claims (
      user_id BIGINT NOT NULL,
      category VARCHAR(32) NOT NULL,
      quest_id VARCHAR(128) NOT NULL,
      claimed_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY(user_id, category, quest_id)
    )`).catch((error) => {
      readyPromise = null;
      throw error;
    });
  }
  await readyPromise;
}

function clampInt(value, min, max) {
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
}

function normalizeIdentity(body) {
  const category = String(body?.category || '').trim();
  const questId = String(body?.questId || '').trim().slice(0, 128);
  if (!CATEGORIES.has(category)) throw new Error('任务分类无效');
  if (!questId) throw new Error('任务ID无效');
  return { category, questId };
}

function normalizeReward(raw) {
  const reward = raw && typeof raw === 'object' ? raw : {};
  // 2026-10-09：卡片奖励支持制作品质（{id, craftQuality}）——「精良的寒冰椰子」这类。
  const cards = Array.isArray(reward.cards)
    ? reward.cards.map((entry) => {
      const id = Math.floor(Number(entry?.id ?? entry));
      if (!Number.isInteger(id) || id <= 0 || id >= 500) return null;
      return { id, craftQuality: clampInt(entry?.craftQuality ?? 1, 1, 5) };
    }).filter(Boolean).slice(0, 20)
    : [];
  const items = Array.isArray(reward.items)
    ? reward.items.map((entry) => ({
      itemId: Number(entry?.id ?? entry?.itemId),
      count: clampInt(entry?.count ?? 1, 1, MAX_ITEM_COUNT),
    })).filter((entry) => Number.isInteger(entry.itemId) && entry.itemId > 0).slice(0, 50)
    : [];
  return {
    gold: clampInt(reward.gold, 0, MAX_REWARD_CURRENCY),
    diamond: clampInt(reward.gem ?? reward.diamond, 0, MAX_REWARD_CURRENCY),
    honor: clampInt(reward.honor, 0, MAX_REWARD_CURRENCY),
    exp: clampInt(reward.exp, 0, MAX_REWARD_EXP),
    cards,
    items,
  };
}

async function addItem(conn, userId, itemId, count) {
  const row = await conn.get(
    'SELECT count FROM player_items WHERE user_id=? AND item_id=? AND is_bound=0',
    [userId, itemId],
  );
  if (row) {
    await conn.run(
      'UPDATE player_items SET count=count+? WHERE user_id=? AND item_id=? AND is_bound=0',
      [count, userId, itemId],
    );
  } else {
    await conn.run(
      'INSERT INTO player_items(user_id,item_id,count,is_bound) VALUES(?,?,?,0)',
      [userId, itemId, count],
    );
  }
}

// 兑换/提交类任务：按非绑定优先、绑定兜底的顺序扣除，确保材料真的从背包消失。
async function consumeQuestItems(conn, userId, consumeItems) {
  const consume = Array.isArray(consumeItems) ? consumeItems : [];
  for (const entry of consume) {
    const itemId = Number(entry?.id ?? entry?.itemId);
    const need = Math.max(0, Math.floor(Number(entry?.count) || 0));
    if (!Number.isInteger(itemId) || itemId <= 0 || !need) continue;
    const rows = await conn.all(`
      SELECT is_bound AS isBound, count
      FROM player_items
      WHERE user_id=? AND item_id=? AND count>0
      ORDER BY is_bound ASC
    `, [userId, itemId]);
    const total = rows.reduce((sum, row) => sum + Math.max(0, Number(row.count) || 0), 0);
    if (total < need) throw new Error('提交的材料不够，先去打够再来');
    let left = need;
    for (const row of rows) {
      if (left <= 0) break;
      const bound = Number(row.isBound) ? 1 : 0;
      const have = Math.max(0, Number(row.count) || 0);
      const take = Math.min(left, have);
      if (have - take > 0) {
        await conn.run(
          'UPDATE player_items SET count=? WHERE user_id=? AND item_id=? AND is_bound=?',
          [have - take, userId, itemId, bound],
        );
      } else {
        await conn.run(
          'DELETE FROM player_items WHERE user_id=? AND item_id=? AND is_bound=?',
          [userId, itemId, bound],
        );
      }
      left -= take;
    }
    if (left > 0) throw new Error('提交的材料不够，先去打够再来');
    const afterRows = await conn.all(
      'SELECT count FROM player_items WHERE user_id=? AND item_id=?',
      [userId, itemId],
    );
    const after = afterRows.reduce((sum, row) => sum + Math.max(0, Number(row.count) || 0), 0);
    if (after > total - need) throw new Error('材料扣除失败，请重试');
  }
}

async function addCard(conn, userId, cardId, craftQuality = 1) {
  const bag = await conn.get('SELECT slot_count AS slotCount FROM player_card_bags WHERE user_id=?', [userId]);
  const slotCount = Math.max(1, Math.min(500, Number(bag?.slotCount) || 200));
  const rows = await conn.all('SELECT slot_index AS slotIndex FROM player_cards WHERE user_id=?', [userId]);
  const occupied = new Set(rows.map((row) => Number(row.slotIndex)));
  let slotIndex = -1;
  for (let index = 0; index < slotCount; index += 1) {
    if (!occupied.has(index)) { slotIndex = index; break; }
  }
  if (slotIndex < 0) throw new Error('卡牌背包已满，任务奖励未领取');
  await conn.run(
    'INSERT INTO player_cards(user_id,slot_index,card_id,star,craft_quality) VALUES(?,?,?,?,?)',
    [userId, slotIndex, cardId, 0, clampInt(craftQuality, 2, 5)],
  );
}

async function readProfile(userId) {
  return db.get(`
    SELECT user_id AS userId, nickname, level, exp, hp, gold,
           diamond, honor, arena, selected_deck_no AS selectedDeckNo
    FROM player_profiles WHERE user_id=?
  `, [userId]);
}

const ARMOR_QUEST_CARD_FIX_MARKER = 'sq29_card76_20261217';

/**
 * 2026-12-17：修复「铠甲的研发」此前漏发带刀中尉(76)。
 * 对已经领取过 sq29 的老账号做一次性补发：只在卡包有空位时发卡并写标记；
 * 卡包满时本次跳过，下次打开任务面板再尝试。
 */
async function backfillArmorQuestCard(conn, userId) {
  const claim = await conn.get(
    "SELECT 1 AS claimed FROM player_quest_reward_claims WHERE user_id=? AND category='side' AND quest_id='sq29'",
    [userId],
  );
  if (!claim) return false;
  const done = await conn.get(
    "SELECT 1 AS done FROM player_quest_reward_claims WHERE user_id=? AND category='reward_fix' AND quest_id=?",
    [userId, ARMOR_QUEST_CARD_FIX_MARKER],
  );
  if (done) return false;
  const bag = await conn.get('SELECT slot_count AS slotCount FROM player_card_bags WHERE user_id=?', [userId]);
  const slotCount = Math.max(1, Math.min(500, Number(bag?.slotCount) || 200));
  const rows = await conn.all('SELECT slot_index AS slotIndex FROM player_cards WHERE user_id=?', [userId]);
  const occupied = new Set(rows.map((row) => Number(row.slotIndex)));
  let freeSlot = -1;
  for (let index = 0; index < slotCount; index += 1) {
    if (!occupied.has(index)) { freeSlot = index; break; }
  }
  if (freeSlot < 0) return false;
  await addCard(conn, userId, 76, 1);
  await conn.run(
    'INSERT INTO player_quest_reward_claims(user_id,category,quest_id) VALUES(?,?,?)',
    [userId, 'reward_fix', ARMOR_QUEST_CARD_FIX_MARKER],
  );
  return true;
}

questRewardAuthorityRouter20260908.get('/quests/claimed', async (req, res) => {
  try {
    await ensureClaimTable();
    const userId = Number(req.user.id);
    try {
      await withTransaction(async (conn) => { await backfillArmorQuestCard(conn, userId); });
    } catch { /* 补发失败不影响领取记录读取，下次再试 */ }
    const rows = await db.all(
      "SELECT category, quest_id AS storageId, claimed_at AS claimedAt FROM player_quest_reward_claims WHERE user_id=? AND category<>'reward_fix'",
      [userId],
    );
    const claims = rows.map((row) => {
      const raw = String(row.storageId || '');
      const at = raw.lastIndexOf('@');
      return {
        category: row.category === 'main' && raw === 'mq14' ? 'side' : String(row.category || ''),
        questId: row.category === 'main' && raw === 'mq14' ? 'sq32' : at > 0 ? raw.slice(0, at) : raw,
        period: at > 0 ? raw.slice(at + 1) : 'permanent',
        claimedAt: row.claimedAt,
      };
    });
    return res.json({ ok: true, claims });
  } catch (error) {
    return res.status(400).json({ message: error?.message || '读取领取记录失败' });
  }
});

questRewardAuthorityRouter20260908.post('/quests/guild-board', async (req, res) => {
  try {
    await Promise.all([ensureClaimTable(),ensureStateTable()]);
    const period = questPeriodKey('daily');
    if (req.body?.swap && req.body.period !== period) throw new Error('今天的委托换过了，请重新打开。');
    const board = await withTransaction(conn=>guildBoard(conn,Number(req.user.id),period,req.body?.swap));
    return res.json(board);
  } catch (error) {
    return res.status(400).json({message:error.message});
  }
});

questRewardAuthorityRouter20260908.post('/quests/claim-reward', async (req, res) => {
  const userId = Number(req.user.id);
  try {
    await ensureClaimTable();
    const { category, questId } = normalizeIdentity(req.body);
    const period = questPeriodKey(category);
    // 转盘沿用旧的唯一领奖键，防止切换版本后重复发奖。
    const movedWheel = category === 'side' && questId === 'sq32';
    const storageCategory = movedWheel ? 'main' : category;
    const storageId = movedWheel ? 'mq14' : questClaimStorageId(category, questId);
    if (req.body?.period && req.body.period !== period) throw new Error('任务周期已更新，请刷新任务列表后重试');
    const guildTask = category === 'daily' && questId.startsWith('guild_');
    const definition = guildTask ? [...guildOrders,...guildBoxes].find(q=>q.id===questId) : findQuestReward(category, questId);
    if (!definition) throw new Error('任务不存在');
    if (guildTask || definition.mastery || definition.tactic) await ensureStateTable();
    if (definition.event === 'fair_stamp' && await fairTaskCount(userId,category,period) < definition.goal) {
      throw new Error('游园印章还不够，请先完成活动');
    }
    const reward = normalizeReward(definition);

    await withTransaction(async (conn) => {
      if (guildTask) {
        if (req.body.period !== period) throw new Error('今天的委托已经更新。');
        const board = await guildBoard(conn,userId,period);
        const task = [...board.rows,...board.boxes].find(q=>q.id===questId);
        if (!task || task.done < task.goal) throw new Error('这份委托还没完成。');
      } else if (definition.mastery || definition.tactic) {
        const state = await readQuestState(conn,userId);
        if (!requirementsMet(state,category,definition) || !(state.sideProgress?.[questId] >= definition.goal)) {
          throw new Error('任务进度还没同步，请稍后再试。');
        }
      }
      const existing = await conn.get(
        'SELECT 1 AS claimed FROM player_quest_reward_claims WHERE user_id=? AND category=? AND quest_id=?',
        [userId, storageCategory, storageId],
      );
      // Older releases stored recurring rewards under the permanent task id.
      const legacy = !movedWheel && storageId !== questId ? await conn.get(
        'SELECT claimed_at AS claimedAt FROM player_quest_reward_claims WHERE user_id=? AND category=? AND quest_id=?',
        [userId, category, questId],
      ) : null;
      const legacyDate = typeof legacy?.claimedAt === 'string' && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(legacy.claimedAt) ? legacy.claimedAt.replace(' ', 'T') + 'Z' : legacy?.claimedAt;
      if (existing || (legacyDate && questPeriodKey(category, legacyDate) === period)) {
        throw Object.assign(new Error('该任务奖励已经领取'), {alreadyClaimed:true});
      }

      const profile = await conn.get('SELECT level, exp, gold FROM player_profiles WHERE user_id=?', [userId]);
      if (!profile) throw new Error('玩家数据不存在');
      const requiredLevel = category === 'level' ? definition.lv : definition.event === 'level' ? definition.goal : 0;
      if (Number(profile.level) < Number(requiredLevel)) throw new Error('尚未达到领取等级');
      // 2026-10-09：金币提交类任务 —— 支线10「游行商人」给皮埃尔 9999 金币（不够直接抛错，事务回滚）。
      const consumeGold = Math.max(0, Math.floor(Number(definition.consumeGold) || 0));
      if (consumeGold && Math.max(0, Number(profile.gold) || 0) < consumeGold) {
        throw new Error(`金币不足，需要 ${consumeGold} 金币`);
      }
      // 先扣提交物品，再发金币/经验/卡牌/道具；任何一步失败整个事务回滚。
      await consumeQuestItems(conn, userId, definition.consumeItems);
      const progress = { level: Number(profile.level) || 1, exp: Number(profile.exp) || 0 };
      if (reward.exp > 0) grantPlayerExp(progress, reward.exp);

      await conn.run(`
        UPDATE player_profiles
        SET gold=gold+?-?, diamond=diamond+?, honor=honor+?, level=?, exp=?, updated_at=CURRENT_TIMESTAMP
        WHERE user_id=?
      `, [reward.gold, consumeGold, reward.diamond, reward.honor, progress.level, progress.exp, userId]);

      for (const card of reward.cards) await addCard(conn, userId, card.id, card.craftQuality);
      for (const item of reward.items) await addItem(conn, userId, item.itemId, item.count);

      await conn.run(
        'INSERT INTO player_quest_reward_claims(user_id,category,quest_id) VALUES(?,?,?)',
        [userId, storageCategory, storageId],
      );
      // 新领取的 sq29 已按修复后的奖励拿到带刀中尉，写入补发标记，避免后续再被一次性补发重复发卡。
      if (category === 'side' && questId === 'sq29') {
        const fixDone = await conn.get(
          "SELECT 1 AS done FROM player_quest_reward_claims WHERE user_id=? AND category='reward_fix' AND quest_id=?",
          [userId, ARMOR_QUEST_CARD_FIX_MARKER],
        );
        if (!fixDone) {
          await conn.run(
            'INSERT INTO player_quest_reward_claims(user_id,category,quest_id) VALUES(?,?,?)',
            [userId, 'reward_fix', ARMOR_QUEST_CARD_FIX_MARKER],
          );
        }
      }

      const legacyQuestId = `${category}:${questId}`;
      const legacyProgress = await conn.get('SELECT quest_id FROM player_quests WHERE user_id=? AND quest_id=?', [userId, legacyQuestId]);
      if (legacyProgress) {
        await conn.run('UPDATE player_quests SET claimed=1, updated_at=CURRENT_TIMESTAMP WHERE user_id=? AND quest_id=?', [userId, legacyQuestId]);
      } else {
        await conn.run(
          'INSERT INTO player_quests(user_id,quest_id,progress,claimed) VALUES(?,?,0,1)',
          [userId, legacyQuestId],
        );
      }
    });

    return res.json({
      ok: true,
      profile: await readProfile(userId),
      items: await readPlayerItems20260908(userId),
      cardInventory: await readCardInventory(userId),
    });
  } catch (error) {
    const message = error?.message || '领取任务奖励失败';
    return res.status(error?.alreadyClaimed ? 409 : 400).json({ message, ...(error?.alreadyClaimed ? {alreadyClaimed:true} : {}) });
  }
});
