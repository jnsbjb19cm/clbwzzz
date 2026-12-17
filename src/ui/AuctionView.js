import { authStore } from '../core/AuthStore.js';
import { ItemDatabase } from '../core/ItemDatabase.js';
import { itemIconMarkup } from './ItemIcon.js';
import { bindItemHover } from './ItemHover.js';
import { AUCTION_RULES } from './EconomyHelp.js';
import './AuctionView.css';

const items = new ItemDatabase();
const name = id => items.getById(Number(id))?.name || '道具 #' + id;
const esc = str => String(str ?? '').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const number = value => Number(value).toLocaleString('zh-CN');
const unit = currency => currency === 'diamond' ? '钻石' : '金币';
const icon = id => `<span class="market-icon">${itemIconMarkup(id)}</span>`;
const money = row => `<span class="market-price ${row.currency}">${number(row.price)}<i aria-label="${unit(row.currency)}"></i></span>`;
const wing = `<svg viewBox="0 0 128 42" aria-hidden="true">
 <path fill="#ffac39" stroke="#ffe8a1" stroke-width="2" d="M1 8Q12 4 26 10T58 10L57 26Q39 30 24 24T1 22L8 15Z"/>
 <path fill="#fff9b2" d="M18 10l2 4 5 1-4 3 1 4-4-3-4 3 1-5-4-3h5zM36 14l2 3 4 1-3 2 1 4-4-2-3 2 1-4-3-2 4-1z"/>
 <g fill="#eafaff" stroke="#144477" stroke-width="2"><path d="M114 37Q70 44 52 28Q43 19 62 19Q45 -1 72 10Q92 -2 102 20Z"/>
 <path d="M62 19Q68 27 83 27M72 10Q73 18 88 22M59 33Q60 27 69 30" fill="none" stroke="#78c4fb"/></g></svg>`;

const AUCTION_CATEGORIES = Object.freeze(['材料', '功能', '装备', '卡牌', '其他', '全部物品']);
const EQUIPMENT_SHOW_TYPES = new Set(['头盔', '护甲', '披肩', '武器', '翅膀', '首饰', '套装']);

/** 拍卖行左侧分类：材料 / 功能 / 装备 / 卡牌 / 其他（不按品质细分）。 */
function auctionCategoryOf(item) {
  if (!item) return '其他';
  const id = Number(item.id ?? item.itemId ?? item.item_id) || 0;
  const showType = String(item.showType ?? item.show_type ?? '').trim();
  const name = String(item.name ?? item.item_name ?? '');
  if ((id >= 20001 && id <= 29999) || EQUIPMENT_SHOW_TYPES.has(showType)) return '装备';
  if (
    Number(item.type) === 2
    || (id >= 10001 && id <= 10005)
    || (id >= 30001 && id <= 30099)
    || (id >= 50001 && id <= 50041)
    || (id >= 60110 && id <= 60113)
    || showType === '强化'
    || showType.includes('材料')
    || name.includes('DNA')
    || name.includes('碎片')
  ) return '材料';
  if (
    ['功能道具', '技能书', '战斗道具', '药水', '功能'].includes(showType)
    || (id >= 80 && id <= 99)
    || (id >= 60001 && id <= 60017)
  ) return '功能';
  if (
    ['卡包', '卡蛋', '体验卡'].includes(showType)
    || /卡包|卡蛋|体验卡/.test(name)
    || Number(item.function) === 13
    || Number(item.function) === 64
  ) return '卡牌';
  return '其他';
}

function remaining(ms) {
  if (ms <= 0) return '已到期';
  const minutes = Math.ceil(ms / 60000);
  return minutes < 60 ? minutes + ' 分钟' : Math.floor(minutes / 60) + '时' + (minutes % 60) + '分';
}

export class AuctionView {
  api = authStore.api;
  rows = [];
  bag = [];
  wallet = {};
  page = 1;
  sort = 0;
  selling = false;
  category = '全部物品';
  query = '';
  offset = 0;

  render(root) {
    this.root = root;
    this.$ = selector => root.querySelector(selector);
    root.innerHTML = `
      <section class="blue-market" aria-label="拍卖行">
        <header>
          <nav><button data-tab="browse" class="on">浏览</button><button data-tab="sell">寄售</button></nav>
          <h2>${wing}<b>拍卖行</b>${wing}</h2>
          <details class="economy-help-panel"><summary>交易说明</summary>
            <ol>${AUCTION_RULES.map(([title,text])=>`<li><b>${title}</b> ${text}</li>`).join('')}</ol>
          </details>
          <button class="market-close" aria-label="关闭拍卖行">✖</button>
        </header>
        <form class="market-search">
          <input aria-label="物品名称" placeholder="请输入物品名称" maxlength="48"><button>搜索</button>
        </form>
        <aside class="market-catalog">
          <div class="market-types"></div>
          <div class="market-range">
            <b>价格区间</b><select aria-label="筛选币种"><option value="">全部币种</option><option value="diamond">钻石</option><option value="gold">金币</option></select>
            <div><input type="number" min="1" placeholder="最低价" aria-label="最低价"> 至 <input type="number" min="1" placeholder="最高价" aria-label="最高价"></div>
          </div>
        </aside>
        <aside class="market-sell" hidden>
          <strong>寄售物品</strong>
          <button class="market-pick"></button>
          <label>寄售数量<input id="auction-grid-count" type="number" min="1" value="1" required><button id="auction-grid-all">全部</button></label>
          <label>一口价<select aria-label="寄售币种"><option value="diamond">钻石</option><option value="gold">金币</option></select><input id="auction-grid-price" aria-label="整组一口价" type="number" min="1" max="1000000000" required placeholder="整组总价"></label>
          <div class="market-quote"></div>
          <div class="market-time">寄售限时 <small>保管费 0 金币</small></div>
          <div class="market-hours">${[8,12,48].map(h=>`<label><input type="radio" name="hours" value="${h}" ${h===8?'checked':''}>${h} 小时</label>`).join('')}</div>
          <button id="auction-grid-post" class="market-go" disabled>开始寄售</button>
        </aside>
        <main class="market-list">
          <div class="market-columns"><span>名称</span><span>数量</span><span>剩余时间</span><span>出售者</span><button class="market-sort">一口价 ◆</button></div>
          <div class="market-rows"></div>
          <form class="market-pages"><button type="button" data-step="-1" aria-label="上一页">◀</button><output></output><button type="button" data-step="1" aria-label="下一页">▶</button>
            <label>跳转到 <input type="number" min="1" required aria-label="页码"> 页</label><button>确定</button>
          </form>
        </main>
        <footer><div class="market-wallet"></div><span role="status"></span><button class="market-refresh">刷新</button><button class="market-action" disabled>购买</button></footer>
        <dialog class="market-dialog"></dialog>
      </section>`;
    const $ = this.$;
    $('.market-close').onclick = () => root.closest('.city-modal-window')?.querySelector('.city-modal-close')?.click();
    root.querySelectorAll('[data-tab]').forEach(btn => btn.onclick = () => {
      this.selling = btn.dataset.tab === 'sell';
      root.querySelectorAll('[data-tab]').forEach(el => el.classList.toggle('on',el===btn));
      $('.market-sell').hidden = !this.selling;
      $('.market-catalog').hidden = this.selling;
      $('.market-search input').value = this.query = '';
      $('details').open = false;
      this.note('');
      this.resetList();
    });
    $('.market-search').onsubmit = e => {e.preventDefault(); this.query = $('.market-search input').value.trim().toLowerCase(); this.resetList();};
    $('.market-search input').oninput = e => {if (!e.target.value) {this.query=''; this.resetList();}};
    $('.market-range').oninput = () => this.resetList();
    $('.market-sort').onclick = e => {
      this.sort = this.sort === 1 ? -1 : 1;
      e.currentTarget.textContent = '一口价 ' + (this.sort === 1 ? '▲' : '▼');
      this.resetList();
    };
    root.querySelectorAll('[data-step]').forEach(b=>b.onclick=()=>{this.page+=Number(b.dataset.step);this.drawList();});
    $('.market-pages').onsubmit = e=>{e.preventDefault();this.page=Number($('.market-pages input').value);$('.market-pages input').value='';this.drawList();};
    $('.market-refresh').onclick = () => this.load('已刷新');
    $('.market-action').onclick = () => this.confirmRow();
    $('.market-pick').onclick = () => this.pick();
    $('.market-sell').oninput = () => this.quote();
    $('#auction-grid-all').onclick = () => {$('#auction-grid-count').value=this.maxCount();this.quote();};
    $('#auction-grid-post').onclick = () => this.post();
    this.drawTypes();
    this.drawPick();
    this.drawList();
    return this.load();
  }

  note(message) {this.$('[role=status]').textContent=message;}
  async load(message='') {
    if (this.busy) return;
    this.busy=true;
    this.$('.blue-market').inert=true;
    this.note('正在刷新…');
    try {
      const {listings,items:bag,wallet,now}=await this.api.get('/auction/market');
      this.offset=now-Date.now();
      this.wallet=wallet;
      this.rows=listings;
      this.bag=bag;
      this.$('.market-wallet').innerHTML=['gold','diamond'].map(currency=>unit(currency)+money({currency,price:wallet[currency]})).join('');
      if (!this.maxCount()) this.itemId=null;
      this.drawPick();
      this.drawList();
      this.note(message);
    } catch (e) {this.note((message ? message+'，' : '')+'刷新失败，请重试');}
    finally {this.busy=false;this.$('.blue-market').inert=false;}
  }

  drawTypes() {
    const box=this.$('.market-types');
    box.innerHTML=AUCTION_CATEGORIES.map(category=>`
      <button class="${this.category===category?'on':''}" data-category="${category}">${category}</button>`).join('');
    box.onclick=e=>{
      const button=e.target.closest?.('button[data-category]');
      if(!button)return;
      this.category=button.dataset.category;
      this.drawTypes();
      this.resetList();
    };
  }

  resetList(){this.page=1;this.selected=null;this.drawList();}
  active(row){return !row.expiresAt || row.expiresAt>Date.now()+this.offset;}
  mine(row){return Number(row.sellerId)===Number(this.wallet.userId);}
  drawList(){
    const $=this.$;
    const [lo,hi]=this.root.querySelectorAll('.market-range input');
    const currency=$('.market-range select').value;
    const invalid=!this.selling && hi.value && +lo.value>+hi.value;
    const filtered=this.rows.filter(r=>{
      if(!this.active(r)||!name(r.itemId).toLowerCase().includes(this.query))return false;
      if(this.selling)return this.mine(r);
      const def=items.getById(Number(r.itemId));
      return (this.category==='全部物品'||auctionCategoryOf(def)===this.category)
        && (!currency||r.currency===currency) && r.price>=+lo.value && (!hi.value||r.price<=+hi.value);
    });
    if(this.sort)filtered.sort((a,b)=>this.sort*(a.price-b.price));
    const pages=Math.max(1,Math.ceil(filtered.length/5));
    this.page=Math.max(1,Math.min(pages,this.page));
    const visible=filtered.slice(this.page*5-5,this.page*5);
    this.selected=visible.find(r=>r.listingId===this.selected?.listingId);
    $('.market-pages output').textContent=this.page+' / '+pages;
    $('.market-pages input').max=pages;
    $('[data-step="-1"]').disabled=this.page===1;
    $('[data-step="1"]').disabled=this.page===pages;
    const box=$('.market-rows');
    box.innerHTML=Array.from({length:5},(_,i)=>{
      const r=visible[i];
      if(!r)return '<div class="market-row"><span></span></div>';
      return `<button class="market-row" aria-pressed="${r===this.selected}">
        ${icon(r.itemId)}<span>${esc(name(r.itemId))}</span><span>${r.count}</span>
        <span>${r.expiresAt?remaining(r.expiresAt-Date.now()-this.offset):'长期'}</span>
        <span>${esc(r.sellerName)}${this.mine(r)?'（我）':''}</span>${money(r)}</button>`;
    }).join('');
    if(!visible.length)box.insertAdjacentHTML('beforeend',`<p>${invalid?'最低价不能高于最高价':this.query?'没有匹配的物品':this.selling?'暂无寄售物品':'暂无符合条件的物品'}</p>`);
    box.querySelectorAll('button').forEach((b,i)=>{
      const r=visible[i];
      bindItemHover(b.firstElementChild,items.getById(Number(r.itemId)),{count:r.count,bound:false},items.craftRegistry);
      b.onclick=()=>{
        this.selected=r;
        box.querySelectorAll('button').forEach(el=>el.setAttribute('aria-pressed',el===b));
        this.note(!this.selling&&this.mine(r)?'自己的物品可在寄售页撤回':'');
        this.drawAction();
      };
    });
    this.drawAction();
    clearTimeout(this.timer);
    if(this.rows.some(r=>r.expiresAt&&this.active(r)))this.timer=setTimeout(()=>{
      if(this.root.isConnected){this.drawList();this.quote();}
    },15000);
  }

  drawAction(){
    const action=this.$('.market-action');
    action.textContent=this.selling?'取消寄售':'购买';
    action.disabled=!this.selected || (!this.selling&&this.mine(this.selected));
  }

  maxCount(){return Math.min(10000,this.bag.find(r=>r.itemId===this.itemId)?.count||0);}
  drawPick(){
    const $=this.$;
    $('.market-pick').innerHTML=this.itemId
      ? icon(this.itemId)+'<span>'+esc(name(this.itemId))+'<small>可寄售 × '+number(this.maxCount())+'</small></span>'
      : '<span>＋</span>点击选择未绑定物品';
    $('#auction-grid-count').max=this.maxCount();
    $('#auction-grid-all').disabled=!this.itemId;
    this.quote();
  }
  quote(){
    const $=this.$, count=$('#auction-grid-count'), price=$('#auction-grid-price');
    const currency=$('.market-sell select').value;
    const valid=this.itemId && count.validity.valid;
    const prices=this.rows.filter(r=>r.itemId===this.itemId&&r.currency===currency&&this.active(r)).map(r=>r.price*count.value/r.count);
    let text='请选择物品';
    if(this.itemId && !valid)text='数量为 1～'+number(this.maxCount());
    if(valid)text=prices.length?number(Math.min(...prices))+'～'+number(Math.max(...prices))+' '+unit(currency):'暂无同类报价';
    if(price.value&&!price.validity.valid)text='限 1～10 亿整数';
    $('.market-quote').textContent='参考区间　'+text;
    $('#auction-grid-post').disabled=!valid || !price.validity.valid;
  }
  pick(){
    const dialog=this.$('dialog');
    dialog.innerHTML='<div class="market-pop"><strong>选择寄售物品</strong><button class="market-close" aria-label="取消选择">✖</button><input placeholder="搜索未绑定物品" aria-label="搜索未绑定物品"><div class="market-bag"></div></div>';
    dialog.querySelector('button').onclick=()=>dialog.close();
    const input=dialog.querySelector('input');
    const draw=()=>{
      const rows=this.bag.filter(r=>name(r.itemId).toLowerCase().includes(input.value.trim().toLowerCase()));
      dialog.querySelector('.market-bag').innerHTML=rows.map(r=>`<button data-auction-item="${r.itemId}">${icon(r.itemId)}<span>${esc(name(r.itemId))}</span><b>×${r.count}</b></button>`).join('')||'<p>没有可寄售的物品</p>';
      dialog.querySelectorAll('[data-auction-item]').forEach((b,i)=>{
        const r=rows[i];
        bindItemHover(b,items.getById(Number(r.itemId)),{count:r.count,bound:false},items.craftRegistry);
        b.onclick=()=>{
          this.itemId=r.itemId;
          this.$('#auction-grid-count').value=1;
          this.$('#auction-grid-price').value='';
          this.drawPick();dialog.close();this.$('#auction-grid-price').focus();
        };
      });
    };
    input.oninput=draw;draw();dialog.showModal();
  }
  confirm(title,content,run){
    const dialog=this.$('dialog');
    dialog.innerHTML=`<div class="market-pop"><strong>${title}</strong><p>${content}</p><div><button class="market-go">确认</button> <button>返回</button></div></div>`;
    const [ok,back]=dialog.querySelectorAll('button');
    back.onclick=()=>dialog.close();
    ok.onclick=async()=>{
      if(this.busy)return;
      dialog.close();
      this.busy=true;
      this.$('.blue-market').inert=true;
      this.note('交易处理中…');
      let result;
      try{result=await run();}
      catch(e){result=e.message||'交易失败，请刷新核对';}
      finally{this.busy=false;await this.load(result);}
    };
    dialog.showModal();back.focus();
  }
  post(){
    const $=this.$;
    const offer={itemId:this.itemId,count:+$('#auction-grid-count').value,price:+$('#auction-grid-price').value,
      currency:$('.market-sell select').value,hours:+$('.market-hours :checked').value};
    this.confirm('确认寄售',`${esc(name(offer.itemId))} × ${offer.count}<br>整组一口价 ${money(offer)} · ${offer.hours} 小时`,async()=>{
      await this.api.post('/auction',offer);
      this.itemId=null;$('#auction-grid-price').value='';$('#auction-grid-count').value=1;
      this.query=$('.market-search input').value='';this.page=1;this.sort=0;$('.market-sort').textContent='一口价 ';
      return '已上架';
    });
  }
  confirmRow(){
    const row=this.selected;
    if(!row)return;
    const cancel=this.selling;
    this.confirm(cancel?'取消寄售':'确认购买',`${esc(name(row.itemId))} × ${row.count}<br>${cancel?'整组退回背包':'整组支付 '+money(row)}`,async()=>{
      if(cancel)await this.api.delete('/auction/'+row.listingId);
      else await this.api.post('/auction/buy',{listingId:Number(row.listingId),currency:row.currency,price:Number(row.price)});
      this.selected=null;
      return cancel?'已退回背包':'已购入背包';
    });
  }
}
