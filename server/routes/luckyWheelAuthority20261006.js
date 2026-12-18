/**
 * 幸运大转盘 · 服务端权威（2026-10-06）
 *
 * 为什么放服务端：奖池权重和随机数都必须在这里，客户端只负责画转盘和播动画。
 * 客户端就算改了本地代码，也只能请求"我要抽一次"，中什么由服务端决定。
 *
 * 次数：
 *   · 每天免费 1 次
 *   · 转盘任务每个 +1 次（任务 id 白名单，每个每天只能领一次）
 *   · 服务端硬上限 = 免费 + 任务总数（改客户端也刷不出第 8 次）
 *
 * 发奖：道具 → player_items；卡 → player_cards（star/craft_quality 一起写）；货币 → player_profiles
 */
import { Router } from 'express';
import { createRequire } from 'node:module';
import { pickExactTierCard } from '../../src/core/CardEgg.js';
import { config } from '../config.js';
import { db, withTransaction } from '../database.js';
import { deliverRewardParcel } from '../domain/mailDelivery.js';
import { announceWheelJackpot } from '../socket/SystemAnnouncementService.js';
import { requireAuth } from '../middleware/auth.js';
import {
  DAILY_FREE_SPINS, WHEEL_TASKS, WEIGHT_TOTAL, WHEEL_SPIN_MS,
  pickWheelPrize, resolveWheelPrize,
} from '../../src/data/LuckyWheelPrizes.js';

const require = createRequire(import.meta.url);
const cardRows = require('../../src/data/card.json');
// 只从"可收藏"的卡里抽，避免抽到商店/教具类的特殊卡
const COLLECTIBLE_CARDS = cardRows.filter((row) => Number(row?.show_card) === 1 && Number(row?.card_id) > 0 && Number(row?.card_id) < 1000);

export const luckyWheelAuthorityRouter20261006 = Router();
luckyWheelAuthorityRouter20261006.use(requireAuth);

const MAX_SPINS_PER_DAY = DAILY_FREE_SPINS + WHEEL_TASKS.reduce((sum, task) => sum + Number(task.spins || 1), 0);
const TASK_BY_ID = new Map(WHEEL_TASKS.map((task) => [task.id, task]));
let readyPromise = null;

function todayKey(now = new Date()) {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

/**
 * 建表语句按方言生成。
 *
 * 2026-10-07 修复"抽奖失败"：MySQL 不允许 TEXT/BLOB/JSON 列带 DEFAULT ——
 * 原来的 `claimed_tasks TEXT NOT NULL DEFAULT '[]'` 会让建表直接报
 *   "BLOB, TEXT, GEOMETRY or JSON column 'claimed_tasks' can't have a default value"
 * → ensureTable() 抛错 → 整个转盘接口 500（客户端显示"抽奖失败"）。
 * MySQL 版因此不写默认值（claimed_tasks 一律由下面的 INSERT 显式写入），
 * 时间列也从 TEXT 换成 DATETIME（MySQL 的 TEXT 同样不能 DEFAULT CURRENT_TIMESTAMP）。
 */
export function luckyWheelSchemaSql(client = config.db.client) {
  if (client === 'mysql') {
    return `CREATE TABLE IF NOT EXISTS player_lucky_wheel_20261006 (
      user_id BIGINT NOT NULL PRIMARY KEY,
      date_key VARCHAR(16) NOT NULL,
      used_today INT NOT NULL DEFAULT 0,
      extra_spins INT NOT NULL DEFAULT 0,
      claimed_tasks TEXT NOT NULL,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`;
  }
  return `CREATE TABLE IF NOT EXISTS player_lucky_wheel_20261006 (
    user_id INTEGER PRIMARY KEY,
    date_key TEXT NOT NULL,
    used_today INTEGER NOT NULL DEFAULT 0,
    extra_spins INTEGER NOT NULL DEFAULT 0,
    claimed_tasks TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`;
}

/**
 * "第一次 / 新的一天"把当天次数归零的落库语句。
 * SQLite 用 `ON CONFLICT ... DO UPDATE`，MySQL 用 `ON DUPLICATE KEY UPDATE`
 * （原代码只写了 SQLite 那套 → MySQL 上语法错误）。
 * MySQL 版把参数重复传一次，避免用到已废弃的 VALUES() 函数。
 */
export function luckyWheelResetSql(client = config.db.client) {
  const head = `INSERT INTO player_lucky_wheel_20261006(user_id,date_key,used_today,extra_spins,claimed_tasks,updated_at)
       VALUES(?,?,0,0,?,CURRENT_TIMESTAMP)`;
  if (client === 'mysql') {
    return `${head}
       ON DUPLICATE KEY UPDATE date_key=?, used_today=0, extra_spins=0, claimed_tasks=?, updated_at=CURRENT_TIMESTAMP`;
  }
  return `${head}
       ON CONFLICT(user_id) DO UPDATE SET date_key=excluded.date_key, used_today=0, extra_spins=0, claimed_tasks=excluded.claimed_tasks, updated_at=CURRENT_TIMESTAMP`;
}

async function ensureTable() {
  if (!readyPromise) {
    readyPromise = (async () => {
      await db.run(luckyWheelSchemaSql());
      await db.run(`CREATE TABLE IF NOT EXISTS lucky_wheel_receipts (
        user_id BIGINT NOT NULL, request_id VARCHAR(64) NOT NULL, result_json TEXT NOT NULL,
        created_ms BIGINT NOT NULL, PRIMARY KEY (user_id, request_id)
      )`);
    })().catch((error) => { readyPromise = null; throw error; });
  }
  return readyPromise;
}

// 所有次数读写共用同一连接。先锁定玩家，避免首次抽奖、跨日和领任务互相重置。
async function withWheel(userId, action) {
  await ensureTable();
  return withTransaction(async conn => {
    const lock = config.db.client === 'mysql' ? ' FOR UPDATE' : '';
    const player = await conn.get('SELECT nickname FROM player_profiles WHERE user_id=?' + lock, [userId]);
    if (!player) throw new Error('角色不存在');
    return action(conn, await readState(conn, userId), player);
  });
}

async function readState(conn, userId) {
  const today = todayKey();
  const row = await conn.get('SELECT * FROM player_lucky_wheel_20261006 WHERE user_id=?', [userId]);
  if (!row || row.date_key !== today) {
    await conn.run(
      luckyWheelResetSql(),
      config.db.client === 'mysql' ? [userId, today, '[]', today, '[]'] : [userId, today, '[]'],
    );
    return { dateKey: today, usedToday: 0, extraSpins: 0, claimedTasks: [] };
  }
  let claimed = [];
  try { claimed = JSON.parse(row.claimed_tasks || '[]'); } catch { claimed = []; }
  return {
    dateKey: row.date_key,
    usedToday: Math.max(0, Number(row.used_today) || 0),
    extraSpins: Math.max(0, Number(row.extra_spins) || 0),
    claimedTasks: Array.isArray(claimed) ? claimed.map(String) : [],
  };
}

function spinsLeftOf(state) {
  return Math.max(0, DAILY_FREE_SPINS + state.extraSpins - state.usedToday);
}

async function grantPrize(conn, userId, prize) {
  if (prize.kind === 'currency') {
    const column = {gem: 'diamond', honor: 'honor', gold: 'gold'}[prize.currency];
    if (!column || !Number.isSafeInteger(prize.amount) || prize.amount <= 0) throw new Error('货币奖励配置异常');
    const result = await conn.run(`UPDATE player_profiles SET ${column}=${column}+?, updated_at=CURRENT_TIMESTAMP WHERE user_id=?`, [prize.amount, userId]);
    if (Number(result.changes ?? result.affectedRows) !== 1) throw new Error('奖励未入账');
    return { type: 'currency', currency: prize.currency, amount: prize.amount, delivery: 'wallet' };
  }

  let parcel;
  if (prize.kind === 'card') {
    const cardId = pickCardOfQuality(prize.cardQuality);
    if (!cardId) throw new Error('该等级卡池为空，次数没有消耗');
    parcel = {kind: 'card', cardId, star: prize.star, craftQuality: 5};
  } else if (prize.kind === 'item' && Number.isSafeInteger(prize.itemId) && prize.itemId > 0
      && Number.isSafeInteger(prize.count) && prize.count > 0) {
    parcel = {kind: 'item', itemId: prize.itemId, count: prize.count};
  } else {
    throw new Error('奖池配置异常');
  }
  const delivery = await deliverRewardParcel(conn, userId, parcel, '幸运大转盘奖励');
  const {kind, ...details} = parcel;
  return {type: kind, ...details, delivery};
}

/** 从卡池里挑一张指定品质的卡（复用卡蛋那套规则，保证抽到的是真卡） */
function pickCardOfQuality(quality) {
  try {
    const card = pickExactTierCard(COLLECTIBLE_CARDS.length ? COLLECTIBLE_CARDS : cardRows, Number(quality));
    return Number(card?.card_id) || null;
  } catch {
    return null;
  }
}

luckyWheelAuthorityRouter20261006.get('/lucky-wheel/state', async (req, res) => {
  try {
    const state = await withWheel(req.user.id, (_conn, current) => current);
    return res.json({
      dateKey: state.dateKey,
      spinsLeft: spinsLeftOf(state),
      usedToday: state.usedToday,
      extraSpins: state.extraSpins,
      claimedTasks: state.claimedTasks,
      maxSpinsPerDay: MAX_SPINS_PER_DAY,
      tasks: WHEEL_TASKS.map((task) => ({ id: task.id, label: task.label, spins: Number(task.spins || 1), claimed: state.claimedTasks.includes(task.id) })),
    });
  } catch (error) {
    return res.status(500).json({ message: error?.message || '读取转盘状态失败' });
  }
});

luckyWheelAuthorityRouter20261006.post('/lucky-wheel/claim-task', async (req, res) => {
  const taskId = String(req.body?.taskId || '');
  const task = TASK_BY_ID.get(taskId);
  if (!task) return res.status(400).json({ message: '没有这个转盘任务' });
  try {
    const result = await withWheel(req.user.id, async (conn, state) => {
      if (state.claimedTasks.includes(taskId)) return { already: true, ...state };
      const claimed = [...state.claimedTasks, taskId];
      // 服务端硬上限：不管客户端怎么说，总次数不会超过 免费 + 任务总数
      const extra = Math.min(Number(state.extraSpins || 0) + Number(task.spins || 1), MAX_SPINS_PER_DAY - DAILY_FREE_SPINS);
      await conn.run(
        'UPDATE player_lucky_wheel_20261006 SET extra_spins=?, claimed_tasks=?, updated_at=CURRENT_TIMESTAMP WHERE user_id=?',
        [extra, JSON.stringify(claimed), req.user.id],
      );
      return { ...state, extraSpins: extra, claimedTasks: claimed };
    });
    return res.json({
      already: Boolean(result.already),
      spinsLeft: spinsLeftOf(result),
      extraSpins: result.extraSpins,
      claimedTasks: result.claimedTasks,
      maxSpinsPerDay: MAX_SPINS_PER_DAY,
    });
  } catch (error) {
    return res.status(400).json({ message: error?.message || '领取次数失败' });
  }
});

luckyWheelAuthorityRouter20261006.post('/lucky-wheel/spin', async (req, res) => {
  const userId = req.user.id;
  const requestId = req.body?.requestId;
  if (requestId != null && (typeof requestId !== 'string' || !/^[\w-]{8,64}$/.test(requestId))) {
    return res.status(400).json({message: '抽奖编号无效'});
  }
  try {
    const outcome = await withWheel(userId, async (conn, state, player) => {
      // 回包丢失时原样重放，不能再扣一次、换奖或重复广播。
      if (requestId) {
        const receipt = await conn.get('SELECT result_json FROM lucky_wheel_receipts WHERE user_id=? AND request_id=?', [userId, requestId]);
        if (receipt) return {data: {...JSON.parse(receipt.result_json), spinsLeft: spinsLeftOf(state), usedToday: state.usedToday}};
      }
      if (spinsLeftOf(state) <= 0) throw new Error('今天没有抽奖次数了，做转盘任务可以加次数');
      const sector = pickWheelPrize();
      const prize = resolveWheelPrize(sector);
      if (!prize) throw new Error('奖池配置异常');
      const granted = await grantPrize(conn, userId, prize);
      await conn.run('UPDATE player_lucky_wheel_20261006 SET used_today=used_today+1, updated_at=CURRENT_TIMESTAMP WHERE user_id=?', [userId]);
      const data = {
        sectorId: sector.id, label: prize.label, desc: prize.desc ?? '',
        tier: sector.tier, tierName: prize.tierName ?? null, granted,
        spinsLeft: spinsLeftOf(state) - 1, usedToday: state.usedToday + 1,
      };
      if (requestId) {
        const now = Date.now();
        await conn.run('DELETE FROM lucky_wheel_receipts WHERE user_id=? AND created_ms<?', [userId, now - 7 * 86400000]);
        await conn.run('INSERT INTO lucky_wheel_receipts(user_id,request_id,result_json,created_ms) VALUES(?,?,?,?)',
          [userId, requestId, JSON.stringify(data), now]);
      }
      return {data, winner: sector.tier === 'rare' ? player.nickname : null};
    });

    // 仅在提交成功后定时播报，关闭面板、掉线均不依赖客户端回调。
    if (outcome.winner != null) {
      const {granted, label} = outcome.data;
      const card = granted.type === 'card' && cardRows.find(row => Number(row.card_id) === granted.cardId);
      const reward = card ? `完美 ${granted.star} 星·${card.card_name}` : label;
      setTimeout(() => announceWheelJackpot(userId, outcome.winner, reward), WHEEL_SPIN_MS + 500).unref?.();
    }
    return res.json(outcome.data);
  } catch (error) {
    return res.status(400).json({ message: error?.message || '抽奖失败' });
  }
});

export const LUCKY_WHEEL_META_20261006 = Object.freeze({ MAX_SPINS_PER_DAY, WEIGHT_TOTAL });
