import { getGameSetting } from '../core/GameSettingsStore20260910.js';
import { authStore } from '../core/AuthStore.js';
import './SmithyStarReveal.css';

const lines = ['感觉实力变得更强了！','下次上场，看我的吧！','这一仗，我更有把握了！','谢谢你陪我一路成长！'];

export function showSmithyStar(root, view, card, before, after) {
  const slot = root.querySelector('.star-main-drop');
  if (!slot || !card) return;
  const player = authStore.user?.nickname || view.player?.nickname || authStore.user?.username || '队长';
  const stars = Number(after) || before + 1;
  slot.parentElement.querySelector('.smithy-star-speech')?.remove();
  const speech = document.createElement('p');
  speech.className = 'smithy-star-speech';
  speech.setAttribute('role','status');
  const index = view.starSpeechIndex ?? Math.floor(Math.random() * lines.length);
  view.starSpeechIndex = (index + 1) % lines.length;
  speech.textContent = `${player}，我又升了${stars - before > 1 ? '两' : '一'}星，${lines[index]}`;
  slot.querySelectorAll('.smithy-star-foil,.smithy-new-star').forEach(node => node.remove());
  slot.append(speech);
  if (!getGameSetting('smithyStarReveal') || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  speech.hidden = true;
  const foil = document.createElement('span');
  foil.className = 'smithy-star-foil';
  for (let row = 0; row < 8; row++) {
    const strip = document.createElement('i');
    // CSS calc() with a unitless custom property multiplied by time is not
    // valid in all browsers (Chromium drops the whole animation shorthand).
    // Set the stagger as a real time value instead.
    strip.style.animationDelay = `${0.18 + row * 0.19}s`;
    foil.append(strip);
  }
  const star = document.createElement('b');
  star.className = 'smithy-new-star';
  star.textContent = `★ ${stars}`;
  slot.append(foil, star);
  foil.lastElementChild.addEventListener('animationend', () => {
    foil.remove();
    speech.hidden = false;
  }, { once: true });
}
