import { TALENT_NODES, calculateTalentBonus, getTalentPointBudget } from '../../src/core/TalentRegistry.js';
import { PvpBattle } from './PvpBattle.js';
import { getCardTraits } from '../../src/core/CardTraitRegistry.js';
import { DEFAULT_SKILL_LOADOUT, getSkillEffect, getSkillMpCost } from '../../src/core/SkillRegistry.js';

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
    deckIds: [3, 5, 6, 8, 4, 22, 30, 31],
    roleTargets: { guard: 0, ranged: 1, support: 1, moving: 5 },
    skillIds: [526, 537, 541],
    talentNodeIds: ['thunder_arrow', 'firebird', 'war_cry', 'passive_will', 'passive_slay'],
  },
  {
    key: 'siege',
    label: '重装攻城',
    deckIds: [2, 21, 9, 20, 25, 27, 35, 22],
    roleTargets: { guard: 2, ranged: 3, support: 1, moving: 2 },
    skillIds: [506, 517, 518],
    talentNodeIds: ['lightning_hammer', 'meteor_rain', 'guardian_shield', 'passive_strong', 'passive_gamble'],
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
    deckIds: [2, 8, 4, 17, 21, 22, 30, 36],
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
      formationLaneCursor: 0,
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
  const own = (battle.engine.units ?? []).filter((u) => u.alive && u.lane === lane && u.team === ownSide);
  const enemy = (battle.engine.units ?? []).filter((u) => u.alive && u.lane === lane && u.team === enemySide);
  const ownMovable = own.filter((u) => u.isMovable?.()).length;
  const ownFixed = own.length - ownMovable;
  const enemyMovable = enemy.filter((u) => u.isMovable?.()).length;
  const enemyNearBase = enemy.filter((u) => {
    const col = Number(u.col) || 0;
    return team === 'blue' ? col <= 4.5 : col >= 6.5;
  }).length;
  return {
    own,
    enemy,
    ownMovable,
    ownFixed,
    enemyMovable,
    enemyNearBase,
  };
}

function hasBaseThreat(battle, team) {
  return Array.from({ length: 5 }, (_, lane) => laneStats(battle, team, lane))
    .some(stats => stats.enemyNearBase > 0);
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
  // 按角色成批放置：先补完一类角色，再换下一类；每类从同一路开始，
  // 这样同类卡会落在同一列，形成整齐的纵向阵型。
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
    const defenders = stats.own.filter(u => u.atkStyle === 1).length;
    const supports = stats.own.filter(u => !u.isMovable?.() && u.atkStyle !== 1).length;
    const threats = stats.enemy.reduce((n, u) => n + Math.max(0, Number(u.atk) || 0), 0);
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
      if (guard && !urgent && roleCounts.guard >= (state.roleTargets?.guard ?? 1)) continue;
      if (healer && supports >= 1 && !urgent) continue;
      if (healer && wounded < 1 && !urgent) continue;
      if (!urgent && personalUnits.length >= 2 && ((cost.sun > 0 && resource.sun - cost.sun < 2) || (cost.food > 0 && resource.food - cost.food < 2))) continue;
      let score = stats.enemyNearBase * 8 + stats.enemy.length * 2 - stats.own.length * 1.2;
      // 保证人机也会按正常比例放怪物卡：当前怪物卡占比低于约 1/3 时提高选择权重。
      if (isMonsterCard(card) && state.monsterDeployCount < Math.max(1, Math.floor((state.deployCount + 1) / 3))) {
        score += 28;
      }
      const roleTarget = Number(state.roleTargets?.[role] ?? 1);
      const roleCount = Number(roleCounts[role] || 0);
      if (role === preferredRole) score += 34;
      if (roleCount < roleTarget) score += (roleTarget - roleCount) * 15;
      else score -= (roleCount - roleTarget + 1) * 12;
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
      // 固定路线优先：先补当前列，再依次换到下一行，形成可观赏的整列阵型。
      const laneCursor = Number(state.formationLaneCursor || 0);
      if (lane === laneCursor) score += 24;
      else score -= Math.min(4, (lane - laneCursor + 5) % 5) * 2;
      // 南瓜投手只在敌方有飞行单位时才是优先对空选择，平时不要一直刷。
      if (pumpkinIsSituational) score += flying > 0 ? 18 : -28;
      if (!stats.own.length && stats.enemy.length) score += 3;
      if (lane === homeLane) score += 3;
      score += Math.min(25, stats.enemy.reduce((sum, unit) => sum + strategicThreat(unit), 0) / 2);
      if (guard && !defenders) score += supports ? 18 : 8;
      if (!movable && !guard && !supports) score += defenders ? 22 : 6;
      if (movable) score += personalMoving < 2 ? 14 : 7;
      else if (personalFixed >= 3 && !urgent) score -= 35;
      if (!movable && !guard && supports >= 2) score -= 25;
      if (flying) score += antiAir ? 12 + flying * 3 : -8;
      if (urgent) {
        score += 100;
        // 家门口先解当前威胁，不能被移动卡配比挤掉对空或近身防守。
        if (flying) score += antiAir ? 30 : -35;
        else if (guard && !defenders) score += 18;
        else if (Number(card.atk) > 0) score += 12;
        if (healer) score -= 30;
      }
      if (guard && flying && !threats) score -= 12;
      if (healer) score += wounded >= 2 ? wounded * 5 : -6;
      if (traits.doubleVsDefender && stats.enemy.some(u => u.atkStyle === 1)) score += 8;
      if (card.id === 25 && stats.enemy.length >= 3) score += 7;
      score += Math.min(4, Number(card.atk || 0) / 8) - (cost.sun + cost.food) * 0.06;
      score += Math.random() * 1.5;
      for (const [index, col] of candidateCols(team, movable, guard, stats, role).entries()) {
        // 所有类型都优先选空格，避免把远程/静态卡塞到已有单位格上造成无效放卡。
        if ((battle.engine.getUnitsAt?.(lane, col) || []).some(u => u.alive && !u.pvpNeutral)) continue;
        choices.push({ card, lane, col, score: score - index });
      }
    }
  }
  return choices.sort((a, b) => b.score - a.score);
}

function strategicThreat(unit) {
  if (Number(unit.cardId) === 58) return 50; // 蘑菇仙人的全场攻击，优先保护队友阵线。
  return (Number(unit.quality) >= 5 ? 16 : 0) + Math.min(20, Math.max(0, Number(unit.atk) - 20));
}

function trySmartSkill(battle, member, state) {
  if (member.botDifficulty !== 'advanced') return;
  const now = battle.engine.time;
  if (now < state.startedAt || now < (state.skillThinkAt || 0)) return;
  state.skillThinkAt = now + 1.1;
  const userId = Number(member.userId);
  const team = teamOfMember(battle, userId);
  const lanes = Array.from({ length: 5 }, (_, lane) => laneStats(battle, team, lane));
  const enemies = lanes.flatMap(l => l.enemy);
  const own = lanes.flatMap(l => l.own);
  const danger = lanes.reduce((n, l) => n + l.enemyNearBase, 0);
  const hp = team === 'blue' ? battle.engine.heroHp : battle.engine.enemyHeroHp;
  const maxHp = team === 'blue' ? battle.engine.heroMaxHp : battle.engine.enemyHeroMaxHp;
  const skills = battle.skillStateOf(userId);
  if (skills.pending.length || now < (state.skillReadyAt || 0) || now < (battle.__botTeamSkillReadyAt?.get(team) || 0)) return;
  // 只预留最高的一发保命技能，不能把 503/504 的 MP 相加后永远不敢放技能。
  const reserve = Math.max(35, ...[503, 504]
    .filter(id => skills.loadout.includes(id))
    .map(id => getSkillMpCost(battle.db.getById(id), skills.mpDiscounts, skills)));
  battle.__botEffectUntil ??= new Map();
  const emergency = danger > 0 && hp < maxHp * 0.25;
  if (state.deployCount === 0 && !emergency) return;
  // 开局先出牌和建立阵型，前 20 秒没有基地急救时不空放技能。
  if (now < (Number(state.startedAt) || 0) + 20 && !emergency) return;
  battle.__botFocusUntil ??= new Map();
  const alliedCasts = [...battle.skillStates.values()].flatMap(skill => skill.pending ?? []).filter(cast => cast.team === team);
  const alreadyCovered = unit => alliedCasts.some(cast => {
    const effect = cast.effect;
    if (Number(effect?.damage) < unit.hp || !Number(effect?.damage)) return false;
    if (['damage_all_enemies', 'firebird'].includes(effect.kind)) return true;
    if (!effect.needsTarget || !cast.target) return false;
    if (effect.kind === 'row_damage') return unit.lane === cast.target.lane;
    return Math.abs(unit.lane - cast.target.lane) <= (effect.radiusLane ?? effect.radius ?? 0)
      && Math.abs(unit.col - cast.target.col) <= Math.max(0.55, effect.radiusCol ?? effect.radius ?? 0);
  });
  const focusAvailable = unit => !(unit.invulnUntil > now) && !alreadyCovered(unit)
    && now >= (battle.__botFocusUntil.get(team + ':' + unit.uid) || 0);
  const candidates = [];
  for (const skillId of skills.loadout.filter(Boolean)) {
    const effect = getSkillEffect(skillId), card = battle.db.getById(skillId);
    if (!effect || !card || (skills.cooldowns[skillId] || 0) > 0) continue;
    const mpCost = getSkillMpCost(card, skills.mpDiscounts, skills);
    if (skills.mp < mpCost) continue;
    if ((!emergency && skills.mp - mpCost < reserve) || now < (battle.__botEffectUntil.get(team + ':' + effect.kind) || 0)) continue;
    let score = 0, target = null, focusUid = null;
    if (effect.kind === 'heal_hero' && ((hp < maxHp * 0.72 && maxHp - hp >= effect.amount * 0.55) || emergency)) score = 20 + danger;
    if (effect.kind === 'freeze_all_enemies' && (danger >= 2 || (enemies.length >= 5 && own.length >= 2) || (own.length >= 1 && enemies.some(u => strategicThreat(u) >= 50 && focusAvailable(u)))) && enemies.some(u => !(u.frozenUntil > now))) score = 12 + danger;
    if (['buff_max_hp', 'buff_atk_allies', 'buff_as_ms'].includes(effect.kind)
      && own.filter(u => u.atk > 0 && enemies.some(e => e.lane === u.lane && Math.abs(e.col - u.col) < 3)).length >= 2) score = 8;
    if (effect.kind === 'base_invulnerable' && emergency) score = 28;
    if (effect.kind === 'invuln_all_allies' && own.filter(u => u.hp < u.maxHp * 0.5).length >= 2 && danger) score = 16;
    if (effect.kind === 'enemy_hero_damage' && (team === 'blue' ? battle.engine.enemyHeroHp : battle.engine.heroHp) <= effect.damage) score = 30;
    if (['damage_all_enemies', 'firebird', 'fatal_curse', 'thunderstorm'].includes(effect.kind) && enemies.length >= 2) {
      const damage = Number(effect.damage || 0) + Number(effect.burnDps || effect.dps || 0) * Math.min(5, Number(effect.burnSec || effect.duration || 0));
      const value = enemies.reduce((sum, u) => sum + Math.min(u.hp, damage), 0);
      // 两个以上敌人即可考虑清场；有基地压力时不继续捏着全屏攻击。
      const lowHpTargets = enemies.filter(u => u.hp <= damage).length;
      if (value >= mpCost * 2 || lowHpTargets > 0 || danger >= 1 || (effect.kind === 'thunderstorm' && danger >= 1)) {
        score = 15 + enemies.length + lowHpTargets * 4 + Math.min(10, value / 100) + danger * 2;
      }
    }
    if (['damage_all_enemies', 'firebird'].includes(effect.kind)) {
      const threat = enemies.find(u => strategicThreat(u) > 0 && focusAvailable(u) && u.hp <= Number(effect.damage) && own.length >= 2);
      if (threat) { score = 35 + strategicThreat(threat); focusUid = threat.uid; }
    }
    if (effect.kind === 'phase_out_enemies' && danger >= 2 && own.length >= 1) score = 16 + danger;
    if (['heal_all_allies', 'sacred_revival'].includes(effect.kind)) {
      const woundedAllies = own.filter(u => u.hp < u.maxHp * 0.7).length;
      // 没有危险时不要为了治两个擦伤就交掉全屏治疗，给后续解场技能留 MP。
      if (woundedAllies >= 3 || (danger >= 1 && woundedAllies >= 2)) score = 10 + woundedAllies;
    }
    if (effect.needsTarget && enemies.length) {
      const ranked = enemies.filter(focusAvailable).map(u => ({ u, threat: strategicThreat(u), hits: enemies.filter(v => effect.kind === 'row_damage'
        ? v.lane === u.lane : effect.kind === 'fire_wall' ? Math.abs(v.col - u.col) < 0.55 : Math.abs(v.lane - u.lane) <= (effect.radiusLane ?? effect.radius ?? 0)
          && Math.abs(v.col - u.col) <= (effect.radiusCol ?? effect.radius ?? 0)).length }))
        .sort((a, b) => (b.threat + b.hits * 4) - (a.threat + a.hits * 4) || b.u.atk - a.u.atk);
      const best = ranked[0];
      if (!best) continue;
      const damage = Number(effect.damage) || Number(effect.dps || 0) * Math.min(3, Number(effect.duration) || 3);
      const returnValue = enemies.filter(u => effect.kind === 'row_damage' ? u.lane === best.u.lane
        : effect.kind === 'fire_wall' ? Math.abs(u.col - best.u.col) < 0.55
          : Math.abs(u.lane - best.u.lane) <= (effect.radiusLane ?? effect.radius ?? 0)
            && Math.abs(u.col - best.u.col) <= (effect.radiusCol ?? effect.radius ?? 0))
        .reduce((sum, u) => sum + Math.min(u.hp, damage), 0);
      const canClear = damage >= best.u.hp;
      const laneDanger = Number(lanes[best.u.lane]?.enemyNearBase || 0);
      const enemyPressure = best.threat > 0 || laneDanger > 0 || Number(best.u.atk) > 15
        || enemies.length >= 2 || own.length < enemies.length;
      // 只有在局势有压力/能形成有效交换时才把单点击杀当高优先级；
      // 一个无害落单目标不会让电脑无脑交攻击技能。
      const priorityKill = canClear && enemyPressure && own.length >= 1;
      const priorityStrike = priorityKill || (best.threat >= 50 && own.length >= 2 && damage >= best.u.hp * 0.35)
        || (laneDanger > 0 && damage >= best.u.hp * 0.5);
      // 即使不能一击秒杀，只要敌人已经接战/对线有压力，也要考虑用单点或范围攻击解场。
      const engageValue = best.hits >= 1 && (laneDanger > 0 || danger > 0 || enemies.length >= 2);
      if (priorityStrike || (best.hits >= 2 && returnValue >= Math.max(60, mpCost * 3))
        || (engageValue && damage >= best.u.hp * 0.35)
        || (emergency && best.u.hp <= damage)) {
        score = priorityStrike
          ? 24 + best.threat + (laneDanger ? 8 : 0) + (enemies.length >= 2 ? 4 : 0) + (canClear ? 3 : 0)
          : 8 + best.hits + (laneDanger ? 5 : 0);
        if (damage >= best.u.hp) focusUid = best.u.uid;
        target = { lane: Math.max(0, Math.min(4, Math.floor(best.u.lane))), col: Math.max(0, Math.min(11, Math.floor(best.u.col))) };
      }
    }
    if (score > 0) candidates.push({ skillId, target, focusUid, score: score - (state.lastSkillId === skillId ? 4 : 0) });
  }
  candidates.sort((a, b) => b.score - a.score);
  if (!candidates.length) return;
  try {
    const choice = candidates[0];
    const cast = battle.castSkill(userId, choice);
    if (choice.focusUid != null) battle.__botFocusUntil.set(team + ':' + choice.focusUid, Math.max(now + 2, Number(cast?.applyAt || now) + 0.5));
    state.lastSkillId = choice.skillId;
    // 正常由每个技能自己的冷却约束；这里只避免同一队多个人机同 tick 连刷。
    state.skillReadyAt = now + 3.5;
    battle.__botTeamSkillReadyAt ??= new Map();
    battle.__botTeamSkillReadyAt.set(team, now + 5);
    const effect = getSkillEffect(choice.skillId);
    battle.__botEffectUntil.set(team + ':' + effect.kind, now + Math.max(5, effect.duration || effect.freezeSec || 0));
  } catch { /* 正常技能接口负责装备、MP、冷却及落点校验。 */ }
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
  // 同一角色从第 0 路开始依次向下摆，换角色时列从头重新开始。
  if (role && state.formationRole !== role) {
    state.formationRole = role;
    state.formationLaneCursor = 0;
  }
  if (Number(lane) === Number(state.formationLaneCursor || 0)) {
    state.formationLaneCursor = (Number(state.formationLaneCursor || 0) + 1) % 5;
  }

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
    // 每个人机常态间隔 12~18 秒，紧急防守最短 6 秒；资源和原始卡牌 CD 仍须满足。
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
      try { trySmartSkill(this, member, state); }
      catch (error) { state.lastSkillError = String(error?.message || error); }
    }
    return result;
  };
}

export const PVP_BOT_AI_TIMING_20260906 = Object.freeze({
  deployTimeScale: BOT_DEPLOY_TIME_SCALE_20260906,
  openingDelaySec: [3.0, 6.0],
  personalDeployDelaySec: [12.0, 18.0],
  emergencyDeployDelaySec: 6.0,
  teamDeployDelaySec: [0, 0],
});
