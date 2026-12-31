// Original character cutouts. Coordinates are relative to each joint, facing right.
const colors={
  jade:['#ddff80','#80ce45','#298353','#144237'],pea:['#fbff98','#bce942','#70b325','#356521'],
  leaf:['#c2fb58','#4ab34d','#137859','#0b3c43'],copper:['#ffe3a0','#ff9742','#bd4726','#66212a'],
  gold:['#fff9c1','#ffd557','#e58a16','#9d471e'],iron:['#e5ffff','#92b2cb','#476585','#21334d'],
  sky:['#ffffff','#94feff','#21afcd','#105482'],red:['#ffbb7a','#f3583c','#b41e32','#650f32'],
  purple:['#d598ff','#8253ba','#49377c','#22234e'],boot:['#ce8252','#965130','#572831','#33192a'],
  skin:['#fff4bc','#ffb577','#df7254','#9e4337'],beard:['#ffda69','#ff8228','#d7401a','#812034'],
  mint:['#affff3','#48e4c5','#198e9a','#10516b']
};
const ink='#241931';
const defs=Object.entries(colors).map(([id,stops])=>'<linearGradient id="'+id+'" x1="30%" y1="0%" x2="48%" y2="100%">'+stops.map((color,i)=>'<stop offset="'+[0,.35,.77,1][i]+'" stop-color="'+color+'"/>').join('')+'</linearGradient>').join('');
const fill=c=>colors[c]?'url(#'+c+')':c;
const path=(d,c,w=3,s=ink)=>'<path d="'+d+'" fill="'+fill(c)+'" stroke="'+s+'" stroke-width="'+w+'" stroke-linejoin="round" stroke-linecap="round"/>';
const line=(d,c=ink,w=2)=>path(d,'none',w,c);
const o=(x,y,a,b,c,w=2.6,s=ink)=>'<ellipse cx="'+x+'" cy="'+y+'" rx="'+a+'" ry="'+b+'" fill="'+fill(c)+'" stroke="'+s+'" stroke-width="'+w+'"/>';
const g=(a,s)=>'<g transform="'+a+'">'+s+'</g>';
const bolt=(x,y)=>o(x,y,3.4,3.4,'gold',1.4)+o(x-1,y-1,1.1,1.1,'white',0);
const glint=(x,y,r)=>g('translate('+x+' '+y+') scale('+r+')',path('M0 -1 Q.08 -.08 .75 0 Q.08 .08 0 1 Q-.08 .08 -.75 0 Q-.08 -.08 0 -1','#fffbd3',0));
export const svg=s=>'<svg xmlns="http://www.w3.org/2000/svg" width="720" height="720" viewBox="-180 -180 360 360"><defs>'+defs+'</defs>'+s+'</svg>';
const boot=path('M-11 -14 Q-4 -19 8 -15 L10 -10 Q25 -12 25 -2 Q24 1 17 1 H-10 Q-15 -2 -11 -14Z','boot')+line('M-10 -3 H22','#f4ab56',2)+path('M-13 -18 L10 -18 10 -11 -12 -10Z','gold',2)+bolt(4,-14);
const leaf=path('M0 0 Q-26 -39 -62 -21 Q-40 -21 -38 -9 Q-30 7 0 0Z','leaf')+line('M-4 -2 Q-22 -15 -42 -17','#b6ff78',2.5);
const pupil=(x,y,r)=>o(x,y,6*r,9*r,ink,0)+o(x-1.7*r,y-3*r,2.7*r,3.3*r,'white',0)+o(x+2*r,y+4*r,1.35*r,1.5*r,'#9deafb',0);
const eye=(x,y,r)=>o(x,y,10*r,13*r,'#fffee5')+pupil(x+3*r,y+1*r,r);
const redTail=path('M0 -7 Q-22 -18 -48 -8 L-37 -2 -51 10 Q-34 3 -16 8 L0 4Z','red')+line('M-6 -3 Q-23 -10 -35 -6','#ffbd76',2);
const hand=c=>path('M-12 -6 Q-9 -13 -2 -10 Q6 -14 9 -6 Q16 -4 11 5 Q7 12 -2 10 Q-13 10 -12 -6Z',c)+line('M-3 -9 Q-8 -3 -5 1 M5 -8 Q1 -4 3 1','#5c3429',1.7)+line('M-7 5 Q-3 8 3 6','#ffeaaa',1.6);
const arm=c=>path('M-5 -6 Q9 -10 30 -6 L30 6 Q13 10 -5 6 Q-12 0 -5 -6Z',c,2.5)+path('M18 -8 L26 -8 26 8 18 8Z','gold',2);
const belt=path('M-25 -1 Q0 4 26 -2 L25 9 Q-2 16 -24 10Z','boot',2.5)+path('M0 0 L15 0 15 12 0 13Z','gold',2)+path('M4 4 L12 4 12 9 4 9Z','#954a1c',1);
const ear=path('M3 -8 Q-9 -17 -37 -22 Q-31 3 -8 9 Q6 11 3 -8Z','jade')+path('M-7 -4 Q-13 -10 -27 -14 Q-22 -1 -8 3Z','#e28b59',1.5);
const helm=path('M-46 3 Q-45 -37 -9 -42 Q29 -45 42 -7 L47 1 Q9 -8 -46 3Z','iron',3.5)+path('M-6 -42 Q5 -34 11 -6 L-2 -5 Q-5 -32 -16 -40Z','gold',2)+line('M-37 -15 Q-32 -28 -21 -32','#ffffff',3)+path('M-48 -4 Q0 -16 47 -7 L49 2 Q-2 -4 -47 8Z','iron')+line('M-44 -1 Q0 -12 45 -4','#e1ffff',2)+bolt(-34,1)+bolt(33,-3)+path('M-42 6 L-24 2 -25 30 -37 25Z','iron')+bolt(-33,14);
const plume=path('M-1 2 Q1 -27 -25 -25 L-47 -15 -31 -14 -45 -4 Q-13 -16 -7 2Z','red')+line('M-6 -10 Q-17 -21 -30 -15','#ffdb89',2.5)+o(-4,1,8,5,'gold');
const spear=path('M-69 -3 H75 V3 H-69Z','boot',2)+line('M-63 -1 H68','#ffc67b',1.8)+path('M-72 -5 H-62 V5 H-72Z','gold',2)+path('M60 0 L78 -11 109 0 78 11Z','iron')+path('M70 -1 L78 -9 103 -1Z','#f6ffff',0)+path('M77 1 L100 1 78 7Z','#6392ac',0)+path('M58 -6 H69 V6 H58Z','gold',2)+glint(81,-5,6);
const hammer=path('M-6 31 L-5 -66 H6 L6 31Z','boot')+line('M0 -58 V24','#ffb658',2)+o(0,30,8,6,'gold')+path('M-33 -99 L26 -99 36 -89 36 -64 27 -57 -31 -57 -38 -66 -38 -91Z','iron',4)+path('M-31 -95 H25 L32 -88 H-34Z','#e3ffff',0)+path('M-19 -99 H16 V-57 H-19Z','boot',2)+path('M-10 -101 H6 V-54 H-10Z','gold',2)+path('M-3 -93 L12 -78 -3 -63 -18 -78Z','gold',2)+path('M-3 -88 L6 -78 -3 -68 -12 -78Z','sky',2)+glint(-4,-80,6)+line('M25 -84 V-72 L21 -68','#cee5ef',2)+line('M-29 -70 L-24 -70','#e1ffff',2);
const goblinFace=o(0,0,40,36,'jade',3.6)+path('M-11 11 Q-6 36 30 25 Q46 18 44 5 Q24 -4 -11 11Z','jade',0)+path('M-6 14 Q14 21 34 11 Q27 30 6 26 Q-4 24 -6 14Z','#672332',2)+path('M-2 17 L5 9 7 20 M22 18 L30 8 29 17','#fffdd9',1.6)+line('M-26 8 L-21 5 M-23 13 L-18 10','#276847',2);
const dwarfFace=o(0,0,39,36,'skin',3.6)+o(-32,8,9,11,'skin',2)+o(-30,16,4,5,'gold',1.5);
const beard=path('M-34 -15 Q-24 -7 -13 -11 Q18 -20 40 -4 Q53 12 38 25 L42 18 Q29 39 6 46 L7 37 Q-13 40 -27 23 L-24 30 Q-48 13 -34 -15Z','beard')+line('M-29 4 Q-26 19 -16 22 M-3 21 Q1 27 8 29 M25 12 Q26 19 20 25','#ffac43',3)+path('M6 7 Q-8 13 -30 0 Q-21 -17 6 -7 Q27 -17 47 -3 Q33 11 6 7Z','copper',2.4)+line('M-23 -2 Q-14 -8 0 -4 M18 -4 Q28 -9 38 -4','#ffe392',2.5);
const peaFace=path('M-41 -10 C-34 -50 26 -57 41 -20 Q56 10 29 31 Q7 46 -25 32 Q-48 22 -41 -10Z','pea',3.5)+path('M-41 -12 Q-10 -9 41 -20 L44 -5 Q12 8 -43 2Z','boot',2)+line('M-24 10 L-19 8 M-17 15 L-13 13','#508230',2)+path('M4 19 Q17 25 31 13 Q25 27 14 27Z','#52213a',2)+path('M9 21 L16 21 15 25 11 24Z','white',0)+line('M-29 -26 Q-23 -35 -12 -36','#fcffcc',3);
const lens=(x,y,k)=>g('translate('+x+' '+y+') scale('+k+')',o(0,0,20,21,'gold')+o(0,0,16,17,'sky',2)+o(2,1,11,13,'#d7fffb',0)+pupil(5,0,1.08)+line('M-12 -4 Q-11 -11 -4 -13','white',2.5));
const sling=path('M-6 13 L-5 -9 Q-20 -20 -20 -43 Q-16 -51 -10 -44 Q-10 -25 0 -23 Q11 -26 12 -43 Q17 -50 22 -44 Q21 -21 5 -9 L6 13Z','copper')+line('M-15 -41 Q-14 -26 -8 -23 M2 -17 Q17 -27 17 -41','#ffdb88',2.6)+path('M-9 -10 H9 V9 H-9Z','boot',2)+line('M-8 -7 L8 -3 M-8 -2 L8 2 M-8 3 L7 7','#ffe0a3',2)+o(-15,-42,7,6,'gold',2)+o(17,-42,7,6,'gold',2);

export function cutouts(kind){
  const pea=kind===130, gob=kind===129;
  const out={};
  const add=(name,parent,z,art='')=>{out[name]={name,parent,z,art};};
  add('root',null,0);
  add('trunk','root',20,pea?path('M-9 22 Q-24 -17 -6 -38 L12 -39 Q0 -15 10 22Z','leaf')+line('M-4 14 Q-14 -13 0 -27','#c9f753',3):
    path('M-26 16 Q-29 -28 0 -33 Q29 -30 27 17 L14 27 -20 25Z',gob?'purple':'iron')+
    path('M-20 -18 L0 -4 20 -22 26 -11 6 7 -4 8 -25 -7Z','gold',2)+belt);
  for(const side of ['back','front']){
    const near=side==='front';
    if(!pea){
      add(side+'Leg','root',near?7:3,path('M-11 -4 Q0 -10 11 -4 L9 25 H-9Z',gob?'purple':'boot'));
      add(side+'Boot','root',near?8:4,near?boot:g('scale(.92 .93)',boot));
    }else add(side+'Leaf','root',near?25:5,near?leaf:g('scale(-1 1)',leaf));
    add(side+'Arm','trunk',near?60:9,path('M-5 -6 Q9 -10 30 -6 L30 6 Q13 10 -5 6 Q-12 0 -5 -6Z',pea?'leaf':gob?'jade':'boot',2.5));
    add(side+'Cuff','trunk',near?61:11,arm(pea?'leaf':gob?'jade':'boot'));
    add(side+'Hand','trunk',near?75:54,hand(pea?'pea':gob?'jade':'copper'));
  }
  add('scarf','trunk',10,redTail);
  add('neck','trunk',26,path('M-29 -5 Q-9 0 23 -10 L27 4 Q1 16 -25 7Z','red')+bolt(-17,4));
  add('head','trunk',32,pea?peaFace:gob?goblinFace:dwarfFace);
  if(pea){
    add('sprout','head',31,g('scale(.85 .86)',leaf)+g('rotate(76) scale(.64 .7)',leaf)+o(-1,1,10,6,'leaf'));
    add('glasses','head',34,lens(31,-8,.8)+lens(-3,-5,1.05)+bolt(-29,-4));
    add('weapon','trunk',51,sling);
    for (const i of [0,1])add('elastic'+i,'trunk',52+i,line('M0 0 H40',ink,5)+line('M0 0 H40','#ffe57d',2));
    add('seed','trunk',74,o(0,0,9,9,'pea')+glint(-3,-4,3));
  }else{
    if(gob){
      add('ear','head',36,ear);
      add('earFar','head',30,g('scale(-.7 1)',ear));
    }else add('beard','head',37,beard);
    add('eyes','head',34,eye(-5,-1,1)+eye(26,-3,.8)+path('M-21 -17 L6 -9 7 -5 -19 -10Z M16 -9 L34 -18 34 -12 17 -5Z',gob?ink:'#863220',1.2));
    add('nose','head',38,gob?path('M12 -5 Q40 1 33 8 Q21 14 9 5','jade',2.1)+o(24,5,2,1.3,'#305634',0):o(15,7,15,10,'skin',2.5)+o(10,4,6,2,'#ffedbf',0));
    add('helmet','head',39,helm+(gob?'':path('M-38 -14 Q-57 -12 -57 -39 Q-68 -26 -61 -9 Q-54 0 -40 -2Z','gold')+path('M33 -15 Q50 -21 45 -38 Q65 -18 40 -4Z','gold')+path('M0 -20 L12 -10 0 1 -11 -10Z','gold',2)+o(0,-10,5,5,'sky',1)));
    if(gob) add('plume','helmet',41,plume);
    add('weapon','trunk',52,gob?spear:hammer);
    if(gob)add('ribbon','weapon',51,g('scale(.48 .45)',redTail));
  }
  return Object.values(out);
}
