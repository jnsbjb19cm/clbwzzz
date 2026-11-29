"""Preview original video motion using inspected keyframe mattes; never imports into the game."""
from pathlib import Path
import cv2
import numpy as np
from PIL import Image,ImageDraw
ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'output/frost-mage-video-v2-20261117'
cap=cv2.VideoCapture(r'D:\视频\202611172150.mp4')
cap.set(cv2.CAP_PROP_POS_FRAMES,390)
frames={}
for frame in range(390,531):
    ok,a=cap.read()
    if not ok:raise RuntimeError(f'Unreadable frame {frame}')
    if frame%2==0:frames[frame]=cv2.resize(a[650:2110,850:2150],(650,730),interpolation=cv2.INTER_AREA)
cap.release()
anchors={k:np.array(Image.open(OUT/(name+'-keyframe.png')).getchannel('A')) for k,name in [(390,'start'),(420,'raise'),(430,'flash'),(450,'flash-end'),(480,'attack'),(490,'recover'),(510,'idle')]}
flow=cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM)
yy,xx=np.mgrid[:730,:650].astype(np.float32)
grays={k:cv2.cvtColor(a,cv2.COLOR_BGR2GRAY) for k,a in frames.items()}
def refine(a,mask,k):
    body=(mask>100).astype(np.uint8)
    labels=np.full(body.shape,cv2.GC_BGD,np.uint8)
    labels[cv2.dilate(body,np.ones((13,13),np.uint8))>0]=cv2.GC_PR_BGD
    labels[body>0]=cv2.GC_PR_FGD
    b,g,r=[a[...,i].astype(np.float32) for i in range(3)]
    grass=(g>r*1.25)&(g>b*1.15)&(g>80)
    grid=(r>g*1.3)&(g>b*1.5)&(g>60)&(r>100)
    flower=(xx>400)&(r>b*.85)&(r>g*1.25)&(r>100)
    plant=((xx>430)&(yy>350)&(g>b*1.03)&(g>r*1.5))|((xx>=550)&(yy>=330))
    plant|=(xx>505)&(yy>370)&(g>=b*.82)&(r<=b*.45)
    # Source ice-blue pixels recover fast-moving sleeves that optical flow cannot
    # track across the flash. Limit this to the character, excluding the pillar.
    blue=(b>r*1.22)&(b>g*.98)&(xx>85)&(xx<575)&(yy>100)&(yy<545)&~((xx<160)&(yy<230))&~plant
    labels[blue]=cv2.GC_PR_FGD
    labels[(cv2.erode(body,np.ones((7,7),np.uint8))>0)&~(grass|grid)]=cv2.GC_FGD
    labels[(body>0)&(grass|grid)]=cv2.GC_PR_BGD
    labels[grass|grid|flower|plant]=cv2.GC_BGD
    labels[cv2.erode(blue.astype(np.uint8),np.ones((3,3),np.uint8))>0]=cv2.GC_FGD
    # Once the caster flash has faded, retain ice/glove highlights only near
    # real blue pixels; pink petals and the neighbouring plant are not a hand.
    if k>452:
        nearIce=cv2.dilate(blue.astype(np.uint8),np.ones((11,11),np.uint8))>0
        labels[(xx>415)&(yy>150)&(yy<530)&~nearIce]=cv2.GC_BGD
    # Foreground recovery must never override the neighbouring plant exclusion.
    labels[plant]=cv2.GC_BGD
    # The star row and health bar are below the actual hem in all inspected poses.
    labels[665:]=cv2.GC_BGD
    cv2.grabCut(a,labels,None,np.zeros((1,65)),np.zeros((1,65)),2,cv2.GC_INIT_WITH_MASK)
    return np.isin(labels,[cv2.GC_FGD,cv2.GC_PR_FGD]).astype(np.uint8)*255
masks=dict(anchors)
for anchor in anchors:
    for direction in [-2,2]:
        previous=anchor
        for k in range(anchor+direction,388 if direction<0 else 532,direction):
            if min(anchors,key=lambda n:abs(n-k))!=anchor:break
            f=flow.calc(grays[k],grays[previous],None)
            warped=cv2.remap(masks[previous],xx+f[...,0],yy+f[...,1],cv2.INTER_LINEAR,borderMode=cv2.BORDER_CONSTANT)
            masks[k]=refine(frames[k],warped,k);previous=k
cuts=[];previews=[]
# The burst covers the same held arm pose visible immediately afterwards.
# Borrow only that exposed ice-blue arm region from frame 454; retain the
# original head/body motion and extract the source burst as its own light layer.
armFrame=frames[454]
armMask=refine(armFrame,masks[454],454)
armCount,armComponents,armStats,_=cv2.connectedComponentsWithStats(armMask,8)
if armCount>1:armMask[armComponents!=1+np.argmax(armStats[1:,cv2.CC_STAT_AREA])]=0
armMask[(xx<400)|(yy>525)]=0
armLayer=Image.fromarray(np.dstack([cv2.cvtColor(armFrame,cv2.COLOR_BGR2RGB),cv2.GaussianBlur(armMask,(3,3),.45)]))
for k,a in sorted(frames.items()):
    mask=refine(a,masks[k],k)
    count,components,stats,_=cv2.connectedComponentsWithStats(mask,8)
    if count>1:
        largest=1+np.argmax(stats[1:,cv2.CC_STAT_AREA])
        mask[components!=largest]=0
    alpha=cv2.GaussianBlur(mask,(3,3),.45)
    im=Image.fromarray(np.dstack([cv2.cvtColor(a,cv2.COLOR_BGR2RGB),alpha]))
    if 430<=k<=452:
        alpha[(xx>=400)&(yy<525)]=0
        im=Image.fromarray(np.dstack([cv2.cvtColor(a,cv2.COLOR_BGR2RGB),alpha]))
        im.alpha_composite(armLayer)
        rgb=cv2.cvtColor(a,cv2.COLOR_BGR2RGB).astype(np.float32)
        r,g,b=[rgb[...,i] for i in range(3)]
        light=np.clip((rgb.min(axis=2)-170)/75,0,1)
        light[np.abs(r-g)>28]=0
        light[((xx-510)/103)**2+((yy-300)/130)**2>1]=0
        burst=Image.fromarray(np.dstack([rgb.astype(np.uint8),(light*255).astype(np.uint8)]))
        im.alpha_composite(burst)
    im.save(OUT/f'candidate-{k:04d}.png');cuts.append(im)
    bg=Image.new('RGBA',im.size,'#343940');bg.alpha_composite(im)
    previews.append(bg.convert('RGB').resize((390,438),Image.Resampling.LANCZOS))
previews[0].save(OUT/'motion-candidate.webp',save_all=True,append_images=previews[1:],duration=33,loop=0,quality=88)
contact=Image.new('RGB',(260*6,312*3),'#222');d=ImageDraw.Draw(contact)
sample=list(range(0,len(cuts),4))
for i,index in enumerate(sample):
    x,y=i%6*260,i//6*312
    contact.paste(previews[index].resize((260,292)),(x,y));d.text((x+5,y+294),str(390+index*2),fill='white')
contact.save(OUT/'motion-audit.jpg',quality=80)
print('Prepared',len(cuts),'candidate frames; inspect before any runtime import.')
