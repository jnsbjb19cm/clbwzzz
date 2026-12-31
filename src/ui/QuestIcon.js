// Exact TexturePacker regions from modulesUI.xml. Restore the 83x82 source
// canvas around each trimmed icon; resizing its UI frame cannot expose neighbors.
const FRAMES = [
  {name:'routine_type_2',x:243,y:1897,w:63,h:58,dx:11,dy:12},
  {name:'routine_type_3',x:292,y:1777,w:61,h:56,dx:11,dy:11},
  {name:'routine_type_7',x:225,y:1777,w:65,h:58,dx:9,dy:12},
  {name:'routine_type_9',x:184,y:1907,w:57,h:60,dx:14,dy:11},
  {name:'routine_type_5',x:225,y:1837,w:65,h:58,dx:9,dy:12},
  {name:'routine_type_6',x:240,y:1969,w:49,h:60,dx:17,dy:11},
];
export function questIconMarkup(entry, cardDb) {
  if (entry.mastery) {
    const sprite = cardDb?.getById?.(entry.mastery)?.spriteRes;
    const portrait = sprite ? '<img alt="" src="/sprites/cards/'+encodeURIComponent(sprite)+'.png">' : '';
    return '<span class="quest-list-icon practice-portrait">'+portrait+'<small>'+entry.lesson+'/'+entry.lessonCount+'</small></span>';
  }
  const index = [...String(entry.id)].reduce((sum,c)=>sum+c.charCodeAt(0),0) % FRAMES.length;
  const f=FRAMES[index];
  return `<span class="quest-list-icon" style="background-image:none" aria-hidden="true"><svg viewBox="0 0 83 82" width="100%" height="100%" style="display:block"><svg data-atlas-crop="${f.name}" x="${f.dx}" y="${f.dy}" width="${f.w}" height="${f.h}" viewBox="${f.x} ${f.y} ${f.w} ${f.h}" overflow="hidden"><image href="/atlas/modulesUI.png" width="1024" height="2048"/></svg></svg></span>`;
}

export function questExperienceIconMarkup() {
  // EXP is a wide 53x25 label, not a square currency icon.
  return '<i class="quest-reward-icon exp" style="background-image:none;width:36px;flex-basis:36px" aria-hidden="true"><svg viewBox="0 0 53 25" width="100%" height="100%" style="display:block"><svg data-atlas-crop="coin-exp" width="53" height="25" viewBox="436 1979 53 25" overflow="hidden"><image href="/atlas/modulesUI.png" width="1024" height="2048"/></svg></svg></i>';
}
