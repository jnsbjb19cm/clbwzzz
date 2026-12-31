import { databaseStatus } from '../database.js';
import { drawOrders, orderBoard } from '../../src/data/GuildOrders.js';

export async function readQuestState(conn, userId) {
  const row = await conn.get('SELECT state_json AS stateJson FROM player_state_documents WHERE user_id=? AND state_key=?',[userId,'quest']);
  return JSON.parse(row?.stateJson || '{}');
}

// 用账号锁串行化换单和领奖。guild_orders 不在客户端可以写入的状态白名单中。
export async function guildBoard(conn, userId, period, swap) {
  const lock = databaseStatus().client === 'mysql' ? ' FOR UPDATE' : '';
  const member = await conn.get('SELECT guild_id FROM guild_members WHERE user_id=?'+lock,[userId]);
  if (!member) throw new Error('加入公会后才能接委托。');
  const row = await conn.get('SELECT state_json AS stateJson FROM player_state_documents WHERE user_id=? AND state_key=?',[userId,'guild_orders']);
  const saved = JSON.parse(row?.stateJson || '{}');
  const draw = saved.period === period ? saved : {period,...drawOrders()};
  const state = await readQuestState(conn,userId);
  const claims = new Set((await conn.all(
    'SELECT quest_id AS id FROM player_quest_reward_claims WHERE user_id=? AND category=? AND quest_id LIKE ?',
    [userId,'daily','guild_%@'+period])).map(r=>r.id));
  if (swap) {
    const board = orderBoard(draw,state,period,claims);
    const index = board.rows.findIndex(q=>q.id===swap);
    if (index<0 || !board.swaps) throw new Error('这张委托换不了，请重新打开公会任务。');
    if (board.rows[index].done>=board.rows[index].goal) throw new Error('已经完成的委托不能换。');
    draw.ids[index]=draw.spare.pop();
  }
  if (draw!==saved || swap) {
    await conn.run('DELETE FROM player_state_documents WHERE user_id=? AND state_key=?',[userId,'guild_orders']);
    await conn.run('INSERT INTO player_state_documents(user_id,state_key,state_json) VALUES(?,?,?)',[userId,'guild_orders',JSON.stringify(draw)]);
  }
  return orderBoard(draw,state,period,claims);
}
