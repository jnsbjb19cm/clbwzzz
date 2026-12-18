import { db, getPlayerSnapshot, withTransaction, whenDatabaseReady } from '../database.js';
import { normalizeCraftQuality, MAX_BALANCE_STARS } from '../../src/core/constants.js';

const MIN_SLOTS = 200;
const MAX_SLOTS = 500;
const MAX_CARDS = 500;

function clampCardStar(value) {
  return Math.max(0, Math.min(MAX_BALANCE_STARS, Math.floor(Number(value) || 0)));
}

// 2026-10-07：这里原来是裸的模块顶层 await db.run(建表) —— 数据库连不上时
// 模块加载失败会让整个进程在 listen 之前退出（反向代理全站 502）。
// 改用 whenDatabaseReady：数据库正常时行为不变，不可用时只记日志、等恢复后补建。
await whenDatabaseReady(`
  CREATE TABLE IF NOT EXISTS player_card_instance_state (
    user_id BIGINT NOT NULL,
    slot_index INTEGER NOT NULL,
    state_json TEXT NOT NULL,
    PRIMARY KEY(user_id, slot_index)
  )
`, 'player_card_instance_state');

function safeJsonParse(value) {
  try {
    const parsed = JSON.parse(String(value || '{}'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function normalizeAttributeRoll(value) {
  if (!value || typeof value !== 'object') return null;
  return {
    atk: Math.max(-20, Math.min(20, Number(value.atk) || 0)),
    hp: Math.max(-20, Math.min(20, Number(value.hp) || 0)),
    cd: Math.max(-20, Math.min(20, Number(value.cd) || 0)),
  };
}

function normalizePowderSpent(value) {
  if (!value || typeof value !== 'object') return {};
  const out = {};
  for (const [rawId, rawCount] of Object.entries(value)) {
    const itemId = Number(rawId);
    const count = Math.max(0, Math.min(999999, Math.floor(Number(rawCount) || 0)));
    if (Number.isInteger(itemId) && itemId > 0 && count > 0) out[itemId] = count;
  }
  return out;
}

function normalizeLearnedSkill(value) {
  const skill = String(value || '').trim().slice(0, 64);
  return skill || null;
}

function normalizeCard(raw, slotCount) {
  const slotIndex = Math.floor(Number(raw?.slotIndex));
  const cardId = Math.floor(Number(raw?.cardId));
  if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= slotCount) return null;
  if (!Number.isInteger(cardId) || cardId <= 0) return null;
  return {
    slotIndex,
    cardId,
    star: clampCardStar(raw?.star),
    craftQuality: normalizeCraftQuality(raw?.craftQuality),
    exp: Math.max(0, Math.min(2147483647, Math.floor(Number(raw?.exp) || 0))),
    customName: String(raw?.customName || '').trim().slice(0, 24) || null,
    awakened: Boolean(raw?.awakened),
    learnedSkill: normalizeLearnedSkill(raw?.learnedSkill),
    attributeRoll: normalizeAttributeRoll(raw?.attributeRoll),
    powderSpent: normalizePowderSpent(raw?.powderSpent),
    // 2026-10-09：体验卡到期时间戳（0 = 永久卡）。
    expiresAt: Math.max(0, Math.floor(Number(raw?.expiresAt) || 0)),
  };
}

function multiset(values) {
  const map = new Map();
  for (const value of values) map.set(value, (map.get(value) ?? 0) + 1);
  return map;
}

function sameCardCollection(left, right) {
  if (left.length !== right.length) return false;
  const a = multiset(left);
  const b = multiset(right);
  if (a.size !== b.size) return false;
  for (const [id, count] of a) if (b.get(id) !== count) return false;
  return true;
}

async function readInstanceRows(userId, conn = db) {
  const rows = await conn.all(`
    SELECT pc.slot_index AS slotIndex, pc.card_id AS cardId, pc.star,
           pc.craft_quality AS craftQuality, ps.state_json AS stateJson
    FROM player_cards pc
    LEFT JOIN player_card_instance_state ps
      ON ps.user_id=pc.user_id AND ps.slot_index=pc.slot_index
    WHERE pc.user_id=?
    ORDER BY pc.slot_index
  `, [userId]);
  return rows.map((row) => ({
    slotIndex: Number(row.slotIndex),
    cardId: Number(row.cardId),
    star: clampCardStar(row.star),
    craftQuality: normalizeCraftQuality(row.craftQuality),
    extra: safeJsonParse(row.stateJson),
  }));
}

export async function readCardInventory(userId, base = null) {
  const snapshot = base ?? await getPlayerSnapshot(userId);
  if (!snapshot) return null;
  const extras = await db.all(`
    SELECT slot_index AS slotIndex, state_json AS stateJson
    FROM player_card_instance_state
    WHERE user_id=?
  `, [userId]);
  const stateBySlot = new Map(extras.map((row) => [Number(row.slotIndex), safeJsonParse(row.stateJson)]));
  const cards = snapshot.cardInventory.cards.map((card) => {
    const extra = stateBySlot.get(Number(card.slotIndex)) ?? {};
    return {
      ...card,
      star: clampCardStar(card.star),
      exp: Math.max(0, Math.floor(Number(extra.exp) || 0)),
      customName: String(extra.customName || '').trim().slice(0, 24) || null,
      awakened: Boolean(extra.awakened),
      learnedSkill: normalizeLearnedSkill(extra.learnedSkill),
      attributeRoll: normalizeAttributeRoll(extra.attributeRoll),
      powderSpent: normalizePowderSpent(extra.powderSpent),
      bound: Boolean(extra.bound),
      expiresAt: Math.max(0, Math.floor(Number(extra.expiresAt) || 0)),
    };
  }).filter((card) => !card.expiresAt || card.expiresAt > Date.now()); // 2026-10-09：过期体验卡不再下发
  return { slotCount: snapshot.cardInventory.slotCount, cards };
}

export async function getCardInventoryHandler(req, res) {
  const cardInventory = await readCardInventory(req.user.id);
  if (!cardInventory) return res.status(404).json({ message: '玩家数据不存在' });
  return res.json(cardInventory);
}

export async function putCardInventoryHandler(req, res) {
  const slotCount = Math.max(MIN_SLOTS, Math.min(MAX_SLOTS, Math.floor(Number(req.body?.slotCount) || MIN_SLOTS)));
  if (!Array.isArray(req.body?.cards) || req.body.cards.length > MAX_CARDS) {
    return res.status(400).json({ message: '卡牌背包数据无效' });
  }

  const cards = req.body.cards.map((card) => normalizeCard(card, slotCount));
  if (cards.some((card) => !card)) return res.status(400).json({ message: '卡牌数据无效' });
  if (new Set(cards.map((card) => card.slotIndex)).size !== cards.length) {
    return res.status(400).json({ message: '卡牌槽位重复' });
  }

  const slotOrder = req.body?.slotOrder;
  if (slotOrder !== undefined && (!Array.isArray(slotOrder) || slotOrder.length !== cards.length
    || new Set(slotOrder.map(entry => entry?.fromSlotIndex)).size !== cards.length
    || new Set(slotOrder.map(entry => entry?.toSlotIndex)).size !== cards.length
    || slotOrder.some(entry => !Number.isInteger(entry?.fromSlotIndex) || entry.fromSlotIndex < 0 || entry.fromSlotIndex >= MAX_SLOTS
      || !cards.some(card => card.slotIndex === entry?.toSlotIndex)))) {
    return res.status(400).json({ message: '卡牌排序映射无效，请刷新后重试' });
  }
  const sourceByDestination = new Map((slotOrder ?? []).map(entry => [entry.toSlotIndex, entry.fromSlotIndex]));
  try {
  await withTransaction(async (conn) => {
  // Serialize inventory reorder/refill/item mutations for this account on MySQL
  // too; a transaction alone does not lock a preceding ordinary SELECT.
  await conn.run('UPDATE player_card_bags SET slot_count=slot_count WHERE user_id=?', [req.user.id]);
  // Read and validate within the write transaction: a concurrent refill must
  // never be erased by a snapshot captured before the transaction started.
  const currentInstances = await readInstanceRows(req.user.id, conn);
  if (!sameCardCollection(currentInstances.map((row) => row.cardId), cards.map((card) => card.cardId))) {
    throw new Error('卡牌列表已变化，请刷新后重试；新增或移除必须通过掉落、打造或合成系统完成');
  }

  const unused = new Set(currentInstances.map((_, index) => index));
  const authoritativeCards = cards.map((card) => {
    if (slotOrder) {
      const server = currentInstances.find(row => row.slotIndex === sourceByDestination.get(card.slotIndex));
      if (!server || server.cardId !== card.cardId) throw new Error('卡牌位置已变化，请刷新后重新排序');
      return {
        ...normalizeCard({ ...server.extra, ...server, slotIndex: card.slotIndex }, slotCount),
        bound: Boolean(server.extra.bound),
        extraState: server.extra,
      };
    }
    let matchIndex = currentInstances.findIndex((row, index) => (
      unused.has(index) && row.slotIndex === card.slotIndex && row.cardId === card.cardId
    ));
    if (matchIndex < 0) {
      matchIndex = currentInstances.findIndex((row, index) => unused.has(index) && row.cardId === card.cardId);
    }
    if (matchIndex < 0) throw new Error('卡牌实例匹配失败');
    unused.delete(matchIndex);
    const server = currentInstances[matchIndex];
    return {
      ...card,
      star: server.star,
      craftQuality: server.craftQuality,
      learnedSkill: normalizeLearnedSkill(server.extra.learnedSkill),
      powderSpent: normalizePowderSpent(server.extra.powderSpent),
      bound: Boolean(server.extra.bound),
      // 2026-10-09：体验卡到期时间以服务端存的为准（客户端漏传也不会变成永久卡）。
      expiresAt: Math.max(0, Math.floor(Number(server.extra.expiresAt) || 0)),
    };
  });

    await conn.run('DELETE FROM player_cards WHERE user_id=?', [req.user.id]);
    await conn.run('DELETE FROM player_card_instance_state WHERE user_id=?', [req.user.id]);
    for (const card of authoritativeCards) {
      await conn.run(
        'INSERT INTO player_cards(user_id,slot_index,card_id,star,craft_quality) VALUES(?,?,?,?,?)',
        [req.user.id, card.slotIndex, card.cardId, card.star, card.craftQuality],
      );
      await conn.run(
        'INSERT INTO player_card_instance_state(user_id,slot_index,state_json) VALUES(?,?,?)',
        [req.user.id, card.slotIndex, JSON.stringify({
          ...card.extraState,
          exp: card.exp,
          customName: card.customName,
          awakened: card.awakened,
          learnedSkill: card.learnedSkill,
          attributeRoll: card.attributeRoll,
          powderSpent: card.powderSpent,
          bound: card.bound,
          // 2026-10-09：体验卡到期时间，持久化到实例 state_json。
          expiresAt: card.expiresAt,
        })],
      );
    }
    await conn.run('UPDATE player_card_bags SET slot_count=? WHERE user_id=?', [slotCount, req.user.id]);
  });
  } catch (error) {
    return res.status(409).json({ message: error?.message || '卡牌保存失败，请刷新后重试' });
  }

  return res.json(await readCardInventory(req.user.id));
}
