import { invalidateSpriteSource } from './StatusSpriteFrameCache20261013.js';

// Small DragonBones 5.5 subset for the mage: rigid image slots, setup pivots
// and dense one-tick rotate/translate/uniform scale tracks. Transforms are parent-local.
const radians = Math.PI / 180;

export function createFrostRig(skeleton, atlas) {
  const arm = skeleton.armature[0];
  const index = new Map(arm.bone.map((b, i) => [b.name, i]));
  const bones = arm.bone.map(b => ({
    parent: index.get(b.parent), x: b.transform.x, y: b.transform.y,
  }));
  const slots = arm.slot.map(slot => {
    const d = arm.skin[0].slot.find(s => s.name === slot.name).display[0];
    const rect = atlas.SubTexture.find(t => t.name === d.name);
    return { rect, parent: index.get(slot.parent), pivot: d.pivot, transform: d.transform };
  });
  const clips = Object.fromEntries(arm.animation.map(clip => {
    const tracks = new Map(clip.bone.map(track => [track.name, track]));
    return [clip.name, arm.bone.map(b => tracks.get(b.name))];
  }));
  return { bones, slots, clips, cache: new Map() };
}

export function drawFrostPose(ctx, rig, texture, state, tick) {
  const tracks = rig.clips[state];
  const world = [];
  for (const [i, bone] of rig.bones.entries()) {
    const parent = world[bone.parent];
    const key = tracks[i]?.translateFrame?.[tick];
    const inherited = parent?.scale ?? 1;
    const x = (bone.x + (key?.x ?? 0)) * inherited, y = (bone.y + (key?.y ?? 0)) * inherited;
    const scale = inherited * (tracks[i]?.scaleFrame?.[tick]?.x ?? 1);
    const rotationKey = tracks[i]?.rotateFrame?.[tick];
    const rotation = (rotationKey?.rotate ?? 0) * radians;
    const angle = rotation + (parent?.angle ?? 0);
    world.push({
      angle, scale, skew: rotationKey?.skew ?? 0, c: Math.cos(angle), s: Math.sin(angle),
      x: parent ? parent.x + x * parent.c - y * parent.s : x,
      y: parent ? parent.y + x * parent.s + y * parent.c : y,
    });
  }
  for (const slot of rig.slots) {
    const { rect: r, transform: t, pivot } = slot;
    const p = world[slot.parent];
    if (!p.scale) continue;
    ctx.save();
    ctx.translate(p.x, p.y);
    const u=p.angle+t.skY*radians, v=p.angle+(t.skX+p.skew)*radians;
    ctx.transform(Math.cos(u),Math.sin(u),-Math.sin(v),Math.cos(v),0,0);
    ctx.scale(t.scX * p.scale, t.scY * p.scale);
    ctx.drawImage(texture, r.x, r.y, r.width, r.height,
      -pivot.x * r.width, -pivot.y * r.height, r.width, r.height);
    ctx.restore();
  }
}

export function frostFrameSource(pack, state, tick) {
  const { rig, meta } = pack;
  const key = state + ':' + tick;
  const cached = rig.cache.get(key);
  if (cached) return cached;
  const { frameW: w, frameH: h } = meta;
  // Bound texture memory when several mages cast at different times.
  let sheet;
  if (rig.cache.size >= 12) {
    const oldest = rig.cache.keys().next().value;
    sheet = rig.cache.get(oldest).sheet;
    rig.cache.delete(oldest);
    invalidateSpriteSource(sheet);
  } else {
    sheet = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(w, h)
      : Object.assign(document.createElement('canvas'), {width: w, height: h});
  }
  const ctx = sheet.getContext('2d');
  ctx.clearRect(0, 0, w, h);
  ctx.imageSmoothingQuality = 'high';
  drawFrostPose(ctx, rig, pack.sheet, state, tick);
  const source = { sheet, frame: { x:0, y:0, w, h }, originX:0, originY:0, packed:false };
  rig.cache.set(key, source);
  return source;
}
