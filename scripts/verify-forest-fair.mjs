import assert from 'node:assert/strict';
import express from 'express';
import jwt from 'jsonwebtoken';
// The real routes and schema run against an in-memory database only.
process.env.DB_CLIENT='sqlite';process.env.DATABASE_PATH=':memory:';
process.env.NODE_ENV='test';process.env.JWT_SECRET='isolated-storage-regression';
process.env.DB_PASSWORD_FILE='';process.env.DB_PASSWORD_ENC='';process.env.DOTENV_CONFIG_QUIET='true';
const {db,createPlayerData}=await import('../server/database.js');
const {activityCenterAuthorityRouter20261215:router}=await import('../server/routes/activityCenterAuthority20261215.js');
const {ALL_LIT,toggleLamp,fairPeriod,fairBoard,fairSolved}=await import('../src/data/ForestFair.js');
const {findQuestReward}=await import('../src/data/QuestCatalog.js');
for(const id of [1,2]){
 await db.run('INSERT INTO users(id,username,password_hash) VALUES(?,?,?)',[id,'fair'+id,'test']);
 await createPlayerData(id,'游园'+id);
}
const app=express();app.use(express.json());app.use(router);
const server=app.listen(0,'127.0.0.1');
await new Promise(resolve=>server.on('listening',resolve));
const request=async(body,id=1)=>{
 const r=await fetch('http://127.0.0.1:'+server.address().port+'/activity/fair',{
   method:body?'POST':'GET',headers:{'Content-Type':'application/json',Authorization:'Bearer '+jwt.sign({id},process.env.JWT_SECRET)},body:body?JSON.stringify(body):undefined});
 const data=await r.json();
 assert.ok(r.status<500,JSON.stringify(data));return {...data,status:r.status};
};
function solve(board,game) {
 if(game==='pairs') return board.pairs.map((_,i)=>i).sort((i,j)=>board.pairs[i]-board.pairs[j]);
 for(let mask=1;mask<=511;mask++){
   const moves=Array.from({length:9},(_,i)=>i).filter(i=>mask&(1<<i));
   if(moves.reduce(toggleLamp,board.lights)===ALL_LIT) return moves;
 }
 throw Error('unreachable puzzle');
}
const now=Date.now;
let clock=Date.parse('2026-12-14T01:00:00Z');
try{
 Date.now=()=>clock;
 for(let i=0;i<180;i++){
   const board=fairBoard(fairPeriod(clock+i*86400000).day,i+1);
   for(const game of ['pairs','lights']) assert.ok(fairSolved(board,game,solve(board,game)));
 }
 for(let i=0;i<4;i++){
   const {day,board}=await request();
   assert.equal((await request({day,game:'pairs',moves:Array(12).fill(0)})).status,400);
   assert.equal((await request({day,game:'lights',moves:[-1]})).status,400);
   assert.equal((await request({day,game:'stamps',need:8,choice:0})).status,400);
   for(const game of ['pairs','lights']){
     const claim={day,game,moves:solve(board,game)};
     const results=await Promise.all([request(claim),request(claim)]);
     assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
     const result=results.find(r=>r.status===200);
     assert.ok(result.items.some(v=>v.itemId===result.reward.item.id&&v.bound));
   }
   clock+=86400000;
 }
 const {day,stamps}=await request();
 assert.equal(stamps.length,8);assert.equal((await request(null,2)).stamps.length,0);
 for (const [need,choice] of [[2,0],[5,1],[8,1]]){
   assert.equal((await request({day,game:'stamps',need,choice})).status,200);
   assert.equal((await request({day,game:'stamps',need,choice})).status,409);
 }
 clock+=3*86400000;
 assert.equal((await request({day,game:'pairs',moves:[]})).status,409);
 assert.deepEqual((await request()).stamps,[]);assert.deepEqual((await request()).claimed,{});
 for(const [category,start,prefix] of [['daily',16,'dq'],['weekly',13,'wq']]){
   for(let i=start;i<start+5;i++)assert.ok(findQuestReward(category,prefix+i)?.gold>0);
 }
 console.log('PASS 180 boards, duplicate and invalid claims, linked rewards, isolation, Monday reset, 10 quests');
}finally{Date.now=now;server.close();}
