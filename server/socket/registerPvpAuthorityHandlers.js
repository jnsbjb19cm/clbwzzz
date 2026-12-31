import { outfit } from '../../src/data/WardrobeCatalog.js';
import { encodeUnitColumns } from '../../src/network/AuthorityUnitColumns.js';
import { attachBattleReport, settleBattleReport } from '../battle/AuthorityBattleReport.js';
import { recordAuthorityPvpResult } from './SystemAnnouncementService.js';
import { roomManager } from '../rooms/RoomManager.js';
import { CoopBossBattle } from '../battle/CoopBossBattle.js';
import { EndlessRoomBattle } from '../battle/EndlessRoomBattle.js';
import { PvpBattle } from '../battle/PvpBattle.js';
import { unitAnimPlayer } from '../../src/battle/UnitAnimPlayer.js';
import { db, withTransaction } from '../database.js';
import { calculateTalentBonus, TALENT_NODE_MAP } from '../../src/core/TalentRegistry.js';
import { HERO_MP_MAX } from '../../src/core/SkillRegistry.js';
import { attackReadyAt } from '../../src/battle/AttackReadiness.js';
import { migrateTalentState } from '../../src/core/TalentTreeMigration20261013.js';

// 服务端战斗逻辑以30Hz推进；客户端自身用 RAF 插值单位/子弹。
// 周期世界快照只承担状态校准，不再用30Hz全量 JSON 驱动画面：
// 普通场20Hz、重场15Hz、极重场12.5Hz；由这里统一调度。
// straight/parabola projectile 由 spawn/despawn 可靠事件独立同步。
const STEP_SECONDS = 1 / 30;
const BROADCAST_SECONDS = 0.05;
const HEAVY_BROADCAST_SECONDS = 1 / 15;
const VERY_HEAVY_BROADCAST_SECONDS = 0.08;
const HEAVY_UNIT_SNAPSHOT_THRESHOLD = 24;
const VERY_HEAVY_UNIT_SNAPSHOT_THRESHOLD = 48;
const MAX_CATCHUP_SECONDS = 0.2;
const FINISHED_RETENTION_MS = 30_000;

// roomId -> { battle, timer, lastAt, accumulator, broadcastAccumulator, seq, cleanupTimer }
const authorityBattles = new Map();

async function loadPlayerTalentProfile(userId) {
  try {
    const row = await db.get(
      'SELECT state_json AS stateJson FROM player_state_documents WHERE user_id=? AND state_key=?',
      [Number(userId), 'hero_skills'],
    );
    const state = migrateTalentState(row?.stateJson ? JSON.parse(String(row.stateJson)) : {});
    const unlocked = new Set(
      (Array.isArray(state?.unlockedTalents) ? state.unlockedTalents : ['core'])
        .filter((id) => TALENT_NODE_MAP.has(id)),
    );
    unlocked.add('core');
    const maxMp = HERO_MP_MAX + [...unlocked].reduce((sum, id) =>
      sum + Math.max(0, Number(TALENT_NODE_MAP.get(id)?.mpBonus) || 0), 0);
    return { bonus: calculateTalentBonus(unlocked), maxMp };
  } catch {
    return { bonus: calculateTalentBonus(new Set(['core'])), maxMp: HERO_MP_MAX };
  }
}

async function configurePlayerTalents(battle, userId) {
  if (battle.endless) return { bonus: {}, maxMp: 100 };
  const profile = await loadPlayerTalentProfile(userId);
  battle.setPlayerTalentBonus?.(userId, profile.bonus);
  return profile;
}

function emitCollectedLoot(io, room, entry) {
  entry.collectedLootIds ??= new Set();
  for (const drop of entry.battle.engine.lootDrops ?? []) {
    if (!drop.collected || entry.collectedLootIds.has(drop.id)) continue;
    entry.collectedLootIds.add(drop.id);
    for (const socketId of recipientSocketIds(room, entry)) {
      io.to(socketId).emit('pvp:authority:loot-collected', { roomId: room.id, drop });
    }
  }
}

function monotonicNowMs() {
  return globalThis.performance?.now?.() ?? Date.now();
}

function round2(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function recipientSocketIds(room, entry) {
  const ids = new Set();
  for (const member of room.members?.values?.() ?? []) {
    if (member?.socketId) ids.add(member.socketId);
  }
  for (const socketId of entry?.spectators?.values?.() ?? []) {
    if (socketId) ids.add(socketId);
  }
  return ids;
}

function ackOk(ack, data = {}) {
  if (typeof ack === 'function') ack({ ok: true, ...data });
}

function ackError(ack, error) {
  if (typeof ack === 'function') {
    ack({ ok: false, message: error instanceof Error ? error.message : String(error) });
  }
}

function isTimelineProjectile(projectile) {
  return projectile?.launched === true
    && projectile?.done !== true
    && (projectile?.trajectory === 'straight' || projectile?.trajectory === 'parabola');
}

function ensureProjectileTimeline(projectile, serverTimeMs = monotonicNowMs()) {
  if (!isTimelineProjectile(projectile)) return null;
  if (!Number.isFinite(Number(projectile.__authorityLaunchServerTimeMs))) {
    const elapsedSec = Math.max(0, Number(projectile._flightElapsed) || 0);
    const durationSec = Math.max(0.001, Number(projectile._flightDuration) || 0.001);
    projectile.__authorityLaunchServerTimeMs = Number(serverTimeMs) - elapsedSec * 1000;
    projectile.__authorityEndServerTimeMs = projectile.__authorityLaunchServerTimeMs + durationSec * 1000;
    projectile.__authorityDurationMs = durationSec * 1000;
  }
  return {
    launchServerTimeMs: Number(projectile.__authorityLaunchServerTimeMs),
    endServerTimeMs: Number(projectile.__authorityEndServerTimeMs),
    durationMs: Number(projectile.__authorityDurationMs),
  };
}

function projectileSnapshot(projectile, serverTimeMs = monotonicNowMs()) {
  const timeline = ensureProjectileTimeline(projectile, serverTimeMs);
  return {
    id: projectile.id,
    owner: projectile.owner,
    lane: projectile.lane,
    startCol: projectile.startCol,
    hitLane: projectile.hitLane,
    hitCol: projectile.hitCol,
    resolveCol: projectile.resolveCol,
    // 普通弹视觉必须使用 Projectile 构造时锁死的 flightStart/flightEnd；
    // hitCol 之后可能因目标移动而变化，只能用于权威碰撞/结算信息，不能重写飞行路线。
    flightStartCol: projectile.flightStartCol,
    flightStartLane: projectile.flightStartLane,
    flightEndCol: projectile.flightEndCol,
    flightEndLane: projectile.flightEndLane,
    arcHeight: projectile._arcHeight,
    damage: projectile.damage,
    trajectory: projectile.trajectory,
    color: projectile.color,
    targetUid: projectile.targetUid,
    targetLayerMask: projectile.targetLayerMask,
    targetBase: projectile.targetBase,
    sourceUid: projectile.sourceUid,
    sourceRes: projectile.sourceRes,
    icon: projectile.icon,
    attackPattern: projectile.attackPattern,
    progress: projectile.progress,
    flightT: projectile.flightT,
    x: projectile.x,
    y: projectile.y,
    arcOffset: projectile.arcOffset,
    attackerCol: projectile.attackerCol,
    attackerLane: projectile.attackerLane,
    visualOnly: projectile.visualOnly,
    pierce: projectile.pierce,
    launched: projectile.launched,
    done: projectile.done,
    ...(timeline ?? {}),
  };
}

// Emit an ordered volley once per compatible group. Old clients still receive
// individual events. Births and removals are reliable even on a congested link.
function sendProjectileEvents(io, room, entry, kind, events) {
  if (!events.length) return;
  const individual = [], batched = [];
  for (const id of recipientSocketIds(room, entry)) {
    const supportsBatch = io.sockets?.sockets?.get(id)?.handshake.auth?.projectileBatches === 1;
    if (events.length > 1 && supportsBatch) batched.push(id);
    else individual.push(id);
  }
  if (batched.length) io.to(batched).emit('pvp:authority:projectiles', {kind, events});
  if (individual.length) {
    const peers = io.to(individual);
    for (const event of events) peers.emit('pvp:authority:projectile-' + kind, event);
  }
}

/** projectile 真正离膛时只发一次轨迹合同。 */
export function emitNewProjectileLaunchEvents(io, room, entry) {
  if (!io || !room || !entry?.battle?.engine) return 0;
  entry.launchedProjectileIds ??= new Set();
  const engine = entry.battle.engine;
  const events = [];

  for (const projectile of engine.projectiles ?? []) {
    if (!isTimelineProjectile(projectile)) continue;
    const id = Number(projectile.id);
    if (!Number.isFinite(id) || entry.launchedProjectileIds.has(id)) continue;
    const serverTimeMs = monotonicNowMs();
    const timeline = ensureProjectileTimeline(projectile, serverTimeMs);
    if (!timeline) continue;

    entry.launchedProjectileIds.add(id);
    const payload = {
      t: Number(engine.time) || 0,
      serverNow: Date.now(),
      serverTimeMs,
      ...timeline,
      projectile: projectileSnapshot(projectile, serverTimeMs),
    };
    events.push(payload);
  }
  sendProjectileEvents(io, room, entry, 'spawn', events);
  return events.length;
}

/** projectile 最终碰撞/伤害由服务端决定，消失时即时发 despawn。 */
export function emitRemovedProjectileEvents(io, room, entry, previousProjectiles) {
  if (!io || !room || !entry?.battle?.engine || !(previousProjectiles instanceof Map)) return 0;
  entry.despawnedProjectileIds ??= new Set();
  const engine = entry.battle.engine;
  const liveIds = new Set((engine.projectiles ?? []).map((projectile) => Number(projectile?.id)));
  const events = [];

  for (const [id, projectile] of previousProjectiles) {
    const numericId = Number(id);
    if (!Number.isFinite(numericId) || liveIds.has(numericId)) continue;
    if (!entry.launchedProjectileIds?.has(numericId) || entry.despawnedProjectileIds.has(numericId)) continue;
    entry.despawnedProjectileIds.add(numericId);

    const payload = {
      id: numericId,
      t: Number(engine.time) || 0,
      serverNow: Date.now(),
      serverTimeMs: monotonicNowMs(),
      x: Number(projectile?.x),
      y: Number(projectile?.y),
      resolveCol: Number(projectile?.resolveCol ?? projectile?.hitCol),
      hitLane: Number(projectile?.hitLane ?? projectile?.lane),
    };
    events.push(payload);
  }
  sendProjectileEvents(io, room, entry, 'despawn', events);
  return events.length;
}

function impactSnapshot(entry, impact) {
  if (!impact.__authorityImpactId) {
    entry.impactSeq = (Number(entry.impactSeq) || 0) + 1;
    impact.__authorityImpactId = entry.impactSeq;
  }
  return {
    id: impact.__authorityImpactId,
    kind: impact.kind,
    team: impact.team,
    lane: Number(impact.lane),
    col: Number(impact.col),
    amount: Number(impact.amount) || 0,
    res: impact.res != null ? String(impact.res) : null,
    boomRes: impact.boomRes != null ? String(impact.boomRes) : null,
    t: Number(impact.t) || 0,
    life: Number(impact.life) || 0,
  };
}

function activeAnimationStart(battle, unit, state, animUntil) {
  const time = Number(battle?.engine?.time) || 0;
  if (state === 'attacking' && Number.isFinite(Number(unit?._attackAnimStartedAt))) {
    return Number(unit._attackAnimStartedAt);
  }
  if (state === 'jump' && Number.isFinite(Number(unit?._jumpStart))) {
    return Number(unit._jumpStart);
  }
  if (unit?._forcedAnimState === state) {
    if (Number.isFinite(Number(unit?._forcedAnimStartedAt))) return Number(unit._forcedAnimStartedAt);
    const duration = Math.max(0.001, unitAnimPlayer.resolveAnimationDuration(unit, state, 0.45));
    if (animUntil > 0) return Math.max(0, animUntil - duration);
  }
  return time;
}

function unitSnapshot(battle, unit, decorated) {
  const base = battle.publicUnit(unit);
  const time = battle.engine.time;
  let state = base.animState || base.state;
  if (unit.attackingBase || (unit._attackAnimUntil && time < unit._attackAnimUntil)) {
    state = 'attacking';
  } else if (unit._jumpUntil && time < unit._jumpUntil) {
    state = 'jump';
  }
  const animUntil = Number(base.animUntil)
    || Math.max(
      Number(unit._attackAnimUntil) || 0,
      Number(unit._jumpUntil) || 0,
      Number(unit._forcedAnimUntil) || 0,
      Number(unit.stunnedUntil) || 0,
      Number(unit.frozenUntil) || 0,
    );
  return {
    ...(decorated === base ? null : decorated),
    ...base,
    state,
    animState: base.animState || state,
    animUntil,
    animStartedAt: activeAnimationStart(battle, unit, base.animState || state, animUntil),
    attackReadyAt: attackReadyAt(unit, time),
    firstContactStun: Boolean(unit._firstContactStun),
    attackingBase: Boolean(unit.attackingBase),
  };
}

function stripPrivateAggregateFields(basic) {
  const {
    resourcesByUser: _resourcesByUser,
    skillsByUser: _skillsByUser,
    units: _units,
    ...shared
  } = basic ?? {};
  return shared;
}

// 每次广播只包装一次公共战场；私有资源和技能仍按接收者单独生成。
function buildWorldSnapshot(entry, seq, { includeProjectiles = true } = {}) {
  const battle = entry.battle;
  const engine = battle.engine;
  const basic = battle.snapshot();
  const decoratedUnits = new Map((basic.units ?? []).map((unit) => [Number(unit.uid), unit]));
  const sharedBasic = stripPrivateAggregateFields(basic);
  const serverTimeMs = monotonicNowMs();
  return {
    ...sharedBasic,
    roomId: entry.room.id,
    battleReport: battle.status === 'playing' ? null : battle.battleReport,
    protocol: battle.mode === 'boss' ? 'server-authoritative-boss-v2' : 'server-authoritative-v5',
    seq,
    serverNow: Date.now(),
    serverTimeMs,
    heroMaxHp: {
      blue: Math.round(engine.heroMaxHp),
      red: Math.round(engine.enemyHeroMaxHp),
    },
    units: engine.units
      // 自爆/死亡动画窗口内的尸体必须继续下发，否则客户端收不到
      // suicideDetonated 标记，原生自爆动画会被 alive 过滤器直接截掉。
      .filter((unit) => unit.alive || (unit._deathUntil && engine.time < unit._deathUntil))
      .map((unit) => unitSnapshot(battle, unit, decoratedUnits.get(Number(unit.uid)))),
    ...(includeProjectiles ? {
      projectiles: engine.projectiles
        .filter((projectile) => !projectile.done)
        .map((projectile) => projectileSnapshot(projectile, serverTimeMs)),
    } : {}),
    impactEvents: (engine.impactFx ?? []).map((impact) => impactSnapshot(entry, impact)),
  };
}

function buildSnapshot(
  entry,
  userId,
  seq = ++entry.seq,
  worldOverride = null,
  { includeProjectiles = true } = {},
) {
  const battle = entry.battle;
  const world = worldOverride ?? buildWorldSnapshot(entry, seq, { includeProjectiles });
  const team = battle.teamOf(userId);
  const resources = battle.publicResources(userId);
  return {
    ...world,
    viewerUserId: Number(userId),
    viewerTeam: team,
    resources,
    skill: battle.publicSkillState(userId),
    energy: {
      blue: team === 'blue' ? resources.sun : 0,
      red: team === 'red' ? resources.sun : 0,
    },
  };
}

function teamRepresentativeSun(battle, team) {
  const members = team === 'blue' ? battle.teamBlue : battle.teamRed;
  if (!Array.isArray(members) || !members.length) return 0;
  const first = members[0];
  const resource = battle.resourcesOf?.(first.userId) ?? { sun: 0 };
  return round2(resource.sun);
}

function buildSpectatorSnapshot(
  entry,
  userId,
  seq = ++entry.seq,
  worldOverride = null,
  { includeProjectiles = true } = {},
) {
  const battle = entry.battle;
  const world = worldOverride ?? buildWorldSnapshot(entry, seq, { includeProjectiles });
  return {
    ...world,
    viewerUserId: Number(userId),
    viewerTeam: 'blue',
    resources: null,
    skill: null,
    energy: {
      blue: teamRepresentativeSun(battle, 'blue'),
      red: teamRepresentativeSun(battle, 'red'),
    },
  };
}

function emitPersonalized(
  io,
  room,
  entry,
  eventName,
  { excludeUserId = null, includeProjectiles = false } = {},
) {
  if (roomManager.getRoom(room.id) !== entry.room || room.battleRound !== entry.round) return;
  const seq = ++entry.seq;
  const periodic = eventName === 'pvp:authority:snapshot' && !includeProjectiles && entry.battle.status === 'playing';
  const queued = entry.queuedWorldUpdates ??= new WeakSet();
  let world, compactWorld;
  function send(socketId, userId, personalize) {
    const socket = io.sockets?.sockets?.get(socketId);
    const connection = socket?.conn;
    // Each update describes the entire live roster. Once a full world is in
    // this peer's send queue, wait for drain; the next tick sends current state.
    if (periodic && connection && queued.has(connection)) return;
    world ??= buildWorldSnapshot(entry, seq, { includeProjectiles });
    let packet = world;
    if (eventName === 'pvp:authority:snapshot' && world.units.length >= 8 && socket?.handshake.auth?.unitColumns === 1) {
      if (!compactWorld) {
        const { units, ...shared } = world;
        compactWorld = { ...shared, unitColumns: encodeUnitColumns(units) };
      }
      packet = compactWorld;
    }
    io.to(socketId).emit(eventName, personalize(entry, userId, seq, packet, { includeProjectiles }));
    if (periodic && connection?.writeBuffer?.length) {
      queued.add(connection);
      connection.once('drain', () => queued.delete(connection));
    }
  }
  const excluded = excludeUserId == null ? null : Number(excludeUserId);
  for (const member of room.members.values()) {
    if (member.socketId && roomManager.getRoomByUser(member.userId) === room && Number(member.userId) !== excluded) send(member.socketId, member.userId, buildSnapshot);
  }
  for (const [userId, socketId] of entry.spectators ?? []) {
    if (socketId && Number(userId) !== excluded) send(socketId, userId, buildSpectatorSnapshot);
  }
}

function broadcastSnapshots(io, room, entry, options = {}) {
  emitPersonalized(io, room, entry, 'pvp:authority:snapshot', options);
}

// The current action UI only consumes the player's resources and cooldowns.
// Other callers still receive a complete snapshot for immediate world recovery.
function acknowledgeBattleAction(entry, userId, request, ack, data) {
  const personalOnly = request.personalStateOnly === true;
  if (personalOnly) {
    const personal = {
      seq: ++entry.seq,
      viewerUserId: Number(userId),
      resources: entry.battle.publicResources(userId),
      skill: entry.battle.publicSkillState(userId),
    };
    ackOk(ack, { ...data, personal });
  } else {
    const snapshot = buildSnapshot(entry, userId, undefined, null, { includeProjectiles: false });
    ackOk(ack, { ...data, snapshot });
  }
  // One shared update at the next simulation tick, even if several players
  // act together. Never exclude a player who only received a personal receipt.
  const exclude = personalOnly ? null : Number(userId);
  entry.actionExclude = !entry.actionWorldPending || entry.actionExclude === exclude ? exclude : null;
  entry.actionWorldPending = true;
}

function broadcastFinished(io, room, entry) {
  if (entry.battle.endless) {
    // Journey rewards are local-only. Never run account economy/quest settlement.
    entry.battle.battleReport = { ...entry.battle.battleReport, status: 'settled', winner: entry.battle.winner, rows: [] };
    emitPersonalized(io, room, entry, 'pvp:authority:finished', { includeProjectiles: true });
    return;
  }
  if (!entry.finishSettlement) {
    entry.battle.battleReport.status = 'pending';
    entry.battle.battleReport.winner = entry.battle.winner;
    entry.finishSettlement = withTransaction(conn => settleBattleReport(conn, entry.battle))
      .then(report => { entry.battle.battleReport = report; })
      .catch(error => {
        entry.battle.battleReport.status = 'error';
        console.error('[clbwzzz] battle rewards failed', error);
      })
      .then(() => {
        emitPersonalized(io, room, entry, 'pvp:authority:finished', { includeProjectiles: true });
        return recordAuthorityPvpResult(io, room, entry);
      })
      .catch(error => console.error('[clbwzzz] announcement settlement failed', error));
  }
  emitPersonalized(io, room, entry, 'pvp:authority:finished', { includeProjectiles: true });
}

function stopAuthorityBattle(roomId) {
  const entry = authorityBattles.get(Number(roomId));
  if (!entry) return;
  clearInterval(entry.timer);
  if (entry.cleanupTimer) clearTimeout(entry.cleanupTimer);
  authorityBattles.delete(Number(roomId));
}

function cleanupSpectator(socket) {
  const userId = Number(socket.user?.id);
  if (!Number.isFinite(userId)) return;
  for (const entry of authorityBattles.values()) {
    entry.spectators?.delete?.(userId);
  }
}

function scheduleFinishedCleanup(roomId, entry) {
  if (entry.cleanupTimer) return;
  entry.cleanupTimer = setTimeout(() => {
    if (authorityBattles.get(Number(roomId)) === entry) stopAuthorityBattle(roomId);
  }, FINISHED_RETENTION_MS);
}

function createBattle(teams, cardDb) {
  const { room } = teams;
  if (room.endless) return new EndlessRoomBattle({ roomId: room.id, members: [...room.members.values()],
    db: cardDb, run: room.endless, mapId: room.mapId });
  // 2026-09-11：BOSS 联机与野外冒险(PVE)联机共用同一套服务端权威合作战斗，靠 mode 区分。
  if (room.mode === 'boss' || room.mode === 'pve') {
    return new CoopBossBattle({
      roomId: room.id,
      members: [...room.members.values()].map((member) => ({
        userId: member.userId,
        nickname: member.nickname,
        level: member.level,
        isBot: Boolean(member.isBot),
      })),
      db: cardDb,
      mode: room.mode,
      bossId: room.bossId,
      difficulty: room.difficulty,
      stageId: room.stageId,
      mapId: room.mapId,
    });
  }
  return new PvpBattle({
    roomId: room.id,
    mapId: room.mapId,
    teamBlue: teams.teamBlue,
    teamRed: teams.teamRed,
    db: cardDb,
  });
}

function ensureAuthorityBattle(roomId, io, cardDb) {
  const numericRoomId = Number(roomId);
  const existing = authorityBattles.get(numericRoomId);
  const currentRoom = roomManager.getRoom(numericRoomId);
  if (existing && existing.room === currentRoom && existing.round === currentRoom?.battleRound) return existing;
  if (existing) stopAuthorityBattle(numericRoomId);

  const teams = roomManager.getTeams(numericRoomId);
  if (!teams?.room || !['pvp', 'boss', 'pve'].includes(teams.room.mode)) {
    throw new Error('权威战斗房间不存在');
  }
  if (!['starting', 'battling'].includes(teams.room.status)) {
    throw new Error('战斗尚未开始');
  }
  teams.room.status = 'battling';

  const entry = {
    room: teams.room,
    round: teams.room.battleRound,
    battle: createBattle(teams, cardDb),
    announcementMembers: [...teams.room.members.values()].map((member) => ({
      userId: Number(member.userId), nickname: member.nickname,
      team: member.team, isBot: Boolean(member.isBot),
    })),
    timer: null,
    lastAt: monotonicNowMs(),
    accumulator: 0,
    broadcastAccumulator: 0,
    seq: 0,
    impactSeq: 0,
    launchedProjectileIds: new Set(),
    despawnedProjectileIds: new Set(),
    outfits: Object.create(null),
    spectators: new Map(),
    cleanupTimer: null,
  };

  attachBattleReport(entry.battle, teams.room);

  entry.timer = setInterval(() => {
    const room = roomManager.getRoom(numericRoomId);
    if (room !== entry.room || room.battleRound !== entry.round) {
      stopAuthorityBattle(numericRoomId);
      return;
    }

    const now = monotonicNowMs();
    const elapsed = Math.min(MAX_CATCHUP_SECONDS, Math.max(0, (now - entry.lastAt) / 1000));
    entry.lastAt = now;
    entry.accumulator += elapsed;
    entry.broadcastAccumulator += elapsed;

    while (entry.accumulator >= STEP_SECONDS) {
      const activeProjectiles = entry.battle.engine?.projectiles ?? [];
      const previousProjectiles = activeProjectiles.length
        ? new Map(activeProjectiles.map((projectile) => [Number(projectile.id), projectile]))
        : null;
      entry.battle.tick(STEP_SECONDS);
      emitCollectedLoot(io, room, entry);
      emitNewProjectileLaunchEvents(io, room, entry);
      if (previousProjectiles) emitRemovedProjectileEvents(io, room, entry, previousProjectiles);
      entry.accumulator -= STEP_SECONDS;
    }

    const unitCount = entry.battle.engine?.units?.length ?? 0;
    const broadcastInterval = unitCount >= VERY_HEAVY_UNIT_SNAPSHOT_THRESHOLD
      ? VERY_HEAVY_BROADCAST_SECONDS
      : unitCount >= HEAVY_UNIT_SNAPSHOT_THRESHOLD
        ? HEAVY_BROADCAST_SECONDS
        : BROADCAST_SECONDS;
    const periodicDue = entry.broadcastAccumulator + 1e-8 >= broadcastInterval;
    const finished = entry.battle.status !== 'playing';
    if (periodicDue || entry.actionWorldPending || finished) {
      const excludeUserId = periodicDue || finished ? null : entry.actionExclude;
      entry.broadcastAccumulator = periodicDue ? Math.max(0, entry.broadcastAccumulator - broadcastInterval) % broadcastInterval : 0;
      entry.actionWorldPending = false;
      entry.actionExclude = null;
      broadcastSnapshots(io, room, entry, { excludeUserId, includeProjectiles: false });
      if (finished) {
        // Keep the result available to rejoining sockets without simulating
        // or rebroadcasting the finished battlefield during retention.
        clearInterval(entry.timer);
        entry.timer = null;
        broadcastFinished(io, room, entry);
        scheduleFinishedCleanup(numericRoomId, entry);
      }
    }
  }, STEP_SECONDS * 1000);

  authorityBattles.set(numericRoomId, entry);
  return entry;
}

function currentRoomAndBattle(socket, io, cardDb) {
  const room = roomManager.getRoomByUser(socket.user?.id);
  if (!room) throw new Error('你不在房间中');
  return {
    room,
    entry: ensureAuthorityBattle(room.id, io, cardDb),
  };
}

/** PVP 与多人 BOSS 共用同一套权威 Socket 协议。 */
function sendBattleOutfits(socket, entry, look) {
  const roomId = entry.room.id;
  const id = Number(socket.user.id);
  // Use authenticated membership only. No cosmetic data travels on the simulation tick.
  if (look && id > 0 && entry.room.members.has(id) && !entry.room.members.get(id).isBot) {
    entry.outfits[id] = outfit(look);
    socket.to([...recipientSocketIds(entry.room, entry)]).emit('pvp:authority:outfits', { roomId, outfits: entry.outfits });
  }
  socket.emit('pvp:authority:outfits', { roomId, outfits: entry.outfits });
}

export function registerPvpAuthorityHandlers(io, { cardDb }) {
  io.on('connection', (socket) => {
    socket.on('pvp:authority:clock-sync', (payload = {}, ack) => {
      const serverReceiveMs = monotonicNowMs();
      const serverSendMs = monotonicNowMs();
      ackOk(ack, {
        clientSendMs: Number(payload.clientSendMs),
        serverReceiveMs,
        serverSendMs,
      });
    });

    socket.on('pvp:authority:join', async (payload = {}, ack) => {
      try {
        const { entry } = currentRoomAndBattle(socket, io, cardDb);
        const talentProfile = await configurePlayerTalents(entry.battle, socket.user.id);
        if (roomManager.getRoomByUser(socket.user.id) !== entry.room || entry.round !== entry.room.battleRound) {
          throw new Error('房间已变更');
        }
        const carried = entry.battle.carriedCards;
        const id = Number(socket.user.id);
        if (carried && !carried.has(id) && Array.isArray(payload.carried)) {
          const cards = payload.carried.filter(c => Number.isInteger(c?.slotIndex) && c.slotIndex >= 0
            && Number.isInteger(c.cardId) && Number.isInteger(c.star) && Number.isInteger(c.craftQuality));
          if (cards.length) carried.set(id, cards.slice(0, 10));
        }
        if (Array.isArray(payload.loadout)) {
          entry.battle.setSkillLoadout(socket.user.id, payload.loadout, talentProfile.maxMp);
        }
        const snapshot = buildSnapshot(entry, socket.user.id, undefined, null, { includeProjectiles: true });
        // 只发送一份完整初始状态；ACK 不再重复塞同一份大 snapshot。
        sendBattleOutfits(socket, entry, payload.outfit);
        socket.emit('pvp:authority:snapshot', snapshot);
        ackOk(ack, {
          userId: Number(socket.user.id),
          team: entry.battle.teamOf(socket.user.id),
          protocol: snapshot.protocol,
        });
      } catch (error) {
        ackError(ack, error);
      }
    });

    socket.on('pvp:authority:spectate', (payload = {}, ack) => {
      try {
        const roomId = Number(payload.roomId);
        const room = roomManager.getRoom(roomId);
        if (!room) throw new Error('房间不存在');
        if (room.endless) throw new Error('单人无尽房间暂不开放观战');
        if (!['starting', 'battling', 'finished'].includes(room.status)) {
          throw new Error('战斗尚未开始');
        }
        if (roomManager.getRoomByUser(socket.user.id)) {
          throw new Error('你正在房间内，不能观战');
        }
        const entry = ensureAuthorityBattle(roomId, io, cardDb);
        entry.spectators.set(socket.user.id, socket.id);
        socket.join(`room:${roomId}`);
        sendBattleOutfits(socket, entry);
        const snapshot = buildSpectatorSnapshot(entry, socket.user.id, undefined, null, { includeProjectiles: true });
        socket.emit('pvp:authority:snapshot', snapshot);
        ackOk(ack, {
          userId: Number(socket.user.id),
          team: 'blue',
          protocol: snapshot.protocol,
        });
      } catch (error) {
        ackError(ack, error);
      }
    });

    socket.on('pvp:authority:leave-spectate', (payload = {}, ack) => {
      try {
        const roomId = Number(payload.roomId);
        const entry = authorityBattles.get(roomId);
        entry?.spectators?.delete?.(socket.user.id);
        if (roomId) socket.leave(`room:${roomId}`);
        ackOk(ack, { ok: true });
      } catch (error) {
        ackError(ack, error);
      }
    });

    socket.on('pvp:authority:set-loadout', async (payload = {}, ack) => {
      try {
        const { entry } = currentRoomAndBattle(socket, io, cardDb);
        const talentProfile = await configurePlayerTalents(entry.battle, socket.user.id);
        const skill = entry.battle.setSkillLoadout(
          socket.user.id,
          payload.loadout,
          talentProfile.maxMp,
        );
        acknowledgeBattleAction(entry, socket.user.id, payload, ack, { skill });
      } catch (error) {
        ackError(ack, error);
      }
    });

    socket.on('pvp:authority:deploy', async (payload = {}, ack) => {
      try {
        const { entry } = currentRoomAndBattle(socket, io, cardDb);
        const result = await entry.battle.deploy(socket.user.id, payload);
        acknowledgeBattleAction(entry, socket.user.id, payload, ack, { result });
      } catch (error) {
        ackError(ack, error);
      }
    });

    socket.on('pvp:authority:collect-loot', (payload = {}, ack) => {
      try {
        const { room, entry } = currentRoomAndBattle(socket, io, cardDb);
        if (Number(payload.roomId) !== Number(room.id)) throw new Error('房间已变更');
        if (!entry.battle.collectLootDrop) throw new Error('当前战斗不支持此掉落');
        const drop = entry.battle.collectLootDrop(socket.user.id, payload.dropId);
        emitCollectedLoot(io, room, entry);
        ackOk(ack, { drop });
      } catch (error) { ackError(ack, error); }
    });

    socket.on('pvp:authority:cast-skill', (payload = {}, ack) => {
      try {
        const { room, entry } = currentRoomAndBattle(socket, io, cardDb);
        const result = entry.battle.castSkill(socket.user.id, payload);
        io.to(`room:${room.id}`).emit('pvp:authority:skill-cast', result);
        acknowledgeBattleAction(entry, socket.user.id, payload, ack, { result });
      } catch (error) {
        ackError(ack, error);
      }
    });

    socket.on('disconnect', () => cleanupSpectator(socket));
  });
}

export function stopAllPvpAuthorityBattles() {
  for (const roomId of authorityBattles.keys()) stopAuthorityBattle(roomId);
}

export function stopAuthorityBattleByRoom(roomId) {
  stopAuthorityBattle(Number(roomId));
}
