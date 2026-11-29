import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { CORN_VIDEO_ANIMATION as timing } from '../src/battle/CornVideoAnimation.js';

const root=path.resolve(import.meta.dirname,'..');
const output=path.join(root,'output/corn-video-20261116');
const assets=path.join(root,'assets/sprites/unit_anim');
const metadataPath=path.join(assets,'70.json');
const backup=path.join(output,'70.original.json');
if(!fs.existsSync(backup)) fs.copyFileSync(metadataPath,backup);
const original=JSON.parse(fs.readFileSync(backup,'utf8'));
const extracted=JSON.parse(fs.readFileSync(path.join(output,'frames.json'),'utf8'));
const meta=structuredClone(original);
meta.source='video-20261116-rotoscoped-no-quality-stars';
meta.frameW=meta.frameH=320;
meta.usePerFrameBounds=false;
meta.drawFootY={default:(20+464*595/480)/640,attacking:(20+464*595/480)/640};
meta.animations={};meta.stateSheets={};
for(const [name,state,count] of [['idle','default',timing.idleFrames],['attack','attacking',timing.attackFrames]]){
 const animation=extracted[name];assert.equal(animation.frames.length,count);
 const filename=`70.video-${name}-20261116.png`;
 const image=await sharp(path.join(output,filename)).metadata();
 for(const f of animation.frames){assert.ok(f.x+f.w<=image.width&&f.y+f.h<=image.height);assert.ok(f.bounds.bottom<320);}
 fs.copyFileSync(path.join(output,filename),path.join(assets,filename));
 meta.stateSheets[state]=filename;
 meta.animations[state]={frameRate:timing.fps,frames:animation.frames,loop:state==='default'};
}
meta.animations.attacking.releaseFrame=timing.releaseFrame;
meta.animations.attacking.parabolaReleaseFrame=timing.releaseFrame;
meta.animations.attacking.parabolaReleaseFps=timing.fps;
meta.parabolaReleaseFrame=timing.releaseFrame;
meta.parabolaReleaseFps=timing.fps;
meta.uniformBounds=Object.values(meta.animations).flatMap(a=>a.frames).reduce((b,{bounds:f})=>({
 left:Math.min(b.left,f.left),top:Math.min(b.top,f.top),right:Math.max(b.right,f.right),bottom:Math.max(b.bottom,f.bottom),
}),{left:320,top:320,right:0,bottom:0});
fs.writeFileSync(metadataPath,JSON.stringify(meta,null,2)+'\n');
const template=fs.readFileSync(path.join(root,'scripts/corn-video-preview-20261116.html'),'utf8');
fs.writeFileSync(path.join(output,'comparison.html'),template.replace('/*ANIMATION_DATA*/null',JSON.stringify({original,current:meta})));
console.log(JSON.stringify({source:meta.source,frames:extracted.idle.frames.length+extracted.attack.frames.length,foot:meta.drawFootY,release:timing.releaseFrame/timing.fps,backup},null,2));
