import { QUEST_ITEM_IDS as ids } from './QuestRewardBalance.js';

// 在当天的战斗和工坊结算时记账；换单也可以认当天已经做过的事。
export const guildOrders = [
  ['watch','守夜换班','打完 2 场战斗，输赢都行。','battle_complete',2],
  ['bag','清点行囊','累计获得 8 件道具或材料。','item_gain',8],
  ['anvil','借个锤子','强化 1 次卡牌，没升星也算。','card_strengthen_attempt',1],
  ['road','探探路','打完 1 场野外冒险。','adventure_attempt',1],
  ['hunt','菜地遭了贼','打倒 15 个敌人。','kill_enemy',15],
  ['bell','收队敲钟','赢下 1 场战斗。','battle_win',1],
  ['post','哨所缺人','累计打出 10 张卡牌。','card_use',10],
  ['split','两头照应','在至少两条路上出牌并获胜。','battle_win',1,{lanes:2}],
  ['quiet','别吵醒门房','打出至少 3 张牌，整局不用主动技能并获胜。','battle_win',1,{noSkills:true,count:3}],
  ['light','轻装出门','只用 1～3 种卡牌获胜。','battle_win',1,{maxKinds:3}],
  ['quick','趁饭还热','在 180 秒内赢下一局，至少出 1 张牌。','battle_win',1,{seconds:180}],
  ['mix','凑一桌','单局打出至少 4 种卡牌并获胜。','battle_win',1,{minKinds:4}],
].map(([key,name,desc,event,goal,tactic])=>({
  id:'guild_'+key,name,desc,event,goal,tactic,gold:tactic?180:120,items:[],
}));
export const guildBoxes = [
  {id:'guild_box3',name:'值班小箱',goal:3,gold:200,items:[{id:ids.powder[2],count:2}],gift:'二级强化粉 ×2'},
  {id:'guild_box5',name:'会长的私藏',goal:5,gold:350,items:[{id:ids.charm[2],count:1}],gift:'二级保护符 ×1'},
];

export function drawOrders(random = Math.random) {
  const shuffle = list => {
    for(let i=list.length-1;i>0;i--){
      const j=Math.floor(random()*(i+1));
      [list[i],list[j]]=[list[j],list[i]];
    }
    return list;
  };
  const chores=shuffle(guildOrders.filter(q=>!q.tactic));
  const battles=shuffle(guildOrders.filter(q=>q.tactic));
  return {ids:[...chores.slice(0,3),...battles.slice(0,2)].map(q=>q.id),
    spare:shuffle([...chores.slice(3),...battles.slice(2)]).slice(0,2).map(q=>q.id)};
}

export function orderBoard(draw, state, period, claims) {
  const progress=state?.dailyDate===period ? state.dailyProgress : {};
  const rows=draw.ids.map(id=>{
    const q=guildOrders.find(entry=>entry.id===id);
    const claimed=claims.has(id+'@'+period);
    const done=claimed ? q.goal : Math.min(q.goal,Math.max(0,Number(progress?.[id])||0));
    return {...q,claimed,done};
  });
  const total=rows.filter(q=>q.done===q.goal).length;
  const boxes=guildBoxes.map(q=>({...q,done:Math.min(total,q.goal),claimed:claims.has(q.id+'@'+period)}));
  return {rows,boxes,total,period,swaps:draw.spare.length};
}
