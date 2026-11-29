"""Regressions for hand-pose jumps, including the last-to-first idle seam."""
from pathlib import Path
import json
import numpy as np
from PIL import Image

ROOT=Path(__file__).resolve().parents[1]
BASE=ROOT/'assets/sprites/unit_anim'
meta=json.loads((BASE/'77.json').read_text(encoding='utf8'))
sheet=Image.open(BASE/meta['stateSheets']['default']).convert('RGBA')
frames=[]
for f in meta['animations']['default']['frames']:
    a=np.array(sheet.crop((f['x'],f['y'],f['x']+f['w'],f['y']+f['h'])),dtype=np.float32)
    a[:,:,:3]*=a[:,:,3:4]/255
    frames.append(a)
assert len(frames)>1,'Retain real idle frames, not a frozen replacement'
failures=[]
period=len(frames)/meta['animations']['default']['frameRate']
print('Idle period seconds:',period)
if period<1.2:failures.append('Idle cycle is too short: high-frequency hand flicker')
for name,ys,xs in [('left',slice(210,325),slice(90,155)),('right',slice(210,320),slice(223,320))]:
    deltas=[float(np.abs(a[ys,xs]-frames[(i+1)%len(frames)][ys,xs]).mean()) for i,a in enumerate(frames)]
    print(name,'hand steps:',[round(v,3) for v in deltas], 'wrap:',round(deltas[-1],3))
    if max(deltas)>.45:failures.append(f'{name}: hand step {max(deltas):.2f} > 0.45')
    excursion=max(float(np.abs(a[ys,xs]-frames[0][ys,xs]).mean()) for a in frames)
    if excursion>.8:failures.append(f'{name}: excessive idle excursion {excursion:.2f}')
assert not failures,'; '.join(failures)
print('PASS both idle hands, all adjacent frames and loop seam')
