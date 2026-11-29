"""Pack inspected original-video mattes; no AI or runtime writes."""
from pathlib import Path
import json
import math
import numpy as np
from PIL import Image, ImageDraw

ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'output/frost-mage-video-v2-20261117'
SIZE=(390,438)
SOURCE_FOOT=660
meta={
    'res':77,'source':'video-20261117-v2-original-anna',
    'frameW':SIZE[0],'frameH':SIZE[1],
    # A fixed body-centred viewport: outstretched hands must not shift the body.
    'uniformBounds':{'left':90,'top':66,'right':246,'bottom':396},
    'drawFootY':{'default':397/438,'attacking':397/438},
    'footOpaqueInset':0,'scaleBoost':1.12,'usePerFrameBounds':False,
    'flying':False,'hasSkeletonShadow':False,'hpAnims':[],
    'attackHpAnims':[],'animations':{},'stateSheets':{},
    'provenance':{'video':'202611172150.mp4','sourceFps':60,
                  'crop':[850,650,1300,1460],'paidApi':False,
                  'occludedArmRepair':'Same held pose from source frame 454'},
}
all_frames={}
def quiet_idle(cuts):
    # Keep the source appearance, damp remaining matting/video noise around one
    # stable pose, and use a slow eased round trip instead of a 6 Hz loop.
    samples=[]
    for cut in cuts:
        a=np.array(cut,dtype=np.float32)
        a[:,:,:3]*=a[:,:,3:4]/255
        samples.append(a)
    anchor=samples[len(samples)//2]
    result=[]
    for i in range(48):
        phase=(1-math.cos(math.tau*i/48))*.5*(len(samples)-1)
        low=int(phase);high=min(len(samples)-1,low+1);t=phase-low
        a=anchor*.85+(samples[low]*(1-t)+samples[high]*t)*.15
        a[:,:,:3]=np.divide(a[:,:,:3]*255,a[:,:,3:4],out=np.zeros_like(a[:,:,:3]),where=a[:,:,3:4]>0)
        result.append(Image.fromarray(np.clip(np.rint(a),0,255).astype(np.uint8)))
    return result
# 510..530 crossed two abrupt source hand poses and a mismatched loop seam.
# 514..522 holds the same relaxed pose; retain its actual subtle motion.
for state,numbers in [('default',list(range(514,523,2))),('attacking',list(range(398,511,2)))]:
    source_cuts=[]
    for index,k in enumerate(numbers):
        im=Image.open(OUT/f'candidate-{k:04d}.png').convert('RGBA')
        a=np.array(im.getchannel('A'))
        ys,xs=np.where(a>100)
        assert len(xs)>10000,f'Incomplete frame {k}'
        # Align the robe hem without changing the source animation's proportions.
        aligned=Image.new('RGBA',im.size)
        aligned.alpha_composite(im,(0,SOURCE_FOOT-int(ys.max())))
        cut=aligned.resize(SIZE,Image.Resampling.LANCZOS)
        source_cuts.append(cut)
    cuts=quiet_idle(source_cuts) if state=='default' else source_cuts
    sheet=Image.new('RGBA',(SIZE[0]*8,SIZE[1]*math.ceil(len(cuts)/8)))
    entries=[]; previews=[]
    for index,cut in enumerate(cuts):
        ca=np.array(cut.getchannel('A')); cy,cx=np.where(ca>100)
        assert abs(int(cy.max())-396)<=1,f'Foot drift in {state} frame {index}'
        bounds=dict(left=int(cx.min()),top=int(cy.min()),right=int(cx.max()),bottom=int(cy.max()))
        x,y=(index%8)*SIZE[0],(index//8)*SIZE[1]
        sheet.paste(cut,(x,y))
        entries.append(dict(x=x,y=y,w=SIZE[0],h=SIZE[1],bounds=bounds))
        bg=Image.new('RGBA',SIZE,'#343940');bg.alpha_composite(cut)
        previews.append(bg.convert('RGB'))
    filename='77.video4-default-20261118.png' if state=='default' else f'77.video2-{state}-20261118.png'
    sheet.save(OUT/filename,optimize=True)
    meta['stateSheets'][state]=filename
    meta['animations'][state]={'frameRate':30,'loop':state=='default','frames':entries}
    meta['provenance'][state+'SourceFrames']=numbers
    previews[0].save(OUT/f'final-{state}.webp',save_all=True,append_images=previews[1:],duration=33,loop=0,quality=90)
    all_frames[state]=cuts
    if state=='default':meta['provenance']['idleProcessing']={'duration':1.6,'sourceVariationGain':.15,'method':'premultiplied source-frame blend, eased round trip'}
    print(state,len(cuts),'frames',sheet.size)
(OUT/'77.json').write_text(json.dumps(meta,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
audit=Image.new('RGB',(780,480),'#343940');draw=ImageDraw.Draw(audit)
for j,(state,index) in enumerate([('default',0),('attacking',0),('attacking',16),('attacking',26),('attacking',36),('attacking',46)]):
    im=all_frames[state][index].resize((195,219),Image.Resampling.LANCZOS)
    tile=Image.new('RGBA',im.size,'#343940');tile.alpha_composite(im)
    x,y=(j%4)*195,(j//4)*240;audit.paste(tile.convert('RGB'),(x,y))
    draw.text((x+6,y+220),f'{state} {index}',fill='white')
audit.save(OUT/'final-audit.jpg',quality=85)
print('Ready for visual check and import:',OUT/'77.json')
