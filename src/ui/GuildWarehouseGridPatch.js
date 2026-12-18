import { GuildView } from './GuildView.js';
import { ItemDatabase } from '../core/ItemDatabase.js';
import { itemIconMarkup as iconMarkup } from './ItemIcon.js';
import './EconomyGridUi.css';
import { bindItemHover, itemKinds } from './ItemHover.js';
import { authStore } from '../core/AuthStore.js';
import './GuildClub.css';

const PATCH_FLAG = Symbol.for('clbwzzz.guildWarehouseGrid20260905');
const itemDb = new ItemDatabase();

function esc(text) {
  return String(text ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function itemName(id) {
  return itemDb.getById(Number(id))?.name ?? `道具#${id}`;
}



function backpackSlots(items, source) {
  const rows = Array.isArray(items) ? items : [];
  const size = Math.max(source === 'warehouse' ? 64 : 48, Math.ceil(rows.length / 8) * 8);
  return Array.from({ length: size }, (_, index) => {
    const it = rows[index];
    if (!it) return '<span class="economy-item-slot bag-slot empty economy-empty-slot" aria-hidden="true"></span>';
    return `
      <button type="button" class="economy-item-slot bag-slot" data-economy-source="${source}" data-item-id="${Number(it.itemId)}" data-count="${Number(it.count) || 0}" data-bound="${!!it.bound}" aria-label="${esc(itemName(it.itemId))}">
        ${iconMarkup(it.itemId)}
        <span class="name">${esc(itemName(it.itemId))}</span>
        <span class="count">${Number(it.count) || 0}</span>
      </button>`;
  }).join('');
}

export function installGuildWarehouseGridPatch() {
  if (globalThis[PATCH_FLAG]) return;
  globalThis[PATCH_FLAG] = true;

  GuildView.prototype.showWarehouse = async function showWarehouseGrid(guildId, { notice = '', afterTransfer = false } = {}) {
    if (this._warehouseSubmitting && !afterTransfer) return;
    const request = this._panelRequest = (this._panelRequest || 0) + 1;
    const host = this.root.querySelector('#guild-detail');
    if (!host) return;
    let dialog = host.querySelector('.guild-vault');
    if (!dialog) {
      dialog = document.createElement('dialog');
      dialog.className = 'guild-vault';
      dialog.setAttribute('aria-label','公会仓库');
      dialog.innerHTML = `<header>公会仓库 <small>（只供个人使用）</small><button type="button" aria-label="关闭仓库" data-guild-close>×</button></header><main></main>`;
      const back = this.root.querySelector('.reference-guild-title button');
      back.removeAttribute('data-guild-close');
      host.append(dialog);
      dialog.querySelector('button').onclick = () => { if (!this._warehouseSubmitting) dialog.close(); };
      dialog.oncancel = e => { if (this._warehouseSubmitting) e.preventDefault(); };
      dialog.onclose = () => {
        dialog.remove();
        back.setAttribute('data-guild-close','');
        if (!this._destroyed && !host.children.length) void this.showMembers(guildId);
      };
      this._vaultKind = 0;
      dialog.showModal();
    }
    const el = dialog.querySelector('main');
    const offsets = [...el.querySelectorAll('.vault-grid')].map(grid => grid.scrollTop);
    el.onclick = null;
    if (!afterTransfer) el.innerHTML = '<section class="warehouse-loading" aria-busy="true"><p>正在读取公会仓库与背包…</p></section>';
    let warehouse, mine;
    try {
      [warehouse, mine] = await Promise.all([
        this.api.get(`/guild/${guildId}/warehouse`),
        this.api.get(`/guild/${guildId}/warehouse/my-items`),
      ]);
      if (!warehouse?.personal) throw new Error('当前服务暂未开启个人仓库，请更新服务端');
      if (!Array.isArray(warehouse?.items) || !Array.isArray(mine?.items)) throw new Error('仓库数据不完整');
    } catch (error) {
      if (this._destroyed || request !== this._panelRequest || !el.isConnected) return;
      el.innerHTML = `<section class="warehouse-load-error"><p role="alert">${notice ? esc(notice) + '。' : ''}加载失败：${esc(error.message || '暂时无法连接仓库')}</p><button type="button" data-warehouse-retry>重新读取</button></section>`;
      el.querySelector('[data-warehouse-retry]').addEventListener('click', () => this.showWarehouse(guildId));
      return;
    }
    if (this._destroyed || request !== this._panelRequest || !el.isConnected) return;
    const myItems = [...mine.items, ...(mine.boundItems || []).map(it => ({...it, bound:true}))];
    const profile = this.player || authStore.snapshot?.profile || {};
    el.innerHTML = `
      <section class="vault-side"><div class="vault-grid" aria-label="个人仓库" id="guild-storage-grid">${backpackSlots(warehouse.items, 'warehouse')}</div></section>
      <section class="vault-side personal">
        <nav aria-label="背包分类">${itemKinds.map((name,i)=>`<button type="button" data-vault-kind="${i}">${name || '全部'}</button>`).join('')}<small>我的背包</small></nav>
        <div class="vault-grid" id="guild-my-item-grid"></div>
        <div class="vault-controls">
          <div class="vault-wallet">${[['gem','钻石'],['gold','金币']].map(([key,name])=>`<span class="wallet-${key}">${name} <b>${Number(profile[key] ?? 0).toLocaleString('zh-CN')}</b></span>`).join('')}</div>
          <div class="vault-guide" role="status" aria-live="polite"></div>
        </div>
      </section>`;
    const status = el.querySelector('.vault-guide');
    const guide = '单击物品移动整格　·　左侧取回，右侧存入';
    status.textContent = notice || guide;
    const bag = el.querySelector('#guild-my-item-grid');
    const attachHints = grid => grid.querySelectorAll('[data-item-id]').forEach(slot => {
      bindItemHover(slot, itemDb.getById(slot.dataset.itemId), {bound:slot.dataset.bound === 'true', count:slot.dataset.count}, itemDb.craftRegistry);
    });
    const filterBag = kind => {
      this._vaultKind = kind;
      el.querySelectorAll('[data-vault-kind]').forEach(b => b.setAttribute('aria-pressed', Number(b.dataset.vaultKind) === kind));
      bag.innerHTML = backpackSlots(myItems.filter(it => !kind || Number(itemDb.getById(it.itemId)?.type) === kind), 'bag');
      bag.scrollTop = 0;
      attachHints(bag);
    };
    attachHints(el.querySelector('#guild-storage-grid'));
    filterBag(this._vaultKind);
    el.querySelectorAll('.vault-grid').forEach((grid,i) => { grid.scrollTop = offsets[i] || 0; });
    el.onclick = async event => {
      if (this._warehouseSubmitting || event.detail > 1) return;
      const tab = event.target.closest('[data-vault-kind]');
      if (tab) {
        status.textContent = guide;
        return filterBag(Number(tab.dataset.vaultKind));
      }
      const slot = event.target.closest('[data-economy-source]');
      if (!slot) return;
      const deposit = slot.dataset.economySource === 'bag';
      const itemId = Number(slot.dataset.itemId);
      const count = Number(slot.dataset.count);
      const bound = slot.dataset.bound === 'true';
      this._warehouseSubmitting = true;
      el.querySelectorAll('button').forEach(b => { b.disabled = true; });
      status.textContent = '正在移动…';
      try {
        await this.api.post(`/guild/${guildId}/warehouse/${deposit ? 'deposit' : 'withdraw'}`, {itemId,count,bound});
        if (this._destroyed || request !== this._panelRequest || !el.isConnected) return;
        await this.showWarehouse(guildId, {afterTransfer:true,notice:`已${deposit ? '存入' : '取回'} ${itemName(itemId)} ×${count}`});
      } catch (error) {
        if (this._destroyed || request !== this._panelRequest || !el.isConnected) return;
        status.textContent = error.status === 0 ? '连接中断，移动结果待确认' : error.message || '移动失败';
        const retry = document.createElement('button');
        retry.type = 'button';
        retry.textContent = '刷新库存';
        retry.onclick = () => this.showWarehouse(guildId);
        status.append(retry);
      } finally {
        this._warehouseSubmitting = false;
      }
    };
  };
}
