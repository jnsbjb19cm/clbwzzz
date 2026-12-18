import assert from 'node:assert/strict';
process.env.DB_CLIENT='sqlite';
process.env.DATABASE_PATH=':memory:';
const {config}=await import('../server/config.js');
assert.equal(config.databasePath,':memory:');
assert.equal(config.db.client,'sqlite');
const {db,ensureDatabaseReady,createPlayerData,withTransaction}=await import('../server/database.js');
await ensureDatabaseReady();
await import('../server/routes/cardInventoryPersistence20260906.js');
const {luckyWheelAuthorityRouter20261006:router}=await import('../server/routes/luckyWheelAuthority20261006.js');
const {installSystemAnnouncementService}=await import('../server/socket/SystemAnnouncementService.js');
const {collectParcel}=await import('../server/domain/mailDelivery.js');
const events=[];
installSystemAnnouncementService({on(){},emit:(name,data)=>events.push({name,data,time:Date.now()})});
async function setup(id) {
  await db.run("INSERT INTO users(id,username,password_hash) VALUES(?,?,'fixture')",[id,'test'+id]);
  await createPlayerData(id,'wheel'+id);
}
async function call(id,requestId,path='spin') {
  const cb=router.stack.find(r=>r.route?.path==='/lucky-wheel/'+path).route.stack.at(-1).handle;
  const res={code:200,status(n){this.code=n;return this},json(x){return {...x,code:this.code}}};
  return cb({user:{id},body:{requestId}},res);
}
async function roll(id,amount,sub=0) {
  const original=Math.random;
  let first=true;
  Math.random=()=>{if(first){first=false;return amount}return sub};
  try {return await call(id,'lucky-test-'+id)} finally {Math.random=original}
}

// Check all three wallets, including a retry after the last available spin.
for (const [id,rollValue,column,amount] of [[1,.05,'gold',5000],[2,.9,'diamond',5],[3,.99,'honor',300]]) {
  await setup(id);
  const balance = async () => (await db.get('SELECT '+column+' AS n FROM player_profiles WHERE user_id=?',[id])).n;
  const before = await balance();
  const data = await roll(id,rollValue);
  assert.equal(data.code,200, data.message);
  assert.deepEqual(await call(id,'lucky-test-'+id),data);
  assert.equal(await balance(),before+amount);
  assert.equal((await call(id,'other-draw')).code,400);
}
await setup(4);
await setup(5);
await setup(6);
await setup(7);
await setup(8);
await withTransaction(async conn=>{
  for (let slot=0;slot<200;slot++) {
    await conn.run('INSERT OR IGNORE INTO player_cards(user_id,slot_index,card_id,star,craft_quality) VALUES(4,?,1,0,2)',[slot]);
    if (slot<120) await conn.run('INSERT INTO player_items(user_id,item_id,count,is_bound) VALUES(5,?,1,0)',[90000+slot]);
  }
});
const started=Date.now();
const card = await roll(4,0,0);
assert.equal(card.granted?.delivery,'mail',card.message);
assert.deepEqual(await call(4,'lucky-test-4'),card);
const item = await roll(5,.8);
assert.equal(item.granted?.delivery,'mail',item.message);
for (const id of [4,5]) {
  const mail = await db.get('SELECT * FROM mail_delivery WHERE recipient=?',[id]);
  assert.equal(mail.expires_ms,null);
  assert.equal(mail.price,0);
  const claim=()=>withTransaction(conn=>collectParcel(conn,id,mail.mail_id));
  await assert.rejects(claim,/背包已满/);
  if (id===4) await db.run('DELETE FROM player_cards WHERE user_id=4 AND slot_index=10');
  else await db.run('DELETE FROM player_items WHERE user_id=5 AND item_id=90000');
  await claim();
  await assert.rejects(claim,/已领取/);
}
assert.deepEqual({...await db.get('SELECT card_id,star,craft_quality FROM player_cards WHERE user_id=4 AND slot_index=10')},
  {card_id:card.granted.cardId,star:4,craft_quality:5});
assert.equal((await db.get('SELECT count FROM player_items WHERE user_id=5 AND item_id=?',[item.granted.itemId])).count,item.granted.count);
const direct = await roll(6,.2);
assert.equal(direct.granted?.delivery,'bag',direct.message);
assert.equal((await db.get('SELECT count FROM player_items WHERE user_id=6 AND item_id=?',[direct.granted.itemId])).count,direct.granted.count);
const rare = await roll(7,0,.7);
assert.equal(rare.granted?.itemId,82);
assert.equal((await db.get('SELECT count FROM player_items WHERE user_id=7 AND item_id=82')).count,1);
// A late write failure must also undo the grant and the debit.
await db.run(`CREATE TRIGGER fail_receipt BEFORE INSERT ON lucky_wheel_receipts
  WHEN NEW.user_id=8 BEGIN SELECT RAISE(ABORT,'simulated failure'); END`);
assert.equal((await roll(8,0,.7)).code,400);
assert.equal((await call(8,null,'state')).spinsLeft,1);
assert.equal((await db.get('SELECT COUNT(*) AS n FROM player_items WHERE user_id=8')).n,0);
assert.equal(events.length,0);
await new Promise(resolve=>setTimeout(resolve,5950));
assert.deepEqual(events.map(e=>e.data.userId),[4,7]);
assert.ok(events.every(e=>e.name==='system:announcement' && e.time-started>=5200 && e.data.text.includes('wheel'+e.data.userId)));
assert.ok(events[0].data.text.includes('4 星') && events[1].data.text.includes('品质升阶石'));
console.log('Wheel delivery OK: wallet, bag, overflow mail, rollback, replay, delayed jackpot broadcasts');

