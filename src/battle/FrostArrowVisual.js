// Positions and lengths are in cell widths, with (0, 0) at the victim.
export const IMPACT_TIME = .43;
// Time, tip height, width, length and opacity. Repeated contact height pins
// the point to the victim while the shaft compresses and breaks up.
const POSES = [
  [0,          -2.82, .32, .54, 0],
  [.075,       -2.94, .88, .85, .82],
  [.14,        -2.99, 1.12, .95, 1],
  [.19,        -2.98, 1.05, .96, 1],
  [.27,        -2.65, .97, 1.03, 1],
  [.35,        -1.72, .88, 1.16, 1],
  [IMPACT_TIME,    0, .85, 1.32, 1],
  [.465,           0, 1.18, .91, 1],
  [.505,           0, 1.18, .91, 1],
  [.59,            0, .55, .63, 0],
];
const SHARDS = [
  [-.97, .65], [-.63, .99], [-.31, .78], [-.09, 1.17],
  [.20, .89], [.46, 1.10], [.71, .73], [1.02, .88],
];

function drawDescendingArrow(ctx, tipY, width, length) {
  ctx.save();
  ctx.translate(0, tipY);
  ctx.scale(width, length);
  const shaft = ctx.createLinearGradient(0, -2.75, 0, -.30);
  shaft.addColorStop(0, 'rgba(180,227,255,0)');
  shaft.addColorStop(.46, 'rgba(184,230,255,.35)');
  shaft.addColorStop(.86, '#ecfcff');
  shaft.addColorStop(1, '#fff');
  ctx.fillStyle = shaft;
  ctx.beginPath();
  ctx.moveTo(0, -2.75);
  ctx.lineTo(.039, -.48);
  ctx.lineTo(0, -.16);
  ctx.lineTo(-.039, -.48);
  ctx.closePath();
  ctx.fill();

  // Swept barbs and a narrow white spine read as an arrow even at card scale.
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(-.065, -.31, -.23, -.69);
  ctx.quadraticCurveTo(-.12, -.61, -.047, -.46);
  ctx.lineTo(0, -1.24);
  ctx.lineTo(.047, -.46);
  ctx.quadraticCurveTo(.13, -.62, .23, -.69);
  ctx.quadraticCurveTo(.074, -.34, 0, 0);
  ctx.closePath();
  ctx.fillStyle = '#f5ffff';
  ctx.strokeStyle = 'rgba(138,224,255,.65)';
  ctx.lineWidth = .035;
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.fill();
  // Cool shadow facet on one barb; a silver ridge catches the light opposite.
  ctx.fillStyle = '#88c8e6';
  ctx.beginPath();
  ctx.moveTo(0, -.025);
  ctx.quadraticCurveTo(-.064, -.32, -.205, -.653);
  ctx.lineTo(-.048, -.43);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#d1f7ff';
  ctx.lineWidth = .019;
  ctx.beginPath();
  ctx.moveTo(.024, -.63);
  ctx.quadraticCurveTo(.086, -.77, .074, -.96);
  ctx.moveTo(-.027, -.75);
  ctx.quadraticCurveTo(-.075, -.91, -.052, -1.14);
  ctx.stroke();
  ctx.restore();
}

function drawIceBloom(ctx, t) {
  const opacity = ctx.globalAlpha;
  for (const [angle, reach] of SHARDS) {
    const delay = .15 * Math.abs(angle);
    if (t <= delay) continue;
    const phase = (t - delay) / (1 - delay);
    const spread = 1 - (1 - phase) ** 3;
    ctx.save();
    ctx.rotate(angle);
    // At contact the shards grow from a common root, then detach and fan out.
    const tip = (.18 + .98 * spread) * reach;
    const root = tip * (.06 + .85 * t);
    const shoulder = root + (tip - root) * .37;
    const width = (.033 + .064 * reach) * (1 - t) * Math.min(1, phase * 14);
    ctx.globalAlpha = opacity * (1 - t * t);
    ctx.fillStyle = '#c1edff';
    ctx.beginPath();
    ctx.moveTo(0, -root);
    ctx.lineTo(-width, -shoulder);
    ctx.lineTo(.013, -tip);
    ctx.lineTo(width, -shoulder);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.moveTo(0, -root);
    ctx.lineTo(.013, -tip);
    ctx.lineTo(width, -shoulder);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}

export function drawFrostArrowVolley(ctx, progress, x, y, cellWidth) {
  if (!(progress > 0 && progress < .95) || !(cellWidth > 0)) return false;
  ctx.save();
  ctx.translate(x, y - .08 * cellWidth);
  ctx.scale(cellWidth, cellWidth);
  const opacity = ctx.globalAlpha;
  for (let i = 1; i < POSES.length; i++) {
    const a = POSES[i - 1], b = POSES[i];
    if (progress > b[0]) continue;
    const fraction = (progress - a[0]) / (b[0] - a[0]);
    const mix = index => a[index] + (b[index] - a[index]) * fraction;
    ctx.globalAlpha = opacity * mix(4);
    drawDescendingArrow(ctx, mix(1), mix(2), mix(3));
    break;
  }
  if (progress >= IMPACT_TIME) {
    ctx.globalAlpha = opacity;
    drawIceBloom(ctx, (progress - IMPACT_TIME) / (.95 - IMPACT_TIME));
  }
  ctx.restore();
  return true;
}
