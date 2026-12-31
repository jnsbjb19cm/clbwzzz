import fs from 'node:fs';
import {makePreview} from './preview.mjs';
import assert from 'node:assert/strict';
import {createCanvas,loadImage} from '@napi-rs/canvas';
import sharp from 'sharp';
import {XMLParser} from 'fast-xml-parser';
import {cutouts} from './forest.mjs';
import {pose,clips,impact,names} from './motion.mjs';
const lab='artifacts/card-lab',dir='assets/sprites',animDir=dir+'/unit_anim',W=384,H=292,X=W/2,Y=247;
for(const folder of [lab,lab+'/forest/unit_anim',animDir,dir+'/cards',dir+'/units'])fs.mkdirSync(folder,{recursive:true});
const save=(name,buf)=>fs.writeFileSync(name,buf);
const png=c=>c.toBuffer('image/png');
const round=n=>Math.round(n*1000)/1000;
const props=o=>Object.entries(o).map(([k,v])=>k+'="'+v+'"').join(' ');
const transform=(m,x=0,y=0)=>'<transform '+props({x:round(m.x),y:round(m.y),skX:round(m.a),skY:round(m.a),scX:round(m.sx),scY:round(m.sy),pX:x,pY:y})+'/>';
const identity={a:0,x:0,y:0,sx:1,sy:1};
function compose(bones,local){
  const world={};
  for(const {name,parent} of bones){
    const b=local[name],p=world[parent]||identity,rad=p.a*Math.PI/180;
    const c=Math.cos(rad),s=Math.sin(rad);
    world[name]={x:p.x+b.x*c*p.sx-b.y*s*p.sy,y:p.y+b.x*s*p.sx+b.y*c*p.sy,a:p.a+b.a,sx:p.sx*b.sx,sy:p.sy*b.sy,alpha:b.alpha};
    assert(Object.values(world[name]).every(Number.isFinite),name);
  }
  return world;
}
function bounds({data,width,height}){
  let left=width,top=height,right=-1,bottom=-1,opaque=0;
  for(let i=3;i<data.length;i+=4)if(data[i]>1){
    const x=(i>>2)%width,y=Math.floor((i>>2)/width);
    left=Math.min(x,left);top=Math.min(y,top);right=Math.max(x,right);bottom=Math.max(y,bottom);opaque++;
  }
  return {left,top,right,bottom,opaque};
}
const frames={},metaById={};
for(const id of [129,130,131]){
  const base=lab+'/forest/MC'+id;
  fs.mkdirSync(base+'/parts',{recursive:true});
  const bones=cutouts(id),layers=bones.filter(b=>b.art).sort((a,b)=>a.z-b.z);
  let ax=2,ay=2,row=0;
  const atlas=createCanvas(1024,1024),ctx=atlas.getContext('2d');
  for(const b of layers){
    const cut=Array.isArray(b.art);
    const [left,top,width,height,displayW,pivotX,pivotY]=cut?b.art:[];
    const source=cut?sharp('scripts/card-lab/forest-kit.png').extract({left,top,width,height}).resize(displayW*2):sharp(Buffer.from(b.art)).trim({threshold:1});
    const image=await source.png().toBuffer({resolveWithObject:true});
    const im=await loadImage(image.data);
    b.px=180+image.info.trimOffsetLeft/2;b.py=180+image.info.trimOffsetTop/2;
    b.w=im.width/2;b.h=im.height/2;
    if(cut){b.px=b.w*pivotX;b.py=b.h*pivotY;}
    b.image=im;
    save(base+'/parts/'+b.name+'.png', image.data);
    const w=Math.ceil(b.w),h=Math.ceil(b.h);
    if(ax+w>1022){ax=2;ay+=row+4;row=0;}
    b.rect={name:'MC'+id+'_'+b.name,x:ax,y:ay,width:w,height:h};
    ctx.drawImage(im,ax,ay,b.w,b.h);row=Math.max(row,h);ax+=w+4;
    assert(ay+h<1024);
  }
  const atlasName='MC'+id+'_tex';
  save(base+'/'+atlasName+'.png',await sharp(png(atlas)).extract({left:0,top:0,width:1024,height:ay+row+2}).png().toBuffer());
  save(base+'/'+atlasName+'.xml','<TextureAtlas name="MC'+id+'" imagePath="'+atlasName+'.png">\n'+layers.map(b=>'<SubTexture '+props(b.rect)+'/>').join('\n')+'\n</TextureAtlas>');
  const rest=compose(bones,pose(id,'default',0));
  let xml='<dragonBones version="2.3" frameRate="24" name="MC'+id+'" isGlobal="1">\n<armature name="MC'+id+'">\n';
  for(const b of bones)xml+='<bone name="'+b.name+'"'+(b.parent?' parent="'+b.parent+'"':'')+'>'+transform(rest[b.name])+'</bone>\n';
  xml+='<skin name="">\n';
  for(const b of layers)xml+='<slot name="'+b.name+'" parent="'+b.name+'" z="'+b.z+'"><display name="'+b.rect.name+'" type="image">'+transform(identity,b.px,b.py)+'</display></slot>\n';
  xml+='</skin>\n';
  const count=Object.values(clips(id)).reduce((a,b)=>a+b,0),sheet=createCanvas(W*10,H*Math.ceil(count/10));
  const meta=metaById[id]={res:id,frameW:W,frameH:H,drawFootY:{},footOpaqueInset:0,scaleBoost:1.04,usePerFrameBounds:false,flying:false,hasSkeletonShadow:false,hpAnims:[],attackHpAnims:[],animations:{}};
  const jointKeys={};
  frames[id]={};
  let i=0;
  for(const [name,n] of Object.entries(clips(id))){
    const loop=['default','moving'].includes(name);
    meta.drawFootY[name]=Y/H;
    const anim=meta.animations[name]={frameRate:24,loop,frames:[]};
    if(name==='attacking')anim.releaseFrame=impact[id];
    const keys=[];
    jointKeys[name]=[];frames[id][name]=[];
    for(let f=0;f<n;f++,i++){
      const local=pose(id,name,f),key=compose(bones,local);keys.push(key);
      jointKeys[name].push(bones.map(({name})=>Object.values(local[name]).map(round)));
      const c=createCanvas(W,H),g=c.getContext('2d');
      for(const b of layers){
        const t=key[b.name];
        g.save();g.translate(X+t.x,Y+t.y);g.rotate(t.a*Math.PI/180);g.scale(t.sx,t.sy);g.globalAlpha=t.alpha;
        g.drawImage(b.image,-b.px,-b.py,b.w,b.h);g.restore();
      }
      const box=bounds(g.getImageData(0,0,W,H));
      assert(box.left>1&&box.right<W-2&&box.top>1&&box.bottom<H-2&&box.opaque>500,JSON.stringify([id,name,f,box]));
      const x=i%10*W,y=Math.floor(i/10)*H;
      sheet.getContext('2d').drawImage(c,x,y);
      anim.frames.push({x,y,w:W,h:H,bounds:box});
      frames[id][name].push(c);
    }
    xml+='<animation name="'+name+'" duration="'+n+'" loop="'+(loop?0:1)+'" fadeInTime="0" scale="1">\n';
    for(const b of bones){
      xml+='<timeline name="'+b.name+'" scale="1" offset="0">\n';
      for(const key of keys){
        const k=key[b.name];
        xml+='<frame duration="1" z="'+b.z+'" displayIndex="0">'+transform(k)+(k.alpha===1?'':'<colorTransform aM="'+round(k.alpha*100)+'" rM="100" gM="100" bM="100"/>')+'</frame>\n';
      }
      xml+='</timeline>\n';
    }
    xml+='</animation>\n';
  }
  xml+='</armature>\n</dragonBones>';
  const arm=new XMLParser({ignoreAttributes:false,attributeNamePrefix:''}).parse(xml).dragonBones.armature;
  assert.equal(arm.bone.length,bones.length);
  for(const anim of arm.animation)assert(anim.timeline.every(t=>t.frame.length===+anim.duration));
  save(base+'/MC'+id+'_ske.xml',xml);
  save(base+'/rig.json',JSON.stringify({name:names[id],fps:24,keys:['x','y','rotation','scaleX','scaleY','alpha'],bones:bones.map(({name,parent,z,px,py})=>({name,parent,z,px,py})),clips:jointKeys}));
  const all=[...meta.animations.default.frames,...(meta.animations.moving?.frames||[])].map(f=>f.bounds);
  const l=Math.min(...all.map(b=>b.left)),r=Math.max(...all.map(b=>b.right)),top=Math.min(...all.map(b=>b.top)),bottom=Math.max(...all.map(b=>b.bottom));
  meta.uniformBounds={left:l,top,right:r,bottom,opaque:all[0].opaque};
  meta.scaleBoost=round(Math.max(r-l,bottom-top)/(id===130?147:169));
  const image=png(sheet);
  const metaJson=JSON.stringify(meta,null,2);
  save(lab+'/forest/unit_anim/'+id+'.png',image);
  save(lab+'/forest/unit_anim/'+id+'.json',metaJson);
  // 试作确认后直接发布到运行时目录，unitAnimPlayer 从 assets/sprites/unit_anim 按 res 加载。
  save(animDir+'/'+id+'.png',image);
  save(animDir+'/'+id+'.json',metaJson);
  const still=await sharp(png(frames[id].default[0])).trim({threshold:1}).png().toBuffer();
  save(dir+'/units/'+id+'.png',still);
  const icon=await sharp(still).resize(182,155,{fit:'inside'}).png().toBuffer({resolveWithObject:true});
  save(dir+'/cards/'+id+'.png',await sharp({create:{width:220,height:220,channels:4,background:'#00000000'}}).composite([{input:icon.data,left:Math.round((220-icon.info.width)/2),top:201-icon.info.height}]).png().toBuffer());
  console.log(id,names[id],bones.length,count,meta.uniformBounds);
}

// Contact sheet: rest, wind-up, contact, recovery.
const proof=createCanvas(1280,667),pc=proof.getContext('2d');
for(const [j,id] of [129,130,131].entries()){
  const a=frames[id].attacking;
  for(const [k,f] of [0,impact[id]-5,impact[id],a.length-4].entries()){
    pc.fillStyle=(j+k)%2?'#759493':'#95aba1';pc.fillRect(k*320,j*222,320,222);
    pc.drawImage(a[f],k*320+6,j*222-9,307.2,233.6);
  }
}
save(lab+'/poses.png',png(proof));
await makePreview({lab,metaById,frames,W,H,X,Y});
