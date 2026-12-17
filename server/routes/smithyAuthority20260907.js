import { announceSmithyResult } from '../socket/SystemAnnouncementService.js';
import { dnaCandidates, selectDna } from '../../src/core/CardDna.js';
import { Router } from 'express';
import { createRequire } from 'node:module';
import { db, getPlayerSnapshot, withTransaction, whenDatabaseReady } from '../database.js';
import { requireAuth } from '../middleware/auth.js';
import { readCardInventory } from './cardInventoryPersistence20260906.js';
import {
  inheritSmithyBinding20260907,
  planBoundFirstConsumption20260907,
} from '../domain/smithyBinding20260907.js';

const require = createRequire(import.meta.url);
const cardJson = require('../../src/data/card.json');
const craftRules = require('../../src/data/craftRules.json');
const craftMaterials = require('../../src/data/craftMaterials.json');
const smithyJson = require('../../src/data/smithy.json');
const pieceReward = require('../../src/data/pieceReward.json');

export const smithyAuthorityRouter20260907 = Router();
smithyAuthorityRouter20260907.use(requireAuth);

const EXPERIENCE_CARD_IDS = new Set([122, 123, 124]);
const REVERSE_CARD_ID = 50041;
const MAX_STAR = 12;   // 第四轮 T1：所有品质统一 12 星
const MAX_STARS_BY_LEVEL = Object.freeze({ 1: 12, 2: 12, 3: 12, 4: 12, 5: 12, 6: 12 });
function clampStar(value) {
  return Math.max(0, Math.min(MAX_STAR, int(value)));
}
function maxStarForCard(card) {
  const level = Math.max(1, Math.min(6, int(card?.card_quality ?? card?.quality) || 5));
  return MAX_STARS_BY_LEVEL[level] ?? MAX_STAR;
}
const MAX_CARD_SLOTS = 500;
const BASE_STAR_RATES = [100, 60, 50, 45, 35, 30, 25, 20, 18, 16, 14, 12];
const CARD_BY_ID = new Map(cardJson.map((raw) => [Number(raw.card_id), raw]));
const PIECE_BY_CARD = new Map(pieceReward.map((raw) => [Number(raw.card_id), raw]));
const LEVEL_CONFIG = new Map(craftMaterials.levels.map((raw) => [Number(raw.level), raw]));
const MATERIAL_ITEMS = new Map(craftMaterials.items.map((raw) => [Number(raw.item_id), raw]));
const STRENGTH_ROWS = smithyJson[0]?.strength ?? [];
// 强化粉(powder)可加工到 5 级；其余材料最高 4 级（level 5 只有 powder）。
const ALLOWED_MATERIAL_TYPES = new Set(['parchment', 'gem', 'charm', 'powder']);

// 2026-10-07：原来是裸的模块顶层 await db.run(建表) —— 数据库不可用时
// 模块加载失败会让进程在 listen 之前退出（全站 502）。改走 whenDatabaseReady。
await whenDatabaseReady(`
  CREATE TABLE IF NOT EXISTS player_smithy_state (
    user_id BIGINT NOT NULL PRIMARY KEY,
    state_json TEXT NOT NULL
  )
`, 'player_smithy_state');

function int(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.trunc(number) : fallback;
}

function cardQuality(card) {
  return Math.max(1, Math.min(5, int(card?.card_quality, 1)));
}

function isCollectible(card) {
  const id = int(card?.card_id);
  return Boolean(card && Number(card.show_card) === 1 && id > 0 && id < 500 && !EXPERIENCE_CARD_IDS.has(id));
}

function isCraftable(card) {
  return isCollectible(card) && cardQuality(card) <= 4;
}

function defaultSmithyState() {
  return {
    craftPity: {},
    // 每张目标卡独立保存：{ count: 连续成功未出完美的次数, guarantee: 下次成功必完美 }
    perfectPity: {},
    star: { failures: {}, pity: {}, protections: {}, escrow: [] },
  };
}

function normalizeSmithyState(raw) {
  const base = defaultSmithyState();
  if (!raw || typeof raw !== 'object') return base;
  const star = raw.star && typeof raw.star === 'object' ? raw.star : {};
  return {
    craftPity: raw.craftPity && typeof raw.craftPity === 'object' ? raw.craftPity : {},
    perfectPity: raw.perfectPity && typeof raw.perfectPity === 'object' ? raw.perfectPity : {},
    star: {
      failures: star.failures && typeof star.failures === 'object' ? star.failures : {},
      pity: star.pity && typeof star.pity === 'object' ? star.pity : {},
      protections: star.protections && typeof star.protections === 'object' ? star.protections : {},
      escrow: Array.isArray(star.escrow) ? star.escrow : [],
    },
  };
}

async function readSmithyState(userId, conn = db) {
  const row = await conn.get('SELECT state_json AS stateJson FROM player_smithy_state WHERE user_id=?', [userId]);
  if (!row?.stateJson) return defaultSmithyState();
  try { return normalizeSmithyState(JSON.parse(row.stateJson)); } catch { return defaultSmithyState(); }
}

async function writeSmithyState(conn, userId, state) {
  const json = JSON.stringify(normalizeSmithyState(state));
  const existing = await conn.get('SELECT user_id AS userId FROM player_smithy_state WHERE user_id=?', [userId]);
  if (existing) await conn.run('UPDATE player_smithy_state SET state_json=? WHERE user_id=?', [json, userId]);
  else await conn.run('INSERT INTO player_smithy_state(user_id,state_json) VALUES(?,?)', [userId, json]);
}

async function itemCount(conn, userId, itemId) {
  const row = await conn.get('SELECT COALESCE(SUM(count),0) AS count FROM player_items WHERE user_id=? AND item_id=?', [userId, itemId]);
  return Math.max(0, int(row?.count));
}

async function consumeItemTracked(conn, userId, itemId, count) {
  const amount = Math.max(0, int(count));
  if (!amount) return { ok: true, usedBound: false };
  const rows = await conn.all(
    'SELECT is_bound AS isBound, count FROM player_items WHERE user_id=? AND item_id=? AND count>0',
    [userId, itemId],
  );
  const plan = planBoundFirstConsumption20260907(rows, amount);
  if (!plan.ok) return { ok: false, usedBound: false };
  for (const step of plan.steps) {
    if (step.remain > 0) {
      await conn.run(
        'UPDATE player_items SET count=? WHERE user_id=? AND item_id=? AND is_bound=?',
        [step.remain, userId, itemId, step.isBound],
      );
    } else {
      await conn.run(
        'DELETE FROM player_items WHERE user_id=? AND item_id=? AND is_bound=?',
        [userId, itemId, step.isBound],
      );
    }
  }
  return { ok: true, usedBound: plan.usedBound };
}

async function consumeItem(conn, userId, itemId, count) {
  return (await consumeItemTracked(conn, userId, itemId, count)).ok;
}

async function addItem(conn, userId, itemId, count, isBound = 0) {
  const amount = Math.max(0, int(count));
  if (!amount) return;
  const bound = isBound ? 1 : 0;
  const existing = await conn.get('SELECT count FROM player_items WHERE user_id=? AND item_id=? AND is_bound=?', [userId, itemId, bound]);
  if (existing) {
    await conn.run('UPDATE player_items SET count=count+? WHERE user_id=? AND item_id=? AND is_bound=?', [amount, userId, itemId, bound]);
  } else {
    await conn.run('INSERT INTO player_items(user_id,item_id,count,is_bound) VALUES(?,?,?,?)', [userId, itemId, amount, bound]);
  }
}

async function readItemSnapshot(userId) {
  const rows = await db.all(`
    SELECT item_id AS itemId, count, is_bound AS bound
    FROM player_items
    WHERE user_id=? AND count>0
    ORDER BY item_id, is_bound DESC
  `, [userId]);
  return rows.map((row) => ({
    itemId: int(row.itemId),
    count: Math.max(0, int(row.count)),
    bound: Boolean(row.bound),
  }));
}

async function cardBagSlotCount(conn, userId) {
  const bag = await conn.get('SELECT slot_count AS slotCount FROM player_card_bags WHERE user_id=?', [userId]);
  return Math.max(200, Math.min(MAX_CARD_SLOTS, int(bag?.slotCount, 200)));
}

async function nextCardSlot(conn, userId) {
  const slotCount = await cardBagSlotCount(conn, userId);
  const rows = await conn.all('SELECT slot_index AS slotIndex FROM player_cards WHERE user_id=? ORDER BY slot_index', [userId]);
  const used = new Set(rows.map((row) => int(row.slotIndex)).filter((index) => index >= 0));
  for (let index = 0; index < slotCount; index += 1) if (!used.has(index)) return index;
  return -1;
}

async function readCardSlot(conn, userId, slotIndex) {
  const row = await conn.get(`
    SELECT pc.slot_index AS slotIndex, pc.card_id AS cardId, pc.star, pc.craft_quality AS craftQuality,
           ps.state_json AS stateJson
    FROM player_cards pc
    LEFT JOIN player_card_instance_state ps ON ps.user_id=pc.user_id AND ps.slot_index=pc.slot_index
    WHERE pc.user_id=? AND pc.slot_index=?
  `, [userId, slotIndex]);
  if (!row) return null;
  let extra = {};
  try { extra = JSON.parse(row.stateJson || '{}') || {}; } catch {}
  return {
    slotIndex: int(row.slotIndex),
    cardId: int(row.cardId),
    star: clampStar(row.star),
    strengthLv: clampStar(row.star),
    craftQuality: Math.max(1, Math.min(5, int(row.craftQuality, 1))),
    exp: Math.max(0, int(extra.exp)),
    customName: extra.customName || null,
    awakened: Boolean(extra.awakened),
    attributeRoll: extra.attributeRoll ?? null,
    powderSpent: extra.powderSpent && typeof extra.powderSpent === 'object' ? extra.powderSpent : {},
    bound: Boolean(extra.bound),
  };
}

async function writeCardExtra(conn, userId, slot) {
  const payload = JSON.stringify({
    exp: Math.max(0, int(slot.exp)),
    customName: slot.customName || null,
    awakened: Boolean(slot.awakened),
    attributeRoll: slot.attributeRoll ?? null,
    powderSpent: slot.powderSpent && typeof slot.powderSpent === 'object' ? slot.powderSpent : {},
    bound: Boolean(slot.bound),
  });
  const existing = await conn.get('SELECT user_id AS userId FROM player_card_instance_state WHERE user_id=? AND slot_index=?', [userId, slot.slotIndex]);
  if (existing) await conn.run('UPDATE player_card_instance_state SET state_json=? WHERE user_id=? AND slot_index=?', [payload, userId, slot.slotIndex]);
  else await conn.run('INSERT INTO player_card_instance_state(user_id,slot_index,state_json) VALUES(?,?,?)', [userId, slot.slotIndex, payload]);
}

async function insertCard(conn, userId, { cardId, star = 0, craftQuality = 2, ...extra }) {
  craftQuality = Math.max(2, Math.min(5, Number(craftQuality) || 2));
  const slotIndex = await nextCardSlot(conn, userId);
  if (slotIndex < 0) throw new Error('卡牌背包已满');
  const card = CARD_BY_ID.get(int(cardId));
  if (!card || (!isCollectible(card) && !EXPERIENCE_CARD_IDS.has(int(cardId)))) throw new Error('无效卡牌');
  const safeStar = Math.max(0, Math.min(MAX_STAR, int(star)));
  const safeCraftQuality = Math.max(1, Math.min(5, int(craftQuality, 1)));
  await conn.run(
    'INSERT INTO player_cards(user_id,slot_index,card_id,star,craft_quality) VALUES(?,?,?,?,?)',
    [userId, slotIndex, int(cardId), safeStar, safeCraftQuality],
  );
  const slot = { slotIndex, cardId: int(cardId), star: safeStar, craftQuality: safeCraftQuality, ...extra };
  await writeCardExtra(conn, userId, slot);
  return slot;
}

async function removeCard(conn, userId, slotIndex) {
  await conn.run('DELETE FROM player_card_instance_state WHERE user_id=? AND slot_index=?', [userId, slotIndex]);
  await conn.run('DELETE FROM player_cards WHERE user_id=? AND slot_index=?', [userId, slotIndex]);
}

async function updateCardStar(conn, userId, slotIndex, star, extraPatch = null) {
  const slot = await readCardSlot(conn, userId, slotIndex);
  if (!slot) throw new Error('卡牌不存在');
  const safeStar = Math.max(0, Math.min(MAX_STAR, int(star)));
  await conn.run('UPDATE player_cards SET star=? WHERE user_id=? AND slot_index=?', [safeStar, userId, slotIndex]);
  slot.star = safeStar;
  slot.strengthLv = safeStar;
  if (extraPatch) Object.assign(slot, extraPatch);
  await writeCardExtra(conn, userId, slot);
  return slot;
}

function randomPick(list, excludeId = null) {
  const filtered = excludeId == null ? list : list.filter((card) => int(card.card_id) !== int(excludeId));
  const pool = filtered.length ? filtered : list;
  return pool.length ? pool[Math.floor(Math.random() * pool.length)] : null;
}

function cloverItemId(level) {
  const base = Number(craftRules.cloverBonus?.itemBaseId) || 60109;
  const lv = Math.max(1, Math.min(4, int(level, 1)));
  return base + lv;
}

function craftOutcomeRates(tier, useClover) {
  let targetRate = Number(tier.targetRate) || 0;
  let ascendRate = Number(tier.ascendRate) || 0;
  let wrongRate = Number(tier.wrongRate) || 0;
  if (useClover) {
    // 2026-10-09：幸运四叶草 —— 升变概率 +5% 绝对（数值见 craftRules.cloverBonus），从「歪」扣除。
    const bonus = Number(craftRules.cloverBonus?.ascendRate) || 0;
    ascendRate += bonus;
    if (wrongRate >= bonus) wrongRate -= bonus;
    else {
      const rest = bonus - wrongRate;
      wrongRate = 0;
      targetRate = Math.max(0, targetRate - rest);
    }
  }
  const total = targetRate + ascendRate + wrongRate;
  if (total > 0 && Math.abs(total - 1) > 1e-9) {
    targetRate /= total;
    ascendRate /= total;
    wrongRate /= total;
  }
  return { targetRate, ascendRate, wrongRate };
}

function rollCraftQuality(useCharm) {
  const mult = useCharm ? 1 + (Number(craftRules.charmBonus?.qualityWeight) || 0) : 1;
  const weights = craftRules.craftQualityWeights.map((entry) => ({
    id: Math.max(1, Math.min(5, int(entry.id, 0) + 1)),
    weight: Number(entry.weight) * (int(entry.id) >= 3 ? mult : 1),
  }));
  const total = weights.reduce((sum, entry) => sum + entry.weight, 0);
  let roll = Math.random() * total;
  for (const entry of weights) {
    roll -= entry.weight;
    if (roll <= 0) return entry.id;
  }
  return 2;
}

function craftQualityName(quality) {
  const id = Math.max(1, Math.min(5, int(quality, 1)));
  const entry = (craftRules.craftQualityWeights ?? []).find(
    (row) => Math.max(1, Math.min(5, int(row.id, 0) + 1)) === id,
  );
  return String(entry?.name || '');
}

async function responseSnapshot(userId, extra = {}) {
  const [cardInventory, snapshot, smithyState, items] = await Promise.all([
    readCardInventory(userId),
    getPlayerSnapshot(userId),
    readSmithyState(userId),
    readItemSnapshot(userId),
  ]);
  return {
    ok: true,
    ...extra,
    cardInventory,
    items,
    profile: snapshot?.profile ?? null,
    smithyState,
  };
}

smithyAuthorityRouter20260907.get('/state', async (req, res) => {
  return res.json(await responseSnapshot(req.user.id));
});

smithyAuthorityRouter20260907.post('/craft', async (req, res) => {
  const userId = req.user.id;
  try {
    const result = await withTransaction(async (conn) => {
      const targetId = int(req.body?.targetCardId);
      const useCharm = Boolean(req.body?.useCharm);
      const useDna = Boolean(req.body?.useDna);
      const useClover = Boolean(req.body?.useClover);
      const target = CARD_BY_ID.get(targetId);
      if (!target || !isCraftable(target)) throw new Error('该卡牌不可制造');
      if (await nextCardSlot(conn, userId) < 0) throw new Error('卡牌背包已满');

      const level = Math.min(4, cardQuality(target));
      const material = LEVEL_CONFIG.get(level);
      const need = craftRules.materialsPerCraft;
      if (!material) throw new Error('制作材料配置不存在');
      if (await itemCount(conn, userId, material.parchment) < int(need.parchment)) throw new Error('羊皮纸不足');
      if (await itemCount(conn, userId, material.gem) < int(need.gem)) throw new Error('宝石不足');
      if (useCharm && await itemCount(conn, userId, material.charm) < 1) throw new Error('保护符不足');
      const dnaCounts = new Map();
      if (useDna) for (const id of dnaCandidates(target)) dnaCounts.set(id, await itemCount(conn, userId, id));
      const dnaItemId = selectDna(target, id => dnaCounts.get(id) || 0, req.body?.dnaItemId);
      if (useDna && !dnaItemId) throw new Error('需要该卡专属DNA或同等级通用DNA');
      if (useClover && await itemCount(conn, userId, cloverItemId(level)) < 1) throw new Error('幸运四叶草不足');

      const state = await readSmithyState(userId, conn);
      const tier = craftRules.tierRules[String(level)];
      let successRate = state.craftPity[String(targetId)] ? 1 : Number(tier.successRate);
      if (useCharm) successRate = Math.min(1, successRate + (Number(craftRules.charmBonus?.successRate) || 0));
      const success = Math.random() < successRate;

      if (!success) {
        if (useCharm) {
          await consumeItemTracked(conn, userId, material.charm, 1);
          await writeSmithyState(conn, userId, state);
          return { result: 'fail_protected', message: '制作失败，保护符已消耗，材料已保留' };
        }
        const parchmentUse = await consumeItemTracked(conn, userId, material.parchment, int(need.parchment));
        const gemUse = await consumeItemTracked(conn, userId, material.gem, int(need.gem));
        const compensateLevel = Math.max(1, level - 1);
        const compensation = LEVEL_CONFIG.get(compensateLevel);
        const compensationBound = inheritSmithyBinding20260907(parchmentUse, gemUse);
        if (compensation) {
          await addItem(conn, userId, compensation.gem, int(craftRules.failureCompensate), compensationBound);
        }
        await writeSmithyState(conn, userId, state);
        return { result: 'fail', message: `制作失败，补偿${compensateLevel}级宝石×${int(craftRules.failureCompensate)}` };
      }

      const parchmentUse = await consumeItemTracked(conn, userId, material.parchment, int(need.parchment));
      const gemUse = await consumeItemTracked(conn, userId, material.gem, int(need.gem));
      const charmUse = useCharm
        ? await consumeItemTracked(conn, userId, material.charm, 1)
        : { ok: true, usedBound: false };
      const dnaUse = useDna
        ? await consumeItemTracked(conn, userId, dnaItemId, 1)
        : { ok: true, usedBound: false };
      // 2026-10-09：四叶草只在制作成功后消耗（只影响升变档，失败不白扣）。
      const cloverUse = useClover
        ? await consumeItemTracked(conn, userId, cloverItemId(level), 1)
        : { ok: true, usedBound: false };
      const outputBound = inheritSmithyBinding20260907(parchmentUse, gemUse, charmUse, dnaUse, cloverUse);

      const rates = craftOutcomeRates(tier, useClover);
      const roll = Math.random();
      let outcome = 'target';
      let resultCard = target;
      let dnaRefunded = false;
      if (rates.ascendRate > 0 && roll < rates.ascendRate) {
        outcome = 'ascend';
        const pool = cardJson.filter((card) => isCollectible(card) && cardQuality(card) === level + 1);
        resultCard = randomPick(pool, targetId) ?? target;
        if (useDna) {
          await addItem(conn, userId, dnaItemId, 1, dnaUse.usedBound);
          dnaRefunded = true;
        }
      } else if (useDna || roll < rates.ascendRate + rates.targetRate) {
        outcome = 'target';
      } else if (rates.wrongRate > 0) {
        outcome = 'wrong';
        const pool = cardJson.filter((card) => isCollectible(card) && cardQuality(card) === level);
        resultCard = randomPick(pool, targetId) ?? target;
      }

      const perfectKey = String(targetId);
      const previousPerfect = state.perfectPity[perfectKey] ?? {};
      let perfectCount = Math.max(0, int(previousPerfect.count));
      let perfectGuarantee = Boolean(previousPerfect.guarantee);
      let craftQuality;
      if (perfectGuarantee) {
        // 30 次保底命中了 3% 精良 → 本次成功必完美
        craftQuality = 5;
        perfectCount = 0;
        perfectGuarantee = false;
      } else if (perfectCount >= 30) {
        // 30 次保底：3% 精良 / 97% 完美
        craftQuality = Math.random() < 0.03 ? 3 : 5;
        if (craftQuality === 3) {
          perfectCount = 0;
          perfectGuarantee = true;
        } else {
          perfectCount = 0;
          perfectGuarantee = false;
        }
      } else {
        craftQuality = rollCraftQuality(useCharm);
        if (craftQuality === 5) {
          perfectCount = 0;
          perfectGuarantee = false;
        } else {
          perfectCount += 1;
        }
      }
      state.perfectPity[perfectKey] = { count: perfectCount, guarantee: perfectGuarantee };
      await insertCard(conn, userId, {
        cardId: int(resultCard.card_id),
        star: 0,
        craftQuality,
        bound: outputBound,
      });
      if (outcome === 'wrong') state.craftPity[String(targetId)] = true;
      else delete state.craftPity[String(targetId)];
      await writeSmithyState(conn, userId, state);
      const label = outcome === 'target' ? '制作成功' : outcome === 'ascend' ? '升变' : '歪了';
      const resultName = String(resultCard.card_name || resultCard.card_id);
      const qualityName = craftQualityName(craftQuality);
      const message = outcome === 'target'
        ? `恭喜您，制作成功出[${qualityName}]的${resultName}${dnaRefunded ? '，DNA已返还' : ''}`
        : `${label}：${resultName}${dnaRefunded ? '，DNA已返还' : ''}`;
      return {
        result: outcome,
        outcome,
        cardId: int(resultCard.card_id),
        cardName: String(resultCard.card_name || ''),
        craftQuality,
        bound: outputBound,
        dnaRefunded,
        message,
      };
    });
    const response = await responseSnapshot(userId, result);
    announceSmithyResult({ ...req.user, nickname: response.profile?.nickname }, result, {
      fromCardName: CARD_BY_ID.get(int(req.body?.targetCardId))?.card_name,
    });
    return res.json(response);
  } catch (error) {
    return res.status(400).json({ message: error?.message || '制造失败' });
  }
});

function starBindingKey(slot) {
  return `${slot.cardId}:${slot.craftQuality ?? 1}`;
}

function powderNeed(card, star) {
  const row = STRENGTH_ROWS[star];
  if (!row) return null;
  const key = `powder_${Math.min(5, Math.max(1, cardQuality(card)))}`;
  const raw = String(row[key] || '');
  const [itemId, count] = raw.split('|').map(Number);
  if (!itemId || !count) return null;
  return { itemId, count };
}

function purgeEscrow(state, now = Date.now()) {
  state.star.escrow = state.star.escrow.filter((entry) => Number(entry?.expiresAt) > now);
}

smithyAuthorityRouter20260907.post('/star-upgrade', async (req, res) => {
  const userId = req.user.id;
  try {
    const result = await withTransaction(async (conn) => {
      const route = req.body?.route === 'duplicate' ? 'duplicate' : 'powder';
      const mainIndex = int(req.body?.mainIndex, -1);
      const subIndices = [...new Set(Array.isArray(req.body?.subIndices) ? req.body.subIndices.map((v) => int(v, -1)) : [])]
        .filter((index) => index >= 0 && index !== mainIndex)
        .slice(0, 5);
      const charmId = req.body?.charmId == null ? null : int(req.body.charmId);
      const main = await readCardSlot(conn, userId, mainIndex);
      if (!main) throw new Error('请先放入主卡');
      const card = CARD_BY_ID.get(main.cardId);
      if (!card) throw new Error('主卡无效');
      const star = Math.max(0, int(main.star));
      const starCap = maxStarForCard(card);
      if (star >= starCap) throw new Error(`已达到${starCap}星上限（${card?.card_quality ?? card?.quality} 级卡）`);

      const subs = [];
      if (route === 'duplicate') {
        if (!subIndices.length) throw new Error('必须放入至少一张同卡、同星级副卡');
        for (const index of subIndices) {
          const slot = await readCardSlot(conn, userId, index);
          if (!slot || slot.cardId !== main.cardId || int(slot.star) !== star) throw new Error('副卡必须与主卡相同，并且星级一致');
          subs.push(slot);
        }
      }

      const state = await readSmithyState(userId, conn);
      purgeEscrow(state);
      const key = starBindingKey(main);
      const baseRate = BASE_STAR_RATES[Math.min(star, BASE_STAR_RATES.length - 1)];
      const count = subs.length;
      const sameCardBonus = star <= 5 ? 50 : 25;
      const formulaBonus = star * count;
      const charmLevel = charmId ? Math.max(1, Math.min(4, charmId - 50020)) : 0;
      if (charmId && (charmId < 50021 || charmId > 50024)) throw new Error('保护符无效');
      if (charmId && await itemCount(conn, userId, charmId) < 1) throw new Error('所选保护符数量不足');
      const storedProtection = state.star.protections[key];
      const storedLevel = Number(storedProtection?.charges) > 0 ? int(storedProtection?.level) : 0;
      const protectionBonus = Math.max(charmLevel, storedLevel) * 5;
      const pityActive = Boolean(state.star.pity[key]);
      let rawRate = baseRate + sameCardBonus * count + formulaBonus + protectionBonus;
      if (pityActive) rawRate *= 2;
      if (star === 0) rawRate = 100;
      const successRate = Math.min(100, rawRate);
      const doubleRate = Math.min(100, Math.max(0, rawRate - 100));

      let consumedBinding = inheritSmithyBinding20260907(main, ...subs);
      if (route === 'powder') {
        const need = powderNeed(card, star);
        if (!need) throw new Error('当前星级没有可用强化粉配置');
        if (await itemCount(conn, userId, need.itemId) < need.count) throw new Error('强化粉不足');
        const powderUse = await consumeItemTracked(conn, userId, need.itemId, need.count);
        consumedBinding = inheritSmithyBinding20260907(consumedBinding, powderUse);
        main.powderSpent = { ...(main.powderSpent ?? {}) };
        main.powderSpent[need.itemId] = (int(main.powderSpent[need.itemId]) || 0) + need.count;
      }

      if (charmId) state.star.protections[key] = { itemId: charmId, level: charmLevel, charges: charmLevel };
      const now = Date.now();
      for (const sub of subs) {
        await removeCard(conn, userId, sub.slotIndex);
        const highTier = Number(sub.craftQuality || 1) >= 4;
        state.star.escrow.push({
          id: `${now}-${sub.slotIndex}-${Math.random().toString(36).slice(2)}`,
          slot: sub,
          consumedAt: now,
          expiresAt: now + (highTier ? 5 : 3) * 24 * 60 * 60 * 1000,
        });
      }

      main.bound = Boolean(consumedBinding);
      await writeCardExtra(conn, userId, main);

      const success = Math.random() * 100 < successRate;
      if (success) {
        const double = doubleRate > 0 && Math.random() * 100 < doubleRate;
        const gain = double ? 2 : 1;
        const nextStar = Math.min(starCap, star + gain);   // 双星奖励同样不越级
        state.star.failures[key] = 0;
        state.star.pity[key] = false;
        const protection = state.star.protections[key];
        if (protection?.itemId && await itemCount(conn, userId, protection.itemId) > 0) {
          const charmUse = await consumeItemTracked(conn, userId, protection.itemId, 1);
          main.bound = inheritSmithyBinding20260907(main, charmUse);
        }
        await updateCardStar(conn, userId, mainIndex, nextStar, {
          powderSpent: main.powderSpent,
          bound: main.bound,
        });
        delete state.star.protections[key];
        await writeSmithyState(conn, userId, state);
        return {
          success: true,
          cardId: main.cardId,
          cardName: String(card.card_name || main.cardId),
          double,
          star: nextStar,
          bound: Boolean(main.bound),
          message: double ? `升变成功，提升至${nextStar}星！` : `升星成功，提升至${nextStar}星！`,
        };
      }

      const failures = int(state.star.failures[key]) + 1;
      state.star.failures[key] = failures;
      if (failures >= 9) state.star.pity[key] = true;
      const protection = state.star.protections[key];
      let dropped = false;
      if (protection?.charges > 0) protection.charges -= 1;
      else if (!state.star.pity[key] && failures % 3 === 0 && star > 0) {
        await updateCardStar(conn, userId, mainIndex, star - 1, {
          powderSpent: main.powderSpent,
          bound: main.bound,
        });
        dropped = true;
      }
      await writeSmithyState(conn, userId, state);
      return {
        success: false,
        failures,
        dropped,
        bound: Boolean(main.bound),
        pityActive: Boolean(state.star.pity[key]),
        message: dropped
          ? `连续失败${failures}次，主卡降低1星；副卡已进入销毁层。`
          : `升星失败(连续${failures}次)；副卡已进入销毁层。`,
      };
    });
    const response = await responseSnapshot(userId, result);
    announceSmithyResult({ ...req.user, nickname: response.profile?.nickname }, result);
    return res.json(response);
  } catch (error) {
    return res.status(400).json({ message: error?.message || '强化失败' });
  }
});

smithyAuthorityRouter20260907.post('/restore-escrow', async (req, res) => {
  const userId = req.user.id;
  try {
    const result = await withTransaction(async (conn) => {
      const entryId = String(req.body?.entryId || '');
      const state = await readSmithyState(userId, conn);
      purgeEscrow(state);
      const index = state.star.escrow.findIndex((entry) => String(entry?.id) === entryId);
      if (index < 0) throw new Error('该副卡已过期或不存在');
      const entry = state.star.escrow[index];
      const reverseCount = Number(entry.slot?.craftQuality || 1) > 4 ? 2 : 1;
      if (await itemCount(conn, userId, REVERSE_CARD_ID) < reverseCount) throw new Error(`逆转卡不足，需要${reverseCount}张`);
      if (await nextCardSlot(conn, userId) < 0) throw new Error('卡牌背包已满');
      const reverseUse = await consumeItemTracked(conn, userId, REVERSE_CARD_ID, reverseCount);
      entry.slot.bound = inheritSmithyBinding20260907(entry.slot, reverseUse);
      await insertCard(conn, userId, entry.slot);
      state.star.escrow.splice(index, 1);
      await writeSmithyState(conn, userId, state);
      return { message: `副卡已还原，消耗逆转卡×${reverseCount}。`, bound: Boolean(entry.slot.bound) };
    });
    return res.json(await responseSnapshot(userId, result));
  } catch (error) {
    return res.status(400).json({ message: error?.message || '还原失败' });
  }
});

smithyAuthorityRouter20260907.post('/decompose', async (req, res) => {
  const userId = req.user.id;
  try {
    const result = await withTransaction(async (conn) => {
      const rawIndices = Array.isArray(req.body?.slotIndices) ? req.body.slotIndices : [req.body?.slotIndex];
      const indices = [...new Set(rawIndices.map((value) => int(value, -1)).filter((value) => value >= 0))];
      if (!indices.length) throw new Error('未选择卡牌');

      const entries = [];
      for (const index of indices) {
        const slot = await readCardSlot(conn, userId, index);
        if (!slot) throw new Error('卡牌不存在');
        const card = CARD_BY_ID.get(slot.cardId);
        if (!card) throw new Error('无效卡牌');
        entries.push({ index, slot, card });
      }

      const rewards = { count: entries.length, gem: 0, gemId: null, parchmentId: null, pieceItemId: null, pieceCount: 0, powderId: null, powderCount: 0 };
      // 多选分解必须从高到低删除，避免前面的删除导致后面的索引位移。
      for (const entry of [...entries].sort((a, b) => b.index - a.index)) {
        const { index, slot, card } = entry;
        const quality = cardQuality(card);
        const base = craftRules.decomposeBase[String(quality)] ?? craftRules.decomposeBase['1'];
        // 2026-10-15 定案（与客户端 CardDecomposeSystem 对齐）：
        //   保底 base.gem（现在 1 个）+ gemExtraChance 概率额外 +1；不再按底座品质无条件/固定 50% 加。
        const extraChance = Math.max(0, Math.min(0.5, Number(base.gemExtraChance) || 0));
        const craftBonus = Math.random() < extraChance ? 1 : 0;
        const materialLevel = Math.min(4, Math.max(1, quality));
        const material = LEVEL_CONFIG.get(materialLevel);
        const piece = PIECE_BY_CARD.get(slot.cardId);
        const bound = Boolean(slot.bound);
        const gem = int(base.gem) + craftBonus;
        const pieceItemId = piece?.item_id ?? null;
        const pieceCount = piece ? Math.max(1, Math.floor(Number(piece.need_num) / 4)) : 0;

        await removeCard(conn, userId, index);
        // 5 级卡（含更高）分解只给 5 级强化粉，不产 5 级羊皮纸/宝石。
        if (quality >= 5) {
          await addItem(conn, userId, 10005, 1, bound);
          rewards.powderId = 10005;
          rewards.powderCount += 1;
          continue;
        }
        if (material?.gem) {
          await addItem(conn, userId, material.gem, gem, bound);
          rewards.gemId = material.gem;
          rewards.gem += gem;
        }
        if (material?.parchment && Math.random() < (Number(base.parchmentChance) || 0)) {
          await addItem(conn, userId, material.parchment, 1, bound);
          rewards.parchmentId = material.parchment;
        }
        if (pieceItemId && pieceCount > 0) {
          await addItem(conn, userId, pieceItemId, pieceCount, bound);
          rewards.pieceItemId = pieceItemId;
          rewards.pieceCount += pieceCount;
        }
      }

      const message = entries.length === 1
        ? `已分解「${String(entries[0].card.card_name || entries[0].slot.cardId)}」`
        : `已分解 ${entries.length} 张卡牌`;
      return { rewards, message };
    });
    return res.json(await responseSnapshot(userId, result));
  } catch (error) {
    return res.status(400).json({ message: error?.message || '分解失败' });
  }
});

smithyAuthorityRouter20260907.post('/material-combine', async (req, res) => {
  const userId = req.user.id;
  try {
    const result = await withTransaction(async (conn) => {
      const type = String(req.body?.type || '');
      const fromLevel = int(req.body?.fromLevel);
      if (!ALLOWED_MATERIAL_TYPES.has(type)) throw new Error('材料类型无效');
      const from = LEVEL_CONFIG.get(fromLevel);
      const to = LEVEL_CONFIG.get(fromLevel + 1);
      if (!from || !to || !from[type] || !to[type]) throw new Error('已达最高等级');
      const ratioTable = craftMaterials.combineRatios?.[type];
      const ratio = Math.max(1, int(ratioTable?.[String(fromLevel)] ?? craftMaterials.combineRatio, 10));
      if (await itemCount(conn, userId, from[type]) < ratio) throw new Error(`需要 ${ratio} 个低级材料`);
      const consumed = await consumeItemTracked(conn, userId, from[type], ratio);
      await addItem(conn, userId, to[type], 1, consumed.usedBound);
      return {
        toLevel: fromLevel + 1,
        itemId: to[type],
        itemName: MATERIAL_ITEMS.get(to[type])?.item_name ?? '',
        bound: consumed.usedBound,
        message: `加工成功：${MATERIAL_ITEMS.get(to[type])?.item_name ?? to[type]}`,
      };
    });
    return res.json(await responseSnapshot(userId, result));
  } catch (error) {
    return res.status(400).json({ message: error?.message || '加工失败' });
  }
});
