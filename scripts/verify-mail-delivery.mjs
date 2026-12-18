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
const { expireMail } = await import('../server/domain/mailDelivery.js');
const { settleBattleReport } = await import('../server/battle/AuthorityBattleReport.js');
const { MAIL_POSTAGE } = await import('../src/core/MailRules.js');
const balance = async id => (await db.get('SELECT gold FROM player_profiles WHERE user_id=?',[id])).gold;
const sendGoods = async (attachment,price=500) => {
  // 同一对好友两封信之间有冷却，在测试库内拨回寄件时间。
  await db.run('UPDATE player_mail SET created_ms=created_ms-6000 WHERE sender_id=1');
  return route('mail','/send',1,{recipient:2,days:1,subject:'包裹',attachment,price});
};
const collect = id => route('mail','/claim',2,{id});
await db.run('UPDATE player_profiles SET gold=10000 WHERE user_id=1');
await db.run('UPDATE player_profiles SET gold=0 WHERE user_id=2');
await db.run('INSERT INTO player_items(user_id,item_id,count,is_bound) VALUES(1,10004,4,0),(1,10004,6,1)');
const powder = {kind:'item',itemId:10004,count:3};
assert(!(await sendGoods({...powder,count:5})).ok);
assert.equal(await balance(1),10000);
const letter = await sendGoods(powder);
assert.ok(letter.ok,letter.message);
assert.equal(await balance(1),10000-MAIL_POSTAGE);
assert(!(await collect(letter.id)).ok);
await db.run('UPDATE player_profiles SET gold=600 WHERE user_id=2');
const claims = await Promise.all([collect(letter.id),collect(letter.id)]);
assert.equal(claims.filter(r=>r.ok).length,1);
assert.equal(await balance(1),10500-MAIL_POSTAGE);
assert.equal(await balance(2),100);
assert.equal((await db.get('SELECT count FROM player_items WHERE user_id=2 AND item_id=10004 AND is_bound=0')).count,3);
const old = await sendGoods({...powder,count:1});
assert.ok(old.ok,old.message);
await db.run('UPDATE mail_delivery SET expires_ms=0 WHERE mail_id=?',[old.id]);
await Promise.all([expireMail(1),expireMail(2)]);
const returns = (await route('mail','/',1,{},'get')).messages.filter(m=>m.subject==='过期退件');
assert.equal(returns.length,1);
assert.equal(returns[0].price,0);
assert((await route('mail','/claim',1,returns[0])).ok);
assert(!(await collect(old.id)).ok);
await db.run('INSERT INTO player_cards(user_id,slot_index,card_id,craft_quality,star) VALUES(1,185,1,3,6),(1,186,1,3,6)');
const card = {kind:'card',cardId:1,craftQuality:3,star:6,slotIndex:185};
await settleBattleReport(db,{winner:'red',carriedCards:new Map([[1,[card]]]),battleReport:{
  mode:'pvp',rewardsEnabled:false,rows:[{userId:1,items:[],kills:0,team:'blue'}]
}});
assert(!(await sendGoods(card,0)).ok);
const free = await sendGoods({...card,slotIndex:186},50);
assert.ok(free.ok,free.message);
for(let i=0;i<200;i++){
  if(!await db.get('SELECT 1 FROM player_cards WHERE user_id=2 AND slot_index=?',[i]))
    await db.run('INSERT INTO player_cards(user_id,slot_index,card_id,craft_quality,star) VALUES(2,?,1,2,0)',[i]);
}
const original = await balance(1);
assert.match((await collect(free.id)).message,/背包已满/);
assert.equal(await balance(2),100);
assert.equal(await balance(1),original);
await db.run('DELETE FROM player_cards WHERE user_id=2 AND slot_index=199');
assert.ok((await collect(free.id)).ok);
assert.equal(await balance(2),50);
assert.equal((await db.get('SELECT star FROM player_cards WHERE user_id=2 AND slot_index=199')).star,6);
console.log('Mail delivery, COD, expiry, inventory rollback and battle binding passed');
