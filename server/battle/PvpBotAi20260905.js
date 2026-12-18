import { TALENT_NODES, calculateTalentBonus, getTalentPointBudget } from '../../src/core/TalentRegistry.js';
import { getMoveColPerSec, getUnitMoveBucket } from '../../src/battle/BattleConfig.js';
import { getSkillResolutionDelay } from '../../src/battle/SkillAnimationConfig.js';
import { PvpBattle } from './PvpBattle.js';
import { getCardTraits } from '../../src/core/CardTraitRegistry.js';
import { DEFAULT_SKILL_LOADOUT, HERO_MP_REGEN, getSkillEffect, getSkillMpCost } from '../../src/core/SkillRegistry.js';

const PATCH_FLAG = Symbol.for('clbwzzz.pvpBotAi20260905');
const BOT_DECK_IDS = Object.freeze([1, 2, 3, 4, 5, 6, 8, 9, 11, 15, 17, 19, 20, 21, 22, 25, 26, 30, 31, 32, 33, 35, 36, 37, 38]);

// 人机不是随机从全卡池抽卡，而是按 8 张战队卡组和一套对应的天赋/技能 Build 出手。
// 卡组覆盖前排、对空、控制、治疗和推进，避免整局只刷同一种卡或出现无法使用的卡。
const BOT_ARCHETYPES = Object.freeze([
  {
    key: 'fortress',
    label: '堡垒反击',
    deckIds: [2, 21, 4, 9, 17, 22, 30, 31],
    roleTargets: { guard: 2, ranged: 2, support: 1, moving: 3 },
    skillIds: [506, 559, 518, 517],
    talentNodeIds: ['lightning_hammer', 'sacred_revival', 'guardian_shield', 'meteor_rain', 'passive_strong', 'passive_tough'],
  },
  {
    key: 'rush',
    label: '速攻压制',
    deckIds: [3, 5, 6, 8, 9, 22, 30, 31],
    roleTargets: { guard: 0, ranged: 1, support: 1, moving: 5 },
    skillIds: [526, 537, 541],
    talentNodeIds: ['thunder_arrow', 'firebird', 'war_cry', 'passive_will', 'passive_slay'],
  },
  {
    key: 'siege',
    label: '重装攻城',
    deckIds: [2, 21, 9, 20, 25, 27, 35, 22],
    roleTargets: { guard: 2, ranged: 3, support: 1, moving: 2 },
    skillIds: [506, 537, 517, 518],
    talentNodeIds: ['lightning_hammer', 'firebird', 'meteor_rain', 'guardian_shield', 'passive_strong', 'passive_gamble'],
  },
  {
    key: 'control',
    label: '控场消耗',
    deckIds: [8, 15, 17, 20, 22, 31, 54, 88],
    roleTargets: { guard: 0, ranged: 3, support: 1, moving: 3 },
    skillIds: [529, 539, 550],
    talentNodeIds: ['rock_break', 'fatal_curse', 'illusion', 'passive_focus', 'passive_wisdom'],
  },
  {
    key: 'balanced',
    label: '均衡推进',
    deckIds: [2, 8, 4, 20, 21, 22, 30, 36],
    roleTargets: { guard: 2, ranged: 2, support: 2, moving: 2 },
    skillIds: [506, 559, 537],
    talentNodeIds: ['lightning_hammer', 'sacred_revival', 'firebird', 'passive_will', 'passive_strong'],
  },
]);

function botArchetypeFor(battle, userId) {
  const seed = Math.abs(Number(userId) || 0) + Math.abs(Number(battle?.roomId) || 0);
  return BOT_ARCHETYPES[seed % BOT_ARCHETYPES.length];
}

function botRoleOf(card) {
  if (!card) return 'support';
  if (isMovable(card)) return 'moving';
  if (Number(card.atkStyle) === 1) return 'guard';
  if (Number(card.viewType) === 4 || Number(card.atk) <= 0) return 'support';
  return 'ranged';
}

function isHealerCard(card) {
  return Number(card?.viewType) === 4;
}

const BOT_DEPLOY_TIME_SCALE_20260906 = 1.5;
// 人机必须至少有一个低费攻击技能，避免低等级/天赋不足时只会防守。
const BOT_BASIC_ATTACK_SKILL_IDS = Object.freeze([506]);

function scaledDeployDelay(seconds) {
  return Math.max(0, Number(seconds) || 0) * BOT_DEPLOY_TIME_SCALE_20260906;
}

function isBotUserId(userId) {
  return Number(userId) < 0;
}

function isMovable(card) {
  return Number(card?.moveSpeed ?? card?.move_speed) > 0;
}

function cardQuality(card) {
  return Number(card?.quality ?? card?.card_quality) || 1;
}

function isMonsterCard(card) {
  return Number(card?.card_category) === 1;
}

function cardCooldown(card) {
  return Math.max(0.8, Number(card?.cooldown ?? card?.card_cd) || 2.5);
}

function isDirectDeployCard(card) {
  if (!card) return false;
  if (card.isActiveSkill?.()) return false;
  return Number(card.type ?? card.card_type) !== 4;
}

function stateFor(battle, userId) {
  battle.__smartBotState ??= new Map();
  const id = Number(userId);
  if (!battle.__smartBotState.has(id)) {
    battle.__smartBotState.set(id, {
      // 开局只观察 3~6 秒，后续仍使用独立的慢速出牌节奏。
      startedAt: (Number(battle.engine?.time) || 0)
        + 3.0 + Math.random() * 3.0,
      thinkAt: 0,
      globalReadyAt: 0,
      cardReadyAt: new Map(),
      deployCount: 0,
      monsterDeployCount: 0,
      laneHistory: [],
      laneDeployCount: [0, 0, 0, 0, 0],
      smartDeployPermit: false,
      archetype: botArchetypeFor(battle, userId),
      deckIds: [...botArchetypeFor(battle, userId).deckIds],
      roleTargets: {...botArchetypeFor(battle, userId).roleTargets},
      formationLaneCursor: Math.floor(Math.random() * 5),
      formationRole: null,
    });
  }
  return battle.__smartBotState.get(id);
}

function teamOfMember(battle, userId) {
  return battle.teamBlue.some((member) => Number(member.userId) === Number(userId)) ? 'blue' : 'red';
}

function affordable(battle, userId, card) {
  const resource = battle.resourcesOf(userId);
  const cost = battle.deployCost(card);
  return resource.sun + 1e-6 >= cost.sun && resource.food + 1e-6 >= cost.food;
}

function ownEngineSide(team) {
  return team === 'blue' ? 'player' : 'enemy';
}

function laneStats(battle, team, lane) {
  const ownSide = ownEngineSide(team);
  const enemySide = ownSide === 'player' ? 'enemy' : 'player';
  const own = (battle.engine.units ?? []).filter((u) => u.alive && !u.pvpNeutral && u.lane === lane && u.team === ownSide);
  const enemy = (battle.engine.units ?? []).filter((u) => u.alive && !u.pvpNeutral && u.lane === lane && u.team === enemySide);
  const ownMovable = own.filter((u) => u.isMovable?.()).length;
  const invaders = enemy.filter(u => isInvader(u, team));
  const enemyNearBase = invaders.length;
  // 能在敌军和基地之间接战、且不至于一击倒下，才算这一路有人守。
  const covered = u => own.some(ally => distanceToBase(ally, team) <= distanceToBase(u, team)
    && ally.hp > u.atk && (battle.engine.blocksMovement(ally, u)
      || (ally.atk > 0 && !ally.isLowTarget() && battle.engine.canUnitHitTargetLayer(ally, u))));
  const exposed = invaders.filter(u => !covered(u));
  const approaching = enemy.filter(u => u.isMovable() && !isInvader(u, team)
    && distanceToBase(u, team) <= 6.5 && !covered(u));
  return {
    own,
    enemy,
    ownMovable,
    enemyNearBase,
    exposed, approaching,
  };
}

function hasBaseThreat(battle, team) {
  const opponent = team === 'blue' ? 'enemy' : 'player';
  return battle.engine.units.some(u => u.alive && !u.pvpNeutral && u.team === opponent && isInvader(u, team));
}

function deploymentReadyAt(battle, userId, state) {
  // 战术停顿可因紧急防守缩短；单卡 CD 和资源仍由正常部署接口强制校验。
  const normal = Math.max(Number(state.startedAt) || 0, Number(state.globalReadyAt) || 0);
  if (!hasBaseThreat(battle, teamOfMember(battle, userId))) return normal;
  const emergency = state.lastDeployAt == null ? state.startedAt : state.lastDeployAt + 6;
  return Math.min(normal, emergency);
}

function configureBotSkills(battle, member, state) {
  if (state.skillsConfigured) return;
  const archetype = state.archetype ?? botArchetypeFor(battle, member.userId);
  const unlocked = new Set(['core']);
  let budget = getTalentPointBudget(member.level);
  const priorityNodes = new Set();
  const addPath = (node) => {
    if (!node || priorityNodes.has(node.id)) return;
    for (const id of node.prerequisites ?? []) addPath(TALENT_NODES.find((n) => n.id === id));
    priorityNodes.add(node.id);
  };
  // 先按卡组对应的主动技能/被动路径点天赋，再用剩余点数补通用战斗被动。
  for (const nodeId of archetype.talentNodeIds ?? []) addPath(TALENT_NODES.find((node) => node.id === nodeId));
  const priority = [...priorityNodes];
  while (budget > 0) {
    const eligible = TALENT_NODES.filter((node) => !unlocked.has(node.id)
      && Number(node.cost || 0) <= budget
      && (node.prerequisites ?? []).every((id) => unlocked.has(id)))
      .sort((a, b) => (priority.includes(a.id) ? priority.indexOf(a.id) : 999)
        - (priority.includes(b.id) ? priority.indexOf(b.id) : 999)
        || Number(Boolean(a.skillId)) - Number(Boolean(b.skillId))
        || Number(a.cost || 0) - Number(b.cost || 0));
    if (!eligible.length) break;
    const node = eligible[0];
    unlocked.add(node.id);
    budget -= Number(node.cost || 0);
  }
  const learned = TALENT_NODES.filter((node) => node.skillId && unlocked.has(node.id))
    .map((node) => node.skillId);
  const allowed = new Set([...learned, ...DEFAULT_SKILL_LOADOUT.filter(Boolean), ...BOT_BASIC_ATTACK_SKILL_IDS]);
  // 电脑不会硬塞未解锁技能；优先带本套路的主动技能，再补默认保命/控制技能。
  const skillPriority = [504, ...(archetype.skillIds ?? []), ...BOT_BASIC_ATTACK_SKILL_IDS, 503, ...learned, 505];
  const preferred = Array.isArray(member.skillLoadout) && member.skillLoadout.length
    ? member.skillLoadout
    : skillPriority;
  const loadout = [...new Set(preferred)]
    .filter((id) => allowed.has(Number(id)) && battle.db.getById(id) && getSkillEffect(id))
    .slice(0, 6);
  battle.setSkillLoadout(member.userId, [...loadout, ...Array(6 - loadout.length).fill(null)]);
  battle.setPlayerTalentBonus?.(member.userId, calculateTalentBonus(unlocked));
  state.talentNodes = [...unlocked];
  state.activeSkillIds = [...loadout];
  state.skillsConfigured = true;
}

function chooseDeployment(battle, userId, state) {
  const now = Number(battle.engine.time) || 0;
  const team = teamOfMember(battle, userId);
  const personalUnits = (battle.engine.units || []).filter(u => u.alive && Number(u.pvpOwnerUserId) === Number(userId));
  const personalMoving = personalUnits.filter(u => u.isMovable?.()).length;
  const personalFixed = personalUnits.length - personalMoving;
  const serverCooldowns = battle.publicDeployCooldowns?.(userId) || {};
  const resource = battle.resourcesOf(userId);
  // 每个 Bot 使用一套 8 卡卡组；卡组内部按角色配额出牌，不抽取全卡池。
  const legal = (state.deckIds ?? BOT_DECK_IDS).map(id => battle.db.getById(id))
    .filter(isDirectDeployCard)
    .filter(card => now >= Number(state.cardReadyAt.get(Number(card.id)) || 0))
    .filter(card => !(serverCooldowns[card.id] > 0) && affordable(battle, userId, card));
  const choices = [];
  const roleCounts = { guard: 0, ranged: 0, support: 0, moving: 0 };
  for (const unit of personalUnits) {
    const card = battle.db.getById(Number(unit.cardId));
    roleCounts[botRoleOf(card)] += 1;
  }
  // 角色配额只用于平稳铺场，反制窗口优先按敌方攻击方式选卡。
  const roleOrder = ['guard', 'ranged', 'moving', 'support'];
  const roleAtTarget = (role) => Number(roleCounts[role] || 0) >= Number(state.roleTargets?.[role] ?? 1);
  const preferredRole = roleOrder.find((role) => !roleAtTarget(role))
    || (personalMoving === 0 && personalFixed >= 2 ? 'moving'
      : personalFixed === 0 && personalMoving >= 2 ? 'support' : 'moving');
  const homeLane = Math.abs(Number(userId)) % 5;
  for (let lane = 0; lane < 5; lane += 1) {
    const stats = laneStats(battle, team, lane);
    const flying = stats.enemy.filter(u => u.isFlying?.()).length;
    const wounded = stats.own.filter(u => u.hp < u.maxHp * 0.65).length;
    const defenders = stats.own.filter(u => u.isProtector() || getCardTraits(u.cardId)?.blockProjectiles).length;
    const straightShots = stats.enemy.filter(u => u.atk > 0 && u.atkStyle === 2 && !u.isParabola()).length;
    const needsBlock = !defenders && straightShots > 0 && !stats.own.some(u => getCardTraits(u.cardId)?.projectileReflectChance);
    const groundRush = stats.approaching.some(u => !u.isFlying());
    const supports = stats.own.filter(u => !u.isMovable?.() && u.atkStyle !== 1).length;
    const airCovered = stats.own.some(u => u.atk > 0 && (u.isFlying() || getCardTraits(u.cardId)?.antiAir));
    const nearest = Math.min(...stats.enemy.map(u => distanceToBase(u, team)));
    const frontOpen = !stats.enemy.some(u => u.atk > 0 || u.isProtector?.());
    // 队友刚补过的空路不再跟牌，敌人逼近时解除这个限制。
    const lastCover = battle.__botLaneCover?.get(team + ':' + lane);
    const justCovered = !stats.enemy.length && lastCover && lastCover.by !== userId && now - lastCover.at < 4;
    const laneRoles = stats.own.map((unit) => botRoleOf(battle.db.getById(Number(unit.cardId))));
    for (const card of legal) {
      const traits = getCardTraits(card.id) || {};
      const movable = isMovable(card);
      const guard = Number(card.atkStyle) === 1;
      const healer = isHealerCard(card);
      const antiAir = Boolean(traits.antiAir) || Number(card.viewType) === 6;
      const cost = battle.deployCost(card);
      const urgent = stats.enemyNearBase > 0;
      const role = botRoleOf(card);
      const sameCardCount = personalUnits.filter(u => Number(u.cardId) === Number(card.id)).length;
      // 同一张卡最多保留 2 个；治疗/防御卡按角色配额，不因为某一路暂时空闲就无限叠。
      if (sameCardCount >= 2) continue;
      const pumpkinIsSituational = Number(card.id) === 9;
      if (pumpkinIsSituational && flying === 0 && sameCardCount >= 1) continue;
      if (guard && !urgent && !groundRush && !needsBlock && roleCounts.guard >= (state.roleTargets?.guard ?? 1)) continue;
      if (healer && supports >= 1 && !urgent) continue;
      if (healer && wounded < 1) continue;
      const needCounter = urgent || groundRush || needsBlock || (flying && !airCovered);
      if (!needCounter && personalUnits.length >= 2 && ((cost.sun > 0 && resource.sun - cost.sun < 2) || (cost.food > 0 && resource.food - cost.food < 2))) continue;
      let score = stats.enemyNearBase * 8 + stats.enemy.length * 2 - stats.own.length * 1.2;
      // 保证人机也会按正常比例放怪物卡：当前怪物卡占比低于约 1/3 时提高选择权重。
      if (!needCounter && isMonsterCard(card) && state.monsterDeployCount < Math.max(1, Math.floor((state.deployCount + 1) / 3))) {
        score += 28;
      }
      const roleTarget = Number(state.roleTargets?.[role] ?? 1);
      const roleCount = Number(roleCounts[role] || 0);
      // 阵型仅作常规铺场偏好，优先解决当前的缺口。
      if (!needCounter && role === preferredRole) score += stats.enemy.length ? 14 : 28;
      if (justCovered) score -= 25;
      if (!needCounter) score += roleCount < roleTarget ? (roleTarget - roleCount) * 15 : -(roleCount - roleTarget + 1) * 12;
      if (sameCardCount) score -= 9;
      // 新卡优先铺到还没人守的路；同一路过多单位不再加钱。
      score -= Math.max(0, Number(state.laneDeployCount[lane] || 0)) * 2.2;
      // 形成整齐阵型：防守、远程、辅助分路补齐，避免同一种卡在一条路堆叠。
      if (!stats.own.length) score += 5;
      if (!laneRoles.includes(role)) score += 6;
      if (role === 'guard' && laneRoles.includes('guard')) score -= 9;
      if (role === 'ranged' && laneRoles.includes('guard')) score += 7;
      if (role === 'ranged' && stats.own.length && !laneRoles.includes('guard')) score -= 5;
      if (role === 'support' && laneRoles.includes('ranged')) score += 4;
      // 阵型轮换只作平局参考，进攻优先尝试防守薄弱的路线。
      const laneCursor = Number(state.formationLaneCursor || 0);
      if (movable && frontOpen && stats.ownMovable === 0) score += 15;
      if (movable && !frontOpen && stats.enemy.length > stats.own.length + 1 && !urgent) score -= 12;
      if (lane === laneCursor) score += 4;
      else score -= Math.min(4, (lane - laneCursor + 5) % 5) * 2;
      // 南瓜投手只在敌方有飞行单位时才是优先对空选择，平时不要一直刷。
      if (pumpkinIsSituational) score += flying > 0 ? 18 : -28;
      if (!stats.own.length && stats.enemy.length) score += 3;
      if (lane === homeLane) score += 3;
      score += Math.min(25, stats.enemy.reduce((sum, unit) => sum + strategicThreat(unit), 0) / 2);
      if (guard && !defenders) score += supports ? 18 : 8;
      if (!movable && !guard && !supports) score += defenders ? 22 : 6;
      if (movable) score += personalMoving < 2 ? 14 : 7;
      else if (personalFixed >= 3 && !needCounter) score -= 35;
      if (!movable && !guard && supports >= 2) score -= 25;
      // 未到家门口就按路线布防。已有盾时接后排，避免队友在同一路反复补盾。
      if (flying && !airCovered) score += antiAir ? 130 + flying * 4 : -12;
      if (needsBlock && !urgent) {
        if (traits.projectileReflectChance || traits.blockProjectiles) score += 102 + 5 * straightShots;
        else if (guard) score += 42;
      }
      if (groundRush) {
        if (guard || traits.freezeMeleeSec) score += 125;
        else if (traits.slowSec || (movable && card.atk > 0)) score += 95;
        else if (card.atk > 0 && !traits.contactThorns) score += 70;
      }
      if (defenders && !supports && role === 'ranged' && stats.enemy.length) score += 55;
      if (stats.enemy.length >= 2 && (card.id === 25 || card.id === 54)) score += 26;
      if (urgent) {
        score += (stats.exposed.length ? 150 : 35) + Math.max(0, 5 - nearest) * 10;
        if (stats.exposed.length && !flying && (guard || traits.freezeMeleeSec)) score += 60;
        if (!stats.exposed.length && defenders && role === 'ranged') score += 32;
        if (!stats.exposed.length && guard) score -= 80;
        // 家门口先解当前威胁，不能被移动卡配比挤掉对空或近身防守。
        if (flying) score += antiAir ? 30 : -35;
        else if (guard && !defenders) score += 18;
        else if (Number(card.atk) > 0) score += 12;
        if (healer) score -= 30;
      }
      if (guard && flying === stats.enemy.length && flying > 0) score -= 24;
      if (healer) score += wounded >= 2 ? wounded * 5 : -6;
      if (traits.doubleVsDefender && stats.enemy.some(u => u.atkStyle === 1)) score += 8;
      if (traits.slowSec && stats.exposed.length && !guard) score += 14;
      score += Math.min(4, Number(card.atk || 0) / 8) - (cost.sun + cost.food) * 0.06;
      // 局势平缓时允许不同的近似选择，危急或需要对空时保留最佳解。
      if (!urgent && !flying) score += Math.random() * 7;
      for (const [index, col] of candidateCols(team, movable, guard, stats, role).entries()) {
        // 被突破时允许同格拦截，固定卡仍受实际占格限制。
        const occupants = battle.engine.getUnitsAt(lane, col).filter(u => u.alive && !u.pvpNeutral);
        if (!movable && occupants.some(u => !u.isMovable())) continue;
        const crowding = occupants.length && !urgent ? 8 : 0;
        choices.push({ card, lane, col, score: score - index - crowding });
      }
    }
  }
  return choices.sort((a, b) => b.score - a.score);
}

function strategicThreat(unit) {
  if (Number(unit.cardId) === 58) return 50; // 蘑菇仙人的全场攻击，优先保护队友阵线。
  return (Number(unit.quality) >= 5 ? 16 : 0) + Math.min(20, Math.max(0, Number(unit.atk) - 20));
}

// 只根据当前可见的阵线决策。红蓝队都用离己方基地的距离评估突破风险。
function distanceToBase(unit, team) {
  return team === 'blue' ? unit.col : 11 - unit.col;
}

function isInvader(unit, team) {
  return unit.attackingBase || (unit.isMovable() && distanceToBase(unit, team) <= 4.5);
}

function impactColumn(engine, unit, delay) {
  const col = engine.getUnitGridCol(unit);
  if (!delay || !unit.isMovable() || unit.attackingBase) return col;
  const dir = engine.getMoveDir(unit);
  // 攻击结束后旧的锁定坐标仍可能保留，只有未播完的时间会影响移动。
  const heldUntil = Math.max(engine.time, unit.stunnedUntil || 0, unit.frozenUntil || 0, unit._attackAnimUntil || 0);
  const travelTime = engine.time + delay - heldUntil;
  if (travelTime <= 0 || engine.hasBlockingEnemyInCell(unit, col)
      || engine.hasBlockingEnemyInCell(unit, col + dir)) return col;
  const slowed = Math.min(travelTime, Math.max(0, (unit.slowedUntil || 0) - heldUntil));
  const speed = getMoveColPerSec(getUnitMoveBucket(unit)) * engine.getMoveSpeedMult(unit);
  const travel = speed * (travelTime - slowed + slowed * (unit.slowMoveFactor ?? 0.45));
  return engine.getUnitGridCol({ col: unit.col + dir * travel });
}

const BOARD_DAMAGE = new Set(['firebird', 'damage_all_enemies', 'fatal_curse', 'thunderstorm']);

function coversUnit(effect, target, lane, col) {
  if (BOARD_DAMAGE.has(effect.kind)) return true;
  if (!target) return false;
  if (effect.kind === 'row_damage') return lane === target.lane;
  if (effect.kind === 'fire_wall') return col === target.col;
  return Math.abs(lane - target.lane) <= (effect.radiusLane ?? effect.radius ?? 0)
    && Math.abs(col - target.col) <= (effect.radiusCol ?? effect.radius ?? 0);
}

// 以满血普通射手为一份战力。残血不按满编算，重装、治疗和高攻单位权重稍高。
function fieldStrength(unit, hp) {
  if (unit.atk <= 0 && unit.viewType !== 4) return 0;
  const health = Math.min(1, hp / Math.max(1, unit.maxHp));
  const weight = 1 + Math.min(0.6, Math.max(0, unit.atk - 7) / 20
    + Math.max(0, unit.quality - 1) * 0.12);
  return health * weight;
}

function readFront(battle, team, teamSize) {
  const engine = battle.engine;
  const now = engine.time;
  const lanes = Array.from({length: 5}, (_, lane) => laneStats(battle, team, lane));
  const own = lanes.flatMap(lane => lane.own);
  const pending = [...battle.skillStates.values()].flatMap(s => s.pending)
    .filter(cast => cast.team === team && cast.effect?.damage > 0);
  const remainingHp = new Map();
  const exposed = new Set(lanes.flatMap(lane => lane.exposed));
  const enemies = lanes.flatMap(lane => lane.enemy).filter(unit => {
    if (unit.invulnUntil > now || unit.isTunnelProtected?.()) return false;
    // 队友的在途技能已足以击杀时，省下这次出手。
    let remaining = unit.hp;
    for (const cast of pending) {
      const col = impactColumn(engine, unit, Math.max(0, cast.applyAt - now));
      if (coversUnit(cast.effect, cast.target, unit.lane, col)) remaining -= cast.effect.damage;
    }
    if (remaining <= 0) return false;
    remainingHp.set(unit, remaining);
    return true;
  });
  const invaders = enemies.filter(unit => isInvader(unit, team));
  const breached = invaders.filter(unit => unit.attackingBase || (exposed.has(unit) && distanceToBase(unit, team) <= 1.5));
  const pressing = new Set(invaders.filter(unit => exposed.has(unit) && distanceToBase(unit, team) <= 3.25
    && !(unit.frozenUntil > now) && !(unit.stunnedUntil > now)));
  const hp = team === 'blue' ? engine.heroHp : engine.enemyHeroHp;
  const maxHp = team === 'blue' ? engine.heroMaxHp : engine.enemyHeroMaxHp;
  const fighting = own.filter(unit => unit.atk > 0 && (unit.attackingBase ||
    lanes[unit.lane].enemy.some(enemy => Math.abs(enemy.col - unit.col) <= 3)));
  const wounded = own.filter(unit => unit.hp < unit.maxHp * 0.7);
  return {
    team, teamSize, enemies, own, invaders, breached, hp, maxHp, fighting, wounded,
    ownStrength: own.reduce((sum, unit) => sum + (unit.isProtector()
      ? 0.7 * unit.hp / unit.maxHp : fieldStrength(unit, unit.hp)), 0),
    remainingHp, exposed, pressing,
    critical: hp <= maxHp * 0.25 && invaders.length > 0,
    enemyHp: team === 'blue' ? engine.enemyHeroHp : engine.heroHp,
  };
}

function boardDamageScore(front, effect, now) {
  const { enemies, remainingHp, pressing, breached, ownStrength } = front;
  let strength = 0, kills = 0, pressure = 0, value = 0;
  const lanes = new Set();
  const openLanes = new Set();
  for (const unit of enemies) {
    if (unit.atk <= 0 && unit.viewType !== 4) continue;
    const direct = effect.damage || 0;
    // 灼烧和诅咒只能计入部分预期伤害，不能当成立即击杀。
    const ticks = unit.debuffImmuneUntil > now ? 0 : Math.min(3, effect.burnSec || effect.duration || 0);
    const damage = direct + ticks * (effect.burnDps || effect.dps || 0);
    if (damage <= 0) continue;
    const hp = remainingHp.get(unit);
    const danger = breached.includes(unit) || pressing.has(unit);
    if (danger) {
      pressure++;
      openLanes.add(unit.lane);
    }
    // 远处只剩一丝血的目标不值得贡献一个完整击杀分。
    const power = fieldStrength(unit, hp);
    strength += power;
    if (power >= 0.4 || danger) lanes.add(unit.lane);
    value += Math.min(hp, damage);
    if (hp <= direct && (power >= 0.4 || danger)) kills++;
  }

  // 多路无人拦截时优先救场。打不死也打不疼的厚血目标留给控制类技能。
  const emergency = openLanes.size >= 2 || (pressure >= 2 && breached.length > 0);
  if (emergency) {
    if (kills < 2 && value < 65) return 0;
  } else {
    // 没有突破时，必须同时有兵力劣势、跨路收益和足够的有效伤害。
    // 有队友能继续补牌时，正常的多人铺场不能按单人崩盘来计算。全线已空则允许立即反打。
    const clearThreshold = 4.5 + (front.own.length ? (front.teamSize - 1) * 1.5 : 0);
    if (lanes.size < 2 || strength < clearThreshold || strength - ownStrength < Math.max(2, ownStrength * 0.6)) return 0;
    if (value < 80 || (kills < 3 && value < 110)) return 0;
  }
  return strength * 6 + kills * 8 + pressure * 6 + lanes.size * 3 + Math.min(25, value / 10);
}

function targetedStrike(engine, front, skillId, effect) {
  const delay = getSkillResolutionDelay(skillId);
  const positions = front.enemies.map(unit => ({
    unit, col: impactColumn(engine, unit, delay),
  }));
  const radius = effect.radius ?? 0;
  const centers = new Set();
  // 范围技的最佳中心可以是空格。棋盘最多只有 60 个候选中心。
  for (const {unit, col} of positions) {
    for (let row = Math.max(0, unit.lane - radius); row <= Math.min(4, unit.lane + radius); row++) {
      for (let x = Math.max(0, col - radius); x <= Math.min(11, col + radius); x++) {
        centers.add(row * 12 + x);
      }
    }
  }
  let best = null;
  for (const cell of centers) {
    const target = {lane: Math.floor(cell / 12), col: cell % 12};
    let score = 0, hits = 0, kills = 0, urgent = false;
    for (const {unit, col} of positions) {
      if (!coversUnit(effect, target, unit.lane, col)) continue;
      const threat = strategicThreat(unit);
      const invasion = isInvader(unit, front.team);
      const atBase = front.breached.includes(unit);
      let damage = effect.damage || (effect.dps || 0) * 3;
      if (unit.frozenUntil > engine.time + delay) damage *= 1 + (effect.bonusFrozenPct || 0) / 100;
      if (unit.slowedUntil > engine.time + delay) damage *= 1 + (effect.bonusSlowedPct || 0) / 100;
      const hp = front.remainingHp.get(unit);
      const lethal = damage >= hp;
      if (!damage || (!invasion && unit.atk <= 0 && unit.viewType !== 4)) continue;
      if (!atBase && !front.exposed.has(unit) && threat < 15 && hp < unit.maxHp * 0.2) continue;
      hits++;
      if (lethal) kills++;
      const urgentTarget = atBase || front.pressing.has(unit);
      if (urgentTarget || threat >= 15 || (invasion && unit.atk >= 18)) urgent = true;
      score += Math.min(damage, hp) / 6 + (lethal ? 12 : 0)
        + Math.min(threat, 30) + (atBase ? 32 : urgentTarget ? 13 : 0);
      if (atBase && !delay && lethal) score += 15;
    }
    // 远处普通目标先留给召唤物。阵线仍在时，局部集火至少应能直接解决两名交战敌人。
    if (!urgent && (hits < 2 || (front.own.length && (kills < 2 || !front.fighting.length)))) continue;
    if (score > (best?.score ?? 0)) best = {target, score};
  }
  return best;
}

function utilityScore(front, effect, now) {
  const { enemies, own, invaders, breached, hp, maxHp, fighting, wounded, critical } = front;
  switch (effect.kind) {
    case 'heal_hero':
      if (critical && breached.length) return 150;
      return hp < maxHp * 0.65 && maxHp - hp >= effect.amount * 0.7 ? 24 : 0;
    case 'freeze_all_enemies': {
      const active = enemies.filter(u => u.atk > 0 && !(u.frozenUntil > now) && !(u.debuffImmuneUntil > now));
      const threats = active.filter(u => front.pressing.has(u) || breached.includes(u));
      // 高血量突破者无法一击解决时先控住，给补防争取时间。
      if (threats.some(u => breached.includes(u) && u.hp > 100)) return 84;
      if (threats.length >= 2 || (threats.length && breached.length && !own.length)) return 32 + threats.length * 4;
      return threats.length && active.length >= 4 && fighting.length >= 2 ? 22 : 0;
    }
    case 'buff_max_hp':
    case 'buff_atk_allies':
    case 'buff_as_ms':
      return fighting.length >= 3 && !breached.length ? 9 + fighting.length * 3 : 0;
    case 'base_invulnerable': return critical ? 145 : 0;
    case 'invuln_all_allies': return wounded.length >= 2 && invaders.length ? 26 : 0;
    case 'enemy_hero_damage': return front.enemyHp <= effect.damage ? 200 : 0;
    case 'phase_out_enemies': return invaders.length >= 3 && breached.length ? 28 : 0;
    case 'heal_all_allies':
    case 'sacred_revival': {
      const restored = wounded.reduce((sum, u) => sum + Math.min(effect.amount, u.maxHp - u.hp), 0);
      return wounded.length >= 2 && restored >= 65 ? 10 + Math.min(36, restored / 6) : 0;
    }
    default: return 0;
  }
}

function chooseSkill(battle, userId, state, front) {
  const now = battle.engine.time;
  const skills = battle.skillStateOf(userId);
  if (skills.pending.length || now < (state.skillReadyAt || 0)) return null;
  // 常规技能穿插在召唤之间，禁止一名人机只等技能 CD 连续施法。基地告急时允许破例。
  const rescue = front.critical || front.breached.length || front.pressing.size >= 2;
  if (!rescue && state.lastSkillDeployCount != null && state.deployCount - state.lastSkillDeployCount < 2) return null;
  const options = [];
  let reserve = 0;
  for (const id of skills.loadout) {
    if (!id || skills.cooldowns[id] > 0) continue;
    const effect = getSkillEffect(id);
    const card = battle.db.getById(id);
    if (!effect || !card || now < (battle.__botEffectUntil?.get(front.team + ':' + effect.kind) || 0)) continue;
    const cost = getSkillMpCost(card, skills.mpDiscounts, skills);
    // 只为已就绪、至多再回一次蓝就能放出的清场技存蓝，且不叠加多份预留。
    if (BOARD_DAMAGE.has(effect.kind) && cost <= Math.min(skills.maxMp, skills.mp + HERO_MP_REGEN)) {
      reserve = Math.max(reserve, cost);
    }
    if (skills.mp >= cost) options.push({id, cost, effect});
  }
  let best = null;
  for (const {id, cost, effect} of options) {
    const clear = BOARD_DAMAGE.has(effect.kind);
    let action;
    if (clear) action = {score: boardDamageScore(front, effect, now)};
    else if (effect.needsTarget) action = targetedStrike(battle.engine, front, id, effect);
    else action = {score: utilityScore(front, effect, now)};
    if (!action?.score) continue;
    if (!clear && skills.mp - cost < reserve && !front.breached.length && !front.critical
        && action.score < 40 && effect.kind !== 'heal_hero') continue;
    // 同等收益优先用低耗、先落地的技能；能以局部范围解决的威胁尽量省下全屏技能。
    const score = action.score - cost * 0.16 - getSkillResolutionDelay(id) * 2;
    if (score > (best?.score ?? 0)) best = {userId, skillId:id, target:action.target ?? null, score, effect};
  }
  return best;
}

// 有真实可用的同路反制卡时，给下一次出牌决策一个机会。不能为等卡误掉救命窗口。
function canCounterSoon(battle, members, front) {
  if (front.critical || front.breached.length) return false;
  // 按到达基地的先后顺序分配，每名队友一次只能负责一个目标。
  const threats = [...front.pressing].sort((a, b) => distanceToBase(a, front.team) - distanceToBase(b, front.team));
  if (!threats.length || threats.length > members.length) return false;
  const now = battle.engine.time;
  const available = members.filter(m => isBotUserId(m.userId)).map(({userId}) => {
    const state = stateFor(battle, userId);
    const ready = Math.max(state.thinkAt, deploymentReadyAt(battle, userId, state));
    if (ready > now + 2.5 || state.lastDeployError) return null;
    return { ready, choices: chooseDeployment(battle, userId, state) };
  }).filter(Boolean).sort((a, b) => a.ready - b.ready);
  for (const unit of threats) {
    const distance = distanceToBase(unit, front.team);
    if (distance < 2 || strategicThreat(unit) >= 15) return false;
    const speed = getMoveColPerSec(getUnitMoveBucket(unit)) * battle.engine.getMoveSpeedMult(unit);
    // 给下一次战况检查和召唤预留反应时间。
    const deadline = now + (distance - 1.5) / Math.max(0.1, speed);
    const index = available.findIndex(({ ready, choices }) => ready < deadline && choices.some(({ card, lane }) => {
      if (lane !== unit.lane) return false;
      if (unit.isFlying()) return Boolean(getCardTraits(card.id)?.antiAir || card.viewType === 6);
      return !getCardTraits(card.id)?.contactThorns && (card.atkStyle === 1 || card.atk > 0);
    }));
    if (index < 0) return false;
    available.splice(index, 1);
  }
  return true;
}

function tryTeamSkill(battle, team, members) {
  const now = battle.engine.time;
  battle.__botTeamSkillReadyAt ??= new Map();
  if (now < 20 || now < (battle.__botTeamSkillReadyAt.get(team) || 0)) return;
  if (!members.some(m => isBotUserId(m.userId) && m.botDifficulty === 'advanced')) return;
  battle.__botTeamSkillReadyAt.set(team, now + 0.85);
  const front = readFront(battle, team, members.length);
  let best = null;
  for (const member of members) {
    if (member.botDifficulty !== 'advanced' || !isBotUserId(member.userId)) continue;
    const state = stateFor(battle, member.userId);
    if (!state.skillsConfigured || !state.deployCount) continue;
    if (now < state.startedAt + 20 && !front.critical) continue;
    try {
      const choice = chooseSkill(battle, member.userId, state, front);
      if (choice && (!best || choice.score > best.score)) best = choice;
    } catch (error) {
      state.lastSkillError = String(error?.message || error);
    }
  }
  // 只为持续存在的同一施法机会出手。局势变化后不能沿用上一次的观察结果。
  battle.__botWatching ??= new Map();
  if (!best || ((best.target || BOARD_DAMAGE.has(best.effect.kind) || best.effect.kind === 'freeze_all_enemies')
      && canCounterSoon(battle, members, front))) {
    battle.__botWatching.delete(team);
    return;
  }
  const decision = best.userId + ':' + best.skillId;
  const urgent = front.critical || front.breached.length || front.pressing.size;
  if (!urgent && battle.__botWatching.get(team) !== decision) {
    battle.__botWatching.set(team, decision);
    battle.__botTeamSkillReadyAt.set(team, now + 0.45 + Math.random() * 0.3);
    return;
  }
  battle.__botWatching.delete(team);
  const state = stateFor(battle, best.userId);
  try {
    battle.castSkill(best.userId, {skillId:best.skillId, target:best.target});
    state.lastSkillError = null;
    state.lastSkillId = best.skillId;
    state.lastSkillDeployCount = state.deployCount;
    state.skillReadyAt = now + 5;
    battle.__botTeamSkillReadyAt.set(team, now + 3);
    battle.__botEffectUntil ??= new Map();
    const effect = best.effect;
    const group = BOARD_DAMAGE.has(effect.kind) ? BOARD_DAMAGE : [effect.kind];
    const hold = Math.max(5, effect.burnSec || effect.duration || effect.freezeSec || 0);
    for (const kind of group) battle.__botEffectUntil.set(team + ':' + kind, now + hold);
  } catch (error) {
    state.lastSkillError = String(error?.message || error);
  }
}

function candidateCols(team, movable, guard = false, stats = null, role = 'ranged') {
  const blue = team === 'blue';
  const columns = movable ? (blue ? [2, 1, 0] : [9, 10, 11])
    : guard ? (blue ? [4, 3, 2, 1, 0] : [7, 8, 9, 10, 11])
      : role === 'support'
        ? (blue ? [1, 2, 0, 3, 4] : [10, 9, 11, 8, 7])
        : (blue ? [3, 2, 1, 0, 4] : [8, 9, 10, 11, 7]);
  if (!stats?.enemyNearBase) {
    if (!movable && !guard && stats) {
      const guards = stats.own.filter(u => u.atkStyle === 1);
      if (guards.length) {
        const front = blue ? Math.max(...guards.map(u => u.col)) : Math.min(...guards.map(u => u.col));
        const behind = columns.filter(col => blue ? col < front : col > front);
        if (behind.length) return behind.sort((a, b) => Math.abs(a - front) - Math.abs(b - front));
      }
    }
    return columns;
  }
  const nearest = blue ? Math.min(...stats.enemy.map(unit => Number(unit.col)))
    : Math.max(...stats.enemy.map(unit => Number(unit.col)));
  // 新单位落在基地与最靠近基地的敌人之间，不能放在突破者背后向外走。
  const intercept = columns.filter(col => blue ? col <= nearest : col >= nearest);
  if (!intercept.length) return [blue ? 0 : 11];
  if (guard || movable) return intercept.sort((a, b) => Math.abs(a - nearest) - Math.abs(b - nearest));
  return intercept;
}

function recordLane(state, lane, role = null) {
  state.laneHistory.push(Number(lane));
  if (state.laneHistory.length > 8) state.laneHistory.splice(0, state.laneHistory.length - 8);
  state.laneDeployCount[lane] = Number(state.laneDeployCount[lane] || 0) + 1;
  // 以实际落点为准，下一次铺场优先照顾其他路。
  state.formationRole = role;
  state.formationLaneCursor = (Number(lane) + 1) % 5;

  if (state.deployCount > 0 && state.deployCount % 16 === 0) {
    state.laneDeployCount = state.laneDeployCount.map((count) => Math.floor(Number(count) * 0.65));
  }
}

function trySmartDeploy(battle, userId, state) {
  const now = Number(battle.engine?.time) || 0;
  if (now < state.thinkAt) return false;
  // 等待出牌时也只按决策频率扫描战线，不在每个服务器 tick 重复遍历全场。
  state.thinkAt = now + 0.70 + Math.random() * 0.45;
  if (now < deploymentReadyAt(battle, userId, state)) return false;

  const choices = chooseDeployment(battle, userId, state);
  // 先尝试不同卡牌的最佳落点，避免前十个候选其实都是同一张失败卡。
  const firstByCard = new Map();
  for (const choice of choices) if (!firstByCard.has(choice.card.id)) firstByCard.set(choice.card.id, choice);
  const first = [...firstByCard.values()];
  const ordered = [...first, ...choices.filter(choice => firstByCard.get(choice.card.id) !== choice)];
  for (const choice of ordered.slice(0, 20)) {
    const { card, lane, col } = choice;
    state.smartDeployPermit = true;
    try {
      battle.deploy(userId, { cardId: Number(card.id), lane, col });
      state.lastDeployError = null;
      battle.__botLaneCover ??= new Map();
      battle.__botLaneCover.set(teamOfMember(battle, userId) + ':' + lane, { by: userId, at: now });
      recordLane(state, lane, botRoleOf(card));
      state.movingSinceFixed = isMovable(card) ? (state.movingSinceFixed || 0) + 1 : 0;
      if (isMonsterCard(card)) state.monsterDeployCount = (Number(state.monsterDeployCount) || 0) + 1;
      return true;
    } catch (error) {
      // 不绕过校验、不扣负资源；当前候选失败时尝试另一个合法选择。
      state.lastDeployError = String(error?.message || error);
    } finally {
      state.smartDeployPermit = false;
    }
  }
  if (ordered.length && state.lastDeployError
      && (state.lastReportedDeployError !== state.lastDeployError || now >= (state.reportDeployErrorAt || 0))) {
    state.lastReportedDeployError = state.lastDeployError;
    state.reportDeployErrorAt = now + 30;
    console.warn('[pvp-bot] deploy rejected', {
      roomId: battle.roomId, userId, team: teamOfMember(battle, userId),
      time: Math.round(now), reason: state.lastDeployError,
    });
  }
  return false;
}

export function installPvpBotAi20260905() {
  if (globalThis[PATCH_FLAG]) return;
  globalThis[PATCH_FLAG] = true;

  const previousDeploy = PvpBattle.prototype.deploy;
  PvpBattle.prototype.deploy = function deployWithBotCooldown(userId, payload = {}) {
    if (!isBotUserId(userId)) return previousDeploy.call(this, userId, payload);

    const state = stateFor(this, userId);
    if (!state.smartDeployPermit) throw new Error('旧人机部署已由智能AI接管');

    const now = Number(this.engine?.time) || 0;
    const card = this.db?.getById?.(Number(payload.cardId));
    if (!card) throw new Error('人机卡牌不存在');
    if (now + 1e-6 < deploymentReadyAt(this, userId, state)) throw new Error('人机部署间隔中');
    if (now + 1e-6 < Number(state.cardReadyAt.get(Number(card.id)) || 0)) throw new Error('人机卡牌冷却中');

    const result = previousDeploy.call(this, userId, payload);

    // 同一张卡严格使用完整原始 CD；资源仍由 previousDeploy 真正扣除。
    state.cardReadyAt.set(Number(card.id), now + cardCooldown(card));
    // 常态间隔按出牌系数缩放，紧急防守最短 6 秒；资源和原始卡牌 CD 仍须满足。
    state.lastDeployAt = now;
    state.globalReadyAt = now + scaledDeployDelay(6.0 + Math.random() * 3.0);
    // 每个人机独立出牌；只扣自己的资源并使用自己的冷却。
    state.deployCount += 1;
    return result;
  };

  const previousTick = PvpBattle.prototype.tick;
  PvpBattle.prototype.tick = function tickWithSmarterBots(dt) {
    const result = previousTick.call(this, dt);
    if (this.status !== 'playing') return result;

    for (const member of [...this.teamBlue, ...this.teamRed]) {
      const userId = Number(member?.userId);
      if (!isBotUserId(userId)) continue;
      const state = stateFor(this, userId);
      // 各人机独立决策；单个技能配置/候选异常不能让其余人机停止行动。
      try { configureBotSkills(this, member, state); }
      catch (error) { state.lastSkillError = String(error?.message || error); }
      try { trySmartDeploy(this, userId, state); }
      catch (error) { state.lastDeployError = String(error?.message || error); }
    }
    if (this.__smartBotState) {
      tryTeamSkill(this, 'blue', this.teamBlue);
      tryTeamSkill(this, 'red', this.teamRed);
    }
    return result;
  };
}

export const PVP_BOT_AI_TIMING_20260906 = Object.freeze({
  deployTimeScale: BOT_DEPLOY_TIME_SCALE_20260906,
  openingDelaySec: [3.0, 6.0],
  personalDeployDelaySec: [scaledDeployDelay(6), scaledDeployDelay(9)],
  emergencyDeployDelaySec: 6.0,
  teamDeployDelaySec: [0, 0],
});
