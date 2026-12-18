import { STARTER_DECK } from '../battle/BattleConfig.js';
import { isCraftableCard, sanitizeCustomCardName, normalizeCraftQuality, MAX_BALANCE_STARS } from './constants.js';

const DEFAULT_SLOT_COUNT = 200;
export const CARD_INVENTORY_STORAGE_KEY = 'clbwz_card_inventory_v1';
const STORAGE_KEY = CARD_INVENTORY_STORAGE_KEY;

const STARTER_EXTRA = [5, 6, 8, 12, 13, 20, 21, 23, 24, 26, 27, 28, 30, 31, 32, 33, 35, 36, 37, 38];

const EXPAND_STEPS = Array.from({ length: 15 }, (_, i) => {
  const slots = DEFAULT_SLOT_COUNT + (i + 1) * 20;
  return { slots, cost: 10 + i * 4 };
});
const MAX_SLOT_COUNT = EXPAND_STEPS.at(-1)?.slots ?? DEFAULT_SLOT_COUNT;

function normalizePowderSpent(value) {
  if (!value || typeof value !== 'object') return {};
  const out = {};
  for (const [id, count] of Object.entries(value)) {
    const itemId = Number(id);
    const amount = Math.max(0, Math.floor(Number(count) || 0));
    if (Number.isInteger(itemId) && itemId > 0 && amount > 0) out[itemId] = amount;
  }
  return out;
}

function normalizeAttributeRoll(value) {
  if (!value || typeof value !== 'object') return null;
  return {
    atk: Math.max(-20, Math.min(20, Number(value.atk) || 0)),
    hp: Math.max(-20, Math.min(20, Number(value.hp) || 0)),
    cd: Math.max(-20, Math.min(20, Number(value.cd) || 0)),
  };
}

function normalizeSlot(slot) {
  if (!slot) return null;
  const cardId = Number(slot.cardId);
  if (!Number.isInteger(cardId) || cardId <= 0) return null;
  const cq = slot.craftQuality;
  const star = Math.max(0, Math.min(MAX_BALANCE_STARS, Number(slot.star ?? slot.strengthLv) || 0));
  const customName = sanitizeCustomCardName(slot.customName);
  return {
    ...slot,
    cardId,
    star,
    strengthLv: star,
    craftQuality: normalizeCraftQuality(cq),
    exp: Math.max(0, Math.floor(Number(slot.exp) || 0)),
    customName: customName || null,
    awakened: Boolean(slot.awakened),
    attributeRoll: normalizeAttributeRoll(slot.attributeRoll),
    powderSpent: normalizePowderSpent(slot.powderSpent),
    // 2026-10-09：体验卡到期时间戳（0 = 永久卡）。
    expiresAt: Math.max(0, Math.floor(Number(slot.expiresAt) || 0)),
  };
}

export class CardInventoryStore {
  constructor(cardDb) {
    this.cardDb = cardDb;
    this.state = this.load();
    if (this.state.__purgedUnreleased || this.state.__starsCapped) {
      delete this.state.__purgedUnreleased;
      delete this.state.__starsCapped;
      this.save();   // 清理结果/超12星降级立即持久化
    }
  }

  load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed.slots)) {
          let starsCapped = false;
          parsed.slots = parsed.slots.map((slot) => {
            const rawStar = Number(slot?.star ?? slot?.strengthLv) || 0;
            if (rawStar > MAX_BALANCE_STARS) starsCapped = true;
            return normalizeSlot(slot);
          });
          if (starsCapped) parsed.__starsCapped = true;
          // 2026-10-12 一次性清理：把"服务端不认的卡"（未开放卡，如 126 怪物冷萃机）剔除。
          // ⚠ 必须把格子置为 null，**不能删除**：战团保存的是槽位索引，删除会让后面整体前移、战团错位。
          let purged = 0;
          parsed.slots = parsed.slots.map((slot) => {
            if (!slot) return null;
            const card = this.cardDb?.getById?.(slot.cardId);
            if (card?.isCollectible?.()) return slot;
            purged += 1;
            return null;
          });
          // 2026-10-12 同一根源的另一半：战团里存的是"卡牌指纹（含 cardId）"，
          // 只清背包不够 —— 非法卡（如 126）还留在战团数据里，
          // 于是保存战团时服务端返回：{"message":"战团中包含未拥有的卡牌"}（player.js:160）
          // 这里把战团存档里的非法条目一并置空（保持数组长度与槽位对应，不做删除）。
          const deckKeys = [
            'battle_deck_v2', 'battle_deck_v2_team1', 'battle_deck_v2_team2', 'battle_deck_v2_team3',
            'battle_deck_ids', 'clbwz_room_decks_v4',
          ];
          let deckFixed = 0;
          const cardOk = (id) => Boolean(this.cardDb?.getById?.(Number(id))?.isCollectible?.());
          for (const key of deckKeys) {
            try {
              const deckRaw = localStorage.getItem(key);
              if (!deckRaw) continue;
              const deckParsed = JSON.parse(deckRaw);
              if (!Array.isArray(deckParsed)) continue;   // 结构不认识的键一律不动（安全）
              const deckCleaned = deckParsed.map((entry) => {
                if (entry == null) return null;
                const id = Array.isArray(entry) ? entry[0] : (entry.cardId ?? entry.card_id ?? entry);
                if (cardOk(id)) return entry;
                deckFixed += 1;
                return null;
              });
              if (JSON.stringify(deckCleaned) !== JSON.stringify(deckParsed)) {
                localStorage.setItem(key, JSON.stringify(deckCleaned));
              }
            } catch { /* 单个键解析失败不影响其它键 */ }
          }
          if (deckFixed > 0) console.warn('[card-inventory] 已清理战团存档里的非法卡 ' + deckFixed + ' 处');
          if (purged > 0) {
            parsed.__purgedUnreleased = true;
            console.warn('[card-inventory] 已清理 ' + purged + ' 个不可拥有的卡槽（未开放卡/机制卡）');
          }
          const savedCount = Number(parsed.slotCount);
          parsed.slotCount = Math.max(
            DEFAULT_SLOT_COUNT,
            Number.isInteger(savedCount) ? Math.min(savedCount, MAX_SLOT_COUNT) : 0,
            parsed.slots.length,
          );
          while (parsed.slots.length < parsed.slotCount) parsed.slots.push(null);
          if (parsed.slots.length > parsed.slotCount) parsed.slots.length = parsed.slotCount;
          return parsed;
        }
      }
    } catch {
      /* ignore */
    }
    return this.createDefault();
  }

  createDefault() {
    const slotCount = DEFAULT_SLOT_COUNT;
    const slots = Array.from({ length: slotCount }, () => null);
    const seen = new Set();
    let idx = 0;
    for (const id of [...STARTER_DECK, ...STARTER_EXTRA]) {
      if (seen.has(id) || idx >= slotCount) continue;
      const card = this.cardDb.getById(id);
      if (!card?.isCollectible()) continue;
      seen.add(id);
      slots[idx++] = normalizeSlot({ cardId: id, star: 0, strengthLv: 0, craftQuality: 1 });
    }
    return { slotCount, slots };
  }

  save() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
  }

  reset() {
    this.state = this.createDefault();
    this.save();
  }

  getSlotCount() { return this.state.slotCount; }
  getSlots() { return this.state.slots; }
  getUsedCount() { return this.state.slots.filter(Boolean).length; }
  getFreeSlots() { return this.state.slots.filter((s) => !s).length; }
  hasSpaceForCard(count = 1) { return this.getFreeSlots() >= count; }

  getOwnershipMap() {
    const map = new Map();
    for (const slot of this.state.slots) {
      if (!slot) continue;
      map.set(slot.cardId, (map.get(slot.cardId) ?? 0) + 1);
    }
    return map;
  }

  getOwnedCardIds() { return [...this.getOwnershipMap().keys()]; }
  ownsCard(cardId) { return (this.getOwnershipMap().get(Number(cardId)) ?? 0) > 0; }

  findFirstInstance(cardId) {
    const id = Number(cardId);
    const idx = this.state.slots.findIndex((s) => s?.cardId === id);
    return idx >= 0 ? { index: idx, slot: this.state.slots[idx] } : null;
  }

  updateSlot(index, patch) {
    if (!Number.isInteger(index) || !patch || typeof patch !== 'object') return false;
    const slot = this.state.slots[index];
    if (!slot) return false;
    const next = normalizeSlot({ ...slot, ...patch });
    if (!next) return false;
    this.state.slots[index] = next;
    this.save();
    return true;
  }

  addCard(cardId, star = 0, opts = {}) {
    const id = Number(cardId);
    const card = this.cardDb.getById(id);
    if (!card?.isInventoryCard?.()) return { ok: false, error: '无效卡牌' };
    const empty = this.state.slots.findIndex((s) => !s);
    if (empty < 0) return { ok: false, error: '卡牌背包已满' };
    const normalizedStar = Math.max(0, Math.min(MAX_BALANCE_STARS, Number(star ?? opts.strengthLv) || 0));
    this.state.slots[empty] = normalizeSlot({
      cardId: id,
      star: normalizedStar,
      strengthLv: normalizedStar,
      craftQuality: opts.craftQuality ?? 1,
      exp: opts.exp ?? 0,
      customName: opts.customName ?? null,
      awakened: opts.awakened ?? false,
      attributeRoll: opts.attributeRoll ?? null,
      powderSpent: opts.powderSpent ?? {},
      expiresAt: Math.max(0, Math.floor(Number(opts.expiresAt) || 0)),
    });
    this.save();
    return { ok: true, index: empty };
  }

  /** 2026-10-09：体验卡到期判定（expiresAt=0 表示永久卡）。 */
  isSlotExpired(slot) {
    const expiresAt = Math.max(0, Number(slot?.expiresAt) || 0);
    return expiresAt > 0 && expiresAt <= Date.now();
  }

  /** 清掉已过期的体验卡，返回清掉的张数（读卡牌背包/进战斗前调用）。 */
  sweepExpired() {
    let removed = 0;
    for (let index = 0; index < this.state.slots.length; index += 1) {
      const slot = this.state.slots[index];
      if (slot && this.isSlotExpired(slot)) { this.state.slots[index] = null; removed += 1; }
    }
    if (removed) this.save();
    return removed;
  }

  /** 体验卡剩余天数（永久卡返回 0）。 */
  trialDaysLeft(slot) {
    const expiresAt = Math.max(0, Number(slot?.expiresAt) || 0);
    if (expiresAt <= 0) return 0;
    return Math.max(0, Math.ceil((expiresAt - Date.now()) / 86400000));
  }

  /**
   * 2026-10-10（要求）：新号试玩只给「花生射手 + 核桃卫兵」两张卡。
   * 原来空背包时会直接发**全部可收集卡**（还带 5 品质 / 2 强化），现在改走本方法。
   */
  grantStarterCards() {
    const STARTER_CARD_IDS = [1, 2]; // 1 = 花生射手，2 = 核桃卫兵
    let added = 0;
    const owned = new Set(this.getOwnedCardIds());
    for (const cardId of STARTER_CARD_IDS) {
      if (owned.has(cardId)) continue;
      const res = this.addCard(cardId, 0, { craftQuality: 1 });
      if (res?.ok) {
        added += 1;
        owned.add(cardId);
      }
    }
    return { ok: true, added, total: this.getUsedCount() };
  }

  /**
   * 2026-10-12：用**服务端权威快照**覆盖本地卡牌。
   *
   * 为什么必须有：DeckInventoryAuthorityFix20260907.js 在服务端补卡成功后调用
   *   if (typeof store.applyServerSnapshot === 'function') store.applyServerSnapshot(snapshot)
   * 但本类此前**没有这个方法** ✗ -> 判断永远为 false -> 服务端的权威卡表从未应用回客户端。
   * 结果：客户端本地膨胀到 ~94 张，服务端 player_cards 只有 2~32 张，
   *       保存战团时服务端返回 {"message":"战团中包含未拥有的卡牌"}（player.js:160）。
   * 现在补齐：以服务端为准重建槽位（槽位索引优先用 slotIndex，缺失则按顺序）。
   */
  applyServerSnapshot(snapshot) {
    const cards = Array.isArray(snapshot?.cards) ? snapshot.cards : null;
    if (!cards) return false;
    const slotCount = Math.max(DEFAULT_SLOT_COUNT, Number(snapshot?.slotCount) || 0, cards.length);
    const slots = new Array(slotCount).fill(null);
    cards.forEach((entry, i) => {
      const cardId = Number(entry?.cardId ?? entry);
      if (!Number.isInteger(cardId) || cardId <= 0) return;
      const rawIndex = Number(entry?.slotIndex ?? entry?.slot_index);
      const idx = Number.isInteger(rawIndex) && rawIndex >= 0 ? rawIndex : i;
      if (idx >= slotCount) return;
      slots[idx] = normalizeSlot({
        ...entry,
        cardId,
        star: Number(entry?.star ?? entry?.strengthLv ?? 0) || 0,
        strengthLv: Number(entry?.strengthLv ?? entry?.star ?? 0) || 0,
        craftQuality: Number(entry?.craftQuality ?? entry?.craft_quality ?? 1) || 1,
      });
    });
    this.state = { slotCount, slots };
    this.save();
    return true;
  }

  grantAllCollectibleCards() {
    const owned = new Set(this.getOwnedCardIds());
    let added = 0;
    let skipped = 0;
    for (const card of this.cardDb.getCollectibleCards()) {
      const copies = owned.has(card.id) ? 0 : 1;
      for (let i = 0; i < copies; i++) {
        const res = this.addCard(card.id, 2, { craftQuality: 5 });
        if (res.ok) {
          added++;
          owned.add(card.id);
        } else {
          skipped++;
          break;
        }
      }
      if (skipped) break;
    }
    return { ok: true, added, skipped, total: this.getUsedCount() };
  }

  removeAt(index) {
    if (!Number.isInteger(index)) return false;
    if (!this.state.slots[index]) return false;
    this.state.slots[index] = null;
    this.save();
    return true;
  }

  getExpandInfo() {
    const next = EXPAND_STEPS.find((s) => s.slots > this.state.slotCount);
    if (!next) return null;
    return { nextSlots: next.slots, gemCost: next.cost };
  }

  expand() {
    const info = this.getExpandInfo();
    if (!info) return { ok: false, error: '已达上限' };
    this.state.slotCount = info.nextSlots;
    while (this.state.slots.length < info.nextSlots) this.state.slots.push(null);
    this.save();
    return { ok: true, gemCost: info.gemCost, slotCount: info.nextSlots };
  }

  getCraftableInBag() {
    return this.state.slots
      .map((slot, index) => ({ slot, index }))
      .filter(({ slot }) => slot && isCraftableCard(this.cardDb.getById(slot.cardId)));
  }

  organize(mode = 'level') {
    if (this._cardActionPending || this._cardRefillPending) {
      return { ok: false, error: '卡牌正在保存，请稍后再整理' };
    }
    // 2026-10-11：整理会重排 slots，任何"背包下标"都会错位（报告的「选 a 进 b」）
    // → 先留一份旧顺序，末尾据此算出「旧下标 → 新下标」映射。
    this._slotsBeforeOrganize = [...this.state.slots];
    const filled = this.state.slots.filter(Boolean);
    filled.sort((a, b) => {
      const ca = this.cardDb.getById(a.cardId);
      const cb = this.cardDb.getById(b.cardId);
      if (!ca || !cb) return 0;
      const levelA = Number(ca.quality) || 0;
      const levelB = Number(cb.quality) || 0;
      const cqA = a.craftQuality ?? 1;
      const cqB = b.craftQuality ?? 1;
      const stA = a.strengthLv ?? 0;
      const stB = b.strengthLv ?? 0;
      if (mode === 'star') {
        if (stB !== stA) return stB - stA;
        if (levelB !== levelA) return levelB - levelA;
        if (cqB !== cqA) return cqB - cqA;
        return ca.id - cb.id;
      }
      if (mode === 'id') {
        return ca.id - cb.id;
      }
      // level（默认）：等级 → 底座品质 → 星级 → ID
      if (levelB !== levelA) return levelB - levelA;
      if (cqB !== cqA) return cqB - cqA;
      if (stB !== stA) return stB - stA;
      return ca.id - cb.id;
    });
    const n = this.state.slotCount;
    // 2026-10-11（：「拥有同类型多个卡牌，选择卡牌 a 进入游戏，带进去的却是另外的卡牌 b」）：
    // **根因就在这里** —— 整理会把 state.slots 的元素换位置，而卡组/房间/战斗保存的都是
    // 「背包下标」；下标错位就指到别的卡上（同类型卡尤其明显）。
    // 所以这里先算出「旧下标 → 新下标」映射并暴露（lastOrganizeRemap），
    // 再派发事件，让持有下标的调用方自己修正。
    const before = Array.isArray(this._slotsBeforeOrganize) ? this._slotsBeforeOrganize : null;
    const remap = new Map();
    if (before) {
      filled.forEach((slot, newIndex) => {
        const oldIndex = before.indexOf(slot);
        if (oldIndex >= 0) remap.set(oldIndex, newIndex);
      });
    }
    this.lastOrganizeRemap = remap;
    this.state.slots = [...filled, ...Array(Math.max(0, n - filled.length)).fill(null)];
    this.save({ slotOrder: [...remap].map(([fromSlotIndex, toSlotIndex]) => ({ fromSlotIndex, toSlotIndex })) });
    try {
      globalThis.dispatchEvent?.(new CustomEvent('clbwz:card-slots-reordered', { detail: { remap, mode } }));
    } catch { /* 非浏览器环境忽略 */ }
    return { ok: true, count: filled.length, mode, remap };
  }
}
