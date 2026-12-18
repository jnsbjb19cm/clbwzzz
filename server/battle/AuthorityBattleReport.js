import { bindBattleCards } from '../domain/bindBattleCards.js';
import craftRules from '../../src/data/craftRules.json' with { type: 'json' };
import craftMaterials from '../../src/data/craftMaterials.json' with { type: 'json' };
import { rollCardDna } from '../../src/core/CardDna.js';
import { BATTLE_LOOT_DROP_CAP, normalDropChanceForQuality } from '../../src/battle/BattleConfig.js';
import { grantPlayerExp } from '../../src/core/PlayerProgression.js';
import { settlePveStageForPlayer } from './PveStageSettlement20260911.js';
import { recordAdventureBossClear } from '../domain/AdventureAccess.js';

function rollUpgradeMaterial(maxTier = 1, rng = Math.random) {
  const tier = 1 + Math.floor(rng() * Math.max(1, Math.min(4, Math.floor(maxTier))));
  const material = craftMaterials.levels.find(row => row.level === tier) ?? craftMaterials.levels[0];
  const roll = rng();
  // 2026-12-17 PVP/BOSS fixed material table: parchment27 / gem53 / powder10 / DNA5 / charm3 / clover2.
  if (roll < 0.27) return material.parchment;
  if (roll < 0.80) return material.gem;
  if (roll < 0.90) return 10000 + tier;
  if (roll < 0.95) return material.dna;
  if (roll < 0.98) return material.charm;
  return craftRules.cloverBonus.itemBaseId + tier;
}

export function attachBattleReport(battle, room) {
  const rows = [...room.members.values()].map(member => ({
    userId: Number(member.userId), nickname: member.nickname,
    team: member.team, level: Number(member.level) || 1,
    isBot: Boolean(member.isBot), kills: 0, losses: 0, score: 0,
    honor: 0, exp: 0, items: [],
  }));
  battle.carriedCards = new Map();
  battle.startDeckNumbers = new Map([...room.members.values()].map(m => [Number(m.userId), Number(m.selectedDeckNo) || 0]));
  const byId = new Map(rows.map(row => [row.userId, row]));
  const report = battle.battleReport = {
    status: 'playing', mode: room.mode, winner: null, rows,
    // 2026-09-11：PVE 联机也由服务端结算（金币/经验/首通/功勋/掉落），与单机冒险同一套规则。
    // PVP 仍保留「不对等战斗无奖励」规则；BOSS 照旧。
    rewardsEnabled: room.mode === 'pve' || room.mode === 'boss' || (room.mode === 'pvp' && !room.allowUnbalanced),
    bossName: battle.bossInfo?.name ?? null,
    stageName: String(battle.engine?.stage?.stage_name ?? '') || null,
  };
  const engine = battle.engine;
  const previousHit = engine.applyCardHit;
  engine.applyCardHit = function (attacker, victim, ...args) {
    const prior = victim?.__lastDamageOwner;
    const hp = victim?.hp;
    if (victim) victim.__lastDamageOwner = Number(attacker?.pvpOwnerUserId) || null;
    const result = previousHit.call(this, attacker, victim, ...args);
    if (victim?.alive && victim.hp >= hp) victim.__lastDamageOwner = prior;
    return result;
  };
  const previousDeath = engine.onUnitDeath;
  engine.onUnitDeath = function (unit, ...args) {
    const result = previousDeath.call(this, unit, ...args);
    if (!unit || unit.alive || !unit._deathResolved || unit.__reportDeathCounted || unit.pvpNeutral) return result;
    unit.__reportDeathCounted = true;
    const owner = byId.get(Number(unit.pvpOwnerUserId));
    const killer = byId.get(Number(battle.__reportSkillCaster || engine.__pvpActiveSkillOwnerUserId || unit.__lastDamageOwner));
    if (owner) owner.losses += 1;
    if (killer && killer !== owner && (!owner || owner.team !== killer.team)) killer.kills += 1;
    return result;
  };
  const skillMethod = room.mode === 'pvp' ? 'applySkillCast' : 'applyPlayerSkill';
  const previousSkill = battle[skillMethod];
  battle[skillMethod] = function (cast, ...args) {
    const prior = this.__reportSkillCaster;
    this.__reportSkillCaster = cast.userId;
    try { return previousSkill.call(this, cast, ...args); }
    finally { this.__reportSkillCaster = prior; }
  };
  if (room.mode !== 'pvp') return;
  // 掉落归属在生成时锁定；点击拾取和自动拾取只确认收取，不重复增加奖励。
  battle.collectLootDrop = function (userId, dropId) {
    const drop = this.engine.lootDrops.find(drop => Number(drop.id) === Number(dropId));
    if (!drop || Number(drop.recipientUserId) !== Number(userId) || Number(userId) <= 0) throw new Error('该掉落不属于你');
    if (!drop.collected) {
      drop.collected = true;
      drop.collectedAt = this.engine.time;
    }
    return { ...drop };
  };
  const previousTick = battle.tick;
  battle.tick = function (...args) {
    const result = previousTick.apply(this, args);
    for (const drop of this.engine.lootDrops) {
      if (!drop.collected && (this.engine.time - drop.createdAt >= 5 || this.status !== 'playing')) {
        this.collectLootDrop(drop.recipientUserId, drop.id);
      }
    }
    return result;
  };
  // 死亡掉落按归属队伍分配给真人；双方均可掉落，不能掉给负数人机账户。
  engine.rollDeathDrop = function (unit) {
    if (!report.rewardsEnabled || !unit || unit._lootRolled || unit.pvpNeutral) return null;
    unit._lootRolled = true;
    if ((this.lootDrops?.length || 0) >= BATTLE_LOOT_DROP_CAP) return null;
    const owner = byId.get(Number(unit.pvpOwnerUserId));
    if (!owner) return null;
    const recipients = rows.filter(row => row.team !== owner.team && row.userId > 0 && !row.isBot);
    if (!recipients.length) return null;
    const level = Math.max(1, Math.min(5, Number(unit.quality) || 1));
    const dnaId = rollCardDna(() => this.rng());
    if (!dnaId && this.rng() >= normalDropChanceForQuality(level)) return null;
    const killerId = Number(battle.__reportSkillCaster || unit.__lastDamageOwner);
    const eligible = recipients.filter(row => row.items.reduce((n, item) => n + item.count, 0) < 5);
    const recipient = eligible.find(row => row.userId === killerId) ?? eligible[(this._lootDropSeq || 0) % eligible.length];
    if (!recipient) return null;
    const itemId = dnaId ?? rollUpgradeMaterial(level, () => this.rng());
    const existing = recipient.items.find(item => item.itemId === itemId);
    if (existing) existing.count += 1;
    else recipient.items.push({ itemId, count: 1 });
    const drop = {
      id: ++this._lootDropSeq, itemId, count: 1,
      lane: Math.max(0, Math.min(4, Math.floor(unit.lane))),
      col: Math.max(0, Math.min(11, Number(unit.col))),
      sourceUid: unit.uid, sourceCardId: unit.cardId, createdAt: this.time,
      recipientUserId: recipient.userId, recipientNickname: recipient.nickname, rewardTeam: recipient.team,
    };
    this.lootDrops.push(drop);
    return drop;
  };
}

export async function settleBattleReport(conn, battle) {
  const report = battle.battleReport;
  for (const row of report.rows) {
    if (!row.isBot && row.userId > 0) {
      await bindBattleCards(conn,row.userId,battle.carriedCards?.get(row.userId),battle.startDeckNumbers?.get(row.userId));
    }
  }
  const rows = report.rows.map(row => ({ ...row, items: row.items.map(item => ({ ...item })) }));

  // 2026-09-11：PVE 联机走冒险结算（金币/经验/首通/功勋/掉落，每人一份），
  // 不再套用 PVP/BOSS 的经验功勋公式。
  if (report.mode === 'pve') {
    const stage = battle.engine?.stage ?? null;
    const durationMs = Math.max(0, Math.round((Number(battle.engine?.time) || 0) * 1000));
    const drops = (battle.engine?.lootDrops ?? [])
      .map((drop) => ({ itemId: Number(drop?.itemId), count: Number(drop?.count) || 1 }))
      .filter((drop) => Number.isInteger(drop.itemId) && drop.itemId > 0);
    const won = battle.winner === 'blue';
    for (const row of rows) {
      row.score = won ? 100 : 0;
      if (!report.rewardsEnabled || row.userId <= 0 || row.isBot) continue;
      const summary = await settlePveStageForPlayer(conn, row.userId, {
        stageId: stage?.stage_id, stage, won, durationMs, drops,
      });
      row.exp = summary.exp;
      row.gold = summary.gold;
      row.honor = summary.honor;
      row.items = summary.items;
      row.level = summary.level;
      row.firstClear = summary.firstClear;
    }
    return { ...report, status: 'settled', winner: battle.winner, rows };
  }

  for (const row of rows) {
    const won = row.team === battle.winner;
    if (won && report.mode === 'boss' && report.rewardsEnabled && row.userId > 0 && !row.isBot) {
      await recordAdventureBossClear(conn, row.userId, battle.bossInfo?.id);
    }
    row.score = row.kills * 10 + (won ? 100 : 0);
    if (!report.rewardsEnabled || row.userId <= 0 || row.isBot) continue;
    const profile = await conn.get('SELECT level, exp FROM player_profiles WHERE user_id=?', [row.userId]);
    if (!profile) throw new Error('结算玩家资料不存在');
    row.level = Number(profile.level) || 1;
    // 保留原有每场结算材料奖励，并额外发放对局中实际分配的掉落。
    const tier = report.mode === 'boss'
      ? ({ '简单': 1, '普通': 2, '困难': 4 }[battle.difficulty] || 1)
      : Math.max(1, Math.min(4, Math.ceil(row.level / 10)));
    if (report.mode === 'boss') {
      for (const drop of battle.engine?.lootDrops ?? []) {
        if (drop.recipientUserId && Number(drop.recipientUserId) !== row.userId) continue;
        const id = Number(drop.itemId);
        if (!Number.isInteger(id) || id <= 0) continue;
        const count = Math.max(1, Math.floor(Number(drop.count) || 1));
        const item = row.items.find(entry => entry.itemId === id);
        if (item) item.count += count;
        else row.items.push({ itemId: id, count });
      }
    }
    // PVP: win always grants fixed material, loss 50%; kill drops are retained separately.
    const fixedMaterialChance = report.mode === 'pvp' ? (won ? 1 : 0.5) : 1;
    if (fixedMaterialChance >= 1 || Math.random() < fixedMaterialChance) {
      const itemId = rollUpgradeMaterial(tier);
      const existing = row.items.find(item => item.itemId === itemId);
      if (existing) existing.count += 1;
      else row.items.push({ itemId, count: 1 });
    }
    row.exp = report.mode === 'pvp' ? (won ? 1000 : 300) : (won ? 1000 : 500);
    row.honor = won ? 20 : 5;
    const progress = { level: row.level, exp: Number(profile.exp) || 0 };
    grantPlayerExp(progress, row.exp);
    await conn.run('UPDATE player_profiles SET level=?, exp=?, honor=honor+?, updated_at=CURRENT_TIMESTAMP WHERE user_id=?',
      [progress.level, progress.exp, row.honor, row.userId]);
    for (const item of row.items) {
      const owned = await conn.get('SELECT count FROM player_items WHERE user_id=? AND item_id=? AND is_bound=0', [row.userId, item.itemId]);
      if (owned) await conn.run('UPDATE player_items SET count=count+? WHERE user_id=? AND item_id=? AND is_bound=0', [item.count, row.userId, item.itemId]);
      else await conn.run('INSERT INTO player_items(user_id,item_id,count,is_bound) VALUES(?,?,?,0)', [row.userId, item.itemId, item.count]);
    }
  }
  // 调用者只在事务提交成功后发布此结果，防止界面显示未到账奖励。
  return { ...report, status: 'settled', winner: battle.winner, rows };
}
