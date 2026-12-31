import assert from 'node:assert/strict';
import { CardDatabase } from '../src/core/CardDatabase.js';
import { CoopBossBattle } from '../server/battle/CoopBossBattle.js';
import { TALENT_NODE_MAP } from '../src/core/TalentRegistry.js';
import { getSkillEffect, getSkillCooldownSec, getSkillMpCost } from '../src/core/SkillRegistry.js';
const { BattleUnit } = await import('../src/battle/BattleUnit.js');
const db = new CardDatabase();
const card = db.getById(561);
assert.equal(getSkillMpCost(card),65);
assert.equal(getSkillCooldownSec(card),30);
assert.deepEqual(TALENT_NODE_MAP.get('ice_blast').prerequisites,['ice_arrow']);
assert.equal(TALENT_NODE_MAP.get('ice_blast').skillId,561);
const b = new CoopBossBattle({ roomId:1, members:[{userId:1,level:50}], db, bossId:'boss_dot', difficulty:'简单', mode:'boss' });
const eng = b.engine;
eng.time = 10;
function target(lane,col,team='enemy') {
  const u = new BattleUnit({card:db.getById(1),team,lane,col});
  u.hp = u.maxHp = 400;
  u.uid = ++b.uidSeq;
  eng.units.push(u);
  return u;
}
const grid = Array.from({length:25},(_,i)=>target(Math.floor(i/5),3+i%5));
const outside = target(2,8), friend = target(2,4,'player');
grid[3].frozenUntil=13;
grid[4].frozenUntil=10;
grid[5].debuffImmuneUntil=20;
const state = b.skillStateOf(1);
state.loadout[0]=561;
state.mp=100;
const cast = {skillId:561,target:{lane:2,col:5}};
b.castSkill(1,cast);
assert.equal(state.mp,35);
assert.equal(state.cooldowns[561],30);
for (const [i,u] of grid.entries()) {
  assert.equal(u.hp, i===3 ? 340 : 350,'hp '+i);
  assert.equal(u.frozenUntil, i===3 ? 18 : i===5 ? 0 : 15,'time '+i);
}
for (const u of [outside,friend]) assert.deepEqual([u.hp,u.frozenUntil],[400,0]);
state.mp=100;
assert.throws(()=>b.castSkill(1,cast),/冷却/);
eng.time=12;
eng.skills.applyEffect(561,getSkillEffect(561),cast.target,card);
assert.deepEqual([grid[0].hp,grid[0].frozenUntil],[290,20]);
assert.deepEqual([grid[3].hp,grid[3].frozenUntil],[280,23]);
console.log('PASS 冰爆术 25格、重复冻结、免控、敌我、消耗和冷却');
