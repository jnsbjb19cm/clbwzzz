import fs from 'node:fs/promises';
import {frostMageHeadPortrait} from './lib/frost-mage-portrait.mjs';
const out='output/frost-mage-video-v2-20261117';
try{await fs.copyFile('assets/sprites/cards/77.png',`${out}/cover-before-head.png`,fs.constants.COPYFILE_EXCL);}
catch(e){if(e.code!=='EEXIST')throw e;}
const cover=await frostMageHeadPortrait();
await fs.writeFile('assets/sprites/cards/77.png',cover);
await fs.writeFile(`${out}/cover-head.png`,cover);
console.log('Head-and-shoulders card portrait installed; unit fallback and animation atlases untouched.');
