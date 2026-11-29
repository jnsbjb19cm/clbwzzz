import { getGameSetting } from '../core/GameSettingsStore20260910.js';
import { audio } from '../core/AudioManager.js';
import { cityAmbientArt, cityRiverArt } from './CityAmbientArt.js';
import { bindClassicChat, classicBroadcastMarkup, classicChatMarkup } from './ClassicCityChrome.js';

const BUILDINGS = [
  { id: 'hall', name: '名人堂', x:14.8, y:33.2, size:34 },
  { id: 'room', name: '游戏大厅', x:46.3, y:17.9, size:34 },
  { id: 'worldmap', name: '野外冒险', x:70.9, y:17.6, size:34 },
  { id: 'quest', name: '任务', x:86.6, y:19.5, size:40 },
  { id: 'smithy', name: '铁匠铺', x:89.2, y:47.7, size:34 },
  { id: 'shop', name: '商店', x:54.2, y:74.1, size:40 },
  { id: 'auction', name: '拍卖行', x:88.5, y:68.7, size:34 },
  { id: 'guild', name: '公会俱乐部', x:16.7, y:64.4, size:32 },
  { id: 'training', name: '训练营', x:66.2, y:48.6, size:34 },
];

// Outlines traced in a 660 × 370 study of the 1635 × 962 city painting.
const BUILDING_OUTLINES = {
  hall: 'M15 94 Q18 44 47 22 Q82 4 101 52 L111 100 102 119 122 150 120 198 Q91 218 41 204 L17 179Z',
  room: 'M208 6 H466 Q477 36 450 59 L420 76 390 69 352 87 327 101 327 121 365 143 371 158 327 148 299 167 269 153 239 166 256 141 268 119 264 94 243 82 239 68 218 59Z',
  worldmap: 'M447 53 L461 65 470 48 481 63 494 59 507 82 498 98 504 101 496 116 461 127 448 117 457 104Z',
  quest: 'M543 70 L556 61 571 61 570 50 573 24 582 11 600 18 603 38 592 50 590 61 606 63 602 119 568 121 567 69 554 68 552 88 545 88Z',
  smithy: 'M533 189 Q536 167 580 158 L609 155 631 146 649 156 650 217 630 233 605 226 577 220 550 215Z',
  shop: 'M270 293 L292 278 Q271 243 316 240 Q329 224 368 234 Q394 241 393 279 L409 305 395 339 372 355 320 358 294 340Z',
  auction: 'M511 275 Q521 246 553 237 Q608 217 643 245 L650 276 646 353 611 363 556 359 528 345 508 345Z',
  guild: 'M10 282 Q14 253 70 245 L69 226 100 224 102 243 147 248 157 263 178 274 176 298 198 320 182 328 162 315 151 351 87 360 17 340Z',
  training: 'M389 145 Q430 138 461 157 L478 153 474 168 486 190 480 208 466 205 460 188 447 178 425 175 408 180 396 199 388 195Z',
};

export class MainCityView {
  constructor(onNavigate) {
    this.onNavigate = onNavigate;
  }

  render(root) {
    root.innerHTML = `
      <div class='main-city classic-city-screen'>
        <div class="classic-city-stage" data-city-motion="${getGameSetting('cityRiverMotion')}">
        <img class="classic-city-background" src="/background/hallbackground.png" alt="丛林保卫战主城">
        ${cityRiverArt()}
        <div class="classic-city-vignette"></div>
        <svg class="city-building-light" viewBox="0 0 1635 962" preserveAspectRatio="xMidYMin slice" aria-hidden="true">
          <defs>
            <filter id="city-light-soft"><feGaussianBlur stdDeviation="3"/></filter>
            <mask id="city-lit-region" maskUnits="userSpaceOnUse" x="0" y="0" width="1635" height="962">
              <g filter="url(#city-light-soft)"><path data-lit-outline fill="white" transform="scale(2.477273 2.6)"/></g>
            </mask>
          </defs>
          <image class="city-lit-paint" href="/background/hallbackground.png" width="1635" height="962" mask="url(#city-lit-region)"/>
          ${cityAmbientArt()}
          <g transform="scale(2.477273 2.6)" fill="transparent">
            ${BUILDINGS.map(b => `<path data-building-hit="${b.id}" d="${BUILDING_OUTLINES[b.id]}"/>`).join('')}
          </g>
          <path data-owl-hit data-building-hit="quest" fill="transparent"
            d="M1429 30 L1448 37 L1477 32 L1473 44 Q1483 55 1477 69 Q1493 100 1477 122
               L1467 141 L1437 141 L1430 126 Q1410 106 1423 72 Q1416 55 1434 43 Z"/>
        </svg>
        ${classicBroadcastMarkup(['欢迎进入魔幻森林，选择你要前往的区域。'])}
        ${BUILDINGS.map(b => `
          <button class="city-btn" data-route="${b.id}"
            style="--city-x:${b.x}%;--city-y:${b.y}%;--city-font:${b.size}px"
          ><span>${b.name}</span>${b.id === 'quest' ? '<strong class="city-quest-arrow">可领奖</strong>' : ''}</button>
        `).join('')}
        <div class="classic-shop-caption">SHOP</div>
        ${classicChatMarkup()}
        <button type="button" class="classic-recharge-btn">钻石充值</button>
      </div>
      </div>
    `;

    bindClassicChat(root);
    root.querySelector('.classic-recharge-btn')?.addEventListener('click', () => audio.playButton('mainCity'));
    const outline = root.querySelector('[data-lit-outline]');
    let pointed = '', focused = '';
    const updateLight = () => {
      const route = pointed || focused;
      outline.setAttribute('d', BUILDING_OUTLINES[route] || '');
    };
    const owl = root.querySelector('[data-owl-hit]');
    const light = owl.ownerSVGElement;
    const watchPointer = event => {
      if (event.pointerType === 'touch') return;
      const bounds = owl.getBoundingClientRect();
      const gaze = event.clientX < bounds.left + bounds.width / 2 ? 'left' : 'right';
      if (light.dataset.owlGaze !== gaze) light.dataset.owlGaze = gaze;
    };
    owl.addEventListener('pointerenter', watchPointer);
    owl.addEventListener('pointermove', watchPointer);
    owl.addEventListener('pointerleave', () => { delete light.dataset.owlGaze; });
    root.querySelectorAll('[data-building-hit], .city-btn').forEach(el => {
      const route = el.dataset.buildingHit || el.dataset.route;
      el.addEventListener('pointerenter', () => { pointed = route; updateLight(); });
      el.addEventListener('pointerleave', () => { pointed = ''; updateLight(); });
      if (el.dataset.buildingHit) el.addEventListener('click', () => root.querySelector(`.city-btn[data-route="${route}"]`).click());
      else {
        el.addEventListener('focus', () => { focused = route; updateLight(); });
        el.addEventListener('blur', () => { focused = ''; updateLight(); });
      }
    });
    root.querySelectorAll('.city-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        audio.playButton('mainCity');
        this.onNavigate(btn.dataset.route);
      });
    });
  }
}
