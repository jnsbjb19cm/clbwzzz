import './BattleLootPickup.css';
import { gameSettings } from '../core/GameSettingsStore20260910.js';
import { appendBattleLootNotice } from './BattleChatOverlay.js';
import { itemIconMarkup } from './ItemIcon.js';
import { fieldToClient } from './BattlefieldVisibleGridMapFinal.js';
import { authStore } from '../core/AuthStore.js';
import { ItemDatabase } from '../core/ItemDatabase.js';
import { BattleView } from './BattleView.js';
import { cellCenterX, cellCenterY } from '../battle/BattleConfig.js';

const itemDb = new ItemDatabase();

function publishLocalSystemDrop(view, drops, { nickname = authStore.snapshot?.profile?.nickname || authStore.user?.nickname || authStore.user?.username || globalThis.__clbwzAppInstance?.player?.nickname || '访客' } = {}) {
  if (!drops.length) return;
  const text = drops.map(({ itemId, count }) => {
    const item = itemDb.getById(itemId);
    return `[${item?.name ?? `道具#${itemId}`}]${Number(count) === 1 ? "一个" : count + "个"}`;
  }).join('、');
  const data = {
    id: `battle-drop-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    kind: 'battle-drop',
    title: '[公告]',
    text: `玩家${nickname}在战斗中获得了${text}`,
    at: Date.now(),
  };
  if (!appendBattleLootNotice(view, data)) {
    view.engine?.pushLog?.(data.title + '：' + data.text);
    window.dispatchEvent(new CustomEvent('clbwz:queue-system-announcement', { detail: data }));
  }
}

function bindLootInteraction(view) {
  view.__lootInteractionCleanup?.();
  const root = view.viewRoot;
  const canvas = root?.querySelector('#battle-canvas');
  if (!canvas) return;
  if (view.__lootInteractionEngine !== view.engine) view.__collectedLootIds = new Set();
  view.__lootInteractionEngine = view.engine;
  const collected = view.__collectedLootIds ??= new Set();
  let active = true;
  const pending = new Set();
  const tokens = new Map();
  const engine = view.engine;
  engine.interactiveLoot = true;
  const layer = document.createElement('div');
  layer.className = 'field-loot-layer';
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const syncMotion = () => {
    const mode = gameSettings.get('lootMotion');
    layer.classList.toggle('is-still', mode === 'still' || (mode === 'system' && reducedMotion.matches));
  };
  syncMotion();
  reducedMotion.addEventListener('change', syncMotion);
  const unsubscribeMotion = gameSettings.subscribe(key => {
    if (key === 'lootMotion') syncMotion();
  });
  // Placement and targeting grids can sit above the canvas' stacking context.
  // Mount alongside those grids so the visible art receives the pointer itself.
  const fieldRoot = canvas.closest('.game-container') ?? canvas.parentElement;
  fieldRoot.append(layer);
  view.__lootInteractionLayer = layer;
  const toLayer = (point, rect = layer.getBoundingClientRect()) => {
    return {x:(point.x-rect.left)*layer.clientWidth/(rect.width||1), y:(point.y-rect.top)*layer.clientHeight/(rect.height||1)};
  };
  const ownId = () => Number(view.__pvpLatestSnapshot?.viewerUserId ?? authStore.user?.id ?? authStore.snapshot?.profile?.userId);
  const socket = () => view.pvpSocket ?? view.pvp?.socket;
  const belongs = drop => !view.pvp?.spectator && (!drop.recipientUserId || Number(drop.recipientUserId) === ownId());
  const fly = drop => {
    const token = tokens.get(Number(drop.id));
    if (!token) return;
    tokens.delete(Number(drop.id));
    if (layer.classList.contains('is-still')) {
      token.remove();
      return;
    }
    token.disabled = true;
    const box = token.getBoundingClientRect(), dest = root.getBoundingClientRect();
    const origin = toLayer({x:box.left + box.width/2,y:box.top + box.height/2});
    const end = toLayer({x:dest.left + 28,y:dest.bottom - 40});
    token.classList.add('is-collected');
    token.style.left = origin.x + 'px';
    token.style.top = origin.y + 'px';
    const dx = end.x - origin.x, dy = end.y - origin.y;
    const flight = token.animate([{transform:'translate(-50%,-50%) scale(1)'}, {
      transform:`translate(calc(-50% + ${dx*.4}px),calc(-50% + ${dy*.25-35}px)) scale(1.12)`, offset:.36
    },{transform:`translate(calc(-50% + ${dx}px),calc(-50% + ${dy}px)) scale(.3)`,opacity:.15}],
      {duration:520,easing:'ease-in',fill:'forwards'});
    flight.onfinish = () => token.remove();
  };
  const receive = ({ drop, roomId } = {}) => {
    if (!active || !drop || (roomId != null && Number(roomId) !== Number(view.pvp?.roomId))) return;
    if (!belongs(drop) || collected.has(Number(drop.id))) return;
    collected.add(Number(drop.id));
    fly(drop);
    const local = view.engine?.lootDrops?.find(item => Number(item.id) === Number(drop.id));
    if (local) local.collected = true;
    publishLocalSystemDrop(view, [drop], { nickname: drop.recipientNickname });
  };
  const unsubscribe = socket()?.on?.('pvp:authority:loot-collected', receive);
  const collect = async drop => {
    const id = Number(drop.id);
    if (drop.collected || collected.has(id) || pending.has(id) || view.pvp?.spectator) return;
    if (view.pvp) {
      if (!belongs(drop) || !socket()?.emitAck) return;
      pending.add(id);
      try {
        const response = await socket().emitAck('pvp:authority:collect-loot', { roomId: view.pvp.roomId, dropId: id });
        receive(response);
      } catch (error) {
        if (active) view.engine.pushLog?.('拾取未确认，仍可再次点击：' + (error?.message ?? '连接中断'));
      }
      finally { pending.delete(id); }
    } else {
      receive({drop});
    }
  };
  const sync = () => {
    if (!active) return;
    const grid = view.renderer?.battleVisualGrid;
    let layerRect, canvasRect;
    for (const drop of engine.lootDrops ?? []) {
      if (!belongs(drop) || collected.has(Number(drop.id))) continue;
      if (drop.collected) { receive({drop}); continue; }
      const id = Number(drop.id);
      let token = tokens.get(id);
      if (!token) {
        token = document.createElement('button');
        token.type = 'button';
        token.className = 'field-loot-token';
        token.setAttribute('aria-label', '拾取' + (itemDb.getById(drop.itemId)?.name ?? '掉落物'));
        token.innerHTML = itemIconMarkup(drop.itemId, 42);
        const pick = event => {
          if (event.type === 'pointerdown' && (event.button !== 0 || !event.isPrimary)) return;
          event.stopPropagation();
          event.preventDefault();
          void collect(drop);
        };
        token.addEventListener('pointerdown',pick);
        token.addEventListener('click',pick);
        // Offset the resting position so drops on a shared cell fan out.
        const side = id % 2 ? 1 : -1;
        const spread = side * (18 + (id % 3) * 6);
        token.style.setProperty('--scatter-x', spread + 'px');
        token.style.setProperty('--drop-tilt', (side * 16) + 'deg');
        token.style.setProperty('--loot-age', -Math.min(.6, Math.max(0, engine.time - drop.createdAt)) + 's');
        layer.append(token);
        tokens.set(id, token);
      }
      const x = grid ? grid.x0 + grid.stepX * drop.col : cellCenterX(drop.col);
      const y = grid ? grid.y0 + grid.stepY * drop.lane : cellCenterY(drop.lane);
      layerRect ??= layer.getBoundingClientRect();
      canvasRect ??= canvas.getBoundingClientRect();
      const point = toLayer(fieldToClient(view.renderer, x, y - 12, canvasRect), layerRect);
      if (point.x !== token.lootX || point.y !== token.lootY) {
        token.lootX = point.x;
        token.lootY = point.y;
        token.style.left = point.x + 'px';
        token.style.top = point.y + 'px';
      }
      if (!view.pvp && (engine.time - drop.createdAt >= 5 || engine.status !== 'playing')) void collect(drop);
    }
  };
  sync();
  const timer = setInterval(sync, 100);
  view.__lootInteractionCleanup = () => {
    active = false;
    engine.interactiveLoot = false;
    layer.remove();
    clearInterval(timer);
    unsubscribeMotion();
    reducedMotion.removeEventListener('change', syncMotion);
    unsubscribe?.();
  };
}

export function installBattleLootPickup() {
  const render = BattleView.prototype.renderBattle;
  BattleView.prototype.renderBattle = async function(...args) {
    const result = await render.apply(this,args);
    if (this.engine && (this.__lootInteractionEngine !== this.engine || !this.__lootInteractionLayer?.isConnected)) bindLootInteraction(this);
    return result;
  };
  const syncHud = BattleView.prototype.syncHud;
  BattleView.prototype.syncHud = function(root) {
    syncHud.call(this,root);
    if (this.engine && (this.__lootInteractionEngine !== this.engine || !this.__lootInteractionLayer?.isConnected)) bindLootInteraction(this);
  };
  const destroy = BattleView.prototype.destroy;
  BattleView.prototype.destroy = function(...args) {
    this.__lootInteractionCleanup?.();
    this.__lootInteractionCleanup = null;
    this.__lootInteractionEngine = null;
    this.__collectedLootIds = null;
    return destroy.apply(this,args);
  };
}
