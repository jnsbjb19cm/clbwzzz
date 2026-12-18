import { authStore } from '../core/AuthStore.js';
import { formatCraftCardName } from '../core/constants.js';
import { MAIL_POSTAGE, MAIL_DAYS, MAX_PRICE } from '../core/MailRules.js';
import { gameConfirm, gameNotice } from './GameFeedback.js';
import { bagItemIcon } from './BagView.js';
import './MailView.css';

const icon = new URL('../../resources/img/mail.png', import.meta.url).href;
const sender = m => m.senderId == null ? '系统邮件' : (m.nickname || '好友');
const date = ms => new Date(Number(ms)).toLocaleString('zh-CN', {month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
const waiting = m => (m.gold > 0 || m.attachment) && !m.claimedAt;

export class MailView {
  constructor(player, onPlayerUpdate, context) {
    this.player = player;
    this.onPlayerUpdate = onPlayerUpdate;
    this.db = context.db;
    this.itemDb = context.itemDb;
    this.api = authStore.api;
    this.offset = 0;
  }
  render(root) {
    const panel = this.panel = document.createElement('section');
    panel.className = 'forest-mail';
    panel.innerHTML = `
      <header><img src="${icon}" alt=""><h2>森林邮局</h2><button data-action="refresh">刷新</button><button class="accent" data-action="compose">写信</button></header>
      <div class="mail-split">
        <aside><div class="mail-index">收件箱 <small></small></div><div class="mail-list"></div>
        <nav><button data-action="prev">上一页</button><span></span><button data-action="next">下一页</button></nav></aside>
        <article><div class="mail-empty">正在收信…</div></article>
      </div>`;
    root.replaceChildren(panel);
    this.list = panel.querySelector('.mail-list');
    this.detail = panel.querySelector('article');
    panel.addEventListener('click', async e => {
      const b = e.target.closest('button[data-action]');
      if (!b || this.busy) return;
      this.busy = true;
      try { await this.act(b.dataset.action,b); }
      catch (err) { gameNotice(err.message); }
      finally { this.busy = false; }
    });
    this.load(0).catch(err => { this.detail.textContent = err.message; });
  }
  async load(offset = this.offset) {
    const version = this.version = (this.version || 0) + 1;
    const {messages,more} = await this.api.get('/mail?offset=' + offset);
    if (version !== this.version) return;
    if (!messages.length && offset > 0) return this.load(offset-20);
    this.offset = offset;
    this.messages = messages;
    this.panel.querySelector('[data-action=prev]').disabled = offset === 0;
    this.panel.querySelector('[data-action=next]').disabled = !more;
    this.panel.querySelector('nav span').textContent = '第 ' + (offset / 20 + 1) + ' 页';
    this.list.replaceChildren();
    for (const m of messages) {
      const b = document.createElement('button');
      b.dataset.action = 'open';
      b.dataset.id = m.id;
      b.innerHTML = '<strong></strong><small></small>';
      b.firstChild.textContent = m.subject;
      this.list.append(b);
      this.updateRow(m,b);
    }
    this.updateCount();
    this.detail.innerHTML = `<div class="mail-empty"><div class="letter-art" aria-hidden="true"><i></i><b>✦</b></div>
      <h3>${messages.length ? '有信寄给你' : '还没有来信'}</h3>
      <span>${messages.length ? '选择一封信，查看正文和附件' : '可以给好友写信，也可以随信寄送道具和卡牌'}</span>
      <button class="accent" data-action="compose">给好友写信</button></div>`;
  }
  updateCount() {
    this.panel.querySelector('.mail-index small').textContent = '本页未读 ' + this.messages.filter(m=>!m.readAt).length;
  }
  updateRow(m,b) {
    b.classList.toggle('unread',!m.readAt);
    b.lastChild.textContent = sender(m) + ' · ' + date(m.sentAt) + (waiting(m) ? (m.price ? ' · 付费' : ' · 附件') : '');
  }
  label(a) {
    if (a.kind === 'item') return (this.itemDb.getById(a.itemId)?.name || '道具 #' + a.itemId) + ' ×' + a.count;
    return formatCraftCardName(a.craftQuality,this.db.getById(a.cardId)?.name || '卡牌 #' + a.cardId) + ' · ' + a.star + '星';
  }
  art(a) {
    if (a.kind === 'item') return bagItemIcon(this.itemDb.getById(a.itemId));
    const card = this.db.getById(a.cardId);
    return card ? `<img src="/sprites/cards/${card.spriteRes}.png" alt="">` : '';
  }
  async act(action,b) {
    if (action === 'prev') return this.load(this.offset-20);
    if (action === 'next') return this.load(this.offset+20);
    if (action === 'refresh' || action === 'cancel') return this.load();
    if (action === 'compose') return this.compose();
    if (action === 'send') return this.send(b);
    if (action === 'pick') return this.pick();
    if (action === 'remove') return this.setAttachment(null);
    if (action === 'close-picker') return this.detail.querySelector('.mail-picker')?.remove();
    if (action === 'choose') {
      this.setAttachment(this.options[Number(b.dataset.index)]);
      this.detail.querySelector('.mail-picker')?.remove();
      return;
    }
    const id = b.dataset.id;
    const m = this.messages?.find(item => item.id === id);
    if (!m) return;
    if (action === 'open') {
      if (!m.readAt) await this.api.post('/mail/read',{id});
      m.readAt ||= Date.now();
      this.list.querySelector('.current')?.classList.remove('current');
      this.updateRow(m,b);
      this.updateCount();
      b.classList.add('current');
      this.showLetter(m);
      this.openMotion?.cancel();
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
        this.openMotion = this.detail.animate([
          { opacity:0, transform:'perspective(850px) rotateY(-74deg) rotateZ(-12deg) scale(.76)' },
          { opacity:1, transform:'perspective(850px) rotateY(5deg) rotateZ(1deg) scale(1.01)', offset:.76 },
          { opacity:1, transform:'perspective(850px) rotateY(0) rotateZ(0) scale(1)' }
        ], {duration:470,easing:'cubic-bezier(.22,.72,.28,1)'});
      }
    } else if (action === 'delete' && await gameConfirm('删除这封邮件后无法恢复。','删除')) {
      await this.api.post('/mail/delete',{id});
      return this.load();
    } else if (action === 'claim') {
      if (m.price && !await gameConfirm(`向${sender(m)}支付 ${m.price} 金币，领取${this.label(m.attachment)}？`,'付款取件')) return;
      const result = await this.api.post('/mail/claim',{id});
      if (this.player) this.player.gold = result.gold;
      if (authStore.snapshot?.profile) authStore.snapshot.profile.gold = result.gold;
      m.claimedAt = Date.now();
      this.showLetter(m);
      this.updateRow(m,this.list.querySelector('.current'));
      this.onPlayerUpdate?.();
      gameNotice(result.parcel ? '附件已放入背包' : '已领取 ' + result.amount + ' 金币');
    }
  }
  showLetter(m) {
    const el = this.detail;
    el.innerHTML = '<h3></h3><small></small><p class="mail-body"></p><div class="mail-goods"></div><footer><button data-action="delete">删除</button></footer>';
    el.querySelector('h3').textContent = m.subject;
    el.querySelector('small').textContent = sender(m) + ' · ' + date(m.sentAt) + (m.expiresAt ? '　有效至 ' + date(m.expiresAt) : '');
    el.querySelector('p').textContent = m.body;
    const del = el.querySelector('button');
    del.dataset.id = m.id;
    if (!m.attachment && !m.gold) return;
    const goods = el.querySelector('.mail-goods');
    if (m.attachment) {
      goods.innerHTML = `<div class="mail-art">${this.art(m.attachment)}</div><strong></strong>`;
      goods.lastChild.textContent = this.label(m.attachment);
    } else goods.textContent = '金币 ×' + m.gold;
    del.disabled = Boolean(waiting(m));
    const claim = document.createElement('button');
    claim.className = 'accent';
    claim.dataset.action = 'claim';
    claim.dataset.id = m.id;
    claim.disabled = Boolean(m.claimedAt);
    claim.textContent = m.claimedAt ? '已领取' : m.price ? '支付 ' + m.price + ' 金币取件' : '免费领取';
    del.after(claim);
  }
  async compose() {
    const [{friends},available] = await Promise.all([this.api.get('/social/friends'),this.api.get('/mail/available')]);
    this.version++;
    this.list.querySelector('.current')?.classList.remove('current');
    this.options = [...available.items.map(a=>({...a,kind:'item'})),...available.cards.map(a=>({...a,kind:'card'}))];
    this.detail.innerHTML = `<h3>寄给好友</h3>
      <div class="mail-fields"><label>收件人<select name="recipient"></select></label>
      <label>时效<select name="days">${MAIL_DAYS.map(n=>`<option value="${n}" ${n===3?'selected':''}>${n} 天</option>`).join('')}</select></label></div>
      <input name="subject" aria-label="标题" maxlength="60" placeholder="标题，最多 60 字">
      <textarea class="mail-body" aria-label="正文" maxlength="500" placeholder="写下想对好友说的话，最多 500 字"></textarea>
      <div class="mail-goods"></div>
      <small>只能寄未绑定物品。过期未取，附件自动退回，邮费不退。</small>
      <footer><strong>邮费 ${MAIL_POSTAGE} 金币</strong><button data-action="cancel">取消</button><button class="accent" data-action="send">寄出</button></footer>`;
    const select = this.detail.querySelector('[name=recipient]');
    for (const f of friends) select.add(new Option(f.nickname || f.username,f.userId));
    if (!friends.length) select.add(new Option('请先添加好友',''));
    const send = this.detail.querySelector('[data-action=send]');
    send.disabled = !friends.length || available.gold < MAIL_POSTAGE;
    if (available.gold < MAIL_POSTAGE) send.textContent = '金币不足';
    this.setAttachment(null);
  }
  setAttachment(a) {
    this.goods = a;
    const box = this.detail.querySelector('.mail-goods');
    if (!a) {
      box.innerHTML = '<button data-action="pick">＋ 添加附件</button><small>可设置付费取件</small>';
      return;
    }
    box.innerHTML = `<button class="mail-art" data-action="pick" aria-label="替换附件">${this.art(a)}</button>
      <div class="mail-choice"><strong></strong><div class="mail-fields">
      ${a.kind==='item' ? `<label>数量<input type="number" name="count" min="1" max="${Math.min(a.count,9999)}" value="1" required></label>` : ''}
      <label>取件金币（0 为赠送）<input type="number" name="price" min="0" max="${MAX_PRICE}" value="0" required></label></div></div>
      <button data-action="remove" aria-label="移除附件">×</button>`;
    box.querySelector('strong').textContent = (a.kind==='item' ? '持有 ' : '') + this.label(a);
  }
  pick() {
    const picker = document.createElement('div');
    this.detail.scrollTop = 0;
    picker.className = 'mail-picker';
    picker.innerHTML = '<header><strong>选择未绑定附件</strong><button data-action="close-picker">返回</button></header><input type="search" placeholder="搜索道具或卡牌" aria-label="搜索附件"><div class="mail-options"></div>';
    this.detail.append(picker);
    const list = picker.lastChild;
    const search = picker.querySelector('input');
    const filter = () => {
      list.replaceChildren();
      this.options.forEach((a,i)=>{
        const label = this.label(a);
        if (!label.includes(search.value.trim())) return;
        const b = document.createElement('button');
        b.dataset.index = i;
        b.dataset.action = 'choose';
        b.innerHTML = `<div class="mail-art">${this.art(a)}</div><span></span>`;
        b.lastChild.textContent = label;
        list.append(b);
      });
      if (!list.children.length) list.textContent = '没有符合条件的未绑定物品';
    };
    filter();
    search.oninput = filter;
    search.focus();
  }
  async send(button) {
    const el = this.detail;
    const value = name => el.querySelector('[name=' + name + ']')?.value.trim();
    const recipient = Number(value('recipient'));
    const subject = value('subject');
    const body = el.querySelector('textarea').value.trim();
    const days = Number(value('days'));
    if (!subject || (!body && !this.goods)) return gameNotice('请填写标题和正文，或添加附件');
    if (el.querySelector(':invalid')) return gameNotice('请检查附件数量和取件金币');
    const price = Number(value('price') || 0);
    const a = this.goods;
    const attachment = !a ? null : a.kind === 'item' ? {kind:'item',itemId:a.itemId,count:Number(value('count'))}
      : {kind:'card',cardId:a.cardId,star:a.star,craftQuality:a.craftQuality,slotIndex:a.slotIndex};
    const to = el.querySelector('[name=recipient]').selectedOptions[0].textContent;
    const parcel = attachment ? this.label(attachment) + (price ? '，取件需付 ' + price + ' 金币' : '，免费赠送') : '仅文字';
    if (!await gameConfirm(`寄给${to}：${parcel}。时效 ${days} 天，消耗 ${MAIL_POSTAGE} 金币。`,'确认寄出')) return;
    await this.api.post('/mail/send',{recipient,subject,body,days,price,attachment});
    button.disabled = true;
    gameNotice('信件已寄出');
    this.detail.textContent = '信件已寄出';
    return this.load(0);
  }
}
