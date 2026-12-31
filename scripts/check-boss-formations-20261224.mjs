import { CardDatabase } from '../src/core/CardDatabase.js';
import { CoopBossBattle } from '../server/battle/CoopBossBattle.js';
import { installPvpGameplayFinal } from '../server/battle/PvpGameplayInstall.js';
import { installBossEncounterScriptsFinal } from '../server/battle/BossEncounterScriptsFinal.js';
installPvpGameplayFinal();installBossEncounterScriptsFinal();
const db=new CardDatabase();
import assert from 'node:assert/strict';

import { SCRIPTS } from '../server/battle/BossEncounterScriptsFinal.js';
import { TEMPLE_BOSSES } from '../src/data/TempleBosses.js';
const make=(bossId,difficulty='简单')=>new CoopBossBattle({roomId:1,members:[{userId:1,level:50}],db,bossId,difficulty,mode:'boss'});
function fire(b,index,looping=false) {
  const state=b._bossEncounterState;
  state.index=index;
  state.looping=looping;
  state.timer=0;
  const n=b.engine.units.length;
  b.tickBossMinions(0);
  return b.engine.units.slice(n);
}
for (const id of Object.keys(SCRIPTS)) {
  const intervals=[];
  for (const difficulty of ['简单','普通','困难']) {
    const b=make(id,difficulty);
    fire(b,0);
    intervals.push(b._bossEncounterState.timer);
    for(const [i,step] of SCRIPTS[id].steps.entries()) {
      if(step.spawns.length)continue;
      const cast=make(id,difficulty);
      const units=fire(cast,i);
      assert.ok(units.length>0,id+' 技能波未派兵 '+i);
      assert.ok(cast._bossEncounterState.pendingStepSkills.length);
    }
  }
  assert.deepEqual(intervals, id === 'boss_dot' ? [2,2,2] : [12,11,9.5], id+' 首波间隔');
  console.log(id,intervals);
}
for (const [difficulty, gap] of [['简单',12],['普通',11],['困难',9.5]]) {
  for (const size of [1,2,3]) {
    const b=new CoopBossBattle({roomId:1,members:Array.from({length:size},(_,i)=>({userId:i+1,level:50})),db,bossId:'boss_dot',difficulty,mode:'boss'});
    const state=b._bossEncounterState;
    assert.equal(fire(b,0).length,1);
    b.tickBossMinions(1.99);
    assert.equal(state.index,1);
    b.tickBossMinions(.01);
    assert.equal(state.index,2);
    assert.equal(state.timer,gap);
    b.tickBossMinions(gap-.01);
    assert.equal(state.index,2);
    b.tickBossMinions(.01);
    assert.equal(state.index,3);
    assert.equal(fire(b,0,true).length,5,'第二轮整列不追加随行卡');
    assert.equal(state.timer,gap,'第二轮单只改整列后应按组计时');
    const single=make('boss_dot',difficulty);
    assert.deepEqual(fire(single,5).map(u=>u.cardId),[16],'单卡不额外带兵');
    assert.equal(single._bossEncounterState.timer,2);
  }
}
for(const roll of [0,.99]) {
  const b=make('boss_dot');
  const random=Math.random;
  try {
    Math.random=()=>roll;
    const units=fire(b,3,true);
    assert.equal(b._bossEncounterState.timer,12);
    assert.ok(units.some(u=>u.cardId===(roll ? 20 : 70)));
  } finally {Math.random=random;}
}
{
  const b=make('boss_dot','困难');
  fire(b,8);
  assert.equal(fire(b,11).filter(u=>u.cardId===36).length,3);
}
{
  const b=make('boss_ice');
  b.spawnDefenseMinion(1,db.getById(18),{lane:2,col:11});
  fire(b,1);
  assert.equal(b.activeBossMinions().filter(u=>u.col===11).length,5,'末列应优先补满');
  fire(b,14);
  assert.equal(b.activeBossMinions().filter(u=>u.col===9 && !u.moveSpeed).length,0,'必须给移动卡留出生位');
  const runner=b.activeBossMinions().find(u=>u.col===9 && u.moveSpeed>0);
  assert.ok(runner,'固定卡已满时改派机动兵');
  assert.equal(fire(b,4).filter(u=>u.cardId===30).length,4);
  runner.col=6;
  b.engine.time+=.6;
  b.tickBossMinions(.6);
  assert.equal(b.activeBossMinions().filter(u=>u.cardId===30).length,5,'机动兵推进后补齐第五路');
}
for (const boss of TEMPLE_BOSSES) {
  const b=make(boss.id,'困难');
  const elites=new Set();
  let wedge=0, columns=0;
  for (let i=0;i<117;i++){
    b.tickDefenseWaves(b.defense.timer);
    const live=b.activeBossMinions();
    const main=live.filter(u=>u.cardId===23).sort((a,b)=>a.lane-b.lane);
    if (main.length===5) {
      assert.deepEqual(main.map(u=>u.col),[11,10,9,10,11]);
      wedge++;
    }
    if (live.length>=5 && new Set(live.slice(0,5).map(u=>u.col)).size===1) columns++;
    const high=live.filter(u=>[58,75,76].includes(u.cardId));
    assert.ok(high.length<=1);
    assert.equal(live.length,high.length ? 3 : 5,'只出原阵型，精英保留两名护卫');
    high.forEach(u=>elites.add(u.cardId));
    for (const u of live) u.alive=false;
  }
  assert.ok(wedge>0 && columns>50,boss.id+' 缺少阵型');
  assert.equal(elites.size,3);
  console.log('PASS',boss.id,'整列',columns,'倒V',wedge);
}
