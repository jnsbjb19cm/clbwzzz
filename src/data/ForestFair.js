import { questPeriodKey } from './QuestPeriods.js';

// The two fair quests and their stamps must roll over together.
export function fairPeriod(now = Date.now()) {
  const day=questPeriodKey('daily',now), week=questPeriodKey('weekly',now);
  return {day,week,weekday:(Date.parse(day)-Date.parse(week))/86400000};
}
export const fairTabs = [
  ['pairs','林间翻翻乐','记住伙伴的位置，找齐六对相同的卡牌。'],
  ['lights','萤火灯阵','轻点一盏灯，它和上下左右的灯会一起切换亮灭。点亮九盏灯即可过关。'],
  ['stamps','森林集章册','翻牌和点灯每天各得一枚印章。集满指定数量，每档任选一份礼物。'],
];
const item = (id,label,count=1) => ({id,label,count});
export const dailyPrizes = {
  pairs:{gold:500,item:item(10002,'二级强化粉',3)},
  lights:{gem:3,item:item(50011,'一级宝石',2)},
};
export const stampPrizes = [
  {need:2,options:[item(10003,'三级强化粉',4),item(50012,'二级宝石',2)]},
  {need:5,options:[item(50022,'二级保护符',2),item(50013,'三级宝石',3)]},
  {need:8,options:[item(50023,'三级保护符'),item(80,'洗练石·品质')]},
];
export const ALL_LIT = 511;
export function toggleLamp(mask,i) {
  const row=Math.floor(i/3),col=i%3;
  return mask ^ (1<<i) ^ (row>0 ? 1<<(i-3):0) ^ (row<2 ? 1<<(i+3):0)
    ^ (col>0 ? 1<<(i-1):0) ^ (col<2 ? 1<<(i+1):0);
}
export function fairBoard(day,userId) {
  let seed = (Number(day.replaceAll('-','')) ^ Math.imul(Number(userId),2654435761)) >>> 0;
  function shuffle(list) {
    for(let i=list.length-1;i>0;i--) {
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      const j=Math.floor(seed/4294967296*(i+1));
      [list[i],list[j]]=[list[j],list[i]];
    }
    return list;
  }
  const faces=shuffle([1,2,3,4,6,7,8,9,11,12,14,16,17,19,20,22,23,25]).slice(0,6);
  const pairs=shuffle([...faces,...faces]);
  // Start from the goal and invert 4–6 different switches. A solution always exists.
  const steps=shuffle([0,1,2,3,4,5,6,7,8]).slice(0,4+seed%3);
  return {pairs,lights:steps.reduce(toggleLamp,ALL_LIT)};
}
export function fairSolved(board,game,moves) {
  if (!Array.isArray(moves) || !moves.every(Number.isInteger)) return false;
  if(game==='pairs') return moves.length===12 && new Set(moves).size===12 &&
    moves.every((i,n)=>i>=0 && i<12 && (n%2===0 || board.pairs[i]===board.pairs[moves[n-1]]));
  return game==='lights' && moves.length<=9 && moves.every(i=>i>=0 && i<9)
    && moves.reduce(toggleLamp,board.lights)===ALL_LIT;
}
