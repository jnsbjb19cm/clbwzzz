import { CoopBossBattle } from './CoopBossBattle.js';

const PATCH_FLAG = Symbol.for('clbwzzz.bossPhaseSkillsFinal20261208');

// 50%/25% 血量阈值技能。冰爆术使用 536「凝水成冰!!爆!!」。
export const BOSS_PHASE_SKILLS = Object.freeze({
  boss_dot: Object.freeze([539, 538]),
  boss_gravo: Object.freeze([533, 534]),
  boss_ice: Object.freeze([503, 530, 535, 536]),
  boss_forest: Object.freeze([537, 538, 537]),
});

function phaseSkillsFor(bossId) {
  return BOSS_PHASE_SKILLS[String(bossId || '')] || null;
}

function checkBossPhaseThresholds(battle) {
  if (battle.mode !== 'boss') return;
  const boss = battle.bossUnit;
  if (!boss?.alive || !(boss.maxHp > 0)) return;
  const skills = phaseSkillsFor(battle.bossInfo?.id);
  if (!skills?.length) return;
  boss._phaseThresholdsHit ??= new Set();
  const ratio = Math.max(0, Number(boss.hp) || 0) / Math.max(1, Number(boss.maxHp) || 1);
  for (const threshold of [0.5, 0.25]) {
    if (ratio > threshold + 1e-9 || boss._phaseThresholdsHit.has(threshold)) continue;
    boss._phaseThresholdsHit.add(threshold);
    for (const skillId of skills) battle.castBossSpecial?.(skillId);
  }
}

export function installBossPhaseSkillsFinal() {
  if (globalThis[PATCH_FLAG]) return;
  globalThis[PATCH_FLAG] = true;
  const originalSyncBossHud = CoopBossBattle.prototype.syncBossHud;
  CoopBossBattle.prototype.syncBossHud = function syncBossHudWithPhaseSkills(...args) {
    const result = originalSyncBossHud.apply(this, args);
    checkBossPhaseThresholds(this);
    return result;
  };
}
