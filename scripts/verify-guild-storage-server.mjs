import assert from 'node:assert/strict';
import express from 'express';
import jwt from 'jsonwebtoken';
// The real routes and schema run against an in-memory database only.
process.env.DB_CLIENT='sqlite';process.env.DATABASE_PATH=':memory:';
process.env.NODE_ENV='test';process.env.JWT_SECRET='isolated-storage-regression';
process.env.DB_PASSWORD_FILE='';process.env.DB_PASSWORD_ENC='';process.env.DOTENV_CONFIG_QUIET='true';
const {db}=await import('../server/database.js');
const {guildWarehouseGridRouter}=await import('../server/routes/guildWarehouseGrid.js');
const {guildRouter}=await import('../server/routes/guild.js');
for(const id of [1,2])await db.run('INSERT INTO users(id,username,password_hash) VALUES(?,?,?)',[id,`storage-test-${id}`,'not-a-real-password']);
await db.run('INSERT INTO guilds(id,name,created_by) VALUES(7,?,1)',['测试仓库']);
await db.run("INSERT INTO guild_members(guild_id,user_id,role) VALUES(7,1,'president')");
await db.run('INSERT INTO player_items(user_id,item_id,count,is_bound) VALUES(1,1,20,0)');
await db.run('INSERT INTO player_items(user_id,item_id,count,is_bound) VALUES(1,1,50,1)');
const app=express();app.use(express.json());app.use('/guild',guildWarehouseGridRouter);app.use('/guild',guildRouter);
app.use((error,req,res,next)=>res.status(500).json({message:error.message}));
const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.on('listening',resolve));
try{
 const request=async(path,body,userId=1)=>{
   const response=await fetch(`http://127.0.0.1:${server.address().port}/guild/7/warehouse${path}`,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',Authorization:`Bearer ${jwt.sign({id:userId},process.env.JWT_SECRET)}`},body:body?JSON.stringify(body):undefined});
   return {status:response.status,data:await response.json()};
 };
 assert.deepEqual((await request('/my-items')).data.items,[{itemId:1,count:20}]);
 assert.deepEqual((await request('/my-items')).data.boundItems,[{itemId:1,count:50}]);
 assert.equal((await request('/my-items',null,2)).status,403);
 assert.equal((await request('/deposit',{itemId:1,count:7})).status,200);
 assert.equal((await request('/withdraw',{itemId:1,count:3})).status,200);
 assert.equal((await request('/my-items')).data.items[0].count,16);
 assert.equal((await request('')).data.items[0].count,4);
 assert.equal((await db.get('SELECT count FROM player_items WHERE user_id=1 AND item_id=1 AND is_bound=1')).count,50);
 assert.equal((await request('/withdraw',{itemId:1,count:5})).status,400);
 assert.equal((await request('/deposit',{itemId:1,count:17})).status,400);
 assert.equal((await request('/deposit',{itemId:1,count:1},2)).status,403);
 await db.run("INSERT INTO guild_members(guild_id,user_id,role) VALUES(7,2,'member')");
 await db.run('INSERT INTO guild_warehouse(guild_id,item_id,count) VALUES(7,1,888)');
 assert.deepEqual((await request('',null,2)).data.items,[]);
 assert.equal((await request('/withdraw',{itemId:1,count:1,userId:1},2)).status,400);
 assert.equal((await request('/deposit',{itemId:1,count:50,bound:true})).status,200);
 assert.deepEqual((await request('')).data.items,[{itemId:1,bound:false,count:4},{itemId:1,bound:true,count:50}]);
 assert.equal((await request('/withdraw',{itemId:1,count:50,bound:false})).status,400);
 const both=await Promise.all([1,2].map(()=>request('/withdraw',{itemId:1,count:50,bound:true})));
 assert.deepEqual(both.map(r=>r.status).sort(),[200,400]);
 assert.deepEqual((await request('/my-items')).data.boundItems,[{itemId:1,count:50}]);
 assert.equal((await request('/deposit',{itemId:1,count:-1})).status,400);
 assert.equal((await db.get('SELECT count FROM guild_warehouse WHERE guild_id=7 AND item_id=1')).count,888);
 console.log('PASS private vault: member isolation, legacy preservation, binding, simultaneous withdrawals');
}finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
