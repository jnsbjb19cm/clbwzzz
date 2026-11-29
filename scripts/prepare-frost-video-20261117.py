"""Deterministic extraction of the supplied video; no AI or invented poses."""
from pathlib import Path
import cv2
import numpy as np
from PIL import Image, ImageDraw

ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'output/frost-mage-video-20261117'
OUT.mkdir(parents=True,exist_ok=True)
cap=cv2.VideoCapture(r'D:\34434\极寒法师.mp4')
frames=[]
while True:
    ok,a=cap.read()
    if not ok: break
    frames.append(a)
cap.release()
def inspect(start,end,step,name):
    ids=list(range(start,end,step))
    sheet=Image.new('RGB',(220*6,234*((len(ids)+5)//6)),'#222222')
    d=ImageDraw.Draw(sheet)
    for i,k in enumerate(ids):
        im=Image.fromarray(cv2.cvtColor(frames[k],cv2.COLOR_BGR2RGB))
        im.save(OUT/f'original-{k:04d}.png')
        x,y=i%6*220,i//6*234
        sheet.paste(im.resize((220,210)),(x,y));d.text((x+5,y+213),str(k),fill='white')
    sheet.save(OUT/(name+'.jpg'))
inspect(30,120,3,'summon-timeline')
inspect(165,216,3,'attack-timeline')
print('extracted',len(frames),'frames; timeline previews',OUT)

# Reference silhouettes exclude the source quality stars and health bar.
IDLE=[(1,343),(8,307),(0,288),(7,250),(23,230),(24,162),(18,153),(21,145),(8,130),(42,137),(43,123),(15,119),(9,108),(42,113),(57,96),(69,87),(77,100),(89,103),(97,94),(107,95),(108,106),(99,117),(121,109),(112,122),(95,129),(99,150),(101,222),(130,228),(146,241),(154,258),(157,273),(143,291),(114,296),(111,326),(124,340),(118,351),(78,356),(44,352),(10,349)]
ATTACK=[(0,342),(4,305),(0,285),(0,173),(7,159),(0,136),(0,119),(16,109),(25,96),(42,94),(51,87),(60,100),(70,111),(93,117),(123,112),(143,104),(161,106),(181,121),(188,141),(184,156),(169,163),(144,161),(124,154),(115,156),(143,185),(164,200),(178,204),(183,223),(179,239),(189,249),(176,260),(152,261),(135,253),(124,242),(108,226),(99,214),(101,299),(111,332),(120,343),(108,353),(71,354),(36,351)]
def seed(points):
    m=np.zeros((420,440),np.uint8);cv2.fillPoly(m,[np.array(points,np.int32)],255);return m
def refine(a,m):
    binary=(m>127).astype(np.uint8)
    labels=np.where(binary,cv2.GC_PR_FGD,cv2.GC_PR_BGD).astype(np.uint8)
    labels[cv2.erode(binary,np.ones((7,7),np.uint8))>0]=cv2.GC_FGD
    labels[cv2.dilate(binary,np.ones((7,7),np.uint8))==0]=cv2.GC_BGD
    labels[:80]=cv2.GC_BGD;labels[356:]=cv2.GC_BGD
    # Lava and the foreground tower are warm; robe/shadow colors are retained
    # below the waist. Protect the pale face from the warm-background key.
    b,g,r=[a[...,i].astype(np.float32) for i in range(3)]
    yy,xx=np.mgrid[:420,:440]
    warm=(r>g*1.22)&(r>b*1.5)&(yy<270)
    face=(yy>112)&(yy<170)&(xx>25)&(xx<96)&(r<g*1.35)&(g>110)
    warm &= ~face
    labels[warm]=cv2.GC_BGD
    cv2.grabCut(a,labels,None,np.zeros((1,65)),np.zeros((1,65)),2,cv2.GC_INIT_WITH_MASK)
    mask=np.isin(labels,[cv2.GC_FGD,cv2.GC_PR_FGD]).astype(np.uint8)*255
    mask[356:]=0
    mask[warm]=0
    return mask
def extract(start,end,reference,polygon,name):
    masks={reference:refine(frames[reference],seed(polygon))}
    gx,gy=np.meshgrid(np.arange(440,dtype=np.float32),np.arange(420,dtype=np.float32))
    flow=cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM)
    for direction,seq in [(1,range(reference+1,end+1)),(-1,range(reference-1,start-1,-1))]:
        for k in seq:
            prev=k-direction
            f=flow.calc(cv2.cvtColor(frames[k],cv2.COLOR_BGR2GRAY),cv2.cvtColor(frames[prev],cv2.COLOR_BGR2GRAY),None)
            warped=cv2.remap(masks[prev],gx+f[...,0],gy+f[...,1],cv2.INTER_LINEAR,borderMode=cv2.BORDER_CONSTANT)
            masks[k]=refine(frames[k],warped)
    result=[]
    for k in range(start,end+1):
        a=frames[k];mask=masks[k]
        # Keep the source hand flash, not the ice lance over the remote target.
        if name=='attack' and 166<=k<=176:
            rgb=cv2.cvtColor(a,cv2.COLOR_BGR2RGB).astype(np.float32)
            light=np.clip((rgb.min(axis=2)-145)/80,0,1)*255
            light[:85]=0;light[310:]=0;light[:,:30]=0;light[:,265:]=0
            mask=np.maximum(mask,light.astype(np.uint8))
        mask[:80]=0;mask[356:]=0
        rgba=np.dstack([cv2.cvtColor(a,cv2.COLOR_BGR2RGB),cv2.GaussianBlur(mask,(3,3),.45)])
        im=Image.fromarray(rgba).crop((0,76,280,356))
        canvas=Image.new('RGBA',(320,320));canvas.paste(im,(20,20))
        result.append(canvas);canvas.save(OUT/f'{name}-{k:04d}.png')
    return result
import json
idle=extract(207,239,207,IDLE,'idle')
attack=extract(159,206,180,ATTACK,'attack')
meta={'res':77,'source':'video-20261117-original-anna','frameW':320,'frameH':320,
      'uniformBounds':{'left':20,'top':30,'right':209,'bottom':299},
      'drawFootY':{'default':300/320,'attacking':300/320},'footOpaqueInset':0,
      'scaleBoost':1.12,'usePerFrameBounds':False,'flying':False,'hasSkeletonShadow':False,
      'hpAnims':[],'attackHpAnims':[],'animations':{},'stateSheets':{}}
for name,state,images in [('idle','default',idle),('attack','attacking',attack)]:
    sheet=Image.new('RGBA',(320*8,320*((len(images)+7)//8)));desc=[]
    for i,im in enumerate(images):
        x,y=i%8*320,i//8*320;sheet.paste(im,(x,y));b=im.getchannel('A').point(lambda v:255 if v>20 else 0).getbbox()
        desc.append({'x':x,'y':y,'w':320,'h':320,'bounds':{'left':b[0],'top':b[1],'right':b[2]-1,'bottom':b[3]-1}})
    filename=f'77.video-{name}-20261117.png';sheet.save(OUT/filename)
    meta['stateSheets'][state]=filename;meta['animations'][state]={'frameRate':30,'frames':desc}
    previews=[]
    for im in images:
        bg=Image.new('RGBA',(320,320),'#364b3c');bg.alpha_composite(im);previews.append(bg.convert('RGB'))
    previews[0].save(OUT/(name+'.webp'),save_all=True,append_images=previews[1:],duration=33,loop=0,quality=90)
(OUT/'77.json').write_text(json.dumps(meta,ensure_ascii=False,indent=2),encoding='utf-8')
print('prepared',len(idle),'idle frames;',len(attack),'attack frames')
