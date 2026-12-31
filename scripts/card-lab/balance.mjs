// Offline design review. Never adds candidates to the card pool.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {calculateCardStats} from '../../src/battle/CardStatFormula.js';
import {getAttackCooldown} from '../../src/battle/BattleConfig.js';
const pool=JSON.parse(fs.readFileSync('src/data/card.json','utf8'));
const candidates=[
  ['长矛哥布林',95,12,65,8,15],
  ['豌豆弹弓手',18,8,28,10,22],
  ['铁锤侏儒',97,15,90,11,19],
  ['板栗守卫',21,0,100,8,22],
  ['向日葵炮兵',106,12,45,13,23],
  ['胆小幽灵',69,9,55,7,15],
];
const scenarios=['零散','成对','持久'];
const rounds=[[2,0],[2,6],[5,12]];
const out=['# 六张新卡的试算记录','','按当前游戏的品质、强化、攻速公式计算。攻速 4 档每次间隔 '+getAttackCooldown(4)+' 秒。均不带额外洗练、光环和玩家技能。只对照相同出手机会的伤害或承伤，不代表实战胜率。','',
  '每轮比较 12 次攻击。零散时每击换目标，炮兵有 3 次蓄力。成对时连续攻击两个相邻敌人，每 2 击换目标，幽灵有 6 次受到掩护。持久时只有一个目标，幽灵全程受掩护。板栗单独测试每击 3、12、30 点普攻下能撑几次，含最后一击，前 5 次各减 3，伤害下限为 1。巨盾的反射和嗜血的回血等效果均未折算成伤害。','',
  '板栗借用巨盾的防御成长，其余使用通用成长。弹射按能命中一个额外目标、花生神射手按相邻目标吃满溅射、迫击炮按副目标承受 30% 计算。',''];
const fmt=x=>Number(x.toFixed(2));
let tests=0;
for(const [q,stars] of rounds){
  out.push('## 制作品质 '+q+' · '+stars+' 星','','|候选卡 / 对照卡|生命|零散|成对|持久|每费单体输出差异（持久）|','|---|---:|---:|---:|---:|---:|');
  for(const [name,id,atk,hp,cost,cd] of candidates){
    const ref=pool.find(c=>c.card_id===id),tank=id===21;
    const calc=c=>calculateCardStats(c,q,stars);
    const base=calc(ref),card=calc({card_id:tank?21:-1,card_atk:atk,card_hp:hp,card_cd:cd});
    const ratios=[];
    const values=scenarios.map((_,s)=>{
      let a=0,b=0;
      if(tank){
        const dmg=[3,12,30][s];
        const hits=(life,protect)=>{let n=0;while(life>0){life-=protect&&n<5?Math.max(1,dmg-3):dmg;n++;}return n;};
        a=hits(card.hp,true);b=hits(base.hp,false);
      }else for(let n=0;n<12;n++){
        const pair=s===1;
        a+=card.atk;b+=base.atk;
        if(pair&&id===95)b+=base.atk;
        if(pair&&id===18){a+=.4*card.atk;b+=base.atk;}
        if(id===97&&s===2&&n%3===2)a+=.5*card.atk;
        if(id===106&&s===0&&[3,6,9].includes(n))a+=card.atk*.5;
        if(id===106&&pair)b+=base.atk*.3;
        if(id===69&&(s===2||(pair&&n%2===1)))a+=2;
      }
      assert(a>0&&b>0);
      ratios.push(a/b*ref.cost_a/cost);
      tests++;
      return fmt(a)+' / '+fmt(b);
    });
    out.push('|'+[name+' / '+ref.card_name,card.hp+' / '+base.hp,...values,tank?'—':fmt((ratios[2]-1)*100)+'%'].join('|')+'|');
  }
  out.push('');
}
out.push('## 下一轮建议','','- 长矛先试 9 费，优先测盾后连排与单路压制。','- 弹弓留 40% 弹射上限，优先测隔一格的阵型，不给弹射附带控制或二次弹射。','- 铁锤保留换目标清零，在同一目标受击 3、6、9 次时检查额外伤害，不允许对基地触发。','- 板栗比较 100 与 110 生命两档，固定减伤的上限始终只有 15 点。','- 向日葵按两波间隔测蓄力，控制、冻结导致的停手不能额外蓄力。','- 幽灵在无掩护和满掩护下各测一轮，固定加攻不叠加。');
out.push('','## 费用与耐久复核','','每 3.8 秒出手一次。长矛按单目标有效伤害除以费用，同带刀侍卫对照。板栗按防御卡成长计算。下表依次列出每击 3 / 12 / 30 伤害时的生存次数。','','|品质 / 星级|长矛 8 费|长矛 9 费|板栗 100 血|板栗 110 血|巨盾 120 血|','|---|---|---|---|---|---|');
for(const [q,stars] of rounds){
  const guard=pool.find(c=>c.card_id===95),base=calculateCardStats(guard,q,stars);
  const spear=calculateCardStats({card_atk:12},q,stars);
  const against=fee=>fmt(100*(spear.atk*guard.cost_a/(base.atk*fee)-1))+'%';
  const survive=hp=>[3,12,30].map(d=>{
    const life=calculateCardStats({card_id:21,card_hp:hp},q,stars).hp;
    const saved=hp===120?0:5*Math.min(d-1,3);
    // If the fifth blow would already be fatal, count each hit individually.
    let remaining=life,n=0;
    while(remaining>0){remaining-=d-(n<5?saved/5:0);n++;}
    return n;
  }).join(' / ');
  out.push('|'+[q+' / '+stars,against(8),against(9),survive(100),survive(110),survive(120)].join('|')+'|');
}
console.log(out.slice(-3));
fs.mkdirSync('artifacts/card-lab',{recursive:true});
fs.writeFileSync('artifacts/card-lab/balance.md',out.join('\n')+'\n');
console.log(tests,out.filter(s=>s.startsWith('|')&&!s.includes('候选')).join('\n'));
