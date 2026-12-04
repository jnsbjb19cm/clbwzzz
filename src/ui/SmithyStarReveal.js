import { getGameSetting } from '../core/GameSettingsStore20260910.js';
import { authStore } from '../core/AuthStore.js';
import './SmithyStarReveal.css';

const lines = ['感觉实力变得更强了！','下次上场，看我的吧！','这一仗，我更有把握了！','谢谢你陪我一路成长！'];

const REVEAL_MS = 1050;

function makeNoiseField(w, h) {
  const gw = 14;
  const gh = 14;
  const grid = Array.from({ length: gh }, () => Array.from({ length: gw }, () => Math.random()));
  const noise = new Float32Array(w * h);
  for (let y = 0; y < h; y += 1) {
    const gy = (y / Math.max(1, h - 1)) * (gh - 1);
    const y0 = Math.floor(gy);
    const y1 = Math.min(gh - 1, y0 + 1);
    const ty = gy - y0;
    for (let x = 0; x < w; x += 1) {
      const gx = (x / Math.max(1, w - 1)) * (gw - 1);
      const x0 = Math.floor(gx);
      const x1 = Math.min(gw - 1, x0 + 1);
      const tx = gx - x0;
      const a = grid[y0][x0] + (grid[y0][x1] - grid[y0][x0]) * tx;
      const b = grid[y1][x0] + (grid[y1][x1] - grid[y1][x0]) * tx;
      noise[y * w + x] = (a + (b - a) * ty) * 0.72 + Math.random() * 0.28;
    }
  }
  return noise;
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
  const slot = root.querySelector('.star-main-drop');
  if (!slot || !card) return;
  const player = authStore.user?.nickname || view.player?.nickname || authStore.user?.username || '队长';
  const stars = Number(after) || before + 1;
  slot.parentElement.querySelector('.smithy-star-speech')?.remove();
  const speech = document.createElement('p');
  speech.className = 'smithy-star-speech';
  speech.setAttribute('role', 'status');
  const index = view.starSpeechIndex ?? Math.floor(Math.random() * lines.length);
  view.starSpeechIndex = (index + 1) % lines.length;
  speech.textContent = `${player}，我又升了${stars - before > 1 ? '两' : '一'}星，${lines[index]}`;
  slot.querySelectorAll('.smithy-star-scratch,.smithy-star-emote,.smithy-new-star').forEach((node) => node.remove());
  // 台词框回到卡牌左上角；动画期间隐藏，刮完后显示。
  slot.append(speech);
  if (!getGameSetting('smithyStarReveal')) return;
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

  const ctx = canvas.getContext('2d');
  const pixels = makeMaskTexture(w, h);
  const noise = makeNoiseField(w, h);
  if (!ctx) {
    canvas.remove();
    speech.hidden = false;
    return;
  }

  let finished = false;
  let rafId = 0;
  const finishReveal = () => {
    if (finished) return;
    finished = true;
    if (rafId) cancelAnimationFrame(rafId);
    canvas.remove();
    if (speech.isConnected) speech.hidden = false;
    const emote = document.createElement('span');
    emote.className = 'smithy-star-emote';
    emote.textContent = String.fromCodePoint(0x1F604);
    emote.style.left = `${artRect.left - slotRect.left + artRect.width / 2}px`;
    emote.style.top = `${artRect.top - slotRect.top + artRect.height * 0.55}px`;
    slot.append(emote);
    setTimeout(() => emote.remove(), 1600);
  };

  const draw = (progress) => {
    const image = ctx.createImageData(w, h);
    const data = image.data;
    for (let y = 0; y < h; y += 1) {
      const ny = y / Math.max(1, h - 1);
      for (let x = 0; x < w; x += 1) {
        const i = y * w + x;
        const nx = (x / Math.max(1, w - 1)) * 2 - 1;
        const radial = Math.sqrt(nx * nx + Math.pow(ny * 0.82, 2));
        const threshold = progress * 1.9 - radial * 0.78 + (noise[i] - 0.5) * 0.18;
        let alpha = 255;
        if (progress >= 0.999) alpha = 0;
        else if (noise[i] < threshold) alpha = 0;
        else if (noise[i] < threshold + 0.11) alpha = Math.round(((noise[i] - threshold) / 0.11) * 255);
        data[i * 4] = pixels[i * 4];
        data[i * 4 + 1] = pixels[i * 4 + 1];
        data[i * 4 + 2] = pixels[i * 4 + 2];
        data[i * 4 + 3] = alpha;
      }
    }
    ctx.putImageData(image, 0, 0);
  };

  draw(0);
  const startedAt = performance.now();
  const tick = (now) => {
    const progress = Math.min(1, (now - startedAt) / REVEAL_MS);
    draw(progress);
    if (progress < 1) rafId = requestAnimationFrame(tick);
    else finishReveal();
  };
  rafId = requestAnimationFrame(tick);
  // Fallback for renderers that drop or pause the animation frame loop.
  setTimeout(finishReveal, REVEAL_MS + 150);
}
