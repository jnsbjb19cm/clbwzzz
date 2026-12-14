export function projectileVisualSize(projectile, animated = false) {
  const sourceRes = Number(projectile?.sourceRes);
  if (sourceRes === 72) return animated ? 48 : 44;
  if ([17, 20, 54, 70, 82].includes(sourceRes)) return animated ? 44 : 42;
  if (sourceRes === 118 && projectile?.trajectory === 'straight') return animated ? 42 : 40;
  if (projectile?.trajectory === 'parabola') return animated ? 30 : 28;
  return animated ? 24 : 22;
}
