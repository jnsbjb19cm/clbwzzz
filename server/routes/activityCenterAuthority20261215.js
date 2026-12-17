import { Router } from 'express';
import { db, withTransaction, databaseStatus } from '../database.js';
import { requireAuth } from '../middleware/auth.js';
import { grantPlayerExp } from '../../src/core/PlayerProgression.js';
import { SIGN_REWARDS, normalizeSignClaimed, signProgressFor } from '../../src/data/ActivitySignRewards.js';
import { fairBoard, fairPeriod, fairSolved, dailyPrizes, stampPrizes } from '../../src/data/ForestFair.js';
import { readPlayerItems20260908 } from '../domain/playerInventoryAuthority20260908.js';

export const activityCenterAuthorityRouter20261215 = Router();
activityCenterAuthorityRouter20261215.use(requireAuth);

const STATE_KEY = 'activity';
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
