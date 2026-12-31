import { Router } from 'express';
import { db, withTransaction, databaseStatus } from '../database.js';
import { requireAuth } from '../middleware/auth.js';
import { grantPlayerExp } from '../../src/core/PlayerProgression.js';
import { SIGN_REWARDS, normalizeSignClaimed, signProgressFor } from '../../src/data/ActivitySignRewards.js';
import { fairBoard, fairPeriod, fairSolved, dailyPrizes, stampPrizes } from '../../src/data/ForestFair.js';
import { FOREST_BOSS_IDS, TEMPLE_BOSS_IDS } from '../../src/data/AdventureCampaign.js';
import { forestCommissions } from '../../src/ui/ForestCommissions.js';
import { readPlayerItems20260908 } from '../domain/playerInventoryAuthority20260908.js';

export const activityCenterAuthorityRouter20261215 = Router();
activityCenterAuthorityRouter20261215.use(requireAuth);

const STATE_KEY = 'activity';
const REWARD_STATE_KEY = 'activity_rewards';
let tableReady = null;

async function ensureActivityTable() {
  if (!tableReady) {
    tableReady = db.run(`CREATE TABLE IF NOT EXISTS player_state_documents (
      user_id BIGINT NOT NULL,
      state_key VARCHAR(64) NOT NULL,
      state_json TEXT NOT NULL,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY(user_id, state_key)
    )`).catch((error) => {
      tableReady = null;
      throw error;
    });
  }
  await tableReady;
}

function chinaDateKey(now = Date.now()) {
  return new Date(now + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function parseState(raw) {
  try {
    const value = JSON.parse(String(raw || '{}'));
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}

async function readActivityState(conn, userId) {
  const row = await conn.get(
    'SELECT state_json AS stateJson FROM player_state_documents WHERE user_id=? AND state_key=?',
    [userId, STATE_KEY],
  );
  return parseState(row?.stateJson);
}

async function readProfile(userId) {
  return db.get(`
    SELECT user_id AS userId, nickname, level, exp, hp, gold,
           diamond, honor, arena, selected_deck_no AS selectedDeckNo
    FROM player_profiles WHERE user_id=?
  `, [userId]);
}

activityCenterAuthorityRouter20261215.post('/activity/sign-in', async (req, res) => {
  const userId = Number(req.user.id);
  try {
    await ensureActivityTable();
    const result = await withTransaction(async (conn) => {
      if (databaseStatus().client === 'mysql') {
        await conn.get('SELECT id FROM users WHERE id=? FOR UPDATE', [userId]);
      }
      const profile = await conn.get('SELECT level, exp, gold, diamond FROM player_profiles WHERE user_id=?', [userId]);
      if (!profile) throw new Error('玩家资料不存在');

      const activity = await readActivityState(conn, userId);
      const today = chinaDateKey();
      const yesterday = chinaDateKey(Date.now() - 24 * 60 * 60 * 1000);
      const progress = signProgressFor(activity, today, yesterday);
      if (!progress.canClaim) {
        const error = new Error(progress.complete ? '本月签到已完成' : '今日已签到');
        error.alreadyClaimed = true;
        error.activity = activity;
        throw error;
      }

      const reward = SIGN_REWARDS[progress.day - 1];
      if (!reward) throw new Error('签到奖励配置缺失');
      const player = {
        level: Math.max(1, Number(profile.level) || 1),
        exp: Math.max(0, Number(profile.exp) || 0),
      };
      const levelResult = reward.exp > 0 ? grantPlayerExp(player, Number(reward.exp) || 0) : { levelsGained: 0 };
      await conn.run(`
        UPDATE player_profiles
        SET gold=gold+?, diamond=diamond+?, level=?, exp=?, updated_at=CURRENT_TIMESTAMP
        WHERE user_id=?
      `, [
        Math.max(0, Number(reward.gold) || 0),
        Math.max(0, Number(reward.gem) || 0),
        player.level,
        player.exp,
        userId,
      ]);

      const nextState = {
        ...activity,
        lastSignDate: today,
        signPeriod: progress.period || today.slice(0, 7),
        signDay: progress.day,
        signClaimed: normalizeSignClaimed([...progress.claimed, progress.day], progress.day),
      };
      await conn.run(
        'DELETE FROM player_state_documents WHERE user_id=? AND state_key=?',
        [userId, STATE_KEY],
      );
      await conn.run(
        'INSERT INTO player_state_documents(user_id,state_key,state_json,updated_at) VALUES(?,?,?,CURRENT_TIMESTAMP)',
        [userId, STATE_KEY, JSON.stringify(nextState)],
      );
      return {
        day: progress.day,
        reward,
        levelsGained: Math.max(0, Number(levelResult?.levelsGained) || 0),
        activity: nextState,
      };
    });

    return res.json({
      ok: true,
      ...result,
      profile: await readProfile(userId),
    });
  } catch (error) {
    if (error?.alreadyClaimed) {
      return res.status(409).json({
        ok: false,
        message: error.message || '今日已签到',
        alreadyClaimed: true,
        activity: error.activity ?? null,
      });
    }
    return res.status(400).json({ ok: false, message: error?.message || '签到失败' });
  }
});

// Only the fair's server routes can update this ledger. One record per account.
let fairReady;
async function ensureFair() {
  fairReady ??= db.run(`CREATE TABLE IF NOT EXISTS player_forest_fair (
    user_id BIGINT PRIMARY KEY, week_of VARCHAR(10) NOT NULL, ledger TEXT NOT NULL
  )`).catch(e=>{fairReady=null;throw e;});
  await fairReady;
}

async function readFair(conn,userId,period) {
  const row = await conn.get('SELECT week_of,ledger FROM player_forest_fair WHERE user_id=?',[userId]);
  const state = row?.week_of === period.week ? JSON.parse(row.ledger) : {stamps:[],claimed:{}};
  return {...period,...state,board:fairBoard(period.day,userId)};
}
export async function fairTaskCount(userId, category, period) {
  await ensureFair();
  const state = await readFair(db,userId,fairPeriod());
  if (category === 'daily') return state.stamps.filter(key=>key.startsWith(period+'/')).length;
  return state.week === period ? state.stamps.length : 0;
}


activityCenterAuthorityRouter20261215.get('/activity/fair', async(req,res)=>{
  try {
    await ensureFair();
    res.set('Cache-Control','no-store');
    return res.json(await readFair(db,Number(req.user.id),fairPeriod()));
  } catch { return res.status(500).json({message:'活动进度读取失败，请重试'}); }
});

activityCenterAuthorityRouter20261215.post('/activity/fair',async(req,res)=>{
  const userId=Number(req.user.id);
  const {day,game,moves,need,choice}=req.body ?? {};
  try {
    await ensureFair();
    const result=await withTransaction(async conn=>{
      const profile=await conn.get('SELECT user_id FROM player_profiles WHERE user_id=?'+
        (databaseStatus().client==='mysql'?' FOR UPDATE':''),[userId]);
      if (!profile) throw new Error('玩家资料不存在');
      const state=await readFair(conn,userId,fairPeriod());
      if(day!==state.day) throw new Error('新一天的题目已更新');
      let reward;
      if(game==='stamps') {
        const tier=stampPrizes.find(t=>t.need===need);
        const choiceIndex=Number(choice);
        if(!tier || !Number.isInteger(choiceIndex) || choiceIndex<0 || choiceIndex>=tier.options.length || state.stamps.length<need) throw new Error('印章不足或奖品无效');
        if(Object.hasOwn(state.claimed,need)) throw new Error('本档奖励已领取');
        state.claimed[need]=choiceIndex;
        reward={item:tier.options[choiceIndex]};
      } else {
        if(!fairSolved(state.board,game,moves)) throw new Error('请先完成今天的挑战');
        const stamp=day+'/'+game;
        if(state.stamps.includes(stamp)) throw new Error('今日奖励已领取');
        state.stamps.push(stamp);
        reward=dailyPrizes[game];
      }
      const {id,count}=reward.item;
      const existing=await conn.get('SELECT count FROM player_items WHERE user_id=? AND item_id=? AND is_bound=1',[userId,id]);
      if(existing) await conn.run('UPDATE player_items SET count=count+? WHERE user_id=? AND item_id=? AND is_bound=1',[count,userId,id]);
      else await conn.run('INSERT INTO player_items(user_id,item_id,count,is_bound) VALUES(?,?,?,1)',[userId,id,count]);
      await conn.run('UPDATE player_profiles SET gold=gold+?,diamond=diamond+?,updated_at=CURRENT_TIMESTAMP WHERE user_id=?',
        [reward.gold||0,reward.gem||0,userId]);
      await conn.run('DELETE FROM player_forest_fair WHERE user_id=?',[userId]);
      await conn.run('INSERT INTO player_forest_fair(user_id,week_of,ledger) VALUES(?,?,?)',
        [userId,state.week,JSON.stringify({stamps:state.stamps,claimed:state.claimed})]);
      return {state,reward};
    });
    return res.json({...result,profile:await readProfile(userId),items:await readPlayerItems20260908(userId)});
  } catch(e) {
    const stale=/已领取|已更新/.test(e.message);
    return res.status(stale?409:400).json({message:stale || /请先完成|印章不足/.test(e.message)?e.message:'领取失败，请重试'});
  }
});

// ───────────────────────── 活动奖励服务端权威 ─────────────────────────
// 2026-12-31：活动中心 BOSS 讨伐与森林委托原先只在客户端加到本地背包，
// 服务端 player_items 里没有记录。之后背包走服务端 /inventory/use 开卡蛋时，
// 服务端查到数量 0 就报「道具数量不足」，表现为活动卡蛋无法打开。
// 这里补齐服务端发放；并给旧版本已经本地领取过的账号一次迁移入口。

const BOSS_MILESTONE_REWARDS = Object.freeze({
  5: { eggId: 93, gold: 3000, gem: 20, items: [] },
  10: { eggId: 94, gold: 6000, gem: 40, items: [{ id: 50013, count: 2 }] },
  20: { eggId: 95, gold: 12000, gem: 80, items: [{ id: 50014, count: 3 }] },
  30: { eggId: 96, gold: 20000, gem: 120, items: [{ id: 50024, count: 2 }] },
  50: { eggId: 97, gold: 30000, gem: 200, items: [{ id: 53005, count: 1 }] },
});
const BOSS_IDS = Object.freeze([...FOREST_BOSS_IDS, ...TEMPLE_BOSS_IDS]);
const COMMISSION_BY_ID = new Map(forestCommissions.map((entry) => [entry.id, entry]));

const asInt = (value, fallback = 0) => {
  const n = Math.floor(Number(value));
  return Number.isFinite(n) ? n : fallback;
};
const normalizeBossClaimedList = (value) => Array.from(new Set((Array.isArray(value) ? value : [])
  .map((n) => asInt(n, 0)).filter((n) => BOSS_MILESTONE_REWARDS[n])));
const normalizeCommissionClaimedList = (value) => Array.from(new Set((Array.isArray(value) ? value : [])
  .map((id) => String(id)).filter((id) => COMMISSION_BY_ID.has(id))));

async function writeActivityState(conn, userId, state) {
  await conn.run('DELETE FROM player_state_documents WHERE user_id=? AND state_key=?', [userId, STATE_KEY]);
  await conn.run(
    'INSERT INTO player_state_documents(user_id,state_key,state_json,updated_at) VALUES(?,?,?,CURRENT_TIMESTAMP)',
    [userId, STATE_KEY, JSON.stringify(state)],
  );
}

async function grantItemStack(conn, userId, itemId, count, bound = false) {
  const id = asInt(itemId, 0);
  const amount = Math.max(1, asInt(count, 1));
  if (id <= 0) return;
  const isBound = bound ? 1 : 0;
  const row = await conn.get(
    'SELECT count FROM player_items WHERE user_id=? AND item_id=? AND is_bound=?',
    [userId, id, isBound],
  );
  if (row) {
    await conn.run(
      'UPDATE player_items SET count=count+? WHERE user_id=? AND item_id=? AND is_bound=?',
      [amount, userId, id, isBound],
    );
  } else {
    await conn.run(
      'INSERT INTO player_items(user_id,item_id,count,is_bound) VALUES(?,?,?,?)',
      [userId, id, amount, isBound],
    );
  }
}

async function grantItemList(conn, userId, items) {
  for (const entry of Array.isArray(items) ? items : []) {
    const id = asInt(entry?.id ?? entry?.itemId, 0);
    if (id <= 0) continue;
    await grantItemStack(conn, userId, id, Math.max(1, asInt(entry?.count, 1)));
  }
}

async function grantActivityWallet(conn, userId, { gold = 0, gem = 0, exp = 0 } = {}) {
  const goldAdd = Math.max(0, asInt(gold, 0));
  const gemAdd = Math.max(0, asInt(gem, 0));
  const expAdd = Math.max(0, asInt(exp, 0));
  if (goldAdd || gemAdd) {
    await conn.run(
      'UPDATE player_profiles SET gold=gold+?, diamond=diamond+?, updated_at=CURRENT_TIMESTAMP WHERE user_id=?',
      [goldAdd, gemAdd, userId],
    );
  }
  if (expAdd > 0) {
    const profile = await conn.get('SELECT level, exp FROM player_profiles WHERE user_id=?', [userId]);
    if (!profile) throw new Error('玩家资料不存在');
    const player = { level: Math.max(1, asInt(profile.level, 1)), exp: Math.max(0, asInt(profile.exp, 0)) };
    grantPlayerExp(player, expAdd);
    await conn.run(
      'UPDATE player_profiles SET level=?, exp=?, updated_at=CURRENT_TIMESTAMP WHERE user_id=?',
      [player.level, player.exp, userId],
    );
  }
}

async function grantBossMilestoneReward(conn, userId, kills) {
  const reward = BOSS_MILESTONE_REWARDS[kills];
  await grantItemStack(conn, userId, reward.eggId, 1);
  await grantItemList(conn, userId, reward.items);
  await grantActivityWallet(conn, userId, { gold: reward.gold, gem: reward.gem });
}

async function grantCommissionReward(conn, userId, event) {
  if (event?.item) await grantItemStack(conn, userId, event.item.id, 1);
  await grantActivityWallet(conn, userId, {
    gold: event?.gold || 0,
    gem: event?.gem || 0,
    exp: event?.exp || 0,
  });
}

async function serverBossDefeatCount(conn, userId) {
  if (!BOSS_IDS.length) return 0;
  const marks = BOSS_IDS.map(() => '?').join(',');
  const row = await conn.get(
    `SELECT COALESCE(SUM(clear_count), 0) AS total FROM player_stage_progress WHERE user_id=? AND stage_id IN (${marks})`,
    [userId, ...BOSS_IDS],
  );
  return Math.max(0, asInt(row?.total, 0));
}

async function readItemBagState(userId) {
  try {
    const row = await db.get('SELECT slot_count AS slotCount FROM player_item_bags WHERE user_id=?', [userId]);
    return { slotCount: Math.max(120, asInt(row?.slotCount, 0)) };
  } catch {
    return { slotCount: 120 };
  }
}

async function activityMutationResponse(userId, extras = {}) {
  return {
    ok: true,
    ...extras,
    profile: await readProfile(userId),
    items: await readPlayerItems20260908(userId),
    itemBag: await readItemBagState(userId),
  };
}

async function lockPlayerForActivity(conn, userId) {
  if (databaseStatus().client === 'mysql') {
    await conn.get('SELECT id FROM users WHERE id=? FOR UPDATE', [userId]);
  }
}

async function readRewardState(conn, userId) {
  const row = await conn.get(
    'SELECT state_json AS stateJson FROM player_state_documents WHERE user_id=? AND state_key=?',
    [userId, REWARD_STATE_KEY],
  );
  const raw = parseState(row?.stateJson);
  return {
    bossClaimed: normalizeBossClaimedList(raw.bossClaimed),
    commissionsClaimed: normalizeCommissionClaimedList(raw.commissionsClaimed),
    legacySynced: raw.legacySynced === true,
  };
}

async function writeRewardState(conn, userId, state) {
  await conn.run('DELETE FROM player_state_documents WHERE user_id=? AND state_key=?', [userId, REWARD_STATE_KEY]);
  await conn.run(
    'INSERT INTO player_state_documents(user_id,state_key,state_json,updated_at) VALUES(?,?,?,CURRENT_TIMESTAMP)',
    [userId, REWARD_STATE_KEY, JSON.stringify(state)],
  );
}

async function combinedActivityState(conn, userId) {
  const base = await readActivityState(conn, userId);
  const rewards = await readRewardState(conn, userId);
  return {
    ...base,
    bossClaimed: normalizeBossClaimedList([...(base.bossClaimed || []), ...rewards.bossClaimed]),
    commissionsClaimed: normalizeCommissionClaimedList([
      ...(base.commissionsClaimed || []),
      ...rewards.commissionsClaimed,
    ]),
    legacySyncUsed: rewards.legacySynced,
  };
}

activityCenterAuthorityRouter20261215.get('/activity/state', async (req, res) => {
  try {
    await ensureActivityTable();
    const activity = await combinedActivityState(db, Number(req.user.id));
    return res.json({ ok: true, activity });
  } catch (error) {
    return res.status(500).json({ message: error?.message || '读取活动状态失败' });
  }
});

activityCenterAuthorityRouter20261215.post('/activity/boss-claim', async (req, res) => {
  const userId = Number(req.user.id);
  const kills = asInt(req.body?.kills, 0);
  if (!BOSS_MILESTONE_REWARDS[kills]) return res.status(400).json({ message: '奖励阶段无效' });
  try {
    await ensureActivityTable();
    const activity = await withTransaction(async (conn) => {
      await lockPlayerForActivity(conn, userId);
      const rewards = await readRewardState(conn, userId);
      if (rewards.bossClaimed.includes(kills)) {
        const error = new Error('该阶段奖励已领取');
        error.status = 409;
        error.activity = await combinedActivityState(conn, userId);
        throw error;
      }
      const total = await serverBossDefeatCount(conn, userId);
      if (total < kills) throw new Error(`BOSS 讨伐次数不足（服务器记录 ${total} 次）`);
      await grantBossMilestoneReward(conn, userId, kills);
      await writeRewardState(conn, userId, { ...rewards, bossClaimed: [...rewards.bossClaimed, kills].sort((a, b) => a - b) });
      return combinedActivityState(conn, userId);
    });
    return res.json(await activityMutationResponse(userId, { activity, message: `已领取击败 ${kills} 次奖励` }));
  } catch (error) {
    return res.status(error?.status || 400).json({ message: error?.message || '领取 BOSS 奖励失败', ...(error?.activity ? { activity: error.activity } : {}) });
  }
});

activityCenterAuthorityRouter20261215.post('/activity/commission-claim', async (req, res) => {
  const userId = Number(req.user.id);
  const commissionId = String(req.body?.commissionId || '');
  const event = COMMISSION_BY_ID.get(commissionId);
  if (!event) return res.status(400).json({ message: '委托不存在' });
  try {
    await ensureActivityTable();
    const activity = await withTransaction(async (conn) => {
      await lockPlayerForActivity(conn, userId);
      const rewards = await readRewardState(conn, userId);
      if (rewards.commissionsClaimed.includes(commissionId)) {
        const error = new Error('该委托奖励已领取');
        error.status = 409;
        error.activity = await combinedActivityState(conn, userId);
        throw error;
      }
      await grantCommissionReward(conn, userId, event);
      await writeRewardState(conn, userId, { ...rewards, commissionsClaimed: [...rewards.commissionsClaimed, commissionId] });
      return combinedActivityState(conn, userId);
    });
    return res.json(await activityMutationResponse(userId, { activity, message: `已领取${event.item ? event.item.label : '委托奖励'}` }));
  } catch (error) {
    return res.status(error?.status || 400).json({ message: error?.message || '领取委托奖励失败', ...(error?.activity ? { activity: error.activity } : {}) });
  }
});

// 旧版本活动奖励只存在本地背包 / 只同步了已领标记：每个账号首次补发一次到服务端 player_items。
activityCenterAuthorityRouter20261215.post('/activity/sync-legacy', async (req, res) => {
  const userId = Number(req.user.id);
  const bodyBoss = normalizeBossClaimedList(req.body?.bossClaimed);
  const bodyCommissions = normalizeCommissionClaimedList(req.body?.commissionsClaimed);
  try {
    await ensureActivityTable();
    const activity = await withTransaction(async (conn) => {
      await lockPlayerForActivity(conn, userId);
      const rewards = await readRewardState(conn, userId);
      if (rewards.legacySynced) return combinedActivityState(conn, userId);
      const base = await readActivityState(conn, userId);
      const legacyBoss = normalizeBossClaimedList([...(base.bossClaimed || []), ...bodyBoss]);
      const legacyCommissions = normalizeCommissionClaimedList([...(base.commissionsClaimed || []), ...bodyCommissions]);
      const nextRewards = { ...rewards, bossClaimed: [...rewards.bossClaimed], commissionsClaimed: [...rewards.commissionsClaimed], legacySynced: true };
      const totalBoss = await serverBossDefeatCount(conn, userId);
      for (const kills of legacyBoss) {
        if (nextRewards.bossClaimed.includes(kills) || totalBoss < kills) continue;
        await grantBossMilestoneReward(conn, userId, kills);
        nextRewards.bossClaimed.push(kills);
      }
      nextRewards.bossClaimed.sort((a, b) => a - b);
      for (const commissionId of legacyCommissions) {
        if (nextRewards.commissionsClaimed.includes(commissionId)) continue;
        const event = COMMISSION_BY_ID.get(commissionId);
        if (!event) continue;
        await grantCommissionReward(conn, userId, event);
        nextRewards.commissionsClaimed.push(commissionId);
      }
      await writeRewardState(conn, userId, nextRewards);
      return combinedActivityState(conn, userId);
    });
    return res.json(await activityMutationResponse(userId, { activity }));
  } catch (error) {
    return res.status(400).json({ message: error?.message || '活动奖励迁移失败' });
  }
});