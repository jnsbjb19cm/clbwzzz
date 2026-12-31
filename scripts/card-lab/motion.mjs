// All coordinates are local to the parent. Right-handed artwork, +Y down, degrees.
export const names={129:'长矛哥布林',130:'豌豆弹弓手',131:'铁锤侏儒'};
export const impact={129:10,130:12,131:16};
export function clips(id){
  return {default:48,...(id===130?{}:{moving:24}),attacking:id===131?32:24,hit:10,death:22};
}
const D=Math.PI/180;
const ease=x=>x*x*(3-2*x);
const lerp=(a,b,k)=>a+(b-a)*k;
function keys(f,...list){
  let [time,value]=list[0];
  for(const [t,v] of list.slice(1)){
    if(f<=t)return lerp(value,v,ease((f-time)/(t-time)));
    time=t;value=v;
  }
  return value;
}
function offset(t,x,y){
  const a=t.a*D;
  return [t.x+x*Math.cos(a)-y*Math.sin(a), t.y+x*Math.sin(a)+y*Math.cos(a)];
}
export function pose(id,clip,f){
  const p={}, pea=id===130,gob=id===129,walk=clip==='moving',attack=clip==='attacking',dead=clip==='death';
  const put=(name,x=0,y=0,a=0,sx=1,sy=1,alpha=1)=>p[name]={x,y,a,sx,sy,alpha};
  function span(name,x,y,u,v,length){
    put(name,x,y,Math.atan2(v-y,u-x)/D,Math.hypot(v-y,u-x)/length);
  }
  const end=clips(id)[clip]-1, phase=f*Math.PI*2/(end+1);
  const breathe=clip==='default'?Math.sin(phase):0;
  const step=walk?Math.sin(phase):0;
  const bob=walk?-5*Math.sin(phase)**2:0;
  const hit=clip==='hit'?keys(f,[0,0],[2,1],[end,0]):0;
  const fall=dead?keys(f,[0,0],[3,-.1],[15,1],[18,.93],[end,1]):0;
  const fade=dead?keys(f,[0,1],[15,1],[end,.04]):1;
  const at=impact[id];
  const load=attack?keys(f,[0,0],[at-4,1],[at,0],[end,0]):0;
  const push=attack?keys(f,[0,0],[at-4,0],[at,1],[at+3,.88],[end,0]):0;
  const drag=attack?keys(f,[0,0],[at-2,-1],[at+2,1],[end,0]):0;
  put('root',0,0);
  const lift=pea?-21:gob?-58:-62;
  if(pea)put('trunk',0,lift);
  else put('trunk',-9*load+12*push-9*hit+step*2-10*fall,lift+2.3*breathe+bob+4*load+3*push+fall*19,
    (walk?6:0)+1.8*breathe-9*load+10*push-13*hit-64*fall);
  put('head',pea?6-8*load+6*push-8*hit:gob?18:3,(pea?-72:gob?-45:-51)+1.7*breathe+2*step+(pea?54*fall:0),
    3*breathe-3*step+6*load-5*drag-9*hit+(pea?-39:6)*fall);
  if(!pea){
    for(const [name,sign] of [['back',1],['front',-1]]){
      const hip=sign*17+p.trunk.x*.4;
      const delta=sign*(step*18+push*6+fall*8);
      const height=-p.trunk.y-20-(walk?Math.max(0,sign*Math.cos(phase))*10:0);
      put(name+'Leg',hip,p.trunk.y+19,-Math.atan2(delta,height)/D,1,Math.hypot(delta,height)/(gob?43.4:41.9));
    }
  }
  let near,far;
  if(gob){
    const w=put('weapon',16+28*push-21*load,3+2*breathe+2*step,-5+2*breathe+4*step+7*load-5*push+16*hit);
    near=offset(w,-25,0);far=offset(w,25,0);
  }else if(pea){
    const w=put('weapon',54+9*load-7*push,-19+2*breathe,6+7*load-12*push+55*fall);
    far=offset(w,0,2);
    const stretch=attack?keys(f,[0,0],[9,1],[11,.94],[12,-.6],[14,-.17],[end,0]):0;
    const pocket=[w.x-13-40*stretch,w.y-36+stretch*8];
    near=[pocket[0]-1,pocket[1]+1];
    if(attack&&f>=12)near=[pocket[0]-1-35*push,pocket[1]+1+20*push];
    for(const i of [0,1])span('elastic'+i,...offset(w,i?18:-9,i?-32:-30),...pocket,40);
    put('seed',...pocket,0,1,1,attack&&f>=at&&f<20?0:1);
  }else{
    const rot=attack?keys(f,[0,29],[5,3],[11,-26],[13,-16],[16,82],[18,87],[21,72],[end,29]):29;
    const w=put('weapon',55-17*load-9*push,-3-76*load+7*push+3*breathe+step*4,rot+2*breathe+step*5-18*hit);
    near=offset(w,0,11);far=offset(w,0,-13);
  }
  for(const [name,pt,x] of [['back',far,17],['front',near,-22]]){
    if(pea){
      const start=name==='front'?[-27,-12]:[0,-10];
      span(name+'Vine',...start,...pt,59);
      p[name+'Vine'].a+=Math.atan2(18,Math.hypot(pt[0]-start[0],pt[1]-start[1]))/D;
      continue;
    }
    const dx=pt[0]-x,dy=pt[1]+14;
    const bend=Math.max(0,1-Math.hypot(dx,dy)/76)*(name==='front'?19:10);
    const elbow=[x+dx*.46-bend*.45,-14+dy*.46+bend];
    span(name+'Arm',x,-14,...elbow,30);
    span(name+'Cuff',...elbow,...pt,30);
    put(name+'Hand',...pt,0);
  }
  for(const b of Object.values(p))b.alpha*=fade;
  p.root.alpha=1;
  return p;
}
