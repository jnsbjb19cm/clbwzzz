const LEGACY_TALENT_NODES = [
  { id: 'core', name: '勇者之心', branch: 'center', x: 50, y: 50, cost: 0, prerequisites: [], hpBonus: 0, desc: '这是你启航的起点，梦开始的地方。' },

  { id: 'north_vitality', name: '生命锻炼', branch: 'north', x: 50, y: 40, cost: 1, prerequisites: ['core'], hpBonus: 100, desc: '点亮后，我方基地生命上限 +100。' },
  { id: 'north_bark', name: '树皮护体', kind: 'minor', branch: 'north', x: 42, y: 34, cost: 1, prerequisites: ['north_vitality'], hpBonus: 35, desc: '点亮后，我方基地生命上限 +35。' },
  { id: 'north_breath', name: '自然呼吸', kind: 'minor', branch: 'north', x: 58, y: 34, cost: 1, prerequisites: ['north_vitality'], mpBonus: 8, desc: '点亮后，我方魔力上限 +8。' },
  { id: 'medical', name: '医疗术', branch: 'north', x: 50, y: 30, cost: 1, prerequisites: ['north_vitality'], skillId: 502, hpBonus: 50, desc: '瞬间提高我方所有单位恢复30点生命值，点亮该天赋后，基地生命上限 +50。' },
  { id: 'sacred_revival', name: '神圣复苏', branch: 'north', x: 50, y: 10, cost: 1, prerequisites: ['medical'], skillId: 559, hpBonus: 100, desc: '为己方所有单位回复130点生命值（主动技能）。' },

  { id: 'east_power', name: '稳固阵线', branch: 'east', x: 60, y: 50, cost: 1, prerequisites: ['core'], hpBonus: 75, desc: '点亮后，我方基地生命上限 +75。' },
  { id: 'east_focus', name: '专注', kind: 'minor', branch: 'east', x: 66, y: 42, cost: 1, prerequisites: ['east_power'], mpBonus: 6, desc: '点亮后，我方魔力上限 +6。' },
  { id: 'east_guard', name: '护阵', kind: 'minor', branch: 'east', x: 66, y: 58, cost: 1, prerequisites: ['east_power'], hpBonus: 35, desc: '点亮后，我方基地生命上限 +35。' },
  { id: 'tomato_bomb', name: '番茄炸弹', branch: 'east', x: 70, y: 50, cost: 1, prerequisites: ['east_power'], skillId: 500, desc: '对3*3范围内的所有敌方单位造成25点伤害（主动技能）' },
  { id: 'stone', name: '巨石', branch: 'east', x: 80, y: 42, cost: 1, prerequisites: ['tomato_bomb'], skillId: 501, desc: ' 直接对敌方英雄造成60点伤害（主动技能）' },
  { id: 'fire_wall', name: '火墙', branch: 'east', x: 80, y: 58, cost: 1, prerequisites: ['tomato_bomb'], skillId: 507, desc: '在纵向1X5的范围内竖起一道火墙,对该范围内的所有敌方单位造成每秒10点伤害,持续10秒（主动技能）' },
  { id: 'meteor_rain', name: '陨石雨', branch: 'east', x: 90, y: 42, cost: 1, prerequisites: ['tomato_bomb', 'stone'], skillId: 517, desc: '对敌方全屏所有单位造成35点伤害（主动技能）' },
  { id: 'firebird', name: '幻·火鸟', branch: 'east', x: 90, y: 58, cost: 1, prerequisites: ['tomato_bomb'], skillId: 537, desc: '对敌方全屏所有单位造成50点伤害，并附加"灼烧"效果，每秒造成4点灼烧伤害，持续5秒（主动技能）' },

  { id: 'south_mana', name: '魔力扩容', branch: 'south', x: 50, y: 60, cost: 1, prerequisites: ['core'], mpBonus: 20, hpBonus: 50, desc: '点亮后，我方魔力上限 +20，基地生命 +50。' },
  { id: 'south_well', name: '魔力泉', kind: 'minor', branch: 'south', x: 42, y: 64, cost: 1, prerequisites: ['south_mana'], mpBonus: 8, desc: '点亮后，我方魔力上限 +8。' },
  { id: 'south_anchor', name: '扎根', kind: 'minor', branch: 'south', x: 58, y: 64, cost: 1, prerequisites: ['south_mana'], hpBonus: 35, desc: '点亮后，我方基地生命上限 +35。' },
  { id: 'thunderbolt', name: '雷弹', branch: 'south', x: 40, y: 70, cost: 1, prerequisites: ['south_mana'], skillId: 560, desc: '对橫向一整条线上的所有敌方单位造成100点伤害（主动技能）。' },
  { id: 'lightning_hammer', name: '闪电锤', branch: 'south', x: 60, y: 70, cost: 1, prerequisites: ['south_mana'], skillId: 506, desc: '对单格内的所有敌方单位造成70点伤害（主动技能）。' },
  { id: 'thunderstorm', name: '雷霆风暴', branch: 'south', x: 50, y: 80, cost: 1, prerequisites: ['thunderbolt', 'lightning_hammer'], skillId: 558, hpBonus: 75, desc: '对敌方所有卡牌造成4点伤害，持续2秒，期间会记录"雷霆风暴"造成的伤害，然后对场上最高血量的卡牌单位造成记录的伤害(主动技能)。' },

  { id: 'west_resolve', name: '坚韧意志', branch: 'west', x: 40, y: 50, cost: 1, prerequisites: ['core'], hpBonus: 100, desc: '点亮后，我方基地生命上限 +100。' },
  { id: 'west_antidote', name: '抗毒', kind: 'minor', branch: 'west', x: 34, y: 42, cost: 1, prerequisites: ['west_resolve'], hpBonus: 35, desc: '点亮后，我方基地生命上限 +35。' },
  { id: 'west_reserve', name: '魔力储备', kind: 'minor', branch: 'west', x: 34, y: 58, cost: 1, prerequisites: ['west_resolve'], mpBonus: 6, desc: '点亮后，我方魔力上限 +6。' },
  { id: 'poison_mist', name: '毒雾', branch: 'west', x: 28, y: 42, cost: 1, prerequisites: ['west_resolve'], skillId: 514, desc: '使3*3范围内的所有敌方单位中毒,每秒造成4点伤害,持续10秒（主动技能）。' },
  { id: 'battle_roar', name: '疯狂咆哮', branch: 'west', x: 28, y: 58, cost: 1, prerequisites: ['west_resolve'], skillId: 522, desc: '瞬间提高己方所有单位的攻击力10点,持续15秒（主动技能）' },
  { id: 'fatal_curse', name: '致命诅咒', branch: 'west', x: 20, y: 36, cost: 1, prerequisites: ['poison_mist'], skillId: 539, desc: '瞬间对敌方所有卡牌造成中毒效果，并每秒扣除4点血量，持续10秒，在此技能造成的中毒持续期间，使敌方处于中毒状态下的卡牌单位受到的非中毒伤害伤害提高3点（主动技能）。' },
  { id: 'guardian_shield', name: '圣盾术', branch: 'west', x: 20, y: 64, cost: 1, prerequisites: ['battle_roar'], skillId: 518, hpBonus: 75, desc: '吟唱1秒后，令我方所有在场卡牌获得8秒圣咏效果，6秒内期间不会受到任何伤害，且8秒内免疫任何负面效果（主动技能）。' },

  // ============ 被动技能（点亮后永久生效）============
  { id: 'passive_will', name: '战意', kind: 'passive', branch: 'center', x: 58, y: 76, cost: 1, prerequisites: ['core'], cardAtkPct: 5, desc: '点亮后，我方所有卡牌攻击力永久 +5%。' },
  { id: 'passive_strong', name: '强壮', kind: 'passive', branch: 'center', x: 72, y: 78, cost: 1, prerequisites: ['core'], cardHpPct: 5, desc: '点亮后，我方所有卡牌生命值永久 +5%。' },
  { id: 'passive_sacred', name: '神圣眷顾', kind: 'passive', branch: 'center', x: 62, y: 84, cost: 1, prerequisites: ['passive_will'], hpBonus: 50, desc: '点亮后，我方基地生命上限 +50。' },
  { id: 'passive_focus', name: '魔法专注', kind: 'passive', branch: 'center', x: 72, y: 84, cost: 1, prerequisites: ['passive_strong'], mpBonus: 20, desc: '点亮后，我方魔力上限 +20。' },
  { id: 'passive_gamble', name: '破釜沉舟', kind: 'passive', branch: 'center', x: 62, y: 90, cost: 1, prerequisites: ['passive_sacred'], cardAtkPct: 10, desc: '点亮后，己方基地血量低于100时全单位攻击 +10%。' },
  { id: 'passive_tough', name: '坚韧不屈', kind: 'passive', branch: 'center', x: 72, y: 90, cost: 1, prerequisites: ['passive_focus'], damageReductionPct: 10, desc: '点亮后，己方基地血量低于100时全单位受伤 -10%。' },
  { id: 'passive_war', name: '战神祝福', kind: 'passive', branch: 'center', x: 62, y: 96, cost: 1, prerequisites: ['passive_gamble'], cardAtkPct: 5, desc: '被动：稻草人系攻击加成 +50%（攻击力 +5%）。' },
  { id: 'passive_gift', name: '天使之赐', kind: 'passive', branch: 'center', x: 72, y: 96, cost: 1, prerequisites: ['passive_tough'], cardHpPct: 5, desc: '被动：蒲公英系治疗效果 +50%（生命 +5%）。' },
  { id: 'passive_god', name: '神佑之体', kind: 'passive', branch: 'center', x: 56, y: 94, cost: 1, prerequisites: ['passive_war'], hpBonus: 100, desc: '点亮后，我方基地生命上限 +100；基地生命低于100时自动触发10秒锁血，期间己方所有卡牌攻击力 +1（每场一次）。' },
  { id: 'passive_wisdom', name: '神圣智慧', kind: 'passive', branch: 'center', x: 78, y: 94, cost: 1, prerequisites: ['passive_gift'], mpBonus: 50, desc: '点亮后，我方魔力上限 +50。' },
  { id: 'passive_slay', name: '杀戮', kind: 'passive', branch: 'center', x: 56, y: 88, cost: 1, prerequisites: ['passive_god'], cardAtkPct: 10, desc: '点亮后，所有卡牌攻击力永久 +10%（可与战意叠加）。' },
  { id: 'passive_endure', name: '耐久训练', kind: 'passive', branch: 'center', x: 78, y: 88, cost: 1, prerequisites: ['passive_wisdom'], cardHpPct: 10, desc: '点亮后，所有卡牌生命值永久 +10%（可与强壮叠加）。' },

  // ============ 更多小天赋（生命/魔力）============
  { id: 'north_vigor', name: '活力', kind: 'minor', branch: 'north', x: 42, y: 28, cost: 1, prerequisites: ['north_vitality'], hpBonus: 30, desc: '点亮后，我方基地生命上限 +30。' },
  { id: 'north_mana2', name: '冥想', kind: 'minor', branch: 'north', x: 58, y: 28, cost: 1, prerequisites: ['north_vitality'], mpBonus: 6, desc: '点亮后，我方魔力上限 +6。' },
  { id: 'east_might', name: '强攻', kind: 'minor', branch: 'east', x: 66, y: 34, cost: 1, prerequisites: ['east_power'], hpBonus: 30, desc: '点亮后，我方基地生命上限 +30。' },
  { id: 'east_mana2', name: '洞察', kind: 'minor', branch: 'east', x: 66, y: 64, cost: 1, prerequisites: ['east_power'], mpBonus: 6, desc: '点亮后，我方魔力上限 +6。' },
  { id: 'south_might', name: '坚韧', kind: 'minor', branch: 'south', x: 34, y: 72, cost: 1, prerequisites: ['south_mana'], hpBonus:30, desc: '点亮后，我方基地生命上限 +30。' },
  { id: 'south_mana2', name: '聚能', kind: 'minor', branch: 'south', x: 70, y: 70, cost: 1, prerequisites: ['south_mana'], mpBonus: 6, desc: '点亮后，我方魔力上限 +6。' },
  { id: 'west_might', name: '壁垒', kind: 'minor', branch: 'west', x: 34, y: 34, cost: 1, prerequisites: ['west_resolve'], hpBonus: 30, desc: '点亮后，我方基地生命上限 +30。' },
  { id: 'west_mana2', name: '回响', kind: 'minor', branch: 'west', x: 34, y: 64, cost: 1, prerequisites: ['west_resolve'], mpBonus: 6, desc: '点亮后，我方魔力上限 +6。' },

  // ============ 更多主动技能============
  { id: 'holy_light', name: '圣光术', branch: 'north', x: 50, y: 20, cost: 1, prerequisites: ['medical'], skillId: 504, desc: '瞬间提高基地200点生命值，并赋予基地"圣咏"效果，8秒内我方基地血量降低到10以下时，锁定至10。' },
  { id: 'ice_blast', name: '冰爆术', branch: 'east', x: 94, y: 34, cost: 1, prerequisites: ['ice_arrow'], skillId: 561, desc: '对目标格周围 5×5 范围内的敌人造成 50 点伤害并冻结 5 秒。已冻结的敌人受到 60 点伤害，剩余冻结时间延长 5 秒。' },
  { id: 'ice_arrow', name: '冰霜之箭', branch: 'east', x: 90, y: 34, cost: 1, prerequisites: ['stone'], skillId: 528, desc: '对单格內的所有敌方单位造成35点伤害，且攻击正在被灼烧状态下的卡牌威力提高25%（主动技能）。 ' },
  { id: 'rock_break', name: '岩破术', branch: 'east', x: 90, y: 50, cost: 1, prerequisites: ['meteor_rain'], skillId: 529, desc: '瞬间对单格內的所有敌方单位造成20点伤害,且攻击正在减速状态下的卡牌威力提高25%（主动技能）。' },
  { id: 'war_cry', name: '恐惧咆哮', branch: 'east', x: 80, y: 66, cost: 1, prerequisites: ['firebird'], skillId: 541, desc: '瞬间提高己方所有单位的攻击力30点,持续15秒（主动技能）。' },
  { id: 'thunder_arrow', name: '灼热之箭', branch: 'south', x: 40, y: 80, cost: 1, prerequisites: ['thunderbolt'], skillId: 526, desc: '瞬间对单格內的所有敌方单位造成75点伤害攻击，且正在冰冻状态的卡牌威力提高30%（主动技能）。' },
  { id: 'magic_arrow', name: '魔刺突袭', branch: 'south', x: 66, y: 76, cost: 1, prerequisites: ['lightning_hammer'], skillId: 532, desc: '对3×3范围内的所有敌方单位造成30点伤害，并使5×5范围内的所有非我方单位受到我方技能伤害时额外受到10点伤害（主动技能）。' },
  { id: 'illusion', name: '幻之境', branch: 'west', x: 10, y: 28, cost: 1, prerequisites: ['fatal_curse'], skillId: 550, desc: '瞬间令敌方的3-5张卡牌暂时消失10秒,技能结束后回归原位置，但同时恢复至血量最大值（主动技能）。' },
  { id: 'iron_body', name: '铁壳功', branch: 'west', x: 10, y: 72, cost: 1, prerequisites: ['guardian_shield'], skillId: 547, desc: '瞬间使己方基地在10秒内不受到任何伤害（主动技能）' },
];

export const TALENT_TREE_REVISION = 20261013;
// Three paths per direction: small attributes are actual prerequisites, not decoration.
const TALENT_BRANCH_PATHS = {
  north: { root: 'north_vitality', paths: [
    ['north_bark', 'passive_strong', 'north_vigor', 'passive_endure'],
    ['medical', 'north_breath', 'holy_light', 'sacred_revival'],
    ['north_mana2', 'passive_sacred', 'passive_gift', 'passive_god'],
  ] },
  east: { root: 'east_power', paths: [
    ['east_focus', 'east_guard', 'east_might', 'stone', 'ice_arrow'],
    ['passive_will', 'tomato_bomb', 'meteor_rain', 'rock_break'],
    ['east_mana2', 'fire_wall', 'passive_slay', 'firebird', 'war_cry'],
  ] },
  south: { root: 'south_mana', paths: [
    ['south_well', 'thunderbolt', 'thunder_arrow'],
    ['passive_focus', 'south_mana2', 'thunderstorm', 'passive_wisdom'],
    ['south_anchor', 'lightning_hammer', 'south_might', 'magic_arrow'],
  ] },
  west: { root: 'west_resolve', paths: [
    ['west_antidote', 'poison_mist', 'west_mana2', 'fatal_curse', 'illusion'],
    ['west_reserve', 'passive_tough', 'west_might', 'guardian_shield', 'iron_body'],
    ['battle_roar', 'west_bastion', 'passive_gamble', 'passive_war'],
  ] },
};
const legacyNodes = new Map(LEGACY_TALENT_NODES.map(node => [node.id, node]));
legacyNodes.set('mana_economy', {id:'mana_economy', name:'开源节流', kind:'passive', cost:1, desc:'单格技能每施放一次，该技能本局后续消耗降低5 MP，最多降低15 MP。携带雷霆风暴时，触发过单格减耗后施放雷霆风暴，在2秒内每秒追加1点伤害，本次冷却变为40秒；雷霆风暴冷却期间，所有单格类技能下一次使用前 MP 额外降低20。首次触发后，本局后续雷霆风暴消耗降低35 MP。'});
legacyNodes.set('west_bastion', { id:'west_bastion', name:'稳守', kind:'minor', hpBonus:25, cost:1 });
function branchNode(id, branch, lane, depth, parent) {
  const node = { ...legacyNodes.get(id), branch, prerequisites:[parent] };
  const distance = depth === 0 ? 8 : 16 + (depth - 1) * 7;
  const across = lane * 8;
  const positions = { north:[50+across,50-distance], east:[50+distance,50+across], south:[50+across,50+distance], west:[50-distance,50+across] };
  [node.x,node.y] = positions[branch];
  if (node.kind === 'minor') {
    if (node.hpBonus) node.hpBonus = 25;
    if (node.mpBonus) node.mpBonus = 5;
    node.desc = node.hpBonus ? '基地生命上限 +25。继续沿此分支解锁后续天赋。' : '魔力上限 +5。继续沿此分支解锁后续天赋。';
  }
  if (id === 'passive_war') node.desc = '稻草人系卡牌攻击力 +5%。';
  if (id === 'passive_gift') node.desc = '蒲公英系生命 +5%，治疗效果 +50%。';
  return node;
}
export const TALENT_NODES = [legacyNodes.get('core'), ...Object.entries(TALENT_BRANCH_PATHS).flatMap(([branch, group]) => [
  branchNode(group.root,branch,0,0,'core'),
  ...group.paths.flatMap((path,lane) => path.map((id,index) => branchNode(id,branch,lane-1,index+1,index ? path[index-1] : group.root))),
]), legacyNodes.get('ice_blast'), branchNode('mana_economy','south',-2,2,'south_well')];

function finite(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

/**
 * 天赋 → 战斗加成（无 DOM 依赖，浏览器/Node 都可直接调用，便于回归验证）。
 *
 * 字段含义：
 *   hp/mp        基地生命上限 / 魔力上限（mp 恒为 0：heroSkills.getMpMax() 已含 MP 天赋）
 *   globalAtkPct/globalHpPct  全卡牌 攻击/生命 永久百分比（战意/强壮/杀戮/耐久训练）
 *   lowBaseAtkPct / lowBaseDamageReductionPct  基地血量 <100 时的攻击加成 / 受伤减免（破釜沉舟 / 坚韧不屈）
 *   scarecrowAtkPct / dandelionHpPct / dandelionHealPct  稻草人系攻击 / 蒲公英系生命 / 蒲公英系治疗（战神祝福 / 天使之赐）
 * 兼容别名：atkPct = globalAtkPct，hpPct = globalHpPct。
 */
export function calculateTalentBonus(unlockedTalents) {
  const out = {
    hp: 0,
    // heroSkills.getMpMax() 已经把 MP 天赋计入 heroMpMax；这里必须为 0，避免 BattleEngine 再加一次。
    mp: 0,
    globalAtkPct: 0,
    globalHpPct: 0,
    lowBaseAtkPct: 0,
    lowBaseDamageReductionPct: 0,
    sacredBody: false,
    sacredBodyAtk: 0,
    scarecrowAtkPct: 0,
    dandelionHpPct: 0,
    dandelionHealPct: 0,
  };

  try {
    const ids = unlockedTalents ?? new Set();
    for (const id of ids) {
      const node = TALENT_NODE_MAP.get(id);
      if (!node) continue;
      if (id === 'mana_economy') out.manaEconomy = true;
      if (id === 'thunderstorm') out.knowsThunderstorm = true;
      if (id === 'passive_god') {
        out.sacredBody = true;
        out.sacredBodyAtk = 1;
      }
      out.hp += finite(node.hpBonus);

      if (id === 'passive_gamble') {
        out.lowBaseAtkPct += finite(node.cardAtkPct);
        continue;
      }
      if (id === 'passive_tough') {
        out.lowBaseDamageReductionPct += finite(node.damageReductionPct);
        continue;
      }
      if (id === 'passive_war') {
        out.scarecrowAtkPct += finite(node.cardAtkPct);
        continue;
      }
      if (id === 'passive_gift') {
        out.dandelionHpPct += finite(node.cardHpPct);
        // 描述明确为“蒲公英系治疗效果 +50%”。
        out.dandelionHealPct += 50;
        continue;
      }

      out.globalAtkPct += finite(node.cardAtkPct);
      out.globalHpPct += finite(node.cardHpPct);
    }
  } catch {
    // 天赋异常不能阻止进入战斗。
  }

  // 兼容仍读取旧字段的模块，但这里只暴露真正的“全局”部分。
  out.atkPct = out.globalAtkPct;
  out.hpPct = out.globalHpPct;
  return out;
}

export const TALENT_NODE_MAP = new Map(TALENT_NODES.map((node) => [node.id, node]));
export const TALENT_SKILL_IDS = new Set(TALENT_NODES.map((node) => node.skillId).filter(Boolean));

export function getTalentPointBudget(playerLevel) {
  return Math.max(1, Math.min(50, Number(playerLevel) || 1));
}
