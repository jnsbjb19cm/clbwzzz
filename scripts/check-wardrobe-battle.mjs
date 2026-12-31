import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import { Server } from 'socket.io';
import { io as connect } from 'socket.io-client';
import { chromium } from '@playwright/test';
import { createServer as vite } from 'vite';

process.env.DB_CLIENT = 'sqlite';
process.env.DATABASE_PATH = ':memory:';
const { getPvpCardDb } = await import('../server/battle/PvpCardDb.js');
const { roomManager } = await import('../server/rooms/RoomManager.js');
const { installPvpGameplayFinal } = await import('../server/battle/PvpGameplayInstall.js');
const { registerPvpAuthorityHandlers, stopAllPvpAuthorityBattles } = await import('../server/socket/registerPvpAuthorityHandlers.js');
installPvpGameplayFinal();
const {installPvpCombatPolishFinal}=await import('../server/battle/PvpCombatPolishFinal.js');
installPvpCombatPolishFinal();
const dir='artifacts/wardrobe/';
await mkdir(dir,{recursive:true});
const http=createServer();
const io=new Server(http);
const participants = [1,2].map(id=>({id, nickname:id===1?'青叶':'白鹤',level:10}));
const room=roomManager.createRoom({user:participants[0],mode:'pvp',size:'2v2',mapId:2});
roomManager.joinRoom({user:participants[1],roomId:room.id,preferredTeam:'red'});
roomManager.setRandomMatch(1,true);
roomManager.setReady(2,true);
roomManager.markStarted(1);
io.use((socket,next)=>{
  const id=Number(socket.handshake.auth.token);
  socket.user={id};
  if(id<3) {
    roomManager.getRoomByUser(id).members.get(id).socketId=socket.id;
    socket.join('room:'+room.id);
  }
  next();
});
registerPvpAuthorityHandlers(io,{cardDb:getPvpCardDb()});
const server=await vite({logLevel:'error', server:{host:'127.0.0.1',port:0,hmr:false,open:false}});
let browser, opponent, spectator;
try {
  http.listen(0,'127.0.0.1');
  await once(http,'listening');
  const url='http://127.0.0.1:'+http.address().port;
  await server.listen();
  browser=await chromium.launch({channel:'msedge'});
  const page=await browser.newPage({viewport:{width:1280,height:720}});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.setDefaultTimeout(15000);
  await page.route('**/api/**',r=>r.fulfill({status:401,contentType:'application/json',body:'{}'}));
  await page.goto('http://127.0.0.1:'+server.httpServer.address().port+'/',{waitUntil:'domcontentloaded',timeout:90000});
  await page.waitForFunction(()=>window.__renderPvpWildernessBattleFixture && window.__clbwzAppInstance?.db,null,{timeout:60000});
  await page.evaluate(async()=>{
    const {setPlayerStorageUser}=await import('/src/core/PlayerStorage20261010.js');
    const {doll,outfit,saveOutfit,tryPiece}=await import('/src/ui/wardrobe/Looks.js');
    setPlayerStorageUser(1);
    const knight=tryPiece(outfit({model:'female'}),'suit','nature');
    saveOutfit('1',knight);
    const stage=document.createElement('div');
    stage.id='looks-check';
    stage.style.cssText='display:grid;grid-template-columns:repeat(3,1fr);position:fixed;inset:0 auto auto 0;width:100vw;z-index:2147483647;background:linear-gradient(#f3f2d0,#c8dd9e)';
    stage.innerHTML=[outfit(),outfit({ring:'leaf',neck:'leaf',eye:'joker'}),outfit({neck:'bunny',ring:'koi',glass:'baker',eye:'joker'}),knight,
      outfit({model:'female',neck:'leaf',glass:'leaf',eye:'joker',ring:'leaf'}),outfit({hair:'corgi',clothes:'corgi',eye:'dj',ring:'bunny',neck:'koi',glass:'corgi'})].map(doll).join('');
    document.body.append(stage);
  });
  await page.waitForTimeout(700);
  await page.locator('#looks-check').screenshot({path:dir+'fitting-details.png'});
  await page.evaluate(async({url,roomId})=>{
    document.querySelector('#looks-check').remove();
    document.body.classList.add('battle-immersive');
    const {SocketClient}=await import('/src/network/SocketClient.js');
    const socket=new SocketClient({url,getToken:()=> '1'});
    await window.__renderPvpWildernessBattleFixture({roomId,socket,mapId:'2'});
  },{url,roomId:room.id});
  const stand=id=>page.locator('.pvp-column-player[data-user-id="'+id+'"]');
  await stand(1).locator('.wd-female .wd-clothes.wd-nature').waitFor();
  opponent=connect(url,{auth:{token:2},transports:['websocket']});
  await once(opponent,'connect');
  const result=await opponent.timeout(5000).emitWithAck('pvp:authority:join',{outfit:{model:'male',clothes:'crane',hair:'crane',wings:'crane',hat:'crane',ring:'crane',weapon:'crane',neck:'crane',face:'../bad',userId:1}});
  assert.ok(result.ok,result.message);
  await stand(2).locator('.wd-male .wd-clothes.wd-crane').waitFor();
  assert.equal(await page.locator('.pvp-column-player > img').count(),2);
  assert.equal(await page.locator('.pvp-column-player > .wd-doll').count(),2);
  assert.equal(await stand(2).locator('.stand-name').textContent(),'白鹤');
  spectator=connect(url,{auth:{token:3},transports:['websocket']});
  await once(spectator,'connect');
  let roster;
  spectator.on('pvp:authority:outfits',data=>{roster=data.outfits});
  const joined=await spectator.timeout(5000).emitWithAck('pvp:authority:spectate',{roomId:room.id});
  assert.ok(joined.ok,joined.message);
  assert.deepEqual(Object.keys(roster),['1','2']);
  assert.equal(roster[1].clothes,'nature');
  assert.equal(roster[2].face,'base');
  assert.equal(roster[2].userId,undefined);
  const checkStands=async()=>{
    const poses=await page.locator('.pvp-column-player > .wd-doll').evaluateAll(nodes=>nodes.map(node=>{
      const rig=node.querySelector('.wd-rig'), body=node.querySelector('.wd-body').getBoundingClientRect();
      const name=node.parentNode.querySelector('.stand-name').getBoundingClientRect();
      const direction=el=>new DOMMatrix(getComputedStyle(el).transform).a;
      const sourceDirection=node.matches('.wd-female') ? -1 : 1;
      return [node.closest('.left') ? 1 : -1,sourceDirection*Math.sign(direction(node)*direction(rig)),
        body.left>=0&&body.right<=innerWidth,body.bottom<=name.top+3];
    }));
    assert.deepEqual(poses,[[1,1,true,true],[-1,-1,true,true]]);
  };
  for(const [width,height] of [[854,480],[1920,1080],[1280,720]]) {
    await page.setViewportSize({width,height});
    await page.waitForTimeout(350);
    await checkStands();
  }
  await page.screenshot({path:dir+'battle-outfits.png'});
  await page.evaluate(async()=>{
    window.__pvpFixtureSocket.disconnect();
    window.__destroyPvpWildernessFixture();
    const {BattleView}=await import('/src/ui/BattleView.js');
    const {db,heroSkills,cardInventory,player}=window.__clbwzAppInstance;
    document.body.classList.add('battle-immersive');
    const root=document.createElement('div');
    root.id='lobby-battle';
    document.body.replaceChildren(root);
    const view=window.testBattle=new BattleView(db,{heroSkills,cardInventory,player,stageId:10001});
    view.viewRoot=root;
    await view.enterBattle(view.deckSlots,10001);
  });
  await page.locator('.wd-solo-stand .wd-female .wd-clothes.wd-nature').waitFor();
  await page.locator('[data-adventure-portrait]').waitFor();
  await page.waitForTimeout(550);
  await page.screenshot({path:dir+'adventure-outfit.png'});
  await page.evaluate(()=>window.testBattle.destroy());
  assert.deepEqual(errors,[]);
  console.log('PASS wardrobe solo, multiplayer, late opponent, spectator, bot isolation');
} finally {
  opponent?.disconnect();
  spectator?.disconnect();
  await browser?.close();
  stopAllPvpAuthorityBattles();
  await io.close();
  await server.close();
}
