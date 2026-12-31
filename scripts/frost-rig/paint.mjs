import assert from 'node:assert/strict';
import sharp from 'sharp';

// Texture coordinates on the painted sheet. The destination masks still come
// from the recording, so repainting a part cannot move a joint or change reach.
// Pins pair changes of contour (hemline and border trim).
const panels = {
  mantle: [927,459,1171,787],
  upper:  [34,929,368,1151],
  lower:  [448,949,795,1130],
  drape:  [902,32,1185,385, [[0,32],[.69,272],[.693,273],[.96,361],[.98,377],[1,385]]],
  hair:   [961,868,1102,1216],
};

function interpolate(pins,t) {
  const i=pins.findIndex(([a])=>t<=a);
  if(i===0)return pins[0][1];
  if(i<0)return pins.at(-1)[1];
  const [a,b]=pins[i-1],[c,d]=pins[i];
  return b+(t-a)*(d-b)/(c-a);
}

// A scan through the notched silver trim can cross several separate surfaces.
// Register each interval separately, retaining the gap between them.
function scan(width,height,alpha,vertical) {
  const lines=[];
  for(let i=0;i<(vertical?width:height);i++){
    const spans=[];
    for(let j=0;j<(vertical?height:width);j++){
      if((vertical?alpha(i,j):alpha(j,i))<128)continue;
      const last=spans.at(-1);
      if(last&&j<=last[1]+2)last[1]=j;
      else spans.push([j,j]);
    }
    lines.push(spans);
  }
  return lines;
}

function sampleLine(lines,i,count) {
  // At the tip of a narrow prong the next scan line can have one less
  // interval. Use the closest line with the same number of visible surfaces.
  const center=Math.round(i);
  let next;
  for(let d=0;d<lines.length;d++){
    for(const k of [center-d,center+d]){
      const spans=lines[k];
      if(!spans?.length)continue;
      if(!next)next=[k,spans];
      if(spans.length===count)return [k,spans];
    }
    if(next&&d>=6)return next;
  }
  return next;
}

// Smooth the UVs inside the cutout so changes in row width do not create
// seams in fabric folds or a claw. Contours and transparent gaps stay fixed.
function smooth(uv,w,iterations=48) {
  const step=2*w,other=new Float32Array(uv);
  let src=uv,dst=other;
  for(let n=0;n<iterations;n++) {
    for(let p=step;p<src.length-step;p+=2){
      if(!src[p]||!src[p-2]||!src[p+2]||!src[p-step]||!src[p+step])continue;
      for(let i=p;i<=p+1;i++)
        dst[i]=.5*src[i]+.125*(src[i-2]+src[i+2]+src[i-step]+src[i+step]);
    }
    [src,dst]=[dst,src];
  }
}

function sample(paint,width,uv,pixels) {
  for(let p=0;p<uv.length;p+=2) {
    if(!uv[p])continue;
    const x=uv[p],y=uv[p+1],ix=Math.floor(x),iy=Math.floor(y);
    const dx=x-ix,dy=y-iy,i=(iy*width+ix)*4;
    const idx=[i,i+4,i+width*4,i+width*4+4];
    const weights=[(1-dx)*(1-dy),dx*(1-dy),(1-dx)*dy,dx*dy];
    let alpha=0;
    for(let n=0;n<4;n++)alpha+=(weights[n]*=paint[idx[n]+3]);
    if(alpha<1)continue;
    for(let c=0;c<3;c++){
      let v=0;
      for(let n=0;n<4;n++)v+=weights[n]*paint[idx[n]+c];
      pixels[2*p+c]=v/alpha;
    }
  }
}

// Map the painted facets onto the original silhouette, pinning all four
// fingertips and the webs separately. A single horizontal scan would fold
// the texture over itself where a fingertip sweeps back toward the wrist.
function clawUV({width:w,height:h},pixels) {
  const edge=[
    [198,195,43,687],[209,194,156,665],[217,198,265,743],
    [235,204,431,764],[242,207,515,803],[246,211,569,909],
    [235,207,464,854],[228,210,356,840],[232,224,466,936],
    [246,238,536,1136],[233,233,436,1011],[223,225,306,914],
    [233,241,368,1086],[248,248,464,1196],[230,248,297,1103],
    [220,240,228,971],[231,254,253,1120],[244,260,313,1213],
    [222,257,181,1117],[206,239,137,985],[199,213,104,814],
  ];
  const uv=new Float32Array(w*h*2);
  for(let i=0;i<w*h;i++){
    if(!pixels[i*4+3])continue;
    const x=i%w/3+196,y=Math.floor(i/w)/3+190;
    let best=Infinity;
    for(let k=0;k<edge.length;k++){
      const [ax,ay,u,v]=edge[k],[bx,by,s,t]=edge[(k+1)%edge.length];
      const dx=bx-ax,dy=by-ay;
      const f=Math.min(1,Math.max(0,((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy)));
      const d=(ax+dx*f-x)**2+(ay+dy*f-y)**2;
      if(d>=best)continue;
      best=d;
      uv[i*2]=u+(s-u)*f;
      uv[i*2+1]=v+(t-v)*f;
    }
  }
  smooth(uv,w,1350);
  return uv;
}

export async function applyPaint(texture,rects,hairStarts,clawPlate) {
  const {data:costume,info}=await sharp('scripts/frost-rig/anna-77.png').raw().toBuffer({resolveWithObject:true});
  assert.deepEqual([info.width,info.height,info.channels],[1254,1254,4]);
  const g=texture.getContext('2d');
  for(const r of rects){
    if(r.name==='spark'||r.name==='rays')continue;
    const pixels=g.getImageData(r.x,r.y,r.width,r.height);
    if(r.name==='claw'){
      sample(clawPlate,info.width,clawUV(r,pixels.data),pixels.data);
      g.putImageData(pixels,r.x,r.y);
      continue;
    }
    const paint=costume;
    const strand=hairStarts.get(r.name);
    const key=strand?'hair':r.name;
    const [left,top,right,bottom,pins]=panels[key];
    const vertical=['upper','lower','mantle'].includes(key);
    const src=scan(right-left+1,bottom-top+1,(x,y)=>paint[4*((top+y)*info.width+left+x)+3]>=184?255:0,vertical);
    const uv=new Float32Array(r.width*r.height*2);
    const dest=scan(r.width,r.height,(x,y)=>pixels.data[(y*r.width+x)*4+3],vertical);
    const first=dest.findIndex(a=>a.length),last=dest.findLastIndex(a=>a.length);
    assert.ok(first>=0&&last>first,r.name);
    for(let i=0;i<dest.length;i++){
      const target=dest[i];
      if(!target.length)continue;
      const t=strand?(strand.start+i/3-strand.root)/strand.length:(i-first)/(last-first);
      const index=pins?interpolate(pins,t)-(vertical?left:top):t*(src.length-1);
      const [k,source]=sampleLine(src,index,target.length);
      for(const [n,[a,b]] of target.entries()){
        const [u,v]=source[Math.min(n,source.length-1)];
        for(let j=a;j<=b;j++){
          const x=vertical?i:j,y=vertical?j:i;
          const pixel=4*(y*r.width+x);
          if(!pixels.data[pixel+3])continue;
          const f=b>a?(j-a)/(b-a):.5;
          const q=u+(v-u)*f;
          uv[pixel/2]=left+(vertical?k:q);
          uv[pixel/2+1]=top+(vertical?q:k);
        }
      }
    }
    smooth(uv,r.width);
    sample(paint,info.width,uv,pixels.data);
    g.putImageData(pixels,r.x,r.y);
  }
}
