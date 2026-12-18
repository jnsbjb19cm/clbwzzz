import './ItemHover.css';

export const itemGrades = [null, ['普通','#f1f2e7'], ['优良','#75ed61'], ['优秀','#59bbff'], ['精良','#d676fa'], ['完美','#ffad46'], ['传说','#ff6868']];
export const itemKinds = ['', '功能', '材料', '装备'];
let dismiss;

export function bindItemHover(button, item, slot, registry) {
  if (!item || !slot) return;
  button.removeAttribute('title');
  button.setAttribute('aria-label', `${item.name}，${slot.bound ? '绑定' : '未绑定'}，${slot.count} 个`);
  function show() {
    dismiss?.();
    const tip = document.createElement('div');
    const [grade, color] = itemGrades[item.quality] || ['特殊','#f2da95'];
    const canCombine = ['gem','parchment','powder','charm'].some(kind =>
      registry.getMaterialChain(kind).slice(0,-1).some(row => Number(row.itemId) === Number(item.id)));
    tip.className = 'forest-item-hint';
    tip.id = 'forest-item-hint';
    tip.style.setProperty('--rarity', color);
    tip.innerHTML = `<strong></strong><span class="binding ${slot.bound ? 'bound' : ''}">${slot.bound ? '绑定' : '未绑定'}</span>
      <div>品质：<b>${grade}</b></div><div>类型：${itemKinds[item.type] || '道具'}</div>
      ${canCombine ? '<div class="recipe">可加工</div>' : ''}
      <div class="explanation">说明：</div><p></p>`;
    tip.querySelector('strong').textContent = item.name;
    tip.querySelector('p').textContent = item.desc || item.showType || '暂无说明';
    const events = new AbortController();
    const { signal } = events;
    const observer = new MutationObserver(() => { if (!button.isConnected || !tip.isConnected) close(); });
    function close() {
      observer.disconnect();
      events.abort();
      tip.remove();
      button.removeAttribute('aria-describedby');
      if (dismiss === close) dismiss = null;
    }
    dismiss = close;
    tip.setAttribute('role','tooltip');
    (button.closest('dialog[open]') || document.body).append(tip);
    button.setAttribute('aria-describedby',tip.id);
    const box = button.getBoundingClientRect();
    const w = tip.offsetWidth, h = tip.offsetHeight;
    const x = box.left >= w + 10 ? box.left - w - 3 : box.right + 3;
    const y = box.top + box.height * .8;
    tip.style.left = `${Math.max(5, Math.min(x, innerWidth-w-5))}px`;
    tip.style.top = `${Math.max(5, Math.min(y, innerHeight-h-5))}px`;
    button.addEventListener('pointerleave',close,{signal});
    button.addEventListener('blur',close,{signal});
    button.addEventListener('pointerdown',close,{signal});
    window.addEventListener('keydown', e => { if (e.key === 'Escape') close(); }, {signal});
    for (const type of ['resize','blur']) window.addEventListener(type,close,{signal});
    document.addEventListener('scroll', e => { if (e.target !== tip) close(); }, {signal,capture:true});
    for (let parent = button.parentElement; parent; parent = parent.parentElement) {
      observer.observe(parent,{childList:true});
    }
    observer.observe(tip.parentElement,{childList:true});
  }
  button.addEventListener('pointerenter', e => {
    if (e.pointerType === 'touch' || e.buttons) return;
    show();
  });
  button.addEventListener('focus', () => { if (button.matches(':focus-visible')) show(); });
}
