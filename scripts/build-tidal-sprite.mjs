// Original water animation. Run from the project root with node scripts/build-tidal-sprite.mjs.
import sharp from 'sharp';
import { writeFile } from 'node:fs/promises';

const W = 480, H = 384, count = 24, columns = 6;
const base = 'assets/sprites/skill_anim/530';
const clamp = x => Math.max(0, Math.min(1, x));
const ease = x => 1 - (1 - clamp(x)) ** 3;
const defs = `<defs>
  <radialGradient id="pool">
    <stop stop-color="#e0ffff" stop-opacity=".8"/><stop offset=".37" stop-color="#00eaff" stop-opacity=".55"/>
    <stop offset=".72" stop-color="#0761ef" stop-opacity=".6"/><stop offset=".91" stop-color="#21faff" stop-opacity=".55"/>
    <stop offset="1" stop-color="#02e8ff" stop-opacity="0"/>
  </radialGradient>
  <linearGradient id="sea" x1="0" x2=".2" y1="0" y2="1">
    <stop stop-color="#fff"/><stop offset=".13" stop-color="#5cfaff"/><stop offset=".34" stop-color="#11b4fc"/>
    <stop offset=".63" stop-color="#1455d8"/><stop offset=".91" stop-color="#03b5fc" stop-opacity=".72"/>
    <stop offset="1" stop-color="#73faff" stop-opacity="0"/>
  </linearGradient>
  <linearGradient id="foam" x2="0" y2="1"><stop stop-color="white"/><stop offset="1" stop-color="#70fdff"/></linearGradient>
  <radialGradient id="pearl" cx=".35" cy=".3"><stop stop-color="white"/><stop offset=".7" stop-color="#9dffff"/><stop offset="1" stop-color="#129bfb"/></radialGradient>
  <path id="spark" d="M0 -18Q1 -1 10 0Q1 1 0 18Q-1 1 -10 0Q-1 -1 0 -18" fill="white"/>
</defs>`;

// A concave face, a breaking lip and separate ribbons of surface foam.
function breaker(t, side) {
  const u = clamp(t - (side > 0 ? 0 : .075));
  const lift = ease((u - .04) / .47) * (1 - ease((u - .55) / .39));
  const roll = ease((u - .34) / .48);
  const width = .57 + .43 * ease(u / .42);
  const x = 240 - side * (214 - 50 * roll);
  return `<g transform="translate(${x} ${310 - 21 * lift}) scale(${side * width} ${.03 + lift * .97}) skewX(${-roll * 14})" opacity="${clamp(lift * 4)}">
    <path fill="url(#sea)" stroke="#52ecff" stroke-width="3" d="M0 0C53 -61 -5 -218 100 -249C148 -266 201 -224 181 -178C166 -140 118 -150 128 -180C154 -159 166 -204 133 -203C82 -202 88 -67 232 -20Q121 45 0 0Z"/>
    <path fill="#063ea9" opacity=".54" d="M14 -12C70 -71 12 -202 101 -230C39 -184 53 -93 64 -57Q45 -26 14 -12M90 -115Q131 -44 211 -24C138 -21 103 -62 90 -115"/>
    <path fill="#44faff" opacity=".83" d="M17 -14C78 -89 19 -191 104 -231C42 -187 92 -68 17 -14M63 -41Q86 -82 76 -151Q110 -53 175 -28C125 -35 101 -58 86 -86Q86 -57 63 -41"/>
    <path fill="url(#foam)" d="M26 -112Q27 -217 76 -245Q72 -256 90 -255Q102 -279 126 -261Q145 -271 151 -254Q174 -259 179 -237Q204 -232 191 -208Q208 -192 185 -185C188 -155 141 -128 121 -166Q113 -182 132 -194Q137 -173 151 -183C172 -201 137 -226 118 -211Q101 -186 86 -204Q67 -195 68 -179Q50 -184 39 -138L40 -170Z"/>
    <path fill="#00b9fa" d="M54 -197Q81 -248 134 -240Q181 -234 178 -192Q165 -237 119 -231L99 -220L104 -232Q73 -223 54 -197"/>
    <path stroke="white" fill="none" stroke-width="3" d="M7 -16C43 -73 17 -133 54 -200M81 -161Q77 -55 196 -21M102 -169Q108 -134 140 -124"/>
    <path fill="#96faff" d="M40 -202Q21 -219 15 -253Q38 -239 40 -202M119 -265Q135 -289 157 -278Q137 -277 119 -265"/>
    ${Array.from({length:18}, (_,j) => `<circle fill="white" cx="${40 + j*8}" cy="${-208 - Math.sin(j*.177)*49 - 11*Math.sin(3*j + t*24)}" r="${1+j%4}"/>`).join('')}
  </g>`;
}

function frame(i) {
  const t = i / (count - 1);
  const radius = .14 + .86 * ease(t / .66);
  const fade = clamp((1-t)*4.4) * clamp((t+.02)*8);
  const bits = [`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="480" height="384" viewBox="0 0 480 384">${defs}
    <g opacity="${fade}"><g transform="translate(240 254) scale(${radius} ${radius*.51})">
    <circle r="240" fill="url(#pool)"/>`];
  for (let j=0; j<10; j++) {
    const r = 46 + 18*j;
    bits.push(`<circle r="${r}" fill="none" stroke="${j%2 ? '#83ffff' : 'white'}" opacity=".83" stroke-width="${2+j%5}"
      stroke-dasharray="${r*.9} 21 ${r*.35} 37" transform="rotate(${j*73 - t*(340-j*21)})"/>`);
  }
  bits.push('</g>', breaker(t,-1), breaker(t,1));
  // A short central impact and a spreading ring, followed by ballistic spray.
  const impact = clamp((t-.39)/.56);
  const peak = Math.sin(impact * Math.PI);
  bits.push(`<g transform="translate(240 286) scale(${.16+.84*ease(impact)} ${peak})" opacity="${peak}">
    <path fill="url(#sea)" d="M-182 22Q-92 -18 -137 -118Q-60 -82 -53 -32Q-43 -119 -80 -197Q-25 -164 -16 -123L8 -256L33 -94Q63 -161 108 -180Q54 -112 66 -44Q89 -91 159 -114Q101 -47 192 19Q-1 96 -182 22Z"/>
    <path fill="url(#foam)" d="M-160 17Q-65 21 -105 -76L-41 -10L-48 -121L-10 -48L6 -214L24 -29L78 -130L49 -8L121 -65Q78 16 157 14Q-3 63 -160 17Z"/>
    <ellipse rx="198" ry="52" fill="none" stroke="white" stroke-width="5"/></g>`);
  for(let j=0; j<94; j++) {
    const a = j*2.39996, start = .02 + (j%11)*.037;
    const f = clamp((t-start)/.64);
    if (f <= 0 || f >= 1) continue;
    const x = 240 + Math.cos(a)*(54+163*f);
    const y = 276 + Math.sin(a)*73*f - 4*f*(1-f)*(93 + (j*71)%164);
    const size = (1.8+j%6)*Math.sin(f*Math.PI);
    bits.push(`<g transform="translate(${x} ${y}) rotate(${Math.cos(a)*36})">${j%7===0 ?
      '<use xlink:href="#spark"/>' : `<ellipse rx="${size*.68}" ry="${size*1.44}" fill="url(#pearl)" stroke="#eeffff"/>`}</g>`);
  }
  return bits.join('') + '</g></svg>';
}
const frames = [], overlays = [];
for (let i=0; i<count; i++) {
  const x = W * (i % columns), y = H * Math.floor(i/columns);
  frames.push({ x, y, w: W, h: H });
  overlays.push({ left:x, top:y, input:Buffer.from(frame(i)) });
}
await sharp({ create: { width: W*columns, height: H*count/columns, channels:4, background:'#00000000' } })
  .composite(overlays).png().toFile(base+'.png');
await writeFile(base+'.json', JSON.stringify({
  skillId:530, frameW:W, frameH:H, frameRate:count/.85, duration:.85, releaseRatio:.42,
  drawBounds:{ left:0, top:0, right:W-1, bottom:H-1 }, frames,
}, null, 2)+'\n');
