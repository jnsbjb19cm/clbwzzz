import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {getPvpCardDb} from '../server/battle/PvpCardDb.js';
import {BattleUnit} from '../src/battle/BattleUnit.js';
import {getAttackPattern,getCardTraits} from '../src/core/CardTraitRegistry.js';
import {projectileVisualSize} from '../src/battle/ProjectileVisualSize.js';
const read=p=>existsSync(p)?JSON.parse(readFileSync(p,'utf8')):null;
const rows=[];
for(const card of getPvpCardDb().cards.filter(c=>c.id>0&&c.id<500&&!c.isExperienceCard)){
 const unit=new BattleUnit({card,lane:2,col:1,team:'player'}),res=card.spriteRes;
 const bullet=read(`assets/sprites/bullets/anim/${res}.json`);
 const body=read(`assets/sprites/unit_anim/${res}.json`);
 const runtime=read(`assets/sprites/unit_anim/${res}.runtime.json`);
 const ranged=unit.isRanged();
 const direct=[46,77,83,125].includes(card.id);
 const trajectory=[48,92].includes(card.id)?'piercing-range':direct?'instant-target':card.id===58?'all-targets':ranged?(unit.isParabola()?'parabola':'straight'):'melee/support';
 const moving=bullet?.animations?.yidong;
 const impact=bullet?.animations?.baoza;
 const attack=runtime?.animations?.attacking??body?.animations?.attacking;
 const staticBullet=existsSync(`assets/sprites/bullets/${res}.png`);
 const bulletSheet=existsSync(`assets/sprites/bullets/anim/${res}.png`);
 rows.push({id:card.id,name:card.name,res,trajectory,pattern:getAttackPattern(card.id),traits:getCardTraits(card.id),
  attackFrames:attack?.frames?.length??0,bulletFrames:bulletSheet?(moving?.frames?.length??0):0,
  staticBullet,impactFrames:bulletSheet?(impact?.frames?.length??0):0,
  size:ranged&&!direct?projectileVisualSize({sourceRes:res,trajectory:unit.isParabola()?'parabola':'straight'},!!moving):null,
  note:card.id===77?'Original soldier atlas FROST_SEQUENCE at target; no travelling projectile':
   card.id===58?'Global mushroom attack, not an ordinary projectile':direct?'Direct target effect uses original travelling strip':null});
}
writeFileSync('scripts/output/card-animation-audit-20261025.json',JSON.stringify(rows,null,2));
const travelling=rows.filter(r=>['straight','parabola','piercing-range'].includes(r.trajectory));
console.log(JSON.stringify({cards:rows.length,travelling:travelling.length,
 missingProjectileArt:travelling.filter(r=>!r.bulletFrames&&!r.staticBullet).map(r=>({id:r.id,name:r.name,res:r.res})),
 noImpactSequence:travelling.filter(r=>!r.impactFrames).map(r=>({id:r.id,name:r.name,res:r.res})),
 noExportedAttackSequence:rows.filter(r=>!r.attackFrames).map(r=>({id:r.id,name:r.name,res:r.res})),
 special118:rows.find(r=>r.id===118)},null,2));
