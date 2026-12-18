/**
 * 2026-12-18：BOSS 动态待机动画配置（先接入「狂暴的刀牙」）。
 * 单行雪碧图：52 帧 × (252×225)，12fps 循环（约 4.33 秒一轮）；同一张图同时供海底神殿立绘和战斗内 BOSS 使用。
 * assets/sprites/unit_anim/81.png 与 81.json 由该配置驱动。
 */
export const BOSS_IDLE_ANIMATIONS = Object.freeze({
  boss_shark: Object.freeze({
    bossId: 'boss_shark',
    cardId: 81,
    sheet: '/sprites/unit_anim/81.png?v=20261218d',
    frameW: 252,
    frameH: 225,
    frames: 52,
    fps: 12,
    ratio: '252/225',
  }),
});

export function getBossIdleAnimation(bossId) {
  return BOSS_IDLE_ANIMATIONS[String(bossId || '')] || null;
}

export function bossIdleDurationSeconds(anim) {
  return anim && Number(anim.fps) > 0 ? Number(anim.frames) / Number(anim.fps) : 0;
}
