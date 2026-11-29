/** One full damage pulse per elapsed second, including the final lifetime tick. */
export function consumeFieldDamageTicks(field, now) {
  if (!Number.isFinite(field.nextDamageAt)) field.nextDamageAt = now + 1;
  const end = Math.min(now, field.until);
  const count = Math.max(0, Math.floor(end - field.nextDamageAt + 1e-7) + 1);
  field.nextDamageAt += count;
  return count;
}
