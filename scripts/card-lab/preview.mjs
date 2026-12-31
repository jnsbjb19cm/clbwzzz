import fs from 'node:fs';
import sharp from 'sharp';
import {createCanvas,GifEncoder,loadImage} from '@napi-rs/canvas';
import {names,impact} from './motion.mjs';

export async function makePreview({lab,metaById,frames,W,H,X,Y}){
  const ids=[129,130,131],data=[];
  for(const id of ids){
    const src=await sharp('artifacts/card-lab/forest/unit_anim/'+id+'.png').webp({quality:92,alphaQuality:100}).toBuffer();
    data.push({name:names[id],id,src:'data:image/webp;base64,'+src.toString('base64'),clips:Object.fromEntries(Object.entries(metaById[id].animations).map(([k,v])=>[k,[v.frames[0].x/W+10*v.frames[0].y/H,v.frames.length]])),impact:impact[id]});
  }
  const forest=await loadImage('assets/battle/background/backforest.png');
  const scene=createCanvas(900,258);
  scene.getContext('2d').drawImage(forest,0,-52,900,507);
  const css='<style>canvas{background-image:url('+scene.toDataURL('image/png')+');background-size:300% 100%}article:nth-child(2) canvas{background-position:50% 0}article:nth-child(3) canvas{background-position:100% 0}</style>';
  const tpl=fs.readFileSync('scripts/card-lab/stage.html','utf8').replace('<main>',css+'<main>');
  fs.writeFileSync(lab+'/preview.html',tpl.replace('/*PACK*/null',()=>JSON.stringify(data)));
  const canvas=createCanvas(900,258),g=canvas.getContext('2d');
  const gif=new GifEncoder(900,258,{repeat:0});
  for(let f=0;f<104;f+=2){
    g.drawImage(scene,0,0);
    for(let j=0;j<3;j++){
      const id=ids[j],x=138+j*300,y=221;
      g.fillStyle='#0e392d88';g.beginPath();g.ellipse(x,y,72,12,0,0,Math.PI*2);g.fill();
      const actor=frames[id];
      const k=f<24?actor.default[f]:f<48?(actor.moving||actor.default)[f-24]:actor.attacking[f-48]||actor.default[f-48-actor.attacking.length];
      const scale=.86;
      g.drawImage(k,x-X*scale,y-Y*scale,W*scale,H*scale);
      const d=f-48-impact[id];
      if(d>=0&&d<8){
        const cx=x+(id===129?144:id===130?56+d*14:108),cy=y-(id===129?37:id===130?64:11);
        if(id===130){g.fillStyle='#b6f657';g.strokeStyle='#284328';g.lineWidth=2;g.beginPath();g.arc(cx,cy,7,0,7);g.fill();g.stroke();}
        else {
          g.save();g.translate(cx,cy);g.globalAlpha=1-d/8;g.strokeStyle='#fffcca';g.lineWidth=3;
          for(let k=0;k<7;k++){g.rotate(6.28/7);g.beginPath();g.moveTo(6+d*2,0);g.lineTo(17+d*2,0);g.stroke();}g.restore();
        }
      }
    }
    if(f===0)fs.writeFileSync(lab+'/still.png',canvas.toBuffer('image/png'));
    gif.addFrame(new Uint8Array(g.getImageData(0,0,900,258).data.buffer),900,258,{delay:f%6===0?90:80});
  }
  fs.writeFileSync(lab+'/attacks.gif',gif.finish());
}
