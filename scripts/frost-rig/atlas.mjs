import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {createCanvas, loadImage, Path2D} from '@napi-rs/canvas';
import {applyPaint} from './paint.mjs';

// The 4 x 3 clean plates are the output of scripts/frost-mage-1227.mjs.
// Record pivots in 480 x 380 video crop space, not in padded atlas pixels.
export async function makeAtlas() {
  const input = 'scripts/frost-rig/recording.png';
  const info = await sharp(input).metadata();
  assert.equal(info.width, 4*288);
  assert.equal(info.height, 3*304);
  const resolution = 3;
  const film = await loadImage(await sharp(input).resize(info.width*resolution)
    .sharpen({sigma:3.4, m1:1.4, m2:2.1, x1:3, y2:18, y3:20}).png().toBuffer());
  const texture = createCanvas(2048,1536);
  const g = texture.getContext('2d');
  const rects = [], parts = {};
  let x=3, y=3, row=0;
  function pack(name,width,height,px,py,scale,paint) {
    if(x+width+3>texture.width){x=3; y+=row+6; row=0;}
    assert.ok(y+height+3<=texture.height,'atlas overflow: '+name);
    rects.push({name,x,y,width,height});
    parts[name]={scale,pivot:{x:px/width, y:py/height}};
    g.save();
    g.translate(x,y);
    g.beginPath(); g.rect(0,0,width,height); g.clip();
    paint(g);
    g.restore();
    x+=width+6;
    row=Math.max(row,height);
  }
  function cut(name,frame,[left,top,w,h],[px,py],path) {
    const s=resolution;
    pack(name,w*s,h*s,(px-left)*s,(py-top)*s,1/s,c=>{
      c.scale(s,s);
      c.translate(-left,-top);
      const contour=new Path2D(path);
      c.clip(contour);
      c.drawImage(film,(frame%4*288+left-4)*s,(Math.floor(frame/4)*304+top-58)*s,w*s,h*s,left,top,w,h);
    });
  }
  // Take the unobscured costume from the extended pose. The waist seam
  // moves with her lean; the lower edge remains anchored to the same tile.
  cut('drape',6,[75,210,112,140],[130,347],
    'M108 214 L135 211 Q140 220 145 224 Q164 243 168 277 Q172 323 184 340 Q168 347 142 342 L111 347 L81 346 L87 305 L81 305 Q75 260 94 227 Z');
  cut('mantle',0,[93,127,36,47],[118,157],
    'M96 130 Q112 144 126 144 L126 167 L118 170 L114 156 Q98 148 96 130Z');
  cut('upper',6,[93,157,70,47],[102,166],
    'M95 163 Q98 158 108 161 L151 179 Q160 188 151 196 Q147 198 142 197 L101 175 Q94 172 95 163Z');
  cut('lower',6,[136,177,78,44],[150,190],
    'M139 191 Q139 182 150 180 L201 194 Q213 198 208 209 Q206 216 196 214 L149 204 Q138 201 139 191Z');
  cut('claw',6,[196,190,58,76],[204,205],
    'M198 195 Q205 192 215 197 L235 204 Q243 205 246 211 Q231 204 228 210 Q232 228 246 238 Q232 236 223 225 Q229 244 248 248 Q233 253 220 240 Q227 252 244 260 Q214 265 206 239 L199 213 Z');
  // Separate overlapping sections keep the same taper and square tips
  // as the two locks in the recording, including the thinner far strand.
  const strands={
    near:[[157,112],[151,146],[144,185],[133,226],[116,269],[101,305]],
    far:[[184,151],[180,179],[180,207],[181,236],[182,265],[183,294]]
  };
  const hairStarts=new Map();
  for(const [side,points] of Object.entries(strands)){
    const contour=side==='near'?
      'M159 106 Q167 111 159 141 Q151 222 111 307 L91 307 Q137 219 149 132 Q152 114 159 106Z':
      'M183 149 L187 149 Q180 193 187 259 L187 294 L177 295 Q175 185 183 149Z';
    for(let i=0;i<5;i++){
      const [ax,ay]=points[i],[bx,by]=points[i+1];
      const name=side+'Hair'+(i||'');
      const root=points[0][1]-6;
      hairStarts.set(name,{start:ay-6,root,length:points.at(-1)[1]-root});
      cut(name,3,[bx-15,ay-6,ax-bx+31,by-ay+11],[ax,ay],contour);
      parts[name].angle=Math.atan2(ax-bx,by-ay)*180/Math.PI;
    }
  }
  const sheet=await loadImage('assets/atlas/soldier.png');
  const entries=JSON.parse(await fs.readFile('src/data/atlas/dyload_soldier.json','utf8')).sprites;
  for(const [key,name] of [['0009','spark'],['0010','rays']]){
    const r=entries.find(s=>s.name==='soldier75-'+key+'.png-mc75');
    pack(name,r.width,r.height,r.width/2,r.height/2,1,c=>{
      c.drawImage(sheet,r.x,r.y,r.width,r.height,0,0,r.width,r.height);
    });
  }
  // These pieces were painted in rig orientation. Keep their native contour and
  // sample the face directly, without projecting it onto the low-res video mask.
  const plates=await sharp('scripts/frost-rig/anna-parts-77.png').ensureAlpha().raw().toBuffer({resolveWithObject:true});
  assert.deepEqual([plates.info.width,plates.info.height,plates.info.channels],[1254,1254,4]);
  for(const [cx,cy] of [[378,386],[478,401]]){
    for(let j=-5;j<=5;j++)for(let i=-5;i<=5;i++){
      const index=4*((cy+j)*plates.info.width+cx+i);
      assert.ok(plates.data[index+1]>190&&plates.data[index+2]>200,'Ice-white eye interior');
    }
  }
  await applyPaint(texture,rects,hairStarts,plates.data);
  // Match the original 357 x 612 costume cell including the padding at
  // the neck and hip. Keep the pivot and the separate hair layers intact.
  const robe=await sharp('scripts/frost-rig/anna-neckline-77.png')
    .extract({left:39,top:53,width:886,height:1547})
    .resize(357,612,{fit:'fill'}).ensureAlpha().raw().toBuffer({resolveWithObject:true});
  function plate(name,[left,top,w,h],[px,py],scale,sheet=plates){
    // Carry the neck under the chin, and round off the wrist behind the cuff.
    const extra=name==='bodice'?44:0;
    pack(name,w,h+extra,px-left,py-top+extra,scale,c=>{
      const block=c.createImageData(w,h+extra);
      for(let j=0;j<h+extra;j++)for(let i=0;i<w;i++){
        const line=extra?Math.round(j-Math.max(0,Math.min(44,(j-25)*.5))):j;
        const neck=extra?Math.max(0,Math.min(1,(100-line)/46)):0;
        let u=left+i-Math.round(neck*(17+.24*(i-177)));
        // Continue the shaded underside of the hair behind the neck to the collar.
        const v=name==='nape'&&j>76?76+Math.round((j-76)*.68):line;
        // Only hair belongs on the rear attachment. The overlapping chin
        // remains on the face plate above the separately moving neckline.
        if(name==='nape' && u>=300 && u<490 && top+v>423 && top+v<543)u=163+Math.floor((u-300)*.51);
        const s=4*((top+v)*sheet.info.width+u),d=4*(j*w+i);
        if(name==='fist'&&left+i<815&&Math.hypot((left+i-819)*1.18,top+j-952)>99)continue;
        const alpha=sheet.data[s+3];
        if(alpha<32)continue;
        block.data.set(sheet.data.subarray(s,s+3),d);
        block.data[d+3]=Math.min(255,(alpha-32)*255/206);
      }
      c.putImageData(block,x,y);
      if(name==='head'){
        // The back lock belongs behind the shoulder, even in a deep windup.
        c.globalCompositeOperation='destination-out';
        c.fill(new Path2D('M0 402 L252 434 Q258 474 296 494 Q306 487 306 458 Q319 483 372 504 L408 516 L432 515 L478 441 L615 416 V576 H0 Z'));
      }
    });
  }
  // Keep the existing wrist, cheek and waist landmarks in recording space.
  // One fist on her left and one open claw on her right, never stacked.
  plate('head',  [12,10,615,576],[385,385],.155);
  plate('nape',  [85,369,459,284],[385,385],.155);
  plate('bodice',[0,0,357,612],[192,442],.166,robe);
  plate('fist',  [660,687,554,436],[788,956],.134);
  const atlas={name:'MC77',imagePath:'77_tex.png',width:texture.width,height:texture.height,SubTexture:rects};
  return {texture,atlas,parts};
}
