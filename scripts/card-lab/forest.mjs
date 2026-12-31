// The source sheet has twelve independently painted transparent cutouts.
// Source rect in atlas pixels, display width and pivot as a fraction of the rect.
const kits = {
  129:[[74,52,264,235,108,.48,.66],[467,75,207,247,65,.52,.5],[869,111,164,194,39,.33,.06],[1159,143,359,110,183,.38,.41]],
  130:[[93,409,252,192,97,.61,.75],[445,378,268,268,111,.5,.81],[782,455,325,124,72,.17,.86],[1223,378,232,249,52,.397,.80]],
  131:[[69,694,275,294,91,.5,.62],[448,708,268,275,82,.5,.5],[854,746,184,209,41,.35,.1],[1225,690,222,299,87,.48,.75]]
};
const shade=(id,s)=>'<svg xmlns="http://www.w3.org/2000/svg" width="720" height="720" viewBox="-180 -180 360 360"><defs><linearGradient id="t" x2=".2" y2="1">'+
  (id===129?['#f4e996','#a8aa47','#595b1e','#272918']:id===130?['#d3f247','#65a01c','#355517','#15240d']:['#fadba9','#b97239','#633720','#291715']).map((c,i)=>'<stop offset="'+[0,.31,.68,1][i]+'" stop-color="'+c+'"/>').join('')+'</linearGradient></defs><g stroke="#251909" stroke-linejoin="round" stroke-width="1.7" fill="url(#t)">'+s+'</g></svg>';
export function cutouts(id){
  const parts=[],pea=id===130;
  function add(name,parent,z,art){parts.push({name,parent,z,art:typeof art==='string'?shade(id,art):art});}
  const [head,chest,foot,tool]=kits[id];
  add('root',null,0);
  add('trunk','root',20,chest);
  add('head','trunk',31,head);
  add('weapon','trunk',42,tool);
  if(pea){
    for(const i of [0,1])add('elastic'+i,'trunk',43+i,'<path d="M0 0H40" stroke-width="3.6"/><path d="M0 -.4H40" stroke="#e3b25b" stroke-width="1.6"/>');
    add('seed','trunk',61,'<circle r="7"/><ellipse cx="-2" cy="-3" rx="2.5" ry="1.6" fill="#f2ffb7" stroke="none"/>');
  }
  for(const n of ['back','front']){
    const near=n==='front';
    if(pea){add(n+'Vine','trunk',near?52:28,foot);continue;}
    add(n+'Leg','root',near?8:4,foot);
    add(n+'Arm','trunk',near?46:6,'<path d="M-5 -6Q0 -14 12 -9 Q24 -8 32 -6L32 6 Q18 9 8 11 Q-9 12 -5 -6Z"/><path d="M0 -4 Q3 -10 14 -6" stroke="#fff1b2" stroke-opacity=".48" fill="none"/>');
    add(n+'Cuff','trunk',near?48:7,'<path d="M-6 -5Q0 -11 13 -9 L30 -6V6L9 10Q-9 11 -6 -5Z"/><path d="M13 -10L24 -9 25 8 12 10Z" fill="#62351d"/><path d="M16 -9L16 7M21 -9L22 6" stroke="#bb8554"/>');
    add(n+'Hand','trunk',near?56:45,'<path d="M-11 -4 Q-8 -12 -3 -9Q1 -13 5 -9Q11 -10 10 -4 Q15 0 10 6Q8 11 -4 9Q-14 7 -11 -4Z"/><path d="M-4 -9L-6 -1 M3 -9 L2 -2 M9 -6L7 -1 M-8 1Q-3 -3 5 3L0 6" fill="none" stroke-width="1.4"/><path d="M-9 -4L-7 -6 M-2 -5L0 -7 M5 -5L7 -6" stroke="#ffedab" fill="none"/>');
  }
  return parts;
}
