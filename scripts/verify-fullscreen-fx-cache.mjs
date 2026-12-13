import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const cacheDir = await mkdtemp(path.join(os.tmpdir(), 'battle-fx-'));
const vite = await createServer({ cacheDir, server: { host: '127.0.0.1', port: 0, open: false, hmr: false }, logLevel: 'error' });
let browser;
try {
  await vite.listen();
  browser = await chromium.launch({ channel: 'msedge' });
  const page = await browser.newPage();
  await page.route('**/__fx_regression__', r => r.fulfill({ contentType: 'text/html', body: '<canvas></canvas>' }));
  await page.goto('http://127.0.0.1:' + vite.httpServer.address().port + '/__fx_regression__');
  const result = await page.evaluate(async () => {
    const { skillAnimPlayer: player, drawFullScreenSkillFx } = await import('/src/battle/SkillAnimPlayer.js');
    const ids = [503, 517, 539];
    const ready = await player.preload(ids);
    if (ready.some(pack=>!pack)) throw Error('missing packs '+ids.filter((_,i)=>!ready[i]).join(',')+' '+JSON.stringify(performance.getEntriesByType('resource').filter(x=>x.name.includes('/skill_anim/')).map(x=>[x.name.split('/').at(-1),x.responseStatus, Math.round(x.duration),x.transferSize])));
    const originals = new Map(await Promise.all(ids.map(async id => {
      const url = '/sprites/skill_anim/' + id;
      const sheet = new Image();
      sheet.src = url + '.png';
      const [meta] = await Promise.all([fetch(url + '.json').then(r => r.json()), sheet.decode()]);
      return [id, { meta, sheet }];
    })));
    // Independent oracle: clip the original, unpacked atlas onto the destination.
    const reference = function(ctx, id, x, y, width, height, elapsed, alpha, loop, options) {
      const { meta, sheet } = originals.get(id);
      const index = player.constructor.frameIndexFor(meta, elapsed, { ...options, loop });
      const frame = meta.frames[index];
      const b = meta.drawBounds ?? {left: 0, top: 0, right: frame.w - 1, bottom: frame.h - 1};
      const w = b.right - b.left + 1, h = b.bottom - b.top + 1;
      const scale = (options?.fit === 'contain' ? Math.min : Math.max)(width / w, height / h);
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, width, height);
      ctx.clip();
      ctx.globalAlpha *= alpha;
      ctx.drawImage(sheet, frame.x + b.left, frame.y + b.top, w, h,
        x + (width - w * scale) / 2, y + (height - h * scale) / 2, w * scale, h * scale);
      ctx.restore();
      return true;
    };
    const ctx = document.querySelector('canvas').getContext('2d', { willReadFrequently: true });
    const actualDraw = player.drawCover;
    let maxMeanDifference = 0, painted = 0, allocations = 0;
    const OriginalCanvas = globalThis.OffscreenCanvas;
    globalThis.OffscreenCanvas = class extends OriginalCanvas {
      constructor(...args) { super(...args); allocations++; }
    };
    for (const [width, height] of [[480, 270], [288, 384]]) {
      ctx.canvas.width = width;
      ctx.canvas.height = height;
      const rect = { left: 8, top: 6, width: width - 16, height: height - 12 };
      const render = draw => {
        player.drawCover = draw;
        ctx.fillStyle = '#325426';
        ctx.fillRect(0, 0, width, height);
        for (const [id, time] of [[517, .83], [539, .4], [503, 1.2]]) {
          drawFullScreenSkillFx(ctx, {skillId: id, fullScreen: true, direction: -1}, rect, time, 8);
        }
        player.drawCover(ctx, 517, 10, 12, 100, 140, 1, .8, false, {fit: 'contain', frameIndex: 8});
        return ctx.getImageData(0, 0, width, height).data;
      };
      const actual = render(actualDraw), expected = render(reference);
      let delta = 0;
      for (let i = 0; i < actual.length; i++) {
        delta += Math.abs(actual[i] - expected[i]);
        if (i % 4 === 0 && expected[i] !== 50) painted++;
      }
      maxMeanDifference = Math.max(maxMeanDifference, delta / actual.length);
    }
    globalThis.OffscreenCanvas = OriginalCanvas;
    player.drawCover = actualDraw;
    return { maxMeanDifference, painted, allocations };
  });
  console.log(result);
  assert.ok(result.painted > 1000, 'reference effects must paint visible pixels');
  assert.ok(result.maxMeanDifference < 1, 'cropping and compositing must match original frames');
  assert.equal(result.allocations, 0, 'drawing must not allocate full-screen intermediate canvases');
  const units = await page.evaluate(async () => {
    const {drawFrameRegion} = await import('/src/battle/FramePaintRegion.js');
    const {drawStatusSpriteFrame, spriteStatusFilters} = await import('/src/battle/StatusSpriteFrameCache20261013.js');
    const {loadSharedAssetJson, loadSharedImage} = await import('/src/core/SharedImageAssets20261013.js');
    const ctx = document.querySelector('canvas').getContext('2d');
    ctx.canvas.width=160; ctx.canvas.height=180;
    let requested=0, submitted=0, frames=0, largestDifference=0;
    for (const id of [2,6,58,60,66,67]) {
      const url='/sprites/unit_anim/'+id;
      const [meta,sheet]=await Promise.all([loadSharedAssetJson(url+'.json'),loadSharedImage(url+'.png')]);
      // The independent source has the old full cells in their logical positions.
      const grid = new Image();
      grid.src=url+'.png';
      const [original] = await Promise.all([fetch(url+'.json').then(r=>r.json()),grid.decode()]);
      if (sheet.width*sheet.height >= grid.width*grid.height) throw Error('expected smaller upload');
      for (const [state,animation] of Object.entries(meta.animations)) {
        for (const f of animation.frames) {
          if (!f.paintBounds) throw Error('missing lossless alpha bounds');
          drawFrameRegion(ctx,sheet,f,f.x,f.y,f.w,f.h,0,0,160,180,
            (_ctx,_sheet,_sx,_sy,w,h)=>{submitted+=w*h;});
          requested+=f.w*f.h;
          frames++;
        }
        const index=Math.floor(animation.frames.length/2);
        const f=animation.frames[index];
        for (const mirror of [false,true]) {
          const render=trim=>{
            ctx.setTransform(1,0,0,1,0,0);
            ctx.clearRect(0,0,160,180);
            const frame=trim ? f : original.animations[state].frames[index];
            if(mirror) {
              ctx.setTransform(-1,0,0,1,155,0);
              spriteStatusFilters.set(ctx,'brightness(1.2) sepia(.3)');
            }
            drawFrameRegion(ctx,trim ? sheet : grid,frame,frame.x+1,frame.y+2,f.w-2,f.h-3,-13,3,173,170,drawStatusSpriteFrame);
            spriteStatusFilters.delete(ctx);
            return ctx.getImageData(0,0,160,180).data;
          };
          const before=render(false), after=render(true);
          // Alpha-weighted RGBA ignores invisible RGB variation around soft edges.
          let diff=0;
          for(let i=0;i<before.length;i+=4) {
            diff+=Math.abs(before[i+3]-after[i+3]);
            for(let c=0;c<3;c++) diff+=Math.abs(before[i+c]*before[i+3]-after[i+c]*after[i+3])/255;
          }
          largestDifference=Math.max(largestDifference,diff/before.length);
        }
      }
    }
    return {frames,requested,submitted,largestDifference};
  });
  assert.ok(units.submitted < units.requested*.5);
  assert.ok(units.largestDifference<1, 'unit positions, reflected sprites and status tint must match');
  console.log(units);
  const paged = await page.evaluate(async () => {
    const {unitAnimPlayer} = await import('/src/battle/UnitAnimPlayer.js');
    const {drawFrameRegion} = await import('/src/battle/FramePaintRegion.js');
    await unitAnimPlayer.preload([70,75]);
    const ctx = document.querySelector('canvas').getContext('2d');
    ctx.canvas.width=128;
    ctx.canvas.height=128;
    let samples=0, maxMeanDifference=0;
    for (const id of [70,75]) {
      const pack = unitAnimPlayer.ready.get(String(id));
      const base = '/sprites/unit_anim/';
      const original = await fetch(base+id+'.json').then(r=>r.json());
      for (const [state,animation] of Object.entries(original.animations)) {
        const image = new Image();
        image.src=base+(original.stateSheets?.[state] || id+'.png');
        await image.decode();
        // Include both sides of every corn page boundary and the release pose.
        for(let i=0;i<animation.frames.length;i++) {
          if (i%16!==0 && i%16!==15 && i!==42 && i!==animation.frames.length-1) continue;
          const before=animation.frames[i];
          const source=unitAnimPlayer.resolveFrameSource(pack,state,i,id);
          if (Math.max(source.sheet.width,source.sheet.height)>4096) throw Error('oversized battle texture');
          const render = (sheet,frame) => {
            ctx.fillStyle='#415d38';
            ctx.fillRect(0,0,128,128);
            drawFrameRegion(ctx,sheet,frame,frame.x,frame.y,frame.w,frame.h,0,0,128,128);
            return ctx.getImageData(0,0,128,128).data;
          };
          const a=render(image,before), b=render(source.sheet,source.frame);
          let delta=0;
          for(let c=0;c<a.length;c++) delta+=Math.abs(a[c]-b[c]);
          maxMeanDifference=Math.max(maxMeanDifference,delta/a.length);
          samples++;
        }
      }
    }
    return {samples,maxMeanDifference};
  });
  console.log(paged);
  assert.ok(paged.samples>40 && paged.maxMeanDifference<1,'paged boss and corn poses match source frames');

  const fallback = await page.evaluate(async () => {
    const {loadSharedImage} = await import('/src/core/SharedImageAssets20261013.js');
    const decode = globalThis.createImageBitmap;
    const path = '/sprites/unit_anim/2.png?v=fallback-test';
    globalThis.createImageBitmap = async () => { throw new Error('decoder unavailable'); };
    try {
      const [a,b] = await Promise.all([loadSharedImage(path), loadSharedImage(path)]);
      return {oneDrawable:a===b && a instanceof HTMLImageElement && a.naturalWidth>0,
        requests:performance.getEntriesByType('resource').filter(e=>e.name.includes('2.tight.webp?v=fallback-test')).length};
    } finally { globalThis.createImageBitmap = decode; }
  });
  assert.deepEqual(fallback,{oneDrawable:true,requests:1});
} finally {
  await browser?.close();
  await vite.close();
  await rm(cacheDir, { recursive: true, force: true });
}
