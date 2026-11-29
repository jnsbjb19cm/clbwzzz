// User-approved original video integration; does not call an image service.
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import {frostMageHeadPortrait} from './lib/frost-mage-portrait.mjs';
import {FROST_VIDEO_ANIMATION as timing} from '../src/battle/FrostVideoAnimation.js';
const out='output/frost-mage-video-v2-20261117',root='assets/sprites';
const idleOnly=process.argv.includes('--idle-only');
const meta=JSON.parse(await fs.readFile(path.join(out,'77.json'),'utf8'));
if(meta.source!=='video-20261117-v2-original-anna')throw Error('Unexpected video source');
for(const [state,count] of [['default',timing.idleFrames],['attacking',timing.attackFrames]]){
 if(meta.animations[state].frames.length!==count||meta.animations[state].frameRate!==timing.fps)throw Error('Timing mismatch '+state);
 await fs.access(path.join(out,meta.stateSheets[state]));
}
const backup=idleOnly?'original-before-idle-fix':'original';
if(idleOnly){
 const current=JSON.parse(await fs.readFile(path.join(root,'unit_anim/77.json'),'utf8'));
 if(JSON.stringify(current.animations.attacking)!==JSON.stringify(meta.animations.attacking)||current.stateSheets.attacking!==meta.stateSheets.attacking)throw Error('Idle-only import must preserve attack animation');
}
await fs.mkdir(path.join(out,backup),{recursive:true});
for(const file of ['unit_anim/77.json','cards/77.png','units/77.png']){
 try{await fs.copyFile(path.join(root,file),path.join(out,backup,file.replaceAll('/','-')),fs.constants.COPYFILE_EXCL);}
 catch(e){if(e.code!=='EEXIST')throw e;}
}
for(const file of idleOnly?[meta.stateSheets.default]:Object.values(meta.stateSheets))await fs.copyFile(path.join(out,file),path.join(root,'unit_anim',file));
await fs.copyFile(path.join(out,'77.json'),path.join(root,'unit_anim/77.json'));
if(!idleOnly){
const art=await sharp('assets/adventure-reset/anna.png').trim().resize(202,226,{fit:'inside'}).png().toBuffer();
const {width,height}=await sharp(art).metadata();
const cover=await sharp({create:{width:224,height:242,channels:4,background:'#00000000'}}).composite([{input:art,left:Math.round((224-width)/2),top:Math.round((242-height)/2)}]).png().toBuffer();
for(const file of [path.join(out,'cover-anna.png'),path.join(root,'units/77.png')])await fs.writeFile(file,cover);
const head=await frostMageHeadPortrait();
for(const file of [path.join(out,'cover-head.png'),path.join(root,'cards/77.png')])await fs.writeFile(file,head);
}
console.log(`Imported ${timing.idleFrames} stable idle frames; ${idleOnly?'attack and cover untouched':'Anna cover updated'}; backups preserved.`);
