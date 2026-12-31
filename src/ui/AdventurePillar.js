import { adventurePortraitId } from '../data/AdventurePortraits.js';

export function updateAdventurePillar(view, column) {
  if (!column) return;
  column.querySelector('[data-adventure-portrait]')?.remove();
  if (view.trainingMode || view.boss || view.pvp?.endless || (view.pvp && view.pvp.mode !== 'pve')) return;
  const id = adventurePortraitId(view.engine?.stage);
  const card = id && view.db.getById(id);
  if (!card) return;
  const img = document.createElement('img');
  img.dataset.adventurePortrait = String(id);
  img.src = '/sprites/cards/' + card.spriteRes + '.png';
  img.alt = card.name;
  img.draggable = false;
  // 直接锚定蘑菇柱的第一座平台，避免视口拉伸时脱离柱面。
  // 原卡图底部带透明留白，按可见脚底对齐；两种玉米炮共用一张紧边图。
  const padding = ({7:16,30:13,17:15,54:14,18:14,40:21,25:19,70:3,102:14,58:18,
    6:23,8:21,62:20,5:16,86:17,31:19,26:16,27:13,63:15,41:17,23:26,45:17,20:22,118:17,74:20,56:21})[card.spriteRes] ?? 16;
  img.style.cssText = `position:absolute;left:64.2%;bottom:59.3%;height:${Number(card.spriteRes) === 70 ? 9 : 12}%;width:auto;max-width:none;transform:translate(-50%,${padding}%) scaleX(-1);pointer-events:none;filter:drop-shadow(0 3px 2px #20140380)`;
  column.append(img);
}
