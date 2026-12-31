// Rebuild the original ice eruption, aiming frame and skill icon from the project root.
import { SKILL_PLAYBACK_RATE } from '../src/battle/SkillAnimationConfig.js';
import sharp from 'sharp';
import { writeFile } from 'node:fs/promises';
const base = 'assets/sprites/skill_anim/561', size = 384, count = 30;
const duration = 4, fps = 24;
const sat = x => Math.min(1, Math.max(0, x));
const rise = x => sat(x) ** 2 * (3 - 2 * sat(x));
const defs = `<defs>
 <linearGradient id="core" x1="0" y1="0" x2=".18" y2="1">
  <stop stop-color="#95fcff"/><stop offset=".19" stop-color="#139dff"/>
  <stop offset=".52" stop-color="#0552f2"/><stop offset=".83" stop-color="#052eb9"/><stop offset="1" stop-color="#0589f4"/>
 </linearGradient>
 <linearGradient id="light" x1=".3" x2=".65" y2="1">
  <stop stop-color="#f7ffff"/><stop offset=".25" stop-color="#77eaff"/><stop offset=".61" stop-color="#1e98ff"/><stop offset="1" stop-color="#1043ed"/>
 </linearGradient>
 <linearGradient id="shade" x1=".2" x2="1" y2=".8">
  <stop stop-color="#041580"/><stop offset=".62" stop-color="#0039d0"/><stop offset="1" stop-color="#126dfd"/>
 </linearGradient>
 <radialGradient id="mist"><stop stop-color="white"/><stop offset=".33" stop-color="#acffff"/><stop offset=".67" stop-color="#299bff" stop-opacity=".6"/><stop offset="1" stop-color="#1596ff" stop-opacity="0"/></radialGradient>
 <radialGradient id="icon"><stop stop-color="#4dfaff"/><stop offset=".68" stop-color="#004aaa"/><stop offset="1" stop-color="#031036"/></radialGradient>
 <path id="glint" fill="white" d="M0 -16L2 -2L12 0L2 2L0 16L-2 2L-12 0L-2 -2Z"/>
</defs>`;
// 冰山从同一块地面分段拔起：中间先破冰，左右山脊再向外扩展。
// 每座冰峰依次给出底部 x/y、宽、高、峰尖倾斜量和生长延迟（秒）。
const peaks = [
  [151,334,108,270,-19,.11], [213,334,104,276,-9,.14], [248,334,84,215,-16,.19],
  [110,339,88,202,-7,.22], [278,338,70,162,5,.36],
  [178,341,140,323,-26,0], [140,341,72,202,8,.12],
  [218,336,79,216,-15,.16], [89,346,73,144,6,.34],
  [257,340,80,149,-16,.26], [312,336,62,103,16,.50],
  [50,343,60,98,15,.47], [189,345,74,146,-7,.20],
  [121,348,72,105,11,.36], [230,343,49,82,-8,.36],
  [284,340,57,72,3,.48], [346,336,42,48,-6,.64],
];
function growth(t) {
  return .57*rise(t/.27) + .19*rise((t-.54)/.18) + .24*rise((t-.75)/.26);
}
function peak([x,y,w,h,lean,delay], i, t) {
  const g = growth(t);
  const p = g * rise((t-delay)/.24);
  if (p <= 0) return '';
  const center = 166 + (x-166) * (.32+.68*g);
  const baseY = 344 + (y-344)*g;
  const skew = (lean/w)*100;
  const shine = .14+.72*Math.exp(-(((t-.86)*12-(x-180)/62)**2));
  return `<g transform="translate(${center} ${baseY}) scale(${w/100*(.13+.87*p)} ${h/200*p}) matrix(1 0 ${-skew/200} 1 0 0)">
   <path stroke="#082990" stroke-width="2.5" stroke-linejoin="round" fill="url(#core)" d="M-50 -3L-43 -52L-45 -85L-35 -100L-30 -152L-17 -174L0 -200L30 -158L37 -104L44 -96L43 -63L51 -9L14 2L-24 1Z"/>
   <path fill="url(#shade)" d="M0 -198L-7 -160L-2 -139L-15 -116L-10 -65L-25 -1L-43 -4L-29 -81L-34 -99L-29 -149Z"/>
   <path fill="#146aff" d="M-43 -84L-30 -105L-34 -79L-46 -13ZM-26 -146L-3 -190L-14 -154L-22 -133L-24 -96Z"/>
   <path fill="url(#light)" d="M1 -197L28 -157L35 -108L13 -134L5 -166L-3 -161Z"/>
   <path fill="#092c9d" d="M-1 -165L14 -133L21 -111L32 -102L41 -40L33 -5L24 -70L13 -87L7 -121Z"/>
   <path fill="#4accff" opacity=".75" d="M-5 -148L5 -121L4 -72L-12 -18L-4 -88L-11 -101ZM33 -99L42 -94L42 -58Z"/>
   <path fill="url(#light)" d="M-5 -52L11 -95L27 -53L28 -13L15 -40L10 -80Z"/>
   <path fill="#078bf4" d="M-25 -2L-1 -54L-5 -7L13 -29L19 -1Z"/>
   <path fill="#b1faff" d="M0 -198L25 -155L17 -154ZM-1 -159L13 -136L28 -125L11 -131ZM-30 -109L-25 -147L-22 -130Z"/>
   <path fill="white" opacity="${shine}" d="M-28 -150L-1 -198L-11 -173ZM-5 -59L10 -95L8 -80ZM16 -136L31 -127L23 -143Z"/>
   <path fill="none" stroke="#7fddff" stroke-width="1.25" d="M-45 -78L-32 -100L-27 -145M1 -198L28 -157L32 -126M-11 -16L-3 -51L10 -92"/>
  </g>`;
}
function frame(t, icon=false) {
  const g = growth(t);
  const pieces=[`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="384" height="384">${defs}
  ${icon?'<rect width="384" height="384" fill="url(#icon)"/>':''}
  <g><ellipse cx="${166+22*g}" cy="337" rx="${184*g}" ry="${30*g}" fill="url(#mist)" opacity=".64"/>`];
  peaks.forEach((data,i)=>pieces.push(peak(data,i,t)));
  // 冰屑只在生长阶段溅起，山体长成后保持完整。
  for (let i=0;i<28;i++) {
    const phase=(t-[.04,.56,.76][i%3]-(i%5)*.026)/.32;
    if (phase<0 || phase>1) continue;
    const side=i%2?1:-1;
    const x=166+side*(g*110+phase*32+(i*11)%16);
    const y=338-4*phase*(1-phase)*(20+(i*17)%73);
    pieces.push(`<g transform="translate(${x} ${y}) rotate(${side*phase*140}) scale(${Math.sin(phase*Math.PI)*.68})">
       <path fill="#6cdcff" stroke="#125dde" d="M-6 1L-1 -14L5 -2L2 10Z"/><path fill="#fff" d="M-1 -14L4 -2L-2 2Z"/></g>`);
  }
  return Buffer.from(pieces.join('')+'</g></svg>');
}
// 只存储生长帧，停留阶段复用最终画面。
const frames=[], images=[];
for(let i=0;i<count;i++){
  const x=i%6*size,y=Math.floor(i/6)*size;
  frames.push({x,y,w:size,h:size});
  images.push({input:frame((i+.5)/fps),left:x,top:y});
}
while (frames.length < fps*duration) frames.push(frames[count-1]);
const meta={skillId:561,frameW:size,frameH:size,frameRate:fps/SKILL_PLAYBACK_RATE,duration:duration*SKILL_PLAYBACK_RATE,releaseRatio:0,frames};
await sharp({create:{width:6*size,height:5*size,channels:4,background:'#00000000'}})
  .composite(images).png().toFile(base+'.png');
await writeFile(base+'.json',JSON.stringify(meta,null,2)+'\n');
await sharp(frame(1.25)).png().toFile(base+'.idle.png');
await writeFile(base+'.idle.json',JSON.stringify({...meta,frames:[frames[0]],frameRate:1,duration:1},null,2)+'\n');
await sharp(frame(1.25,true)).resize(128).png().toFile('assets/sprites/cards/561.png');
