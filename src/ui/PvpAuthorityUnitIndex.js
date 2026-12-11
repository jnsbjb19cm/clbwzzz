// Each accepted world snapshot replaces engine.units. Share the lookup across
// animation, movement and sound handlers processing that same world.
const indices = new WeakMap();

export function authorityUnitIndex(view, snapshot) {
  const units = view.engine?.units;
  const previous = indices.get(view);
  if (previous && previous.snapshot === snapshot && previous.units === units
    && previous.length === units?.length) return previous.byId;
  const byId = new Map();
  for (const unit of units ?? []) byId.set(Number(unit.uid), unit);
  indices.set(view, {snapshot, units, length:units?.length, byId});
  return byId;
}
