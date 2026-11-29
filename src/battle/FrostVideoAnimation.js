// Attack: original 60 fps sampled every two frames. Idle: damped 1.6s loop.
// Damage stays instantaneous; idle presentation does not change combat timing.
export const FROST_VIDEO_ANIMATION = Object.freeze({
  fps: 30,
  idleFrames: 48,
  attackFrames: 57,
});
