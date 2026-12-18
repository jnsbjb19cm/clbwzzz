import assert from 'node:assert/strict';
import express from 'express';
import jwt from 'jsonwebtoken';
// The real routes and schema run against an in-memory database only.
process.env.DB_CLIENT='sqlite';process.env.DATABASE_PATH=':memory:';
process.env.NODE_ENV='test';process.env.JWT_SECRET='isolated-storage-regression';
process.env.DB_PASSWORD_FILE='';process.env.DB_PASSWORD_ENC='';process.env.DOTENV_CONFIG_QUIET='true';
const {db}=await import('../server/database.js');
const {auctionRouter,returnExpiredListings}=await import('../server/routes/auction.js');
for(const id of [1,2]){
  await db.run('INSERT INTO users(id,username,password_hash) VALUES(?,?,?)',[id,'market'+id,'test']);
  await db.run('INSERT INTO player_profiles(user_id,nickname,gold,diamond) VALUES(?,?,100,50)',[id,'测试'+id]);
}
await db.run('INSERT INTO player_items(user_id,item_id,count,is_bound) VALUES(1,1,20,0),(1,1,50,1)');
const app=express();app.use(express.json());app.use('/auction',auctionRouter);
app.use((error,req,res,next)=>res.status(500).json({message:error.message}));
const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.on('listening',resolve));
try{
 const request=async(path='',body,userId=1,method=body?'POST':'GET')=>{
   const response=await fetch(`http://127.0.0.1:${server.address().port}/auction${path}`,{method,headers:{'Content-Type':'application/json',Authorization:`Bearer ${jwt.sign({id:userId},process.env.JWT_SECRET)}`},body:body?JSON.stringify(body):undefined});
   const data=await response.json();
   assert.ok(response.status<500,JSON.stringify(data));
   return {status:response.status,...data};
 };
 const sale={itemId:1,count:4,currency:'diamond',price:32,hours:8};
 for (const change of [{count:21},{price:0},{price:1.5},{currency:'gem'},{hours:9}]) assert.equal((await request('',{...sale,...change})).status,400);
 const {listingId,expiresAt}=await request('',sale);
 assert.ok(Math.abs(expiresAt-Date.now()-28800000)<2000);
 assert.equal((await request()).listings.length,0);
 assert.equal((await request('/market')).listings[0].currency,'diamond');
 const buy={listingId,currency:'diamond',price:32};
 assert.equal((await request('/buy',buy)).status,400);
 assert.equal((await request('/buy',{listingId},2)).status,400);
 assert.equal((await request('/buy',buy,2)).status,200);
 assert.equal((await request('/buy',buy,2)).status,404);
 const mail=await db.all('SELECT recipient_id,body,gold FROM player_mail');
 assert.equal(mail.length,1);assert.equal(mail[0].recipient_id,1);assert.equal(mail[0].gold,0);
 assert.match(mail[0].body,/金币礼盒.*4[\s\S]*32 钻石/);
 assert.equal((await request('/market')).wallet.diamond,82);
 const buyer=await request('/market',null,2);
 assert.equal(buyer.wallet.diamond,18);assert.equal(buyer.wallet.gold,100);assert.equal(buyer.items[0].count,4);
 const other=await request('',sale);
 assert.equal((await request('/buy',{...buy,listingId:other.listingId},2)).status,400);
 assert.equal((await request('/'+other.listingId,null,2,'DELETE')).status,404);
 assert.equal((await request('/'+other.listingId,null,1,'DELETE')).status,200);
 const expired=await request('',{...sale,hours:48});
 await db.run('UPDATE auction_listings SET expires_at=1 WHERE id=?',[expired.listingId]);
 await Promise.all([returnExpiredListings(),returnExpiredListings()]);
 assert.equal((await request('/buy',{...buy,listingId:expired.listingId},2)).status,404);
 assert.equal((await request('/market')).items[0].count,16);
 const gold=await request('',{itemId:1,count:1,price:9});
 assert.equal((await request('/buy',{listingId:gold.listingId},2)).status,200);
 assert.equal((await db.all("SELECT id FROM player_mail WHERE recipient_id=1 AND body LIKE '% 金币%'")).length,1);
 assert.equal((await request('/market')).wallet.gold,109);
 assert.equal((await request('/market',null,2)).wallet.gold,91);
 assert.equal((await db.get('SELECT count FROM player_items WHERE user_id=1 AND item_id=1 AND is_bound=1')).count,50);
 console.log('PASS auction: gold, diamonds, validation, ownership, cancellation, rollback and expiry');
}finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
