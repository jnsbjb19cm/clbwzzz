import { authStore } from '../core/AuthStore.js';
import './HallView.css';
import { referenceCharacterMarkup } from './ReferenceInventoryLayout.js';
import { hallStageName } from './HallStageName.js';

const esc = value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const number = value => Math.max(0, Number(value) || 0);
const tabs = {honor:'个人排行',guilds:'公会排行',fastest:'通关时间排行'};
const labels = {honor:'个人荣誉',adventure:'冒险进度',guilds:'公会总荣誉',fastest:'通关时间'};

export class HallView {
  constructor() { this.api = authStore.api; this.tab = 'honor'; this.stage = ''; this.sequence = 0; }

  async render(root) {
    this.root = root;
    root.innerHTML = `<section class="hall-screen">
      <aside class="fame-showcase"><h2>名人堂</h2><div data-hall-podium></div><section data-hall-me></section></aside>
      <section class="fame-ledger">
        <nav class="hall-tabs">${Object.entries(tabs).map(([key,label])=>`<button data-hall-tab="${key}">${label}</button>`).join('')}</nav>
        <div class="hall-toolbar"><span data-hall-description></span><select data-hall-stage aria-label="竞速关卡"></select><button data-hall-refresh>刷新</button></div>
        <div data-hall-content aria-live="polite"></div>
        <footer class="hall-footer"><button data-page="-1" aria-label="上一页">◀</button><span data-hall-status></span><button data-page="1" aria-label="下一页">▶</button></footer>
      </section>
    </section>`;
    this.page=0; this.selected=0;
    const change=tab=>{this.tab=tab;this.page=0;this.selected=0;this.paint();};
    root.querySelector('[data-hall-refresh]').onclick=()=>this.load();
    root.querySelector('.hall-screen').onclick=e=>{
      const action=e.target.closest('button');
      if (!action) return;
      if(action.dataset.hallTab) change(action.dataset.hallTab);
      if(action.dataset.page){this.page+=Number(action.dataset.page);this.selected=this.page*10;this.paint();}
      if(action.hasAttribute('data-rank')){this.selected=Number(action.dataset.rank);this.paint();}
    };
    root.querySelector('[data-hall-stage]').onchange=event=>{this.stage=event.target.value;change('fastest');};
    await this.load();
  }

  async load() {
    const sequence=++this.sequence, root=this.root;
    this.loading=true;this.error='';this.paint();
    try {
      const data=await this.api.get('/social/hall-of-fame');
      if(sequence!==this.sequence || !root.querySelector('.hall-screen'))return;
      this.data=data;
      this.updated=new Date().toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'});
    } catch {
      if(sequence!==this.sequence)return;
      this.data=null;
      this.error='排行加载失败，请点击刷新重试';
    } finally {
      if(sequence===this.sequence && root.querySelector('.hall-screen')){this.loading=false;this.paint();}
    }
  }

  paint() {
    const root=this.root;
    if(!root?.querySelector('.hall-screen'))return;
    const find = key => root.querySelector('[data-hall-'+key+']');
    const speed=this.tab==='fastest', guild=this.tab==='guilds', personal=!speed&&!guild;
    for(const btn of root.querySelectorAll('.hall-tabs button')){
      const active=btn.dataset.hallTab===(personal?'honor':this.tab);
      btn.classList.toggle('active',active);
      btn.setAttribute('aria-pressed',String(active));
    }
    find('refresh').disabled=this.loading;
    const groups=this.data?.fastestGroups || [];
    const group=groups.find(g=>String(g.stageId)===this.stage) || groups[0];
    this.stage=String(group?.stageId??'');
    find('stage').hidden=!speed || !groups.length;
    find('stage').innerHTML=groups.map(g=>`<option value="${esc(g.stageId)}" ${g===group?'selected':''}>${esc(hallStageName(g.stageId,g.difficulty||g.best?.difficulty))}</option>`).join('');
    find('description').innerHTML=personal?['honor','adventure'].map(k=>`<button data-hall-tab="${k}" class="${k===this.tab?'active':''}">${labels[k]}</button>`).join(''):guild?'按成员荣誉总和排名':'最快通关';
    const rows=(speed?group?.top??this.data?.fastest:this.data?.[this.tab]) || [];
    const value=row=>speed?`${(number(row.bestTimeMs)/1000).toFixed(3)} 秒`:this.tab==='adventure'?`${number(row.clearedStages)} 关`:number(row.honor).toLocaleString('zh-CN');
    const pages=Math.max(1,Math.ceil(rows.length/10));
    this.page=Math.max(0,Math.min(this.page,pages-1));
    this.selected=Math.max(0,Math.min(this.selected,rows.length-1));
    const row=rows[this.selected], me=rows.findIndex(r=>guild?Number(r.guildId)===Number(this.data?.myGuildId):Number(r.userId)===Number(authStore.user?.id??authStore.user?.userId));
    find('podium').innerHTML=`<div class="fame-stage"><i></i>${row&&!guild?referenceCharacterMarkup(row, row.userId ?? null):''}</div>
      <div class="fame-name">${row?`第 ${this.selected+1} 名　<strong>${esc(row.nickname)}</strong>　${guild?number(row.memberCount)+' 人':'Lv.'+number(row.level)}`:'虚位以待'}</div>`;
    find('me').innerHTML=`<b>${guild?'我的公会':'我的排名'}</b><strong>${me<0?'暂未上榜':me+1}</strong><b>${labels[this.tab]}</b><strong>${me<0?'—':value(rows[me])}</strong>`;
    find('status').textContent=this.loading?'正在刷新…':this.error?'刷新失败':`${this.page+1} / ${pages}`;
    root.querySelector('[data-page="-1"]').disabled=!this.page;
    root.querySelector('[data-page="1"]').disabled=this.page===pages-1;
    find('content').innerHTML=`<header><span>排名</span><span>${guild?'公会':'昵称'}</span><span>${labels[this.tab]}</span></header>`+
      (rows.length?rows.slice(this.page*10,this.page*10+10).map((r,i)=>{
        const rank=this.page*10+i;
        return `<button data-rank="${rank}" aria-pressed="${rank===this.selected}"><span>${rank+1}</span><span>${esc(r.nickname)}</span><span>${value(r)}</span></button>`;
      }).join(''):`<p>${this.loading?'正在读取排行…':this.error||'虚位以待，暂时还没有纪录'}</p>`);
  }
}
