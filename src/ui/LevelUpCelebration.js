import './LevelUpCelebration.css';
import { gameSettings } from '../core/GameSettingsStore20260910.js';

// Hand-drawn lettering keeps the bevel and spacing identical with any installed fonts.
const letters = `
  <g transform="translate(-6 0)">
  <path d="M180 65H225V75H217V165H231Q242 165 246 139H255L253 180H180V169H188V76H180Z"/>
  <use href="#lu-e" x="256"/>
  <path d="M317 95H354V105H348L358 150L369 105H362V95H388V105H383L363 180H341L322 105H317Z"/>
  <use href="#lu-e" x="384"/>
  <path d="M447 65H479V169H485V180H447V169H453V76H447Z"/>
  </g>
  <g transform="translate(6 0)">
  <path d="M501 65H544V76H537V149Q537 166 550 166Q564 166 564 149V76H556V65H589V76H582V148Q582 183 546 183Q509 183 509 149V76H501Z"/>
  <path fill-rule="evenodd" d="M587 95H617V103Q625 92 637 93Q662 93 662 135Q662 182 637 182Q625 182 619 174V196H627V207H587V196H593V106H587ZM619 125V151Q619 166 627 166Q635 166 635 136Q635 108 627 108Q619 108 619 125Z"/>
  </g>
`;

const emblem = `<svg viewBox="0 0 840 270" aria-hidden="true" class="lu-art">
  <defs>
    <linearGradient id="lu-gold" x2="0" y2="1">
      <stop stop-color="#fffde0"/><stop offset=".11" stop-color="#fff68c"/>
      <stop offset=".43" stop-color="#ffd71a"/><stop offset=".47" stop-color="#ffb409"/>
      <stop offset=".87" stop-color="#ff9413"/><stop offset="1" stop-color="#fff065"/>
    </linearGradient>
    <linearGradient id="lu-feather" x2=".1" y2="1">
      <stop stop-color="#ffffb0"/><stop offset=".42" stop-color="#fff536"/>
      <stop offset=".78" stop-color="#ffcc10"/><stop offset="1" stop-color="#f4930e"/>
    </linearGradient>
    <radialGradient id="lu-flare">
      <stop stop-color="#fffef0"/><stop offset=".38" stop-color="#fffb79" stop-opacity=".93"/>
      <stop offset=".74" stop-color="#ffd731" stop-opacity=".34"/><stop offset="1" stop-color="#ffbd00" stop-opacity="0"/>
    </radialGradient>
    <path id="lu-e" fill-rule="evenodd" d="M64 142H27Q27 168 39 168Q49 168 53 151L65 154Q61 183 35 183Q1 183 1 139Q1 93 34 93Q66 93 64 142ZM27 130H40Q40 105 34 105Q27 105 27 130Z"/>
    <g id="lu-type">${letters}</g>
    <g id="lu-wing" stroke-linejoin="round" stroke-linecap="round">
      <path d="M198 128Q159 121 124 109Q56 86 20 47Q6 79 35 106Q30 133 62 146Q66 170 104 177Q127 205 176 184Q201 170 198 128Z" fill="#97fff0" stroke="#37eaa8" stroke-width="10" opacity=".68"/>
      <g fill="url(#lu-feather)" stroke="#75400d" stroke-width="3.8">
        <path d="M87 152Q145 157 191 134Q207 165 173 183Q115 205 87 152Z"/>
        <path d="M58 121Q125 147 185 137Q179 168 109 170Q62 171 58 121Z"/>
        <path d="M32 86Q113 130 182 126Q174 151 105 151Q31 151 32 86Z"/>
        <path d="M195 123C124 110 66 83 21 45C-3 103 93 134 160 132C134 143 144 176 165 175C198 174 205 136 195 123Z"/>
        <path d="M164 132C189 128 189 161 169 159C157 157 160 145 167 147" fill="none"/>
      </g>
      <path d="M24 53Q77 96 148 115Q53 96 25 67Z" fill="#ffffd3"/>
      <path d="M43 113Q78 138 133 138M73 150Q92 160 124 159M115 177Q131 184 146 180" fill="none" stroke="#ffffa0" stroke-width="4"/>
    </g>
  </defs>
  <ellipse class="lu-flare" cx="420" cy="135" rx="412" ry="125" fill="url(#lu-flare)"/>
  <g class="lu-flap"><use href="#lu-wing"/></g>
  <g transform="translate(840 0) scale(-1 1)"><g class="lu-flap"><use href="#lu-wing"/></g></g>
  <g stroke-linejoin="round" class="lu-letters">
    <use href="#lu-type" y="5" stroke="#582607" stroke-width="10" fill="#813002"/>
    <use href="#lu-type" stroke="#763509" stroke-width="10"/>
    <use href="#lu-type" stroke="#fff6a5" stroke-width="4.2"/>
    <use href="#lu-type" fill="url(#lu-gold)" stroke="#e37a02" stroke-width="1.3"/>
  </g>
</svg>`;

function sparkle(i) {
  const x = 6 + (i * 37 % 89);
  const y = 27 + (i * 23 % 60);
  const size = 1.3 + (i * 17 % 26) / 10;
  const delay = 100 + (i * 163 % 920);
  return `<i style="left:${x}%;top:${y}%;width:${size}%;animation-delay:${delay}ms"></i>`;
}

export class LevelUpCelebration {
  constructor(level, userId) {
    this.level = Number(level) || 1;
    this.userId = userId;
  }

  clear() {
    clearTimeout(this.timer);
    this.node?.remove();
    this.node = null;
  }

  sync(level, userId) {
    // An account switch or a late, older profile must never replay the celebration.
    if (userId !== this.userId || !(level > this.level)) return;
    this.level = level;
    this.play(level);
  }

  play(level = null) {
    this.clear();
    const mode = gameSettings.get('levelUpMotion');
    const soft = mode === 'soft' || (mode === 'system' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    const node = document.createElement('div');
    this.node = node;
    node.className = 'level-up-celebration';
    if (soft) node.classList.add('lu-soft');
    node.setAttribute('role', 'status');
    node.setAttribute('aria-label', level == null ? '升级动画预览' : `恭喜升到 ${level} 级`);
    node.innerHTML = `<div class="lu-rise">${emblem}${Array.from({length:22}, (_, i) => sparkle(i)).join('')}</div>`;
    (document.fullscreenElement || document.body).append(node);
    // Manual popovers stay above modal rewards without taking focus or dismissing them.
    if (node.showPopover) {
      node.popover = 'manual';
      try { node.showPopover(); } catch { node.removeAttribute('popover'); }
    }
    node.addEventListener('animationend', event => {
      if (event.target === node && this.node === node) this.clear();
    });
    this.timer = setTimeout(() => this.clear(), 2000);
  }
}
