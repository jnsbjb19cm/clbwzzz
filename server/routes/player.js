import { Router } from 'express';
import { normalizeCraftQuality } from '../../src/core/constants.js';
import { db, getPlayerSnapshot, withTransaction } from '../database.js';
import { requireAuth } from '../middleware/auth.js';
import { getCardInventoryHandler, putCardInventoryHandler } from './cardInventoryPersistence20260906.js';
import { refillCollectibleCardsHandler } from './cardInventoryRefill20260907.js';
import { containsBlockedWord, randomFallbackNickname, validateNickname } from '../../src/core/ContentFilter.js';

export const playerRouter = Router();
playerRouter.use(requireAuth);

/** 改名卡道具 ID（商城 1 金币）。与 src/data/functionalItems.json / ShopView SHOP_ITEMS 保持一致。 */
export const RENAME_CARD_ITEM_ID = 98;

function clampInt(value, min, max) {
  const n = Number(value);
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, Math.round(n)));
}

playerRouter.get('/snapshot', async (req, res) => {
  const snapshot = await getPlayerSnapshot(req.user.id);
  if (!snapshot) return res.status(404).json({ message: '玩家数据不存在' });
  return res.json(snapshot);
});

playerRouter.get('/card-inventory', getCardInventoryHandler);
playerRouter.put('/card-inventory', putCardInventoryHandler);
playerRouter.post('/card-inventory/refill-collectibles', refillCollectibleCardsHandler);

playerRouter.put('/settings', async (req, res) => {
  const musicVolume = clampInt(req.body.musicVolume, 0, 100);
  const effectVolume = clampInt(req.body.effectVolume, 0, 100);
  const showCardName = req.body.showCardName ? 1 : 0;
  await db.run(`
    UPDATE player_settings
    SET music_volume=?, effect_volume=?, show_card_name=?
    WHERE user_id=?
  `, [musicVolume, effectVolume, showCardName, req.user.id]);
  return res.json({ ok: true, settings: { musicVolume, effectVolume, showCardName: Boolean(showCardName) } });
});

playerRouter.put('/profile', async (req, res) => {
  const nickname = String(req.body.nickname || '').trim();
  const check = validateNickname(nickname);
  if (!check.ok) return res.status(400).json({ message: check.message });
  await db.run(`
    UPDATE player_profiles SET nickname=?, updated_at=CURRENT_TIMESTAMP WHERE user_id=?
  `, [check.value, req.user.id]);
  return res.json({ ok: true, nickname: check.value });
});

/**
 * 2026-09-11：改名。
 *  - 当前昵称违规（需要整改）→ 免费改，随便改成什么合规名都行；
 *  - 正常玩家改名 → 必须消耗 1 张改名卡（道具 98，商城 1 金币）；
 *  - 新昵称一律过内容过滤，违规直接拒绝。
 */
playerRouter.post('/rename', async (req, res) => {
  const nickname = String(req.body?.nickname || '').trim();
  const check = validateNickname(nickname);
  if (!check.ok) return res.status(400).json({ message: check.message });

  const current = await db.get('SELECT nickname FROM player_profiles WHERE user_id=?', [req.user.id]);
  const moderationFree = containsBlockedWord(current?.nickname || '');

  try {
    const result = await withTransaction(async (conn) => {
      if (!moderationFree) {
        const row = await conn.get(
          'SELECT count, is_bound AS isBound FROM player_items WHERE user_id=? AND item_id=? AND count>0 ORDER BY is_bound ASC LIMIT 1',
          [req.user.id, RENAME_CARD_ITEM_ID],
        );
        if (!row) throw new Error('缺少改名卡（可在商城用 1 金币购买）');
        const next = Number(row.count) - 1;
        if (next > 0) {
          await conn.run(
            'UPDATE player_items SET count=? WHERE user_id=? AND item_id=? AND is_bound=?',
            [next, req.user.id, RENAME_CARD_ITEM_ID, row.isBound ? 1 : 0],
          );
        } else {
          await conn.run(
            'DELETE FROM player_items WHERE user_id=? AND item_id=? AND is_bound=?',
            [req.user.id, RENAME_CARD_ITEM_ID, row.isBound ? 1 : 0],
          );
        }
      }
      await conn.run(
        'UPDATE player_profiles SET nickname=?, updated_at=CURRENT_TIMESTAMP WHERE user_id=?',
        [check.value, req.user.id],
      );
      return { consumedCard: !moderationFree };
    });
    return res.json({ ok: true, nickname: check.value, ...result, snapshot: await getPlayerSnapshot(req.user.id) });
  } catch (error) {
    return res.status(400).json({ message: error?.message || '改名失败' });
  }
});

/** 违规昵称兜底：改名接口外的直接兜底（把当前昵称改成「违规昵称+随机字符」）。 */
playerRouter.post('/moderation/nickname-fallback', async (req, res) => {
  const current = await db.get('SELECT nickname FROM player_profiles WHERE user_id=?', [req.user.id]);
  if (!containsBlockedWord(current?.nickname || '')) {
    return res.status(400).json({ message: '当前昵称不违规，无需强制改名' });
  }
  const fallback = randomFallbackNickname();
  await db.run(
    'UPDATE player_profiles SET nickname=?, updated_at=CURRENT_TIMESTAMP WHERE user_id=?',
    [fallback, req.user.id],
  );
  return res.json({ ok: true, nickname: fallback, snapshot: await getPlayerSnapshot(req.user.id) });
});

// 组名 <-> 编号：0=默认，1~3=战团1~3（数据库里两个字段同时维护，兼容旧数据）
const DECK_GROUP_NAMES = { default: 0, team1: 1, team2: 2, team3: 3 };
const DECK_GROUP_BY_NO = { 0: 'default', 1: 'team1', 2: 'team2', 3: 'team3' };

function resolveDeckGroup(body = {}) {
  const rawGroup = typeof body.group === 'string' ? body.group.trim().toLowerCase() : '';
  if (rawGroup in DECK_GROUP_NAMES) return { group: rawGroup, deckNo: DECK_GROUP_NAMES[rawGroup] };
  const deckNo = clampInt(body.deckNo, 0, 3);
  return { group: DECK_GROUP_BY_NO[deckNo], deckNo };
}

playerRouter.put('/selected-deck', async (req, res) => {
  // 2026-09-11：允许"默认"组（deckNo=0 / group=default）。
  // selected_deck_no 的约束仍是 1~3，所以默认组沿用旧值 1；权威值看 selected_deck_group。
  const { group, deckNo } = resolveDeckGroup(req.body);
  const legacyNo = deckNo >= 1 && deckNo <= 3 ? deckNo : 1;
  await db.run(`
    UPDATE player_profiles
    SET selected_deck_no=?, selected_deck_group=?, updated_at=CURRENT_TIMESTAMP
    WHERE user_id=?
  `, [legacyNo, group, req.user.id]);
  return res.json({ ok: true, deckNo, group });
});

playerRouter.put('/decks/:deckNo', async (req, res) => {
  // 0=默认组，1~3=战团1~3
  const deckNo = clampInt(req.params.deckNo, 0, 3);
  const rawCards = Array.isArray(req.body.cards) ? req.body.cards : [];
  // 2026-10-11（：「是不是入数据库有问题？」）：以前只存 card_id，品质/星级全丢，
  // 于是任何一次从库里回读都会把玩家选的实例换成"第一张同 id"（反复出现的「选 a 进 b」）。
  // 现在接受 {cardId, craftQuality, strengthLv}（也兼容纯 id），把实例一起入库。
  const entries = rawCards.map((raw) => ({
    cardId: Number(raw?.cardId ?? raw),
    craftQuality: normalizeCraftQuality(raw?.craftQuality ?? raw?.craft_quality),
    strengthLv: Math.max(0, Math.min(12, Number(raw?.strengthLv ?? raw?.strength_lv ?? raw?.star ?? 0) || 0)),
  })).filter((entry) => Number.isInteger(entry.cardId) && entry.cardId > 0);
  const cards = entries.map((entry) => entry.cardId);
  if (cards.length > 10) {
    return res.status(400).json({ message: '战团最多包含10张卡牌' });
  }
  if (new Set(cards).size !== cards.length) {
    return res.status(400).json({ message: '同一战团中不能重复卡牌' });
  }

  const ownedRows = await db.all('SELECT card_id FROM player_cards WHERE user_id=?', [req.user.id]);
  const owned = new Set(ownedRows.map((r) => r.card_id));
  if (cards.some((cardId) => !owned.has(cardId))) {
    return res.status(403).json({ message: '战团中包含未拥有的卡牌' });
  }

  const deck = await db.get('SELECT id FROM player_decks WHERE user_id=? AND deck_no=?', [req.user.id, deckNo]);
  if (!deck) return res.status(404).json({ message: '战团不存在' });

  await withTransaction(async (conn) => {
    await conn.run('DELETE FROM deck_cards WHERE deck_id=?', [deck.id]);
    for (let index = 0; index < cards.length; index += 1) {
      const entry = entries[index] ?? { cardId: cards[index], craftQuality: 2, strengthLv: 0 };
      await conn.run(
        'INSERT INTO deck_cards(deck_id,slot_index,card_id,craft_quality,strength_lv) VALUES(?,?,?,?,?)',
        [deck.id, index, entry.cardId, normalizeCraftQuality(entry.craftQuality), entry.strengthLv ?? 0],
      );
    }
  });
  return res.json({ ok: true, deckNo, cards, entries });
});

playerRouter.post('/stage-result', async (req, res) => {
  const stageId = String(req.body.stageId || '').trim();
  if (Number(stageId) >= 10000 || stageId.startsWith('boss_')) return res.status(400).json({ ok: false, error: '新冒险与 BOSS 进度仅由联机战斗结算' });
  const won = Boolean(req.body.won);
  const drops = Array.isArray(req.body.drops) ? req.body.drops : [];
  if (!won) return res.json({ ok: true, recorded: false });
  if (!stageId && !drops.length) return res.json({ ok: true, recorded: false });

  let honorGain = 0;
  let clearCount = 0;
  let newBestTime = 0;
  if (stageId) {
    const durationMs = clampInt(req.body.durationMs, 0, 3_600_000);
    const bestStars = clampInt(req.body.bestStars ?? 1, 0, 3);
    const existing = await db.get(
      'SELECT * FROM player_stage_progress WHERE user_id=? AND stage_id=?',
      [req.user.id, stageId],
    );
    clearCount = (existing?.clear_count ?? 0) + 1;
    newBestTime = existing?.best_time_ms
      ? Math.min(Number(existing.best_time_ms), durationMs)
      : durationMs;
    const newBestStars = Math.max(Number(existing?.best_stars ?? 0), bestStars);

    if (existing) {
      await db.run(`
        UPDATE player_stage_progress
        SET cleared=1, clear_count=?, best_stars=?, best_time_ms=?, updated_at=CURRENT_TIMESTAMP
        WHERE user_id=? AND stage_id=?
      `, [clearCount, newBestStars, newBestTime, req.user.id, stageId]);
    } else {
      await db.run(`
        INSERT INTO player_stage_progress(user_id,stage_id,cleared,best_stars,clear_count,best_time_ms)
        VALUES(?,?,1,?,?,?)
      `, [req.user.id, stageId, newBestStars, clearCount, newBestTime]);
    }

    honorGain = existing ? 10 : 50;
    await db.run(`UPDATE player_profiles SET honor=honor+?, updated_at=CURRENT_TIMESTAMP WHERE user_id=?`, [honorGain, req.user.id]);
  }

  if (drops.length) {
    await withTransaction(async (conn) => {
      for (const drop of drops) {
        const itemId = Number(drop?.itemId);
        const count = clampInt(Number(drop?.count) || 1, 1, 99);
        if (!Number.isInteger(itemId) || itemId <= 0) continue;
        const existing = await conn.get(
          'SELECT * FROM player_items WHERE user_id=? AND item_id=? AND is_bound=0',
          [req.user.id, itemId],
        );
        if (existing) {
          await conn.run('UPDATE player_items SET count=count+? WHERE user_id=? AND item_id=? AND is_bound=0', [count, req.user.id, itemId]);
        } else {
          await conn.run('INSERT INTO player_items(user_id,item_id,count,is_bound) VALUES(?,?,?,0)', [req.user.id, itemId, count]);
        }
      }
    });
  }

  return res.json({ ok: true, recorded: true, clearCount, bestTimeMs: newBestTime, honorGain });
});

playerRouter.post('/migration/local-snapshot', async (req, res) => {
  const alreadyHasProgress = await db.get(`
    SELECT level, exp, gold, diamond FROM player_profiles WHERE user_id=?
  `, [req.user.id]);
  const isFresh = alreadyHasProgress && alreadyHasProgress.level === 1 && alreadyHasProgress.exp === 0 && alreadyHasProgress.gold === 12800 && alreadyHasProgress.diamond === 50;
  if (!isFresh) {
    return res.status(409).json({ message: '服务器已有正式数据，不能再次导入本地存档' });
  }

  const profile = req.body?.profile ?? {};
  const cards = Array.isArray(req.body?.cardInventory?.cards) ? req.body.cardInventory.cards : [];
  const decks = Array.isArray(req.body?.decks) ? req.body.decks : [];
  const settings = req.body?.settings ?? {};

  await withTransaction(async (conn) => {
    await conn.run(`
      UPDATE player_profiles
      SET level=?, exp=?, hp=?, gold=?, diamond=?, honor=?, arena=?, updated_at=CURRENT_TIMESTAMP
      WHERE user_id=?
    `, [
      clampInt(profile.level, 1, 999),
      clampInt(profile.exp, 0, 2_000_000_000),
      clampInt(profile.hp, 0, 2_000_000_000),
      clampInt(profile.gold, 0, 2_000_000_000),
      clampInt(profile.gem ?? profile.diamond, 0, 2_000_000_000),
      clampInt(profile.honor, 0, 2_000_000_000),
      clampInt(profile.arena, 0, 2_000_000_000),
      req.user.id,
    ]);

    await conn.run(`
      UPDATE player_settings SET music_volume=?, effect_volume=?, show_card_name=? WHERE user_id=?
    `, [
      clampInt(settings.musicVolume, 0, 100),
      clampInt(settings.effectVolume, 0, 100),
      settings.showCardName === false ? 0 : 1,
      req.user.id,
    ]);

    if (cards.length) {
      await conn.run('DELETE FROM player_cards WHERE user_id=?', [req.user.id]);
      for (let index = 0; index < Math.min(cards.length, 500); index += 1) {
        const card = cards[index];
        const cardId = Number(card?.cardId);
        // 2026-10-11（：「被动技能不要计入卡牌好吗？补卡的时候也不补这些技能」）：
        // 技能卡（id >= 500，含被动技能）不是"卡牌"——客户端 isCollectible() 也要求 id < 500。
        // 老本地存档里混进来的技能卡，导入时直接丢掉，不再进 player_cards。
        if (!Number.isInteger(cardId) || cardId <= 0 || cardId >= 500) continue;
        const slotIndex = Number.isInteger(card.slotIndex) ? card.slotIndex : index;
        await conn.run(
          'INSERT INTO player_cards(user_id,slot_index,card_id,star,craft_quality) VALUES(?,?,?,?,?)',
          [
            req.user.id,
            slotIndex,
            cardId,
            clampInt(card.star ?? card.strengthLv, 0, 12),
            normalizeCraftQuality(card.craftQuality),
          ],
        );
      }
      await conn.run('UPDATE player_card_bags SET slot_count=? WHERE user_id=?', [
        clampInt(req.body?.cardInventory?.slotCount, 1, 500),
        req.user.id,
      ]);
    }

    for (const entry of decks.slice(0, 3)) {
      const deckNo = clampInt(entry.deckNo, 1, 3);
      const deck = await conn.get('SELECT id FROM player_decks WHERE user_id=? AND deck_no=?', [req.user.id, deckNo]);
      if (!deck) continue;
      const deckEntries = Array.isArray(entry.cards)
        ? entry.cards.map((c) => ({
          cardId: Number(c?.cardId ?? c),
          craftQuality: normalizeCraftQuality(c?.craftQuality ?? c?.craft_quality),
          strengthLv: Math.max(0, Math.min(12, Number(c?.strengthLv ?? c?.strength_lv ?? c?.star ?? 0) || 0)),
        })).filter((e) => Number.isInteger(e.cardId) && e.cardId > 0)
        : [];
      const deckCards = deckEntries.map((e) => e.cardId);
      if (!deckCards.length || deckCards.length > 10 || new Set(deckCards).size !== deckCards.length) continue;
      await conn.run('DELETE FROM deck_cards WHERE deck_id=?', [deck.id]);
      for (let index = 0; index < deckEntries.length; index += 1) {
        // 2026-10-11：这里以前也只写 card_id（第二处漏网），品质/星级同样要入库。
        await conn.run(
          'INSERT INTO deck_cards(deck_id,slot_index,card_id,craft_quality,strength_lv) VALUES(?,?,?,?,?)',
          [deck.id, index, deckEntries[index].cardId, deckEntries[index].craftQuality, deckEntries[index].strengthLv],
        );
      }
    }
  });

  return res.json({ ok: true, snapshot: await getPlayerSnapshot(req.user.id) });
});
