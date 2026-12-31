import { mountRoomActions } from './RoomBattleActions.js';
import { audio } from '../core/AudioManager.js';
import { markBossCleared } from '../core/BossProgress.js';
import { DeckSelectView } from './DeckSelectView.js';
import { roomDeckGroup20260912, selectedBattleDeck20260912 } from './DeckGroupPreference20260911.js';
import { BattleView } from './BattleView.js';
import { RoomView } from './RoomView.js';
import { ensurePlayerStands } from './PvpCombatPolishFinal.js';
import './BossDefenseWaves20261116.css';

const PATCH_FLAG = Symbol.for('clbwzzz.bossCoopBridgeFinal');

function normalizeDeck(value) {
  return Array.isArray(value)
    ? value.map(Number).filter((index) => Number.isInteger(index) && index >= 0).slice(0, 10)
    : [];
}

function bossTitle(room, snapshot = null) {
  const bossName = snapshot?.boss?.name;
  const difficulty = snapshot?.boss?.difficulty || room?.difficulty || '简单';
  if (bossName) return `${bossName}：${difficulty}`;
  return snapshot?.title || room?.name || `BOSS：${difficulty}`;
}

/**
 * 2026-11-16：海底神殿「抵御 13 波」HUD。
 * snapshot.defense 只在 wave 防御 BOSS 关卡出现；普通 BOSS/森林 BOSS 不显示。
 */
export function updateDefenseHud(view, snapshot = null) {
  const page = view?.viewRoot?.querySelector?.('.battle-page');
  if (!page) return null;
  const defense = snapshot?.defense;
  let hud = page.querySelector('#boss-defense-hud');
  if (!defense) {
    hud?.remove();
    return null;
  }
  if (!hud) {
    hud = document.createElement('section');
    hud.id = 'boss-defense-hud';
    hud.className = 'boss-defense-hud';
    hud.innerHTML = [
      '<b>海底神殿 · 出兵进度</b>',
      '<span data-defense-text></span>',
      '<i class="boss-defense-bar"><em data-defense-fill></em></i>',
      '<small>守住基地，13 大波出完后消灭全部敌军。</small>',
    ].join('');
    page.append(hud);
  }
  const total = Math.max(1, Number(defense.total) || 13);
  const wave = Math.max(0, Math.min(total, Number(defense.wave) || 0));
  const cleared = Math.max(0, Math.min(total, Number(defense.cleared) || 0));
  const active = Boolean(defense.active);
  const remaining = Math.max(0, Number(defense.remaining) || 0);
  const nextIn = Math.max(0, Number(defense.nextIn) || 0);
  const batch = Number(defense.batch || 0);
  const batches = Math.max(1, Number(defense.batches || 1));
  const pending = Number(defense.pending || 0);
  const text = hud.querySelector('[data-defense-text]');
  if (text) {
    const next = defense.done ? (pending ? '等待空格' : '最后清场')
      : `${batch < batches ? '下批' : '下一大波'} ${Math.ceil(nextIn)} 秒`;
    text.textContent = active
      ? `大波 ${wave}/${total} · 小波 ${batch}/${batches} · 在场 ${remaining}${pending ? ' · 待出 ' + pending : ''} · ${next}`
      : cleared >= total ? `已抵御全部 ${total} 波`
        : `已抵御 ${cleared}/${total} 波 · 下一大波 ${Math.ceil(nextIn)} 秒`;
  }
  const fill = hud.querySelector('[data-defense-fill]');
  if (fill) {
    const progress = active ? wave - 1 + batch / batches : cleared;
    fill.style.width = `${Math.min(100, Math.max(0, Math.round(progress / total * 100)))}%`;
  }
  hud.dataset.wave = String(wave);
  hud.dataset.cleared = String(cleared);
  hud.dataset.remaining = String(remaining);
  return hud;
}

export function decorateBossBattle(view, snapshot = null) {
  const root = view.viewRoot;
  root?.querySelector?.('.battle-page')?.classList.add('coop-boss-battle');
  const title = bossTitle(view.pvp?.room, snapshot);
  const defense = snapshot?.defense;
  const stage = root?.querySelector?.('.immersive-stage');
  if (stage) stage.textContent = defense ? `☠ ${title} · 抵御${defense.total}波` : `☠ ${title}`;
  const wrap = root?.querySelector?.('.battle-game-wrap');
  if (wrap) {
    wrap.dataset.battleMode = 'boss';
    wrap.dataset.bossId = String(snapshot?.boss?.id || view.pvp?.bossId || '');
    wrap.dataset.bossDifficulty = String(snapshot?.boss?.difficulty || view.pvp?.difficulty || '');
  }
  ensurePlayerStands(view, snapshot?.players ?? view.__pvpLatestSnapshot?.players ?? []);
  const bossName = snapshot?.boss?.name || title.split('：')[0];
  const enemyName = root?.querySelector?.('#orb-enemy-name');
  if (enemyName) enemyName.textContent = bossName;

  const bossUid = Number((snapshot?.units ?? []).find((unit) => unit.boss)?.uid);
  const bossCardId = Number(snapshot?.boss?.cardId);
  const bossData = (snapshot?.units ?? []).find((unit) => Number(unit.uid) === bossUid || unit.boss);
  // A minion may share the boss card id; an authoritative UID must take precedence.
  const bossUnit = (view.engine?.units ?? []).find((unit) => bossUid
    ? Number(unit.uid) === bossUid
    : (unit.isBoss || unit.pvpBoss) && Number(unit.cardId) === bossCardId && unit.team === 'enemy');
  if (bossUnit) {
    bossUnit.name = bossName;
    bossUnit.isBoss = true;
    bossUnit.pvpBoss = true;
    bossUnit.bossCommanderOnly = true;
    bossUnit.atk = 0;
    bossUnit.attackingBase = false;
    bossUnit.moveSpeed = 0;
    bossUnit.__bossDisplayScale = Math.max(
      1,
      Number(bossData?.bossScale) || Number(snapshot?.boss?.displayScale) || 4,
    );
  }

  document.body.classList.add('pvp-battle-active', 'boss-coop-active');
  updateDefenseHud(view, snapshot);
  if (view.engine?.status === 'playing' && snapshot?.status !== 'finished') audio.playBgm('boss', { fade: true });
}

function enterCoopBossBattle(roomView) {
  const inside = roomView.root?.querySelector?.('#lobby-room-inside');
  const panel = roomView.root?.querySelector?.('#lobby-battle');
  inside?.classList.add('hidden');
  panel?.classList.remove('hidden');
  document.body.classList.add('battle-immersive', 'pvp-battle-active', 'boss-coop-active');

  // 2026-09-11：按玩家选中的卡组取卡组（无参调用会落到默认组）。
  // 2026-09-12：组名跟卡组一起带进战斗 —— 保存时按它写回同一组，不靠"当前选中组"猜。
  // 2026-09-12：以房间里选中的战团为准（环境标记可能还是上一场的残留）
  const activeDeck = selectedBattleDeck20260912(roomView.cardInventory, roomView.db, roomDeckGroup20260912(roomView));
  // 2026-09-12：把"当前战团"标成房间这一套。之前这里只读不写，环境标记会留上一场的值，
  // 于是打完/退出后"选中的战团"变成残留值。
  if (roomView.cardInventory) roomView.cardInventory.__activeDeckGroup20260907 = activeDeck.group;
  const deckSlots = normalizeDeck(activeDeck.slots);
  roomView.roomBattleView?.destroy?.();
  roomView.roomBattleView = new BattleView(roomView.db, {
    cardInventory: roomView.cardInventory,
    heroSkills: roomView.heroSkills ?? globalThis.__clbwzHeroSkills ?? null,
    player: roomView.player,
    pvp: {
      mode: 'boss',
      roomId: roomView.room.id,
      room: roomView.room,
      team: 'blue',
      socket: roomView.socket,
      deckSlots,
      deckGroup: activeDeck.group,
      mapId: roomView.room.mapId || '4',
      bossId: roomView.room.bossId,
      difficulty: roomView.room.difficulty,
    },
    onNavigate: roomView.onNavigate,
  });
  roomView.roomBattleView.render(panel);

  roomView._pvpExitBtn?.remove?.();
  roomView._pvpSettingsBtn?.remove?.();
  roomView._pvpOverlayControls?.remove?.();

  const controls = document.createElement('div');
  controls.id = 'pvp-overlay-controls';
  controls.style.cssText = 'position:fixed;top:12px;right:14px;z-index:400;display:flex;gap:8px;';

  const settings = document.createElement('button');
  settings.id = 'pvp-settings-ov';
  settings.className = 'pvp-exit-btn pvp-wilderness-battle-exit boss-coop-settings';
  settings.type = 'button';
  settings.textContent = '设置';
  settings.style.position = 'static';
  settings.addEventListener('click', () => {
    const panel = roomView.roomBattleView?.viewRoot?.querySelector?.('#settings-panel');
    panel?.classList.toggle('hidden');
  });

  const exit = document.createElement('button');
  exit.id = 'pvp-exit-ov';
  exit.className = 'pvp-exit-btn pvp-wilderness-battle-exit boss-coop-exit';
  exit.type = 'button';
  exit.textContent = '退出挑战';
  exit.style.position = 'static';
  exit.addEventListener('click', () => {
    roomView.roomBattleView?.destroy?.();
    roomView.roomBattleView = null;
    controls.remove();
    roomView._pvpExitBtn = null;
    roomView._pvpSettingsBtn = null;
    roomView._pvpOverlayControls = null;
    roomView.exitBattle();
  });

  mountRoomActions(roomView, controls, settings, exit);
  roomView._pvpExitBtn = exit;
  roomView._pvpSettingsBtn = settings;
  roomView._pvpOverlayControls = controls;
}

function installForBattleView(view) {
  if (view.pvp?.mode !== 'boss' || view.__bossCoopBridgeInstalled) return;
  view.__bossCoopBridgeInstalled = true;
  decorateBossBattle(view, view.__pvpLatestSnapshot);
  if (view.pvpSocket?.on) {
    view.__bossCoopSnapshotUnsub = view.pvpSocket.on('pvp:authority:snapshot', (snapshot) => {
      if (snapshot?.mode !== 'boss') return;
      queueMicrotask(() => decorateBossBattle(view, snapshot));
    });
    view.__bossCoopFinishedUnsub = view.pvpSocket.on('pvp:authority:finished', (snapshot) => {
      if (snapshot?.mode !== 'boss') return;
      if (snapshot.roomId != null && view.pvp?.roomId != null && String(snapshot.roomId) !== String(view.pvp.roomId)) return;
      if (snapshot?.winner === 'blue' && !view.pvp?.spectator && !view.__bossProgressReported) {
        markBossCleared(
          snapshot?.boss?.id || view.pvp?.bossId,
          snapshot?.boss?.difficulty || view.pvp?.difficulty,
        );
        view.__bossProgressReported = true;
      }
      queueMicrotask(() => {
        decorateBossBattle(view, snapshot);
        view.updateResultOverlay?.(view.viewRoot);
      });
    });
  }
}

function cleanupBattleView(view) {
  view.__bossCoopSnapshotUnsub?.();
  view.__bossCoopFinishedUnsub?.();
  view.__bossCoopSnapshotUnsub = null;
  view.__bossCoopFinishedUnsub = null;
  view.__bossCoopBridgeInstalled = false;
  document.body.classList.remove('boss-coop-active');
}

export function installBossCoopBridgeFinal() {
  if (globalThis[PATCH_FLAG]) return;
  globalThis[PATCH_FLAG] = true;

  const previousEnterBattle = RoomView.prototype.enterBattle;
  RoomView.prototype.enterBattle = function enterAuthorityBossBattle() {
    if (this.room?.mode !== 'boss') return previousEnterBattle.call(this);
    return enterCoopBossBattle(this);
  };

  const previousRenderBattle = BattleView.prototype.renderBattle;
  BattleView.prototype.renderBattle = async function renderCoopBossBattle(root) {
    const result = await previousRenderBattle.call(this, root);
    if (this.pvp?.mode === 'boss') installForBattleView(this);
    return result;
  };

  const previousDestroy = BattleView.prototype.destroy;
  BattleView.prototype.destroy = function destroyCoopBossBridge() {
    cleanupBattleView(this);
    return previousDestroy.call(this);
  };

  const previousRoomDestroy = RoomView.prototype.destroy;
  RoomView.prototype.destroy = function destroyCoopBossRoom() {
    this._pvpExitBtn?.remove?.();
    this._pvpExitBtn = null;
    this._pvpSettingsBtn?.remove?.();
    this._pvpSettingsBtn = null;
    this._pvpOverlayControls?.remove?.();
    this._pvpOverlayControls = null;
    document.body.classList.remove('boss-coop-active');
    return previousRoomDestroy.call(this);
  };

  window.__verifyBossCoopBridgeFinal = () => {
    const wrap = document.querySelector('.coop-boss-battle .battle-game-wrap');
    const battle = window.__bossCoopFixtureBattle ?? window.__pvpFixtureBattle;
    const bossUnit = battle?.engine?.units?.find((unit) => unit.isBoss || unit.pvpBoss);
    return {
      enabled: true,
      active: Boolean(wrap),
      mode: wrap?.dataset.battleMode ?? null,
      bossId: wrap?.dataset.bossId ?? null,
      difficulty: wrap?.dataset.bossDifficulty ?? null,
      title: document.querySelector('.coop-boss-battle .immersive-stage')?.textContent ?? null,
      authority: Boolean(battle?.__pvpAuthorityActive),
      unitName: bossUnit?.name ?? null,
      unitCardId: Number(bossUnit?.cardId) || null,
      unitLane: Number(bossUnit?.lane),
      unitCol: Number(bossUnit?.col),
      unitMovable: Boolean(bossUnit?.isMovable?.()),
      unitDisplayScale: Number(bossUnit?.__bossDisplayScale) || 1,
    };
  };
}
