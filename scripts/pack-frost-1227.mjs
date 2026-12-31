// Pack the restored key poses without rescaling. Align each pose by the hem,
// not the bounding box centre (the caster reaches far outside the idle box).
import sharp from 'sharp';
import fs from 'node:fs/promises';
// Preserve the 12-pose reference locally without replacing the live skeleton.
const timing = { fps:30, idleFrames:48, attackFrames:57 };
const root='artifacts/frost-1227/reference', lab='artifacts/frost-1227';
const src=process.argv[2] ?? lab+'/hd.png';
const {width,height,hasAlpha}=await sharp(src).metadata();
if(width!==1410 || height!==1116 || !hasAlpha) throw Error('Expected 1410x1116 transparent restored source');
const file='77.frost-1227.png', w=336, h=360;
const feetX=[152,504,853,1205,152,505,855,1207,152,505,855,1207];
const layers=[], frames=[];
for(let i=0;i<feetX.length;i++) {
  const row=Math.floor(i/4), left=feetX[i]-152, top=[0,365,733][row];
  const input=await sharp(src).extract({left,top,width:w,height:h}).png().toBuffer();
  const x=i%4*w, y=row*h;
  layers.push({input,left:x,top:y});
  const {data}=await sharp(input).raw().toBuffer({resolveWithObject:true});
  const bounds={left:w,top:h,right:0,bottom:0};
  for(let j=0;j<w*h;j++){
    if(data[j*4+3]<48)continue;
    const xx=j%w,yy=Math.floor(j/w);
    bounds.left=Math.min(bounds.left,xx); bounds.right=Math.max(bounds.right,xx);
    bounds.top=Math.min(bounds.top,yy); bounds.bottom=Math.max(bounds.bottom,yy);
  }
  if(bounds.left<2 || bounds.right>=w-2 || bounds.top<2 || Math.abs(bounds.bottom-353)>2)throw Error('Check pose '+i+': '+JSON.stringify(bounds));
  frames.push({x,y,w,h,bounds});
}
const seq=pairs=>pairs.flatMap(([pose,count])=>Array(count).fill(frames[pose]));
const idle=seq([[0,12],[1,24],[0,12]]);
const attack=seq([[0,3],[2,7],[3,5],[4,3],[5,3],[6,5],[7,5],[8,7],[9,5],[10,3],[11,5],[1,3],[0,3]]);
if(idle.length!==timing.idleFrames || attack.length!==timing.attackFrames)throw Error('Timing mismatch');
const meta={
  res:77, source:'frost-1227-restored', frameW:w, frameH:h,
  uniformBounds:{left:48,top:0,right:280,bottom:357},
  drawFootY:{default:354/h,attacking:354/h},footOpaqueInset:0,scaleBoost:1.12,
  usePerFrameBounds:false,flying:false,hasSkeletonShadow:false,hpAnims:[],attackHpAnims:[],
  fullFrameStateSheets:true,stateSheets:{default:file,attacking:file},
  animations:{
    default:{frameRate:timing.fps,loop:true,frames:idle},
    attacking:{frameRate:timing.fps,loop:false,frames:attack}
  },
  provenance:{video:'Desktop 2026.12.27 - 15.55.27.01.mp4',crop:[460,510,480,380],sampleStride:8,
    method:'12 rotoscoped video poses restored with the existing unit artwork as a detail reference'}
};
const atlas=await sharp({create:{width:w*4,height:h*3,channels:4,background:'#00000000'}}).composite(layers).png().toBuffer();
await fs.mkdir(root,{recursive:true});
await fs.writeFile(root+'/'+file,atlas);
await fs.writeFile(root+'/77.json',JSON.stringify(meta)+'\n');
console.log('12 aligned poses,',atlas.length,'bytes,',idle.length,attack.length);
