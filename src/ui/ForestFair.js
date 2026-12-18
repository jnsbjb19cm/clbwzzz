import './ForestFair.css';
import { authStore } from '../core/AuthStore.js';
import { emitQuestEvent } from '../core/QuestEventBus.js';
import { ALL_LIT, toggleLamp, dailyPrizes, stampPrizes, fairTabs } from '../data/ForestFair.js';
import { applyItems, applyProfile } from './QuestRewardDatabaseAuthority20260908.js';

const url = '/player/activity/fair';
const icon = {pairs:7,lights:22,stamps:11};
const dayLabels = ['一','二','三','四','五','六','日'];
const fresh = () => ({matches:[],open:[],attempts:0,presses:new Set(),steps:0,hint:-1});
const indices = Array.from({length:9},(_,i)=>i);

function lampHint(mask) {
  for(let bits=1;bits<=ALL_LIT;bits++) {
    const steps=indices.filter(i=>bits & (1<<i));
    if(steps.reduce(toggleLamp,mask)===ALL_LIT) return steps[0];
  }
  return -1;
}

export class ForestFair {
  constructor(view, chips, describe) {
    this.view=view;
    this.chips=chips;
    this.describe=describe;
    this.play=fresh();
    this.account=authStore.user?.id;
  }
  icon(id,css='activity-tab-icon') {
    return `<img class="${css}" src="/sprites/cards/${icon[id]}.png" alt="">`;
  }
  earned(id) { return this.state?.stamps.includes(this.state.day+'/'+id); }
  syncQuests() {
    if(this.account!==authStore.user?.id) return;
    const {day,stamps}=this.state;
    if(stamps.length) emitQuestEvent('fair_stamp',{
      daily:stamps.filter(s=>s.startsWith(day+'/')).length,weekly:stamps.length
    });
  }
  status(id) {
    if(id==='stamps') {
      if(!this.state) return '每周自选礼';
      if(stampPrizes.some(t=>this.state.stamps.length>=t.need && this.state.claimed[t.need]==null)) return '有礼物可选';
      return '本周 '+this.state.stamps.length+' 枚';
    }
    return this.earned(id) ? '今日已领' : this.solved(id) ? '可领取' : '每日一题';
  }
  banner([id,title,desc]) {
    return {title,desc,kicker:id==='stamps'?'每周活动':'每日小游戏',
      meta:id==='stamps'?'每周一 08:00 更新':'每天 08:00 换题 · 不限重试',art:this.icon(id,'activity-banner-art')};
  }
  active() { return this.view.root?.querySelector('[data-fair]') && this.account===authStore.user?.id; }
  async load() {
    if(this.loading) return;
    this.loading=true;
    this.error=false;
    try {
      const state=await authStore.api.get(url);
      if(!state?.board) throw new Error();
      if(this.state?.day!==state.day) this.play=fresh();
      this.state=state;
      this.syncQuests();
    } catch {this.error=true;}
    finally {
      this.loading=false;
      if(this.active()) this.view.render(this.view.root);
    }
  }
  solved(id) {
    if(!this.state) return false;
    return id==='pairs' ? this.play.matches.length===12 : this.mask()===ALL_LIT;
  }
  mask() {return [...this.play.presses].reduce(toggleLamp,this.state.board.lights);}
  page(id) {
    if(!this.state) return `<div data-fair class="fair-message">${this.error?'暂时读不到活动进度　<button data-reload>重试</button>':'正在打开游园手册…'}</div>`;
    if(id==='stamps') return this.book();
    const pairs=id==='pairs',done=this.earned(id),ready=this.solved(id);
    const p=this.play;
    const header=pairs ? '已配对 '+(done?6:p.matches.length/2)+' / 6' :
      '已点亮 '+(done?9:indices.filter(i=>this.mask()&(1<<i)).length)+' / 9';
    return `<div data-fair class="fair-play">
      <div class="fair-board ${id}">${pairs ? this.cards(done) : this.lamps(done)}</div>
      <div class="fair-summary"><h2>${header}</h2>
        <p>${done?'今天的印章已收好':ready?'挑战成功！领取奖励，收下今天的印章。':pairs?'翻开两张牌，图案相同就能留下。已尝试 '+p.attempts+' 次。':'按下一个格子的灯后，相邻的格子会变成相反的状态。已走 '+p.steps+' 步。'}</p>
        <div class="fair-tools">${done||ready?'':`<button data-reset>重新开始</button>${pairs?'':'<button data-hint>提示一步</button>'}`}</div>
        <div class="fair-prize"><b>今日奖励</b><div class="activity-reward-chips">${this.chips(dailyPrizes[id])}</div>印章 × 1</div>
        <button class="activity-claim primary" data-fair-claim ${done||!ready||this.busy?'disabled':''}>${done?'今日已领取':ready?'领取奖励':'待完成'}</button>
        <button data-book>查看集章册　›</button>
      </div></div>`;
  }
  cards(done) {
    return this.state.board.pairs.map((res,i)=>{
      const kept=done||this.play.matches.includes(i), face=kept||this.play.open.includes(i);
      return `<button data-tile="${i}" aria-label="第${i+1}张${kept?'，已配对':''}" class="${kept?'kept':face?'turned':''}" ${face?'disabled':''}>
        ${face?`<img src="/sprites/cards/${res}.png" alt="伙伴${res}">`:'<span>✦</span>'}</button>`;
    }).join('');
  }
  lamps(done) {
    const mask=this.mask();
    return indices.map(i=>`<button data-tile="${i}" aria-label="第${i+1}盏" aria-pressed="${done||!!(mask&(1<<i))}"
      class="${this.play.hint===i?'hint':''}" ${done||mask===ALL_LIT?'disabled':''}><span></span></button>`).join('');
  }
  book() {
    const {stamps,claimed,weekday,week}=this.state;
    const days=dayLabels.map((label,i)=>{
      const date=new Date(Date.parse(week)+i*86400000).toISOString().slice(0,10);
      const count=stamps.filter(s=>s.startsWith(date+'/')).length;
      return `<div class="${weekday===i?'today':''}"><small>${weekday===i?'今天':'周'+label}</small><div>${[1,2].map(n=>`<span class="${count>=n?'ink':''}">★</span>`).join('')}</div></div>`;
    }).join('');
    return `<div data-fair class="fair-book"><h2>本周收集　${stamps.length} / 14</h2><div class="fair-days">${days}</div>
      ${stampPrizes.map(({need,options})=>`<div class="fair-tier"><strong>${need} 枚</strong>
        ${options.map((item,i)=>`<button data-need="${need}" data-choice="${i}" ${stamps.length<need||claimed[need]!=null||this.busy?'disabled':''}>
          ${this.chips({item})}<small>${claimed[need]===i?'已领取':claimed[need]!=null?'未选':stamps.length<need?'还差 '+(need-stamps.length)+' 枚':'选这份'}</small></button>`).join('')}
      </div>`).join('')}<p>每档任选一份礼物，领取不消耗印章。活动道具均为绑定。</p></div>`;
  }
  draw() { if(this.active()) this.view.render(this.view.root); }
  turn(id,i) {
    const p=this.play;
    if(this.earned(id)||this.solved(id)||this.busy) return;
    if(id==='lights') {
      p.hint=-1;p.steps++;
      if(!p.presses.delete(i)) p.presses.add(i);
    } else {
      if(p.open.length===2 || p.open.includes(i) || p.matches.includes(i)) return;
      p.open.push(i);
      if(p.open.length===2) {
        p.attempts++;
        if(this.state.board.pairs[p.open[0]]===this.state.board.pairs[i]) {
          p.matches.push(...p.open);p.open=[];
        } else setTimeout(()=>{
          if(p!==this.play) return;
          p.open=[];
          if(this.view.activeTab==='pairs') this.draw();
        },680);
      }
    }
    this.draw();
  }
  async claim(payload) {
    if(this.busy||!this.active()) return;
    this.busy=true;
    this.draw();
    try {
      const data=await authStore.api.post(url,payload);
      if(authStore.user?.id!==this.account) return;
      this.state=data.state;
      applyProfile(this.view,data.profile);
      applyItems(this.view,data.items);
      this.view.onPlayerUpdate?.();
      this.syncQuests();
      this.busy=false;
      this.draw();
      this.view.toast('已领取 '+this.describe(data.reward));
    } catch(e) {
      this.busy=false;
      if(e.status===409) await this.load();
      else this.draw();
      this.view.toast(e.message || '领取失败，请重试');
    }
  }
  bind(root,id) {
    const panel=root.querySelector('[data-fair]');
    if(!panel) return;
    if(!this.state && !this.error) void this.load();
    panel.onclick=e=>{
      const b=e.target.closest('button');
      if(!b || b.disabled) return;
      this.view.playClick();
      if(b.hasAttribute('data-reload')) return this.load();
      const day=this.state.day;
      if(b.hasAttribute('data-tile')) return this.turn(id,Number(b.dataset.tile));
      if(b.hasAttribute('data-book')) return root.querySelector('[data-activity-tab=stamps]').click();
      if(b.hasAttribute('data-hint')) this.play.hint=lampHint(this.mask());
      if(b.hasAttribute('data-reset')) {
        if(id==='lights') Object.assign(this.play,{steps:0,presses:new Set(),hint:-1});
        else this.play={...this.play,open:[],matches:[],attempts:0};
      }
      if(b.hasAttribute('data-fair-claim')) return this.claim({day,game:id,moves:id==='pairs'?this.play.matches:[...this.play.presses]});
      if(b.hasAttribute('data-need')) {
        const need=Number(b.dataset.need),choice=Number(b.dataset.choice);
        const item=stampPrizes.find(t=>t.need===need).options[choice];
        return this.view.openConfirm('确认领取', '选择 '+this.describe({item})+' 后，本档另一份奖励将无法领取。',()=>this.claim({day,game:id,need,choice}));
      }
      this.draw();
    };
  }
  overview() {
    return fairTabs.slice(0,2).map(([id,title])=>'<p>'+title+'　'+this.describe(dailyPrizes[id])+' · 印章 ×1</p>').join('')+
      stampPrizes.map(t=>'<p>'+t.need+' 枚任选　'+t.options.map(item=>this.describe({item})).join(' 或 ')+'</p>').join('');
  }
}
