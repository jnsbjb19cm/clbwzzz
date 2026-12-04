// The FPS overlay owns sampling. Attach to the active battle only while it is visible.
let active = null;
let lastReport = null;

const phases = {
  draw: '其他绘制', drawUnits: '单位排序与布局', drawUnitSprite: '单位动画',
  drawUnitHalo: '底座', drawUnitUi: '单位血条与名称', drawUnitCardFace: '单位覆盖图',
  drawProjectiles: '弹道', drawSkillFx: '技能', drawImpactFx: '命中效果',
  drawFloats: '跳字', ensureSprites: '准备素材',
};
const renderLabels = Object.values(phases);
const hud = ['syncHud','renderHand','syncCooldownOverlay','syncPlaceGridOverlay','renderCardInfo'];

export function stopBattleFrameSampling() {
  if (!active) return;
  for (const restore of active.restore) restore();
  lastReport = perfReport();
  active = null;
}

function hook(sample, object, method, label) {
  const original = object?.[method];
  if (typeof original !== 'function') return;
  const own = Object.getOwnPropertyDescriptor(object, method);
  function measured(...args) {
    const started = performance.now();
    const parentChildren = sample.children;
    sample.children = 0;
    try {
      return original.apply(this,args);
    } finally {
      const duration = performance.now() - started;
      const exclusive = Math.max(0, duration - sample.children);
      sample.children = parentChildren + duration;
      sample.totals[label] = (sample.totals[label] || 0) + exclusive;
      if (method === 'drawUnitSprite' && exclusive > sample.unitCost) {
        const unit = args[2];
        sample.unitCost = exclusive;
        sample.unit = unit?.name || unit?.cardId;
        sample.action = unit?.__pvpAuthorityAnimState || '';
      }
    }
  }
  object[method] = measured;
  sample.restore.push(() => {
    if (object[method] !== measured) return;
    if (own) Object.defineProperty(object, method, own);
    else delete object[method];
  });
}

// Called from the existing FPS animation callback, using wall-clock boundaries
// rather than the compositor's timestamp (which can precede earlier callbacks).
export function sampleBattleFrame(view, now) {
  if (!view?.renderer || !view.engine || document.hidden) { stopBattleFrameSampling(); return; }
  if (active?.view !== view || active.renderer !== view.renderer || active.engine !== view.engine) {
    stopBattleFrameSampling();
    const sample = {view, renderer:view.renderer, engine:view.engine, restore:[], peaks:[], totals:{}, last:now, children:0, unitCost:0};
    active = sample;
    sample.start = now;
    sample.elapsed = new Float64Array(300);
    sample.drawMs = new Float64Array(300);
    sample.frames = sample.slow = sample.maxDraw = 0;
    sample.worst = [];
    sample.browserFrames = [];
    if (globalThis.PerformanceObserver?.supportedEntryTypes?.includes('long-animation-frame')) {
      const observer = new PerformanceObserver(list => {
        for (const entry of list.getEntries()) {
          const end = entry.startTime + entry.duration;
          if (end < sample.start) continue;
          const script = entry.scripts.reduce((top,s)=>!top || s.duration>top.duration ? s : top,null);
          sample.browserFrames.push({start:entry.startTime,end,
            layoutMs:Math.round(entry.styleAndLayoutStart ? end-entry.styleAndLayoutStart : 0),
            script:script?.sourceFunctionName || script?.invoker || '', scriptMs:Math.round(script?.duration || 0)});
        }
        if (sample.browserFrames.length > 100) sample.browserFrames.splice(0,sample.browserFrames.length-100);
      });
      observer.observe({type:'long-animation-frame'});
      sample.restore.push(()=>observer.disconnect());
    }
    for (const [method,label] of Object.entries(phases)) hook(sample, view.renderer, method, label);
    for (const method of hud) hook(sample,view,method,'战斗界面');
    hook(sample,view.engine,'tick','战斗更新');
    view.__measureSnapshot = apply => apply();
    hook(sample,view,'__measureSnapshot','联机同步');
    sample.restore.push(()=>{ delete view.__measureSnapshot; });
    return;
  }
  const sample = active;
  const elapsed = now - sample.last;
  const index = sample.frames++ % sample.elapsed.length;
  sample.elapsed[index] = elapsed;
  let drawing = 0;
  for (const label of renderLabels) drawing += sample.totals[label] || 0;
  sample.drawMs[index] = drawing;
  sample.maxDraw = Math.max(sample.maxDraw,drawing);
  if (elapsed >= 33) {
    sample.slow++;
    const totals = {...sample.totals};
    const accounted = Object.values(totals).reduce((sum,n)=>sum+n,0);
    totals['未计时段'] = Math.max(0,elapsed-accounted);
    const [stage, cost] = Object.entries(totals).sort((a,b)=>b[1]-a[1])[0];
    const engine = view.engine;
    const peak = {at:now, ms:Math.round(elapsed),stage,cost:Math.round(cost),
      unit:sample.unit, action:sample.action, unitMs:Math.round(sample.unitCost),
      units:engine.units?.filter(u=>u.alive).length, projectiles:engine.projectiles?.length || 0,
      skills:engine.skillFx?.length || 0, phases:Object.fromEntries(
        Object.entries(totals).map(([k,v])=>[k,Math.round(v)]))};
    if (sample.worst.length < 10 || peak.ms > sample.worst.at(-1).ms) {
      sample.worst.push(peak);
      sample.worst.sort((a,b)=>b.ms-a.ms);
      sample.worst.length = Math.min(10,sample.worst.length);
    }
    sample.peaks.push(peak);
    if (sample.peaks.length > 305) sample.peaks.shift();
  }
  sample.last = now;
  // Reuse the per-frame counters even during long sessions.
  for (const name in sample.totals) sample.totals[name] = 0;
  sample.children = sample.unitCost = 0;
  sample.unit = sample.action = undefined;
}

export function recentBattlePeak(now) {
  let peak;
  for (const frame of active?.peaks || []) {
    if (now-frame.at <= 10000 && (!peak || frame.ms > peak.ms)) peak = frame;
  }
  return peak;
}

export function perfReport() {
  if (!active) return lastReport ?? {采样帧数:0, 慢帧:[]};
  const s = active;
  const n = Math.min(s.frames,s.elapsed.length);
  const times = Array.from(s.elapsed.subarray(0,n)).sort((a,b)=>a-b);
  const draw = Array.from(s.drawMs.subarray(0,n)).sort((a,b)=>a-b);
  const at = (arr,q)=>arr[Math.max(0,Math.ceil(arr.length*q)-1)] || 0;
  const avg = arr=>arr.reduce((sum,x)=>sum+x,0)/(arr.length || 1);
  const peaks = s.worst.map(frame=>{
    const browser = s.browserFrames.find(b=>b.start < frame.at && b.end > frame.at-frame.ms);
    return {...frame,browser};
  });
  return {采样帧数:n, FPS_平均:n ? Math.round(1000/avg(times)) : 0,
    FPS_最低1percent:n ? Math.round(1000/at(times,.99)) : 0, 帧间隔_中位ms:at(times,.5),
    帧间隔_最差ms:at(times,1),掉帧数_超过33ms:s.slow,
    绘制_平均ms:avg(draw),绘制_p95ms:at(draw,.95),绘制_最差ms:s.maxDraw,慢帧:peaks};
}

export function installBattlePerfProbe20261012() {
  globalThis.__clbwzPerf = perfReport;
}
