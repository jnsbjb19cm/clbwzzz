import { BattleEngine } from './BattleEngine.js';
import { appendDnaDeathDrop } from '../core/CardDna.js';
import { BATTLE_LOOT_DROP_CAP, normalDropChanceForQuality } from './BattleConfig.js';

const INSTALL_FLAG = Symbol.for('clbwz.battleLootVariety20260908');

const DROP_TYPES = Object.freeze([
  // 2026-12-17：强化粉20%、羊皮纸13%、宝石18%、DNA14%，剩余35%为空落。
  { max: 0.20, kind: 'strengthen-powder', label: '强化粉', itemId: (level) => 10000 + level },
  { max: 0.33, kind: 'craft-material', label: '羊皮纸', itemId: (level) => 50000 + Math.min(4, level) },
  { max: 0.51, kind: 'craft-material', label: '宝石', itemId: (level) => 50010 + Math.min(4, level) },
  { max: 0.65, kind: 'craft-material', label: '卡牌DNA', itemId: (level) => 50030 + Math.min(4, level) },
]);

function chooseDropType(roll) {
  const value = Number.isFinite(Number(roll)) ? Math.max(0, Math.min(0.999999, Number(roll))) : 0;
  return DROP_TYPES.find((entry) => value < entry.max) ?? null;
}

export function installBattleLootVariety20260908() {
  if (globalThis[INSTALL_FLAG]) return;
  globalThis[INSTALL_FLAG] = true;

  function rollDeathDropVariety20260908(unit) {
    if (
      !this.lootEnabled
      || !unit
      || unit._lootRolled
      || unit.team !== 'enemy'
      || unit.pvpNeutral === true
      || unit.bossCommanderOnly === true
      || unit.isBoss === true
      || unit.pvpBoss === true
    ) return null;

    unit._lootRolled = true;
    if ((this.lootDrops?.length || 0) >= BATTLE_LOOT_DROP_CAP) return null;
    const dnaDrop = appendDnaDeathDrop(this, unit);
    const level = Math.max(1, Math.min(5, Math.floor(Number(unit.quality) || 1)));
    // 2026-12-17：敌人品质越高，普通掉落触发概率越低（1~5级：8%/6.5%/5%/3.5%/2%）。
    const chance = normalDropChanceForQuality(level);
    const chanceRoll = Number(this.rng());
    if (!Number.isFinite(chanceRoll) || chanceRoll >= chance) return dnaDrop;

    const type = chooseDropType(this.rng());
    if (!type) return dnaDrop;
    if ((this.lootDrops?.length || 0) >= BATTLE_LOOT_DROP_CAP) return dnaDrop;
    const materialLevel = Math.min(4, level);
    const drop = {
      id: ++this._lootDropSeq,
      itemId: type.itemId(level),
      count: 1,
      kind: type.kind,
      lootType: type.label,
      level: type.kind === 'strengthen-powder' ? level : materialLevel,
      lane: Math.max(0, Math.min(4, Math.floor(Number(unit.lane) || 0))),
      col: Math.max(0, Math.min(11, Number(unit.col) || 0)),
      sourceUid: Number(unit.uid) || 0,
      sourceCardId: Number(unit.cardId) || 0,
      createdAt: Number(this.time) || 0,
    };
    this.lootDrops.push(drop);
    this.pushLog(`[${unit.name}]掉落 ${drop.level}级${type.label}`);
    return drop;
  }

  rollDeathDropVariety20260908.__battleLootVariety20260908 = true;
  BattleEngine.prototype.rollDeathDrop = rollDeathDropVariety20260908;
}
