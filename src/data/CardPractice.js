import { QUEST_ITEM_IDS as ids } from './QuestRewardBalance.js';

// 仅按本人出牌时的路线判定，不能从结算时的幸存单位推算。
export function wonTactic(rule, data) {
  const plays = data?.plays;
  if (!data?.won || !Array.isArray(plays) || !plays.length) return false;
  const kinds = new Set(plays.map(p => p.id)).size;
  const own = rule.card ? plays.filter(p => p.id === rule.card) : plays;
  if (own.length < (rule.count || 1)) return false;
  if (rule.first && plays[0].id !== rule.card) return false;
  if (rule.boss && !data.bossId) return false;
  if (rule.noSkills && data.skillCasts !== 0) return false;
  if (rule.seconds && !(data.duration > 0 && data.duration <= rule.seconds)) return false;
  if (rule.maxKinds && kinds > rule.maxKinds) return false;
  if (rule.minKinds && kinds < rule.minKinds) return false;
  const lanes = new Set(own.map(p => p.lane).filter(Number.isInteger));
  if (rule.lanes && lanes.size < rule.lanes) return false;
  if (rule.oneLane && (lanes.size !== 1 || own.some(p => !Number.isInteger(p.lane)))) return false;
  if (rule.pair) {
    const [a,b] = rule.pair;
    const opened = new Set();
    for (const play of plays) {
      if (!Number.isInteger(play.lane)) continue;
      if (play.id === b && opened.has(play.lane)) return true;
      if (play.id === a) opened.add(play.lane);
    }
    return false;
  }
  return true;
}

const treats = [[ids.powder[1],3],[ids.gem[1],2],[ids.parchment[2],1],[ids.charm[2],1],[ids.dna[3],1]];
function lessons(start, card, label, rows) {
  return rows.map(([title,desc,story,rule],i) => {
    const [id,count] = treats[i];
    return {
      id: 'sq'+(start+i), name: label+' · '+title, chapter: '卡牌熟练度', mastery: card,
      lesson: i+1, lessonCount: rows.length,
      requiresMain:'mq01', requires: i ? 'sq'+(start+i-1) : undefined,
      desc, story, exactReward:true, gold:[80,120,180,240,360][i], exp:0, items:[{id,count}],
      ...(i ? {event:'battle_win',goal:1,tactic:{card,...rule}} :
        {event:'card_use',goal:3,useCardId:card}),
    };
  });
}

export const practiceQuests = [
  ...lessons(72,1,'花生射手',[
    ['试试准头','累计打出 3 次花生射手。','靶子上那三个窟窿？最边上那个是我打的。'],
    ['两头忙','在至少两条路上放过花生射手，赢下这一局。','左边刚架好，右边又喊缺人。还剩一包花生，分一分吧。',{lanes:2}],
    ['躲我后头','先放核桃卫兵，再在同一路放花生射手，赢下这局。','核桃说它挡得住。记得给它身后留个空。',{pair:[2,1]}],
    ['省着点儿','打出花生射手并获胜。整局最多用 3 种卡。','花生占一个位置，另外两个你挑。',{maxKinds:3}],
    ['大家伙','在一场 BOSS 战里打出至少 2 次花生射手并获胜。','“这么大的靶子，你总不会再打到我了吧？”核桃往旁边挪了挪。',{count:2,boss:true}],
  ]),
  ...lessons(77,2,'核桃卫兵',[
    ['站岗','累计打出 3 次核桃卫兵。','岗亭的门有点窄。核桃试了三次，决定站在门外。'],
    ['先过我这关','第一张出核桃卫兵，赢下这局。','核桃已经在门外等着了。让它先上。',{first:true}],
    ['再垒一层','单局在同一路打出至少 2 次核桃卫兵并获胜。','前头那颗要是撑不住，后头还有一颗。',{pair:[2,2]}],
    ['三扇门','在至少 3 条路上放过核桃卫兵并获胜。','东门、西门，还有厨房的后门。上回就是从那儿溜进来的。',{lanes:3}],
    ['硬碰硬','打赢一场 BOSS 战，至少两路用过核桃卫兵。','回来我给你补盔甲。裂了几道都能补。',{lanes:2,boss:true}],
  ]),
  ...lessons(82,3,'跑鞋怪',[
    ['新鞋磨脚','累计打出 3 次跑鞋怪。','鞋匠说跑几趟就合脚了。'],
    ['抢跑','第一张出跑鞋怪，赢下这局。','哨子还在我兜里，它怎么就跑出去了？',{first:true}],
    ['分头跑','单局在至少 3 条路上打出跑鞋怪并获胜。','岔路口的脚印朝着三个方向。看来都没认路。',{lanes:3}],
    ['赶车','打出跑鞋怪，在 120 秒内获胜。','车夫说再等两分钟，过时就走。',{seconds:120}],
    ['两双鞋','整局只用 1～2 种卡，至少打出 2 次跑鞋怪并获胜。','行李都卸了，留双备用鞋就行。',{maxKinds:2,count:2}],
  ]),
  ...lessons(87,8,'大耳怪',[
    ['听见了','累计打出 3 次大耳怪。','别喊啦。隔着两排树我都听得见。'],
    ['回声','单局在同一路打出至少 2 次大耳怪并获胜。','山谷里回了两声“到”。还真来了两个。',{pair:[8,8]}],
    ['还你只鞋','先出跑鞋怪，再在同一路出大耳怪，赢下这局。','跑鞋怪丢了只鞋，大耳怪捡着了。',{pair:[3,8]}],
    ['耳根清静','打出大耳怪并获胜，整局不放主动技能。','上回在我耳边炸的那颗雷，到今天还嗡嗡响。',{noSkills:true}],
    ['听声辨路','第一张出大耳怪，整局至少两路用过它并获胜。','桥下有脚步声，林子里也有。先去哪边？',{first:true,lanes:2}],
  ]),
];

export const fieldQuests = [
  ['sq92','借条道','只在同一条路上出牌，打出至少 3 张牌并获胜。','粮车今天借道，给车夫留几条空路。',{oneLane:true,count:3}],
  ['sq93','法杖送修','整局不放主动技能，用至少 3 种卡牌获胜。','杖头松了。放在我这儿吧，打完回来取。',{noSkills:true,minKinds:3}],
  ['sq94','怎么又是你','在至少两条路上出牌，整局只用 1～2 种卡并获胜。','守桥的说只看见两张熟面孔，怎么哪条路上都有他们？',{maxKinds:2,lanes:2}],
].map(([id,name,desc,story,tactic])=>({
  id,name,desc,story,tactic,chapter:'战术演练',requiresMain:'mq03',goal:1,event:'battle_win',
  exactReward:true,gold:350,exp:0,items:[{id:ids.powder[2],count:2}],
}));
