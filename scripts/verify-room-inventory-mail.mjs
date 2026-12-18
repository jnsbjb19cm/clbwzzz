import assert from 'node:assert/strict';
process.env.DB_CLIENT='sqlite';process.env.DATABASE_PATH=':memory:';
const {config}=await import('../server/config.js');
assert.equal(config.databasePath,':memory:');assert.equal(config.db.client,'sqlite');
const {db,ensureDatabaseReady,createPlayerData}=await import('../server/database.js');
await ensureDatabaseReady();
for(const id of [1,2,3]){
 await db.run("INSERT INTO users(id,username,password_hash) VALUES(?,?,?)",[id,'test'+id,'fixture']);
 await createPlayerData(id,'test'+id);
}
// 在临时数据库中调用真实的路由处理函数，不使用线上登录态。
const route=async (name,path,id,body={},method='post')=>{
 const module=await import('../server/routes/'+name+'.js');const router=Object.values(module).find(r=>r?.stack);
 const cb=router.stack.find(i=>i.route?.path===path&&i.route.methods[method]).route.stack.at(-1).handle;
 const res={code:200,status(n){this.code=n;return this},json(x){this.value=x;return x}};
 await cb({user:{id},body,params:{guildId:1},query:{}},res,()=>{throw Error("unhandled")}); return res.value;
};

const request=await route('socialFriendFix20260905','/friends/request',1,{userId:2});
assert(request.requested);
const send={recipient:2,subject:'友谊',body:'hello',gold:888};
assert(!(await route('mail','/send',1,send)).ok);
const a=await route('socialFriendFix20260905','/friends/accept',2,{requestId:request.requestId});

assert(a.ok);
assert((await route('mail','/send',1,send)).ok);
const msg=(await route('mail','/',2,{},'get')).messages[0];
assert(msg && !msg.gold);
assert(!(await route('mail','/read',3,msg)).ok);
assert((await route('mail','/read',2,msg)).ok);
const {deliverMail}=await import('../server/domain/playerMail.js');
const id=await deliverMail(db,1,'系统','奖励',{gold:80});
assert(!(await route('mail','/delete',1,{id})).ok);
assert(!(await route('mail','/claim',2,{id})).ok);
assert.equal((await route('mail','/claim',1,{id})).amount,80);
assert(!(await route('mail','/claim',1,{id})).ok);
assert((await route('mail','/delete',1,{id})).ok);

assert((await route('guild','/create',1,{name:'森林骑士团'})).ok);
assert((await route('guild','/join',2,{guildId:1})).ok);
assert.equal((await route('guild','/my',2,{},'get')).guild,null);
assert((await route('guild','/:guildId/approve',1,{userId:2,approve:true})).ok);
assert((await route('mail','/',2,{},'get')).messages.some(m=>m.subject==='入会审批结果'));

await import('../server/routes/cardInventoryPersistence20260906.js');
for(const id of [50001,50011,10001,10002,10003,10004,10005]) await db.run('INSERT INTO player_items(user_id,item_id,count,is_bound) VALUES(1,?,99,0)',[id]);
const gold=async()=> (await db.get('select gold from player_profiles where user_id=1')).gold;
await db.run('update player_profiles set gold=10000 where user_id=1');
for(const [path,params] of [['/material-combine',{type:'gem',fromLevel:1}],['/star-upgrade',{route:'powder',mainIndex:0}],['/craft',{targetCardId:1}]]){
 const x=await gold();const r=await route('smithyAuthority20260907',path,1,params);assert(r.ok,r.message);assert.equal(x-await gold(),path==='/material-combine'?50:100);
}
await db.run('update player_profiles set gold=0 where user_id=1');
const items=async()=>JSON.stringify(await db.all('select * from player_items where user_id=1'));
const before=await items();
assert.match((await route('smithyAuthority20260907','/material-combine',1,{type:'gem',fromLevel:1})).message,/金币不足/);
assert.equal(before,await items());
await db.run('UPDATE player_card_bags SET slot_count=1 WHERE user_id=1');
await db.run('INSERT INTO player_items(user_id,item_id,count,is_bound) VALUES(1,93,5,0)');
for(const [name,count] of [['playerEconomyAuthority20260908',1],['batchInventoryUseAuthority20260908',2]]){
 const r=await route(name,'/inventory/use',1,{itemId:93,count});
 assert(r?.ok,r?.message);
}
assert.equal((await db.get('SELECT count FROM player_items WHERE user_id=1 AND item_id=93')).count,2);
const { RoomManager } = await import('../server/rooms/RoomManager.js');
const manager=new RoomManager();
manager.createRoom({user:{id:1,nickname:'a'},mode:'pvp',size:'3v3'});
const room=manager.getRoomByUser(1);
room.randomMatch=true;
manager.fillRandomBots(room);
manager.changeMap(1,'4');
const bots=[...room.members.values()].filter(m=>m.isBot);
assert.equal(bots.length,5);
assert(bots.every(m=>m.ready));
console.log('PASS: friend and guild approval, mail ownership and claims, smithy gold, eggs, 3v3 map change');

{
  const manager=new RoomManager();
  const {id}=manager.createRoom({user:{id:1,nickname:'old'},mode:'pvp'});
  manager.joinRoom({roomId:id,user:{id:2,nickname:'second'}});
  manager.joinRoom({roomId:id,user:{id:3,nickname:'third'}});
  manager.setReady(2,true);manager.setReady(3,true);
  const next=manager.leave(1);
  assert.deepEqual(next.members.map(m=>[m.userId,m.team,m.isHost,m.ready]),[[2,'red',true,false],[3,'blue',false,false]]);
  assert.throws(()=>manager.canStart(2),/准备/);
  manager.setReady(3,true);
  manager.setRandomMatch(2,false);manager.canStart(2);
  manager.changeMap(2,'4');
  assert.throws(()=>manager.canStart(2),/准备/);
  manager.setReady(3,true);
  manager.setRandomMatch(2,true);
  manager.fillRandomBots(manager.getRoom(id));
  manager.leave(2);
  assert.equal(manager.snapshot(id).members.find(m=>m.isHost).userId,3);
  manager.changeMap(3,'7');
  manager.canStart(3);
  console.log('PASS host transfer, start checks and bot readiness');
}
