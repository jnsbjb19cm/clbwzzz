import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {createCanvas} from '@napi-rs/canvas';
import {createFrostRig,drawFrostPose} from '../src/battle/FrostMageRig.js';
import {FROST_VIDEO_ANIMATION as time} from '../src/battle/FrostVideoAnimation.js';
import {makeAtlas} from './frost-rig/atlas.mjs';

const dest='assets/sprites/unit_anim', out='artifacts/frost-1227/anna-v8';
await fs.mkdir(out,{recursive:true});
const {texture,atlas,parts}=await makeAtlas();
const w=576,h=384,foot=370,origin=272,zoom=1.24;
const round=n=>Math.round(n*1000)/1000;
const bone=[{name:'ground',transform:{x:origin,y:foot}}],slot=[],skin=[];
function attach(name,parent,part=name,rotation=0,width=1,mirror=false) {
  const {scale,pivot}=parts[part];
  bone.push({name,parent,transform:{x:0,y:0}});
  slot.push({name,parent:name});
  // Correct sleeve thickness across the bone without moving the wrist.
  const angle=rotation*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle);
  skin.push({name,display:[{type:'image',name:part,pivot,transform:{
    x:0,y:0,skX:Math.atan2(s*width,c)*180/Math.PI,skY:Math.atan2(s,c*width)*180/Math.PI,
    scX:(mirror?-scale:scale)*Math.hypot(c*width,s),
    scY:scale*Math.hypot(c,s*width)*(name==='spark'?1.19:1),
  }}]});
}
const deg=180/Math.PI;
const bearing=(x,y)=>Math.atan2(-x,y)*deg;
function arm(side) {
  const width=side==='far'?1.46:1.2;
  attach(side+'Arm','chest','upper',-bearing(48,24),width);
  attach(side+'Elbow',side+'Arm','lower',-bearing(54,15),width);
  if(side==='far') attach('farHand','farElbow','fist',127);
  else attach('nearHand','nearElbow','claw');
}
function hair(side) {
  let parent='head';
  for(let i=0;i<5;i++){
    const name=side+'Hair'+(i||'');
    attach(name,parent,name,-parts[name].angle);
    parent=name;
  }
}
attach('chest','ground','bodice');
attach('head','chest');
attach('nape','head');
arm('far');
attach('hem','ground','drape');
hair('far');
arm('near');
attach('pauldron','chest','mantle');
attach('collar','chest','mantle',0,1,true);
hair('near');
attach('spark','ground');
attach('rays','ground');
// Keep straight locks behind the near forearm. Face and mantle sit over the roots.
const layers=['farArm','farElbow','farHand','nape','collar','chest','hem','farHair','head',
  'nearArm','pauldron','nearHair','nearElbow','nearHand','spark','rays'];
slot.sort((a,b)=>layers.indexOf(a.name.replace(/\d+$/,''))-layers.indexOf(b.name.replace(/\d+$/,'')));

// Source 30 fps crop, sample 295 = tick 0. Follow the recorded landmarks,
// including the different heights of the two wrists. Coordinates are pixels
// relative to the video crop, with +y down. Each row contains:
// tick, head x/y/tilt, waist x/y/lean, near and far shoulder/elbow/wrist x/y
// and claw angle, near and far lock angle, cuff projection.
const keys=[
  [0,149,124,0, 141,215,5, 118,158,101,199,101,235,33, 157,161,176,202,190,234,-40, 2,-5,1],
  [5,171,137,4, 147,217,14, 138,166,102,177,71,199,75, 159,170,128,198,111,230,-12, 16,4,.9],
  [10,174,138,4, 148,218,15, 140,166,105,170,78,174,94, 159,171,122,195,104,229,-6, 18,2,.88],
  [18,175,138,4, 148,218,15, 140,166,104,169,77,174,93, 159,171,122,195,104,229,-6, 17,1,.88],
  [22,158,135,1, 139,217,8, 124,163,103,198,102,227,60, 160,166,170,184,174,201,-33, -7,-34,.94],
  [26,148,132,1, 133,217,2, 113,164,111,204,130,233,35, 154,164,172,182,190,196,-66, -19,-40,.98],
  [28,146,132,0, 132,217,2, 112,164,114,205,134,234,33, 154,164,173,182,192,195,-65, -20,-41,.98],
  [30,131,132,0, 124,216,-3, 106,165,138,198,176,222,20, 146,165,172,167,201,160,-111, -31,-52,1],
  [32,117,132,0, 119,215,-5, 101,165,151,190,205,205,-2, 137,165,174,158,207,146,-143, -53,-69,1],
  [36,117,132,0, 119,215,-5, 101,165,150,190,204,205,0, 137,165,172,159,205,147,-143, -51,-69,1],
  [46,118,132,0, 119,215,-5, 101,165,150,190,204,205,0, 137,165,172,159,205,147,-142, -50,-68,1],
  [58,118,132,0, 119,215,-5, 101,165,150,190,204,205,0, 137,165,172,159,205,147,-142, -49,-67,1],
  [63,118,132,0, 119,215,-5, 101,165,150,190,204,205,0, 137,165,172,159,205,147,-142, -30,-26,1],
  [68,118,132,0, 119,215,-5, 101,165,150,190,204,205,0, 137,165,172,159,205,147,-142, -27,-15,1],
  [73,124,130,0, 124,215,-2, 102,165,146,192,185,209,6, 142,165,176,174,205,169,-129, 5,-9,1],
  [78,126,130,0, 125,215,-2, 104,165,146,193,184,209,7, 143,165,176,174,205,169,-129, 8,-7,1],
  [84,134,128,0, 131,214,1, 109,162,128,203,150,222,23, 148,165,174,187,202,195,-111, 7,-4,1],
  [88,135,128,0, 131,214,1, 110,162,129,203,151,222,24, 148,165,174,187,202,195,-111, 8,-3,1],
  [93,149,124,0, 141,215,5, 118,158,101,199,101,235,33, 157,161,176,202,190,234,-40, 2,-5,1],
  [101,150,123,-1, 141,214,5, 118,157,100,198,99,233,35, 157,160,176,201,192,231,-43, 0,-7,1],
  [113,149,124,0, 141,215,5, 118,158,101,199,101,235,33, 157,161,176,202,190,234,-40, 2,-5,1],
];
function cast(f) {
  let i=1;
  while(keys[i][0]<f)i++;
  const a=keys[i-1],b=keys[i],p=keys[i-2]??a,q=keys[i+1]??b;
  const span=b[0]-a[0],t=(f-a[0])/span;
  return a.map((start,k)=>{
    const end=b[k];
    // Stop at a direction change, so a fast swing never overshoots
    // either adjoining hold or drags it toward the following pose.
    const slope=(end-start)/span;
    const tangent=s=>s*slope>0?span*2*s*slope/(s+slope):0;
    const da=i===1?0:tangent((start-p[k])/(a[0]-p[0]));
    const db=i===keys.length-1?0:tangent((q[k]-end)/(q[0]-b[0]));
    return start+(end-start)*t*t*(3-2*t)+t*(1-t)*((1-t)*da-t*db);
  });
}
function pose(state,f) {
  const attack=state==='attacking';
  const p=attack?cast(f):keys[0].slice();
  const phase=2*Math.PI*f/time.idleFrames;
  if(!attack){
    const lift=1-Math.cos(phase),sway=Math.sin(phase);
    for(const j of [2,5,8,10,12,15,17,19])p[j]-=lift;
    p[3]-=.4*lift;
    p[11]+=2*sway;p[18]+=2*lift;p[19]-=1.5*lift;
    p[13]+=1.7*sway;p[20]-=2*lift;
    p[21]+=sway;p[22]-=1.25*sway;
  }
  // Turn only the open claw towards the robe. Blend out by the windup and
  // back in during recovery, leaving the contact pose and both wrists fixed.
  const rest=attack?Math.max(0,1-f/5,Math.min(1,(f-88)/5)):1;
  p[13]-=8*rest*rest*(3-2*rest);
  const [,hx,hy,tilt,wx,wy,lean]=p;
  const pts={ground:[127,347,0,1/zoom]};
  const place=(name,x,y,angle=0,scale=1,skew=0)=>{pts[name]=[x,y,angle,scale,skew];};
  place('chest',wx,wy,lean);
  place('head',hx,hy,tilt);
  place('nape',hx,hy,tilt);
  // Leaf shear only. Do not tilt the bottom of the robe off the floor.
  place('hem',130,347,0,1,Math.asin((wx-120)/130)*deg);
  place('pauldron',p[7]+2,p[8]-1,lean*.6);
  place('collar',p[14]-1,p[15]+1,lean*.6-9,.77);
  const projected=Math.max(0,Math.min(1,(-p[21]-25)/20));
  for(const [side,i] of [['near',7],['far',14]]){
    const [x,y,ex,ey,tx,ty,angle]=p.slice(i,i+7);
    const segment=(name,x1,y1,x2,y2,length)=>{
      const dx=x2-x1,dy=y2-y1;
      place(side+name,x1,y1,bearing(dx,dy),Math.hypot(dx,dy)/length);
    };
    segment('Arm',x,y,ex,ey,Math.hypot(48,24));
    segment('Elbow',ex,ey,tx,ty,Math.hypot(54,15));
    // The closed fist foreshortens slightly at contact.
    place(side+'Hand',tx,ty,angle,p[23]*(side==='far'?.96-.09*projected:1));
  }
  for(const [side,k] of [['near',21],['far',22]]){
    const near=side==='near',a=tilt/deg;
    const dx=near?-15-5*projected:14,dy=near?-22+7*projected:8;
    let x=hx+dx*Math.cos(a)-dy*Math.sin(a);
    let y=hy+dy*Math.cos(a)+dx*Math.sin(a);
    const len=near?40-projected*3:30-projected*15;
    for(let i=0;i<5;i++){
      const delay=attack?cast(Math.max(0,f-i*.9))[k]:p[k];
      const swing=attack?Math.sin(Math.PI*f/113):Math.sin(phase);
      const curve=near?2-8*projected:-1.4;
      // On release the broad lock passes the near wrist and settles before the elbow drops.
      const angle=p[k]*.68+delay*.32+(i-2)*curve+.7*swing-(near?10*projected:0);
      place(side+'Hair'+(i||''),x,y,angle,len/(near?40:30));
      x-=len*Math.sin(angle/deg);y+=len*Math.cos(angle/deg);
    }
  }
  const flash=attack&&f>=32&&f<=41;
  place('spark',240,178,0,flash&&f<=38?[.72,1.06,1.18,1.21,1.23,1.25,1.27][f-32]:0);
  place('rays',240,178,0,flash&&f>=39?1.02+.025*(f-39):0);
  // Bake the measured screen-space joints into DragonBones parent-local tracks.
  return Object.fromEntries(bone.slice(1).map(({name,parent})=>{
    const [x,y,a,s,skew]=pts[name],[px,py,pa,ps]=pts[parent];
    const c=Math.cos(pa/deg)/ps,t=Math.sin(pa/deg)/ps;
    return [name,[a-pa,(x-px)*c+(y-py)*t,(y-py)*c-(x-px)*t,s/ps,skew]];
  }));
}
const animation=[],animations={};
for(const [name,duration] of [['default',time.idleFrames],['attacking',time.attackFrames]]) {
  const poses=Array.from({length:duration},(_,f)=>pose(name,f));
  animation.push({name,duration,playTimes:name==='default'?0:1,bone:bone.slice(1).map(({name})=>({
    name,rotateFrame:poses.map(p=>({duration:1,rotate:round(p[name][0]),
      ...(name==='hem'?{skew:round(p[name][4])}:{})})),
    translateFrame:poses.map(p=>({duration:1,x:round(p[name][1]),y:round(p[name][2])})),
    scaleFrame:poses.map(p=>({duration:1,x:round(p[name][3]),y:round(p[name][3])})),
  }))});
  animations[name]={frameRate:time.fps,loop:name==='default',frames:poses.map(()=>({x:0,y:0,w,h}))};
}
const skeleton={name:'MC77',version:'5.5',compatibleVersion:'5.5',frameRate:time.fps,
  armature:[{name:'MC77',type:'Armature',frameRate:time.fps,aabb:{x:0,y:0,width:w,height:h},
    bone,slot,skin:[{name:'default',slot:skin}],animation,defaultActions:[{gotoAndPlay:'default'}]}]};
const meta={res:77,source:'frost-rig60',frameW:w,frameH:h,scaleBoost:1.12,
  uniformBounds:{left:168,top:16,right:400,bottom:373},drawFootY:{default:foot/h,attacking:foot/h},
  flying:false,hasSkeletonShadow:false,hpAnims:[],attackHpAnims:[],animations};
const rig=createFrostRig(skeleton,atlas);
const proof=createCanvas(1440,720),pc=proof.getContext('2d');
let idle;
const samples=[0,10,22,26,30,35,46,65,76,86,93,113];
for(const {name,duration} of animation){
  for(let f=0;f<duration;f++){
    const canvas=createCanvas(w,h),ctx=canvas.getContext('2d');
    ctx.imageSmoothingQuality='high';
    drawFrostPose(ctx,rig,texture,name,f);
    const data=ctx.getImageData(0,0,w,h).data;
    let x0=w,x1=0,y0=h,y1=0;
    for(let i=3;i<data.length;i+=4)if(data[i]>64){
      const x=(i>>2)%w,y=Math.floor((i>>2)/w);
      x0=Math.min(x0,x); x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);
    }
    assert.ok(x0>1&&x1<w-2&&y0>1&&Math.abs(y1-foot)<=3,[name,f,x0,x1,y0,y1].join(' '));
    if(name==='default'){
      if(!f)idle=canvas;
      assert.ok(x0>=meta.uniformBounds.left&&x1<=meta.uniformBounds.right);
    }else if(samples.includes(f)){
      const k=samples.indexOf(f),x=k%4*360,y=Math.floor(k/4)*240;
      pc.fillStyle=k%2?'#53795a':'#3e684e';pc.fillRect(x,y,360,240);
      pc.drawImage(canvas,x,y,360,240);
    }
  }
}
await fs.writeFile(out+'/poses.png',proof.toBuffer('image/png'));
await fs.writeFile(out+'/rest.png',idle.toBuffer('image/png'));
if(process.argv.includes('--install')){
  await fs.writeFile(dest+'/77_tex.png',texture.toBuffer('image/png'));
  for(const [file,obj] of [['77_tex',atlas],['77_ske',skeleton],['77',meta]]){
    await fs.writeFile(dest+'/'+file+'.json',JSON.stringify(obj)+'\n');
  }
  for(const [dir,width,height,sx,sy,sw,sh] of [
    ['units',448,484,110,8,347,375],['cards',434,476,209,18,157,172],
  ]){
    const c=createCanvas(width,height),g=c.getContext('2d');
    g.imageSmoothingQuality='high';
    // Draw at the target size so the portrait never magnifies a battle frame.
    g.scale(width/sw,height/sh);
    g.translate(-sx,-sy);
    drawFrostPose(g,rig,texture,'default',0);
    await fs.writeFile('assets/sprites/'+dir+'/77.png',c.toBuffer('image/png'));
  }
}
console.log('MC77',bone.length,'bones',slot.length,'slots',time);
