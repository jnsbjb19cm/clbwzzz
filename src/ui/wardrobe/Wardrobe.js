import { playerStorageUserId } from '../../core/PlayerStorage20261010.js';
import { choices, doll, readOutfit, saveOutfit, sets, slots, pieceArt, tryPiece, worn } from './Looks.js';

export function openWardrobe(root, player, initial = 'suit', item) {
  const owner = playerStorageUserId();
  const saved = readOutfit(player);
  let draft = item ? tryPiece(saved,initial,item) : saved, tab = initial;
  const pageSize=3;
  const currentPage=()=>Math.max(0,Math.floor(choices(tab).indexOf(worn(draft,tab))/pageSize));
  let page=currentPage();
  const dialog = document.createElement('dialog');
  dialog.className = 'wd-window';
  dialog.setAttribute('aria-label','试衣间');
  dialog.innerHTML = `
    <header class="wd-title"><span></span>试 衣 间<span></span>
      <button type="button" data-close aria-label="关闭试衣间">×</button>
    </header>
    <div class="wd-main">
      <section class="wd-mirror">
        <div class="wd-models">
          <button type="button" data-model="male">男装</button>
          <button type="button" data-model="female">女装</button>
        </div>
        <div class="wd-pedestal"></div>
        <div class="wd-preview"></div>
        <strong class="wd-titleplate"></strong>
      </section>
      <section class="wd-catalog">
        <nav aria-label="时装部位">${Object.entries(slots).map(([key,label]) =>
          `<button type="button" data-slot="${key}">${label}</button>`).join('')}</nav>
        <div class="wd-gallery"></div>
        <div class="wd-equipped" aria-label="试穿中的部件"></div>
      </section>
    </div>
    <footer>
      <output>免费试穿 · 保存后下场战斗可见</output>
      <button type="button" data-revert>还原</button>
      <button type="button" data-save>保存搭配</button>
    </footer>`;
  const find = selector => dialog.querySelector(selector);
  const display = () => {
    const current = worn(draft,tab);
    find('.wd-preview').innerHTML = doll(draft);
    find('.wd-titleplate').textContent = sets[worn(draft,'suit')]?.suit ?? '自由搭配';
    for (const b of dialog.querySelectorAll('[data-model]')) b.setAttribute('aria-pressed',String(b.dataset.model === draft.model));
    for (const b of dialog.querySelectorAll('nav button')) b.setAttribute('aria-pressed',String(b.dataset.slot === tab));
    const ids=choices(tab);
    const pages=Math.ceil(ids.length/pageSize);
    const start=page*pageSize;
    find('.wd-gallery').innerHTML = ids.slice(start,start+pageSize).map(id => `
      <button type="button" class="wd-choice" data-choice="${id}" aria-pressed="${current===id}">
        <span class="wd-swatch">${pieceArt(draft,tab,id)}</span>
        <strong>${sets[id][tab] ?? '卸下'+slots[tab]}</strong>
      </button>`).join('');
    find('.wd-equipped').innerHTML = pages>1 ? `
      <button type="button" data-step="-1" aria-label="上一页">◀ 上一页</button>
      <label class="wd-jump"><span aria-hidden="true">第 ${page+1} / ${pages} 页 ▾</span>
      <select aria-label="按名称跳页" class="wd-pages">
        ${Array.from({length:pages},(_,index)=>{
          const group=ids.slice(index*pageSize,(index+1)*pageSize);
          const labels=group.map(id=>sets[id][tab] ?? '卸下'+slots[tab]);
          return `<option value="${index}" data-items="${group.join(' ')}" ${index===page?'selected':''}>${index+1}　${labels.join(' · ')}</option>`;
        }).join('')}
      </select></label>
      <button type="button" data-step="1" aria-label="下一页">下一页 ▶</button>
      <button type="button" data-reset-slot>${sets.base[tab] ? '恢复初始' : '卸下'+slots[tab]}</button>`
      : ['hair','clothes','wings'].map(key =>
      `<button type="button" data-slot="${key}" aria-pressed="${key===tab}">
         ${pieceArt(draft,key,draft[key])}<span>${slots[key]}<b>${sets[draft[key]]?.[key] ?? '未穿戴'}</b></span>
       </button>`).join('');
    const unchanged = Object.keys(saved).every(key => saved[key] === draft[key]);
    find('[data-save]').disabled = find('[data-revert]').disabled = unchanged;
  };
  dialog.onchange = event => {
    if (!event.target.matches('.wd-pages')) return;
    page=event.target.selectedIndex;
    display();
    find('.wd-pages').focus({preventScroll:true});
  };
  dialog.onclick = event => {
    const btn = event.target.closest('button');
    if (!btn) return;
    const data = btn.dataset;
    if ('close' in data) return dialog.close();
    if ('save' in data) {
      try { saveOutfit(owner,draft); }
      catch (error) {
        find('output').textContent = owner ? '无法保存，请检查浏览器存储权限' : '请先登录再保存';
        console.warn('时装保存失败',error);
        return;
      }
      for (const node of root.querySelectorAll('.bag-role-frame .reference-character, .classic-shop-avatar .reference-character')) node.innerHTML = doll(draft);
      refreshSlots(root,draft);
      dialog.close();
      return;
    }
    if ('revert' in data) draft = saved;
    if (data.slot) tab = data.slot;
    if ('resetSlot' in data) draft=tryPiece(draft,tab,'base');
    if (data.slot || 'revert' in data || 'resetSlot' in data) page=currentPage();
    if (data.step) {
      const pages=Math.ceil(choices(tab).length/pageSize);
      page=(page+Number(data.step)+pages)%pages;
    }
    if (data.model) draft = {...draft, model:data.model};
    if ('choice' in data) draft = tryPiece(draft, tab, data.choice);
    display();
    if (data.step) find('[data-step="'+data.step+'"]').focus({preventScroll:true});
    if ('choice' in data) find('[data-choice="'+data.choice+'"]').focus({preventScroll:true});
  };
  const abort = new AbortController();
  dialog.onkeydown = event => event.stopPropagation();
  window.addEventListener('clbwz:player-changed',()=>dialog.close(),{signal:abort.signal});
  dialog.addEventListener('close',()=>{ abort.abort(); dialog.remove(); },{once:true});
  display();
  root.append(dialog);
  dialog.showModal();
}

function refreshSlots(root, look) {
  for (const button of root.querySelectorAll('.wd-entry')) {
    const slot = button.dataset.wardrobeSlot;
    const id = worn(look,slot);
    const name = sets[id]?.[slot];
    button.title = name ? slots[slot] + ' · ' + name : '试穿' + slots[slot];
    button.setAttribute('aria-label',button.title);
    button.replaceChildren();
    if (id && id !== 'base') {
      button.innerHTML = pieceArt(look,slot,id);
    }
    button.append(slots[slot]);
  }
}

export function bindWardrobe(root, player) {
  for (const [suffix,key] of Object.entries({suit:'suit',hair:'hair',hat:'hat',cloth:'clothes',badge:'wings',ring:'ring',neck:'neck',face:'face',glass:'glass',eye:'eye'})) {
    const button = root.querySelector('.bag-equip-'+suffix+', .shop-equip-'+suffix);
    if (!button) continue;
    button.dataset.wardrobeSlot = key;
    button.classList.add('wd-entry');
    button.onclick = () => openWardrobe(root, player, key);
  }
  refreshSlots(root, readOutfit(player));
}
