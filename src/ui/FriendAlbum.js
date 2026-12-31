import { cardStarRows } from './CardStarRows.js';
import { usesFoodCost } from '../battle/BattleConfig.js';
import { classicCardTooltipMarkup } from './ClassicCardTooltip.js';
import './PlayerSocial.css';
import { doll, readOutfit } from './wardrobe/Looks.js';

const PAGE = 24;
export function openCardAlbum(root, data, db, owner = null) {
  const { profile:p, cards=[] } = data;
  const dialog = document.createElement('dialog');
  dialog.className = 'player-album';
  dialog.innerHTML = `<div class="album-top"><strong></strong><small></small><button type="button" aria-label="关闭卡册">×</button></div>
    <div class="album-main"><div class="album-slots"></div><aside class="classic-card-tooltip album-info"></aside></div>
    <div class="album-pages"><button>上一页</button><span></span><button>下一页</button></div>`;
  dialog.querySelector('strong').textContent = (p.nickname || p.username) + ' 的卡牌';
  dialog.querySelector('.album-top').insertAdjacentHTML('afterbegin', doll(readOutfit(p,owner)));
  dialog.querySelector('small').textContent = `等级 ${p.level}　荣誉 ${p.honor}　竞技 ${p.arena}　共 ${cards.length} 张`;
  const grid = dialog.querySelector('.album-slots');
  const info = dialog.querySelector('aside');
  const [close,prev,next] = dialog.querySelectorAll('button');
  const pages = Math.max(1,Math.ceil(cards.length/PAGE));
  let page = 0;
  function draw() {
    grid.replaceChildren();
    info.textContent = data.isFriend === false ? '成为好友后可查看卡牌' : '暂无卡牌';
    for (let i=0;i<PAGE;i++) {
      const slot = cards[page*PAGE+i];
      const card = db.getById(slot?.cardId);
      const cell = document.createElement(slot ? 'button' : 'div');
      grid.append(cell);
      if (!slot) continue;
      if (!card) {cell.textContent = '卡牌 #' + slot.cardId;continue;}
      cell.dataset.grade = card.quality;
      cell.setAttribute('aria-label', (slot.customName || card.name) + ' ' + slot.star + '星');
      const food = usesFoodCost(card);
      cell.innerHTML = `<img src="/sprites/cards/${card.spriteRes}.png" alt="">
        ${cardStarRows(slot.star,'album-stars')}
        <b><img src="/battle/jungle/${food?'res_food_original':'res_sun_complete'}.png" alt="${food?'食物':'阳光'}">${Number(card.cost)||0}</b>`;
      const show = () => {
        grid.querySelector('.inspected')?.classList.remove('inspected');
        cell.classList.add('inspected');
        info.innerHTML = classicCardTooltipMarkup(card,slot);
        info.scrollTop = 0;
      };
      cell.onpointerenter = cell.onfocus = cell.onclick = show;
      if (!grid.querySelector('.inspected')) show();
    }
    prev.disabled = !page;
    next.disabled = page+1>=pages;
    dialog.querySelector('.album-pages span').textContent = (page+1)+' / '+pages;
  }
  prev.onclick=()=>{ page--;draw(); };
  next.onclick=()=>{ page++;draw(); };
  close.onclick=()=>dialog.close();
  dialog.onclose=()=>dialog.remove();
  dialog.onkeydown=e=>e.stopPropagation();
  root.append(dialog);
  draw();
  dialog.showModal();
}
