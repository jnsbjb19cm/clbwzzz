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
  // 台词框回到卡牌左上角；动画期间隐藏，刮完后显示。
  slot.append(speech);
  if (!getGameSetting('smithyStarReveal')) return;
  speech.hidden = true;
  const foil = document.createElement('span');
  foil.className = 'smithy-star-foil';
  // Cover only the card artwork, matching the reference video; the card name
  // and star row below stay visible while the artwork reveals from top down.
  const artwork = slot.querySelector('img');
  if (artwork) {
    const slotRect = slot.getBoundingClientRect();
    const artRect = artwork.getBoundingClientRect();
    foil.style.left = `${artRect.left - slotRect.left}px`;
    foil.style.top = `${artRect.top - slotRect.top}px`;
    foil.style.width = `${artRect.width}px`;
    foil.style.height = `${artRect.height}px`;
  }
  const star = document.createElement('b');
  star.className = 'smithy-new-star';
  star.textContent = `★${stars}`;
  slot.append(foil, star);
  // 单张银灰色刮层沿对角线滑出，露出卡面；比逐行翻转更像刮刮乐。
  let finished = false;
  const finishReveal = () => {
    if (finished) return;
    finished = true;
    foil.remove();
    speech.hidden = false;
  };
  foil.addEventListener('animationend', finishReveal, { once: true });
  // Fallback: if a renderer pauses/drops the CSS animation, still remove the
  // dark card cover and show the speech bubble after the reference timing.
  setTimeout(finishReveal, 1100);
}
