import { AuctionView } from './AuctionView.js';
import { ItemDatabase } from '../core/ItemDatabase.js';
import { itemIconMarkup as iconMarkup } from './ItemIcon.js';
import './EconomyGridUi.css';
import { AUCTION_RULES } from './EconomyHelp.js';

const PATCH_FLAG = Symbol.for('clbwzzz.auctionGrid20260905');
const BAG_SLOT_COUNT = 60;
const itemDb = new ItemDatabase();

function esc(text) {
  return String(text ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}
function itemName(id) { return itemDb.getById(Number(id))?.name ?? `道具#${id}`; }

function bagSlots(items) {
  const rows = Array.isArray(items) ? items : [];
  const size = Math.max(BAG_SLOT_COUNT, rows.length);
  return Array.from({ length: size }, (_, index) => {
    const it = rows[index];
    if (!it) return '<span class="economy-item-slot bag-slot empty economy-empty-slot" aria-hidden="true"></span>';
    return `
      <button type="button" class="economy-item-slot bag-slot" data-auction-item="${Number(it.itemId)}" data-count="${Number(it.count) || 0}" title="${esc(itemName(it.itemId))}">
        ${iconMarkup(it.itemId)}
        <span class="name">${esc(itemName(it.itemId))}</span>
        <span class="count">${Number(it.count) || 0}</span>
      </button>`;
  }).join('');
}

export function installAuctionGridPatch() {
  if (globalThis[PATCH_FLAG]) return;
  globalThis[PATCH_FLAG] = true;

  AuctionView.prototype.render = async function renderGridAuction(root) {
    this.root = root;
    this._gridSelected = null;
    root.innerHTML = `
      <section class="economy-grid-shell auction-grid-shell backpack-economy-ui">
        <h2 class="economy-grid-title">拍卖行</h2>
        <details class="economy-help-panel" style="margin:0 12px 12px;padding:10px 14px;border:2px solid #93702f;border-radius:9px;background:#f2e3bb;color:#4b361b;line-height:1.7;max-height:35vh;overflow:auto">
          <summary style="cursor:pointer;font-weight:bold">交易规则与操作说明 · 点击展开</summary>
          <ol>${AUCTION_RULES.map(([title,text])=>`<li><strong>${esc(title)}：</strong>${esc(text)}</li>`).join('')}</ol>
        </details>
        <div class="economy-grid-workbench">
          <div class="economy-side-stack auction-listings">
            <div class="economy-grid-panel">
              <h3>正在拍卖</h3>
              <div class="town-filterbar">
                <input type="search" data-market-search aria-label="搜索拍卖品" placeholder="搜索拍卖品">
                <select data-market-order aria-label="拍卖排序"><option value="default">默认顺序</option><option value="low">总价从低到高</option><option value="high">总价从高到低</option></select>
              </div>
              <div id="auction-grid-market" class="economy-market-grid backpack-market-grid"></div>
            </div>
            <div class="economy-grid-panel">
              <h3>我的上架</h3>
              <div id="auction-grid-mine" class="economy-market-grid backpack-market-grid"></div>
            </div>
          </div>
          <div class="economy-side-stack auction-selling">
          <div class="economy-grid-panel">
            <h3>我的背包 <span class="muted" id="auction-bag-count">0/${BAG_SLOT_COUNT} · 仅显示可交易的非绑定物品</span></h3>
            <div id="auction-grid-bag" class="economy-item-grid bag-item-grid"></div>
          </div>
            <div class="economy-grid-panel economy-transfer-panel">
              <h3>待上架物品</h3>
              <div id="auction-grid-target" class="economy-transfer-card">
                <div class="empty">在「我的背包」选中物品后，可设置数量和价格。</div>
              </div>
            </div>
          </div>
        </div>
      </section>`;
    await this.load();
  };

  AuctionView.prototype.load = async function loadGridAuction() {
    const [market, mine, myItems] = await Promise.all([
      this.api.get('/auction').catch(() => ({ listings: [] })),
      this.api.get('/auction/mine').catch(() => ({ listings: [] })),
      this.api.get('/auction/my-items').catch(() => ({ items: [] })),
    ]);
    const bag = this.root.querySelector('#auction-grid-bag');
    const marketEl = this.root.querySelector('#auction-grid-market');
    const mineEl = this.root.querySelector('#auction-grid-mine');
    if (!bag || !marketEl || !mineEl) return;

    const availableItems = Array.isArray(myItems.items) ? myItems.items : [];
    bag.innerHTML = bagSlots(availableItems);
    const bagCount = this.root.querySelector('#auction-bag-count');
    if (bagCount) bagCount.textContent = `${availableItems.length}/${BAG_SLOT_COUNT} · 仅显示可交易的非绑定物品`;

    const search = this.root.querySelector('[data-market-search]');
    const order = this.root.querySelector('[data-market-order]');
    const renderMarket = () => {
      const query = search.value.trim().toLocaleLowerCase();
      const listings = (market.listings ?? []).filter(row => itemName(row.itemId).toLocaleLowerCase().includes(query));
      if (order.value !== 'default') listings.sort((a,b) => (a.price - b.price) * (order.value === 'low' ? 1 : -1));
      marketEl.innerHTML = listings.map((a) => `
      <article class="economy-market-card bag-market-slot">
        <div class="head">${iconMarkup(a.itemId, 42)}<div><strong>${esc(itemName(a.itemId))}</strong><br><small>×${Number(a.count) || 1}</small></div></div>
        <div class="price">${Number(a.price) || 0} 金币</div>
        <small>${esc(a.sellerName || '玩家')} · Lv.${Number(a.sellerLevel) || 1}${a.sellerOnline ? ' · 在线' : ''}</small>
        <button type="button" data-auction-buy="${Number(a.listingId)}">购买</button>
      </article>`).join('') || `<div class="economy-empty">${query ? '没有匹配的拍卖品' : '暂无拍卖品'}</div>`;
    };
    search.oninput = renderMarket;
    order.onchange = renderMarket;
    renderMarket();

    mineEl.innerHTML = (mine.listings ?? []).map((a) => `
      <article class="economy-market-card bag-market-slot">
        <div class="head">${iconMarkup(a.itemId, 42)}<div><strong>${esc(itemName(a.itemId))}</strong><br><small>×${Number(a.count) || 1}</small></div></div>
        <div class="price">${Number(a.price) || 0} 金币</div>
        <small>状态：${esc(a.status || '')}</small>
        ${a.status === 'active' ? `<button type="button" data-auction-cancel="${Number(a.listingId)}" style="background:#764239">取消上架</button>` : ''}
      </article>`).join('') || '<div class="economy-empty">你还没有上架物品</div>';

    const renderTarget = () => {
      const target = this.root.querySelector('#auction-grid-target');
      if (!target) return;
      this.root.querySelectorAll('[data-auction-item]').forEach((slot) => {
        slot.classList.toggle('selected', Number(slot.dataset.auctionItem) === Number(this._gridSelected?.itemId));
      });
      if (!this._gridSelected) {
        target.innerHTML = '<div class="empty">在「我的背包」选中物品后，可设置数量和价格。</div>';
        return;
      }
      const s = this._gridSelected;
      target.innerHTML = `
        ${iconMarkup(s.itemId, 72)}
        <strong>${esc(itemName(s.itemId))}</strong>
        <span class="muted">背包可用 ×${s.maxCount}</span>
        <div class="economy-transfer-form">
          <label>上架数量<input id="auction-grid-count" type="number" min="1" max="${s.maxCount}" value="1"></label>
          <label>总价金币<input id="auction-grid-price" type="number" min="1" value="100"></label>
        </div>
        <div class="economy-transfer-actions">
          <button type="button" id="auction-grid-post">确认上架</button>
          <button type="button" class="alt" id="auction-grid-all">全部数量</button>
        </div>`;
      target.querySelector('#auction-grid-all')?.addEventListener('click', () => {
        const input = target.querySelector('#auction-grid-count');
        if (input) input.value = String(s.maxCount);
      });
      target.querySelector('#auction-grid-post')?.addEventListener('click', async () => {
        const count = Math.max(1, Math.min(s.maxCount, Number(target.querySelector('#auction-grid-count')?.value) || 1));
        const price = Math.max(1, Math.floor(Number(target.querySelector('#auction-grid-price')?.value) || 0));
        try {
          await this.api.post('/auction', { itemId: s.itemId, count, price });
          this._gridSelected = null;
          await this.load();
        } catch (error) { alert(error.message || '上架失败'); }
      });
    };

    bag.querySelectorAll('[data-auction-item]').forEach((slot) => {
      slot.addEventListener('click', () => {
        this._gridSelected = {
          itemId: Number(slot.dataset.auctionItem),
          maxCount: Math.max(1, Number(slot.dataset.count) || 1),
        };
        renderTarget();
      });
    });
    marketEl.onclick = async event => {
        const btn = event.target.closest('[data-auction-buy]');
        if (!btn || btn.disabled) return;
        btn.disabled = true;
        try {
          await this.api.post('/auction/buy', { listingId: Number(btn.dataset.auctionBuy) });
          await this.load();
        } catch (error) { alert(error.message || '购买失败'); }
        finally { btn.disabled = false; }
    };
    mineEl.querySelectorAll('[data-auction-cancel]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await this.api.delete(`/auction/${Number(btn.dataset.auctionCancel)}`);
          await this.load();
        } catch (error) { alert(error.message || '取消失败'); }
      });
    });
    renderTarget();
  };
}
