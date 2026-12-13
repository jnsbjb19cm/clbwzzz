// 七颗一行，高星卡不截成六颗或用“+N”替代。
export function cardStarRows(stars, className) {
  const count = Math.max(0, Math.min(99, Math.floor(Number(stars) || 0)));
  let rows = '';
  for (let first = 0; first < count; first += 7) {
    const length = Math.min(7, count - first);
    rows += `<span class="glass-star-row" aria-hidden="true" style="--stars-in-row:${length}"></span>`;
  }
  return `<span class="${className} glass-card-stars" aria-label="强化${count}星">${rows}</span>`;
}
