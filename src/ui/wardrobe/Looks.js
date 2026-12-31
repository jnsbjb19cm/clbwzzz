import { playerStorageUserId } from '../../core/PlayerStorage20261010.js';
import './Wardrobe.css';

import { carnival, modelHats, outfit, parade, pieces, preset, seriesClass, sets, themed, choices } from '../../data/WardrobeCatalog.js';
export { choices, legacyItem, outfit, sets, slots } from '../../data/WardrobeCatalog.js';

const storageKey = id => 'clbwz_wardrobe_v1#u' + id;
export function readOutfit(player, owner = playerStorageUserId()) {
  // Only the current account has a local wardrobe. Never read another login's saved outfit.
  if (owner && String(owner) === playerStorageUserId()) {
    try {
      return outfit(JSON.parse(localStorage.getItem(storageKey(owner))), player);
    } catch (error) {
      console.warn('无法读取本机时装搭配',error);
    }
  }
  return outfit(null,player);
}

export function saveOutfit(owner, look) {
  if (!owner || owner !== playerStorageUserId()) throw new Error('请登录后再保存搭配');
  localStorage.setItem(storageKey(owner),JSON.stringify(outfit(look)));
}

export function tryPiece(look, slot, id) {
  return slot === 'suit' ? preset(look.model,id) : {...look, [slot]:id};
}

export function worn(look, slot) {
  if (slot !== 'suit') return look[slot];
  return choices('suit').find(id=>{
    const target=preset(look.model,id);
    return pieces.every(key=>look[key]===target[key]);
  }) ?? null;
}

function image(look, slot, id) {
  const asset = ['hair','clothes'].includes(slot) || (slot === 'hat' && Object.hasOwn(modelHats,id)) ? [look.model,id,slot].join('-') : id+'-'+slot;
  return `background-image:url('/wardrobe/${asset}.webp')`;
}

export function pieceArt(look, slot, id) {
  if (slot === 'suit') return doll(tryPiece(look,slot,id));
  if (!sets[id][slot]) return '<span class="wd-empty" aria-hidden="true">∅</span>';
  if (Object.hasOwn(parade,id) && (slot === 'ring' || slot === 'neck')) {
    return `<span aria-hidden="true" class="wd-part wd-${slot} wd-${id} wd-parade"><span class="wd-charm" style="${image(look,'face',id)}"></span></span>`;
  }
  const painted = slot === 'eye' ? !Object.hasOwn(carnival,id) : slot === 'face' && !Object.hasOwn(themed,id);
  const style = painted ? '' : image(look,slot,id);
  return `<span aria-hidden="true" class="wd-part wd-${slot} wd-${id}${seriesClass(id)}" style="${style}"></span>`;
}

export function doll(look) {
  const part = slot => sets[look[slot]][slot] ? pieceArt(look,slot,look[slot]) : '';
  const label = pieces.map(key=>sets[look[key]][key]).filter(Boolean).join('、');
  const lens = Object.hasOwn(carnival,look.eye) ? image(look,'eye',look.eye) : image(look,'hair',look.hair);
  const eyes = look.eye === 'base' ? '' :
    `<span class="wd-iris wd-${look.eye}${seriesClass(look.eye)}" style="${lens}"></span>`;
  return `<span class="wd-doll wd-${look.model}" role="img" aria-label="${label}">
    <span class="wd-rig">
      ${part('wings')}
      <span class="wd-body wd-${look.clothes}${seriesClass(look.clothes)}">${part('weapon')}${part('clothes')}${part('shoulder')}${part('neck')}${part('ring')}</span>
      <span class="wd-head wd-${look.hair}${seriesClass(look.hair)}">
        ${look.hat==='dj' ? part('hat') : ''}${part('hair')}${eyes}${part('face')}${look.glass === 'base' ? '' : `<span class="wd-temple wd-${look.glass}"></span>`}${part('glass')}${part('hat')}
      </span>
    </span>
  </span>`;
}

export function referenceCharacterMarkup(player, owner = playerStorageUserId()) {
  return `<span class="reference-character">${doll(readOutfit(player, owner))}</span>`;
}
