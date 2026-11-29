// Deterministic import of user-approved original video frames and existing Anna art. No API calls.
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
const out='output/frost-mage-video-20261117',root='assets/sprites';
await fs.mkdir(path.join(out,'original'),{recursive:true});
for(const file of ['unit_anim/77.json','cards/77.png','units/77.png']){
 try{await fs.copyFile(path.join(root,file),path.join(out,'original',file.replaceAll('/','-')),fs.constants.COPYFILE_EXCL);}
 catch(e){if(e.code!=='EEXIST')throw e;}
}
const meta=JSON.parse(await fs.readFile(path.join(out,'77.json'),'utf8'));
if(meta.source!=='video-20261117-original-anna')throw new Error('Unexpected source');
for(const file of Object.values(meta.stateSheets))await fs.copyFile(path.join(out,file),path.join(root,'unit_anim',file));
await fs.copyFile(path.join(out,'77.json'),path.join(root,'unit_anim/77.json'));
const art=await sharp('assets/adventure-reset/anna.png').trim().resize(202,226,{fit:'inside'}).png().toBuffer();
const {width,height}=await sharp(art).metadata();
const cover=await sharp({create:{width:224,height:242,channels:4,background:'#00000000'}}).composite([{input:art,left:Math.round((224-width)/2),top:Math.round((242-height)/2)}]).png().toBuffer();
for(const file of [path.join(out,'cover-anna.png'),path.join(root,'cards/77.png'),path.join(root,'units/77.png')])await fs.writeFile(file,cover);
console.log('Imported 33 idle / 48 attack original frames; Anna cover; backups in '+out+'/original');
