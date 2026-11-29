// Source video: 60 fps. 506..575 sway; 576..709 attack; 618 releases the cob.
// Shared by browser, headless battle timing and the deterministic asset importer.
export const CORN_VIDEO_ANIMATION = Object.freeze({
  fps: 60,
  idleFrames: 70,
  attackFrames: 134,
  releaseFrame: 42,
});
