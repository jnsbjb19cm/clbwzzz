import { authStore } from '../core/AuthStore.js';
import { emitQuestEvent } from '../core/QuestEventBus.js';
import { FriendView } from './FriendView.js';
import { rememberApplication, confirmApplication } from './SocialApplications.js';
import './PlayerSocial.css';

const blockedKey = id => 'battle-chat-block:' + authStore.user?.id + ':' + id;
export function chatBlocked(message) {
  const id = Number(message.senderId || message.userId);
  return id > 0 && localStorage.getItem(blockedKey(id)) === '1';
}

function playerUnderPointer(scope,e) {
  if (scope.matches('.hall-roster')) return e.target.closest('.online-player [data-player-id]');
  const targets = scope.querySelectorAll(
    '.pvp-column-player[data-user-id] > :is(img,.wd-doll,.stand-name), [data-player-id] :is(.member-avatar img,.member-avatar .wd-doll,.member-name)'
  );
  // The battlefield lets pointer events pass through portraits. Check only the art and name.
  for (const el of targets) {
    const rect = el.getBoundingClientRect();
    let {width,height} = rect;
    if (el instanceof HTMLImageElement && el.naturalWidth && el.naturalHeight) {
      const scale = Math.min(width/el.naturalWidth,height/el.naturalHeight);
      width = scale*el.naturalWidth;
      height = scale*el.naturalHeight;
    } else if (el.firstChild && !el.classList.contains('wd-doll')) {
      const range = document.createRange();
      range.selectNodeContents(el);
      const text = range.getBoundingClientRect();
      if (e.clientX<text.left || e.clientX>text.right || e.clientY<text.top || e.clientY>text.bottom) continue;
    }
    if (width && Math.abs(e.clientX-rect.left-rect.width/2)<=width/2 && Math.abs(e.clientY-rect.top-rect.height/2)<=height/2) {
      return el.closest('[data-player-id],.pvp-column-player');
    }
  }
  return null;
}

function popup(scope,x,y) {
  scope.querySelector('.player-actions')?.remove();
  const box = document.createElement('div');
  box.className = 'player-actions';
  box.popover = 'auto';
  box.addEventListener('toggle',e=>{ if (e.newState==='closed') box.remove(); });
  box.addEventListener('keydown',e=>e.stopPropagation());
  box.innerHTML = '<button class="player-x" aria-label="关闭">×</button><section>正在读取名片…</section><output></output>';
  box.querySelector('.player-x').onclick = ()=>box.hidePopover();
  scope.append(box);
  box.showPopover();
  const position = () => {
    box.style.left = Math.max(6,Math.min(x,innerWidth-box.offsetWidth-8))+'px';
    box.style.top = Math.max(6,Math.min(y,innerHeight-box.offsetHeight-8))+'px';
  };
  new ResizeObserver((entries,observer)=>{
    if (!box.isConnected) observer.disconnect();
    else position();
  }).observe(box);
  position();
  return box;
}

async function profile(scope,box,id) {
  const section = box.querySelector('section');
  const output = box.querySelector('output');
  const self = id === Number(authStore.user?.id);
  try {
    const data = await authStore.api.get('/social/players/'+id+'?summary=1');
    if (!box.isConnected) return;
    const p = data.profile;
    const name = p.nickname || p.username || '玩家';
    const n = Number(p.rounds)||0, wins = Number(p.wins)||0;
    section.replaceChildren();
    const row = (label,value) => {
      const line = document.createElement('div');
      const b = document.createElement('b');
      b.textContent = value;
      line.append(label,b);section.append(line);
    };
    row('昵称',name);
    row('公会',p.guildName || '暂无公会');
    row('等级',p.level);row('荣誉',p.honor);row('卡牌',p.cardCount + ' 张');
    row('战绩',wins + ' 胜　'+(n-wins)+' 负');
    row('胜率',(n?(wins*100/n).toFixed(1)+'%':'—')+'　共 '+n+' 场');
    const action = (label,fn) => {
      const button = document.createElement('button');
      button.textContent = label;
      button.onclick = async () => {
        button.disabled = true;
        try {await fn(button);}
        catch(err) {output.textContent = err.message;}
        finally {button.disabled = button.dataset.done === '1';}
      };
      box.insertBefore(button,output);
    };
    if (!self && !data.isFriend) action('＋　添加好友', async btn=>{
      const result = await authStore.api.post('/social/friends/request',{userId:id});
      emitQuestEvent('friend_request_sent',{count:1});
      if (result.accepted) confirmApplication('friend_add',id,true);
      else rememberApplication('friend_add',id);
      btn.textContent = result.accepted ? '已成为好友' : '申请已发送，等待同意';
      btn.dataset.done = '1';
    });
    if (data.isFriend || self) action('▤　查看卡牌',async ()=>{
      box.hidePopover();
      const view = new FriendView();
      view.root = scope;
      await view.showProfile(id);
    });
    action('▧　复制昵称', async ()=>{await navigator.clipboard.writeText(name);output.textContent='昵称已复制';});
    const chat = scope.matches('.battle-game-wrap') ? document.querySelector('.battle-chat-shell') : scope.querySelector('.exact-room-chat');
    if (!self && chat) action('✉　私聊',()=>{
      box.hidePopover();
      chat.dispatchEvent(new CustomEvent('player-private',{detail:{id,name}}));
    });
    if (!self) {
      const label = () => chatBlocked({userId:id})?'⊖　移出黑名单':'⊘　加入黑名单';
      action(label(),btn=>{
        const blocked = chatBlocked({userId:id});
        if (blocked) localStorage.removeItem(blockedKey(id));
        else localStorage.setItem(blockedKey(id),'1');
        btn.textContent = label();
        output.textContent = blocked ? '已恢复接收消息' : '本机已屏蔽其房间和战斗消息';
      });
    }
  } catch(err) { section.textContent = err.message; }
}

export function installPlayerMenu(scope) {
  if (!scope) return;
  const open = e=>{
    if (e.target.closest('dialog,input,textarea,button,.battle-social,.player-actions,.room-match-layer:not([data-phase=waiting])')) return;
    const seat = playerUnderPointer(scope,e);
    if (!seat) return;
    const id = Number(seat.dataset.userId || seat.dataset.playerId);
    if (!id) return;
    e.preventDefault();
    e.stopPropagation();
    const box = popup(scope,e.clientX,e.clientY);
    if (id<0) {
      box.querySelector('section').textContent = (seat.textContent.trim() || '人机') + ' · 电脑对手';
      return;
    }
    void profile(scope,box,id);
  };
  scope.addEventListener('contextmenu',open,true);
  scope.addEventListener('click',open,true);
}

export function installBattleSocial(root) {
  const scene = root.querySelector('.battle-game-wrap');
  installPlayerMenu(scene);
  root.querySelector('#battle-friends').onclick = ()=>{
    const layer = document.createElement('div');
    layer.className = 'battle-social';
    layer.innerHTML = '<div role="dialog" aria-label="战斗好友"><button class="player-x" aria-label="关闭好友">×</button><section></section></div>';
    scene.append(layer);
    const close = ()=>layer.remove();
    layer.querySelector('button').onclick = close;
    layer.onkeydown = e=>{ e.stopPropagation(); if(e.key==='Escape') close(); };
    layer.onclick = e=>{e.stopPropagation();if (e.target===layer) close();};
    layer.querySelector('button').focus();
    void new FriendView().render(layer.querySelector('section'));
  };
}
