import { getGameSetting } from '../core/GameSettingsStore20260910.js';
import { authStore } from '../core/AuthStore.js';
import './SmithyStarReveal.css';


const REVEAL_MS = 1050;

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function makeScratchPlan(w, h) {
  const brush = Math.max(2.2, w * 0.055);
  const segments = [];
  const blobs = [];
  const steps = 34;
  const path = [];
  const seed = Math.random() * Math.PI * 2;
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const y = t * h;
    // Start at the top center, then drift diagonally while travelling down.
    const drift = w * 0.17 * t;
    const sway = Math.sin(t * 6.8 + seed) * w * 0.045 * t;
    const jitter = (Math.random() - 0.5) * w * 0.035 * (0.35 + t);
    path.push({ x: clamp(w * 0.5 + drift + sway + jitter, 0, w), y });
  }
  for (let i = 0; i < steps; i += 1) {
    const t0 = i / steps;
    const t1 = (i + 1) / steps;
    segments.push({
      t0,
      t1,
      a: path[i],
      b: path[i + 1],
      width: brush * (0.82 + Math.pow(t0, 0.7) * 1.7),
    });
  }
  // Connected side scratches: they grow out from the main downward path.
  const levels = [0.22, 0.34, 0.46, 0.58, 0.70, 0.82, 0.92];
  for (const t of levels) {
    const center = path[Math.min(steps, Math.round(t * steps))];
    for (const side of [-1, 1]) {
      const reach = w * (0.16 + t * 0.40);
      const endX = clamp(center.x + side * reach, -brush * 0.5, w + brush * 0.5);
      const midX = center.x + (endX - center.x) * (0.45 + Math.random() * 0.15);
      const midY = center.y + (Math.random() - 0.5) * h * 0.06;
      const endY = center.y + (Math.random() - 0.5) * h * 0.08;
      const startT = Math.min(0.9, t);
      segments.push({
        t0: startT,
        t1: Math.min(1, startT + 0.10),
        a: center,
        b: { x: midX, y: midY },
        width: brush * (0.65 + t * 0.9),
      });
      segments.push({
        t0: Math.min(1, startT + 0.06),
        t1: Math.min(1, startT + 0.18),
        a: { x: midX, y: midY },
        b: { x: endX, y: endY },
        width: brush * (0.55 + t * 0.8),
      });
    }
  }
  // Bottom fan clears the remaining lower-left/lower-right areas.
  for (let i = 0; i < 7; i += 1) {
    const x = ((i + 0.5) / 7) * w;
    segments.push({
      t0: 0.90 + i * 0.008,
      t1: 0.99,
      a: { x: w * 0.5, y: h * 0.78 },
      b: { x, y: h * 1.04 },
      width: brush * 1.5,
    });
  }
  // Roughen the main channel with connected brush blobs (not scattered noise).
  for (let i = 1; i < path.length; i += 2) {
    const p = path[i];
    blobs.push({
      t: i / steps,
      x: p.x + (Math.random() - 0.5) * brush * 2.2,
      y: p.y + (Math.random() - 0.5) * brush * 1.4,
      rx: brush * (0.5 + Math.random() * 0.9),
      ry: brush * (0.45 + Math.random() * 0.8),
      rot: Math.random() * Math.PI,
    });
  }
  return { segments, blobs };
}

function makeMaskTexture(w, h) {
  const pixels = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    const ny = (y / Math.max(1, h - 1)) * 2 - 1;
    for (let x = 0; x < w; x += 1) {
      const nx = (x / Math.max(1, w - 1)) * 2 - 1;
      const radial = Math.min(1, Math.hypot(nx * 0.92, ny * 0.78));
      const light = Math.pow(1 - radial, 1.35);
      const swirl = 0.5 + 0.5 * Math.sin(Math.atan2(ny, nx) * 6.5 + radial * 15);
      const value = 34 + light * 74 + swirl * 13 + Math.random() * 9;
      const i = (y * w + x) * 4;
      pixels[i] = value * 0.95;
      pixels[i + 1] = value;
      pixels[i + 2] = value * 1.08;
      pixels[i + 3] = 255;
    }
  }
  return pixels;
}

export function showSmithyStar(root, view, card, before, after) {
  const slot = root.querySelector('.anvil-portrait');
  if (!slot || !card) return;
  const player = authStore.user?.nickname || view.player?.nickname || authStore.user?.username || '队长';
  const stars = Number(after) || before + 1;
  slot.parentElement.querySelector('.smithy-star-speech')?.remove();
  const speech = document.createElement('p');
  speech.className = 'smithy-star-speech';
  speech.setAttribute('role', 'status');
  const lines = ['我又升了{n}星啦！', '又多了{n}颗星！', '我升了{n}星，下场看我的！'];
  const gained = Math.max(1, stars - before);
  const gainedText = gained === 1 ? '一' : String(gained);
  const line = view.starSpeechIndex ?? 0;
  view.starSpeechIndex = (line + 1) % lines.length;
  speech.textContent = player + '，' + lines[line].replace('{n}', gainedText);
  slot.querySelectorAll('.smithy-star-scratch,.smithy-star-emote,.smithy-new-star').forEach((node) => node.remove());
  // 台词框回到卡牌左上角；动画期间隐藏，刮完后显示。
  slot.append(speech);
  if (!getGameSetting('smithyStarReveal')) {
    speech.remove();
    view.toast(root, `【${card.name}】已强化至 ${stars} 星`);
    return;
  }
  speech.hidden = true;
  const artwork = slot.querySelector('img');
  const star = document.createElement('b');
  star.className = 'smithy-new-star';
  star.textContent = `★${stars}`;
  slot.append(star);
  if (!artwork) {
    speech.hidden = false;
    return;
  }

  const slotRect = slot.getBoundingClientRect();
  const artRect = artwork.getBoundingClientRect();
  const w = Math.max(1, Math.round(artRect.width));
  const h = Math.max(1, Math.round(artRect.height));
  const canvas = document.createElement('canvas');
  canvas.className = 'smithy-star-scratch';
  canvas.width = w;
  canvas.height = h;
  canvas.style.left = `${artRect.left - slotRect.left}px`;
  canvas.style.top = `${artRect.top - slotRect.top}px`;
  canvas.style.width = `${w}px`;
  canvas.style.height = `${h}px`;
  slot.append(canvas);
  const wiper = document.createElement('img');
  wiper.className = 'glass-wiper';
  wiper.src = new URL('./forge-wiper.svg', import.meta.url).href;
  wiper.alt = '';
  slot.append(wiper);

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    canvas.remove();
    wiper.remove();
    speech.hidden = false;
    return;
  }
  const pixels = makeMaskTexture(w, h);
  ctx.putImageData(new ImageData(pixels, w, h), 0, 0);
  const plan = makeScratchPlan(w, h);

  let finished = false;
  let rafId = 0;
  const finishReveal = () => {
    if (finished || !slot.isConnected) return;
    finished = true;
    if (rafId) cancelAnimationFrame(rafId);
    canvas.remove();
    wiper.remove();
    if (speech.isConnected) speech.hidden = false;
    const emote = document.createElement('img');
    emote.src = new URL('./forge-smile.svg', import.meta.url).href;
    emote.alt = '强化成功';
    emote.className = 'smithy-star-emote';
    emote.setAttribute('aria-label', '强化成功');
    emote.style.left = `${artRect.left - slotRect.left + artRect.width / 2}px`;
    emote.style.top = `${artRect.top - slotRect.top + artRect.height * 0.65}px`;
    slot.append(emote);
    view.toast(root, `恭喜您成功将【${card.name}】强化至 ${stars} 星！`);
    setTimeout(() => { emote.remove(); speech.remove(); }, 2600);
  };

  const draw = (progress) => {
    wiper.style.top = (8 + progress * 78) + '%';
    wiper.style.left = (48 + Math.sin(progress * 19) * 21 + 9 * progress) + '%';
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.strokeStyle = '#000';
    ctx.fillStyle = '#000';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const segment of plan.segments) {
      if (progress <= segment.t0) continue;
      const span = Math.max(0.0001, segment.t1 - segment.t0);
      const local = clamp((progress - segment.t0) / span, 0, 1);
      const endX = segment.a.x + (segment.b.x - segment.a.x) * local;
      const endY = segment.a.y + (segment.b.y - segment.a.y) * local;
      ctx.lineWidth = segment.width;
      ctx.beginPath();
      ctx.moveTo(segment.a.x, segment.a.y);
      ctx.lineTo(endX, endY);
      ctx.stroke();
    }
    for (const blob of plan.blobs) {
      if (progress < blob.t) continue;
      ctx.beginPath();
      ctx.ellipse(blob.x, blob.y, blob.rx, blob.ry, blob.rot, 0, Math.PI * 2);
      ctx.fill();
    }
    // The last few percent is a clean finish; the visible edge before this
    // point is still the connected irregular brush boundary.
    if (progress >= 0.985) ctx.clearRect(0, 0, w, h);
    ctx.restore();
  };

  draw(0);
  const startedAt = performance.now();
  const tick = (now) => {
    if (!canvas.isConnected) { finished = true; return; }
    const progress = Math.min(1, (now - startedAt) / REVEAL_MS);
    draw(progress);
    if (progress < 1) rafId = requestAnimationFrame(tick);
    else finishReveal();
  };
  rafId = requestAnimationFrame(tick);
  // Fallback for renderers that drop or pause the animation frame loop.
  setTimeout(finishReveal, REVEAL_MS + 150);
}
