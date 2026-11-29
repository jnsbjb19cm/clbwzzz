"""Video-derived transparent sprites. Run --samples before full extraction."""
from pathlib import Path
import argparse
import json
import cv2
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'output/corn-video-20261116'
SOURCE = Path('W:/.gd/_video_work/frames_full')

# Quarter-size video coordinates, relative to (250,60). The quality stars
# below the front leaf are deliberately excluded, not reinterpreted as leaves.
IDLE = [(105,70),(139,72),(174,79),(188,91),(191,103),(184,117),
 (204,106),(220,92),(237,79),(248,95),(250,118),(260,127),
 (270,117),(290,113),(306,122),(316,141),(316,165),(309,176),
 (301,154),(296,147),(298,191),(302,238),(307,282),(306,313),
 (330,322),(355,330),(381,330),(398,322),(389,345),(370,364),
 (334,379),(298,391),(272,407),(252,425),(219,430),(195,444),
 (177,457),(156,463),(146,460),(149,441),(155,424),
 (138,432),(119,431),(95,420),(76,398),(59,374),(51,362),
 (46,378),(45,403),(40,412),(37,394),(39,364),(48,346),
 (65,337),(85,334),(106,343),(124,349),(120,317),(120,280),
 (126,240),(139,196),(151,150),(155,119),(148,101),(127,96),
 (111,85)]
ATTACK = [(75,105),(105,109),(141,109),(168,117),(174,127),
 (168,144),(184,124),(208,99),(236,79),(254,100),(266,126),
 (280,151),(296,150),(317,156),(333,172),(339,193),(338,214),
 (331,225),(324,198),(315,184),(314,218),(320,260),(324,300),
 (323,330),(345,339),(369,343),(389,343),(400,339),(387,357),
 (368,370),(337,383),(304,391),(278,405),(257,424),(218,432),
 (195,445),(176,458),(156,463),(146,461),(149,441),(155,424),
 (137,432),(117,428),(94,415),(75,394),(56,370),(48,361),
 (43,382),(42,404),(37,410),(36,390),(39,362),(48,346),
 (66,340),(91,339),(99,340),(100,311),(105,274),(119,233),
 (135,191),(146,157),(142,138),(119,131),(96,122),(77,117)]

def read(k):
    p = SOURCE / f'frame_{k:04d}.png'
    a = cv2.imdecode(np.fromfile(p, dtype=np.uint8), cv2.IMREAD_COLOR)
    if a is None: raise RuntimeError(f'Missing source frame: {p}')
    return cv2.resize(a, (960,540), interpolation=cv2.INTER_AREA)[60:540,250:700]

def seed(points):
    m = np.zeros((480,450),np.uint8)
    cv2.fillPoly(m,[np.array(points,np.int32)],255)
    return m

def refine(a,m):
    binary = (m > 127).astype(np.uint8)
    # The grounded leaves scarcely translate. Re-anchor this region each frame
    # so repeated optical-flow warps cannot grow into the green ground circle.
    leaf_guide = (seed(ATTACK)>0).astype(np.uint8)
    binary[335:] = leaf_guide[335:]
    sure = cv2.erode(binary,np.ones((9,9),np.uint8)) > 0
    far = cv2.dilate(binary,np.ones((7,7),np.uint8)) == 0
    labels = np.where(binary,cv2.GC_PR_FGD,cv2.GC_PR_BGD).astype(np.uint8)
    labels[sure] = cv2.GC_FGD
    labels[far] = cv2.GC_BGD
    cv2.grabCut(a,labels,None,np.zeros((1,65)),np.zeros((1,65)),2,cv2.GC_INIT_WITH_MASK)
    mask = np.isin(labels,[cv2.GC_FGD,cv2.GC_PR_FGD]).astype(np.uint8)
    mask = cv2.morphologyEx(mask,cv2.MORPH_CLOSE,np.ones((3,3),np.uint8))
    mask[335:] &= cv2.dilate(leaf_guide,np.ones((3,3),np.uint8))[335:]
    mask[464:] = 0
    n,ids,stats,_ = cv2.connectedComponentsWithStats(mask,8)
    if n > 1: mask = (ids == (1+np.argmax(stats[1:,cv2.CC_STAT_AREA]))).astype(np.uint8)
    return mask*255

def restore(a,mask):
    # Conservative denoise/sharpen: no invented details or synthetic poses.
    from scipy.ndimage import distance_transform_edt
    rgb = cv2.cvtColor(a,cv2.COLOR_BGR2RGB)
    rgb = cv2.bilateralFilter(rgb,5,12,3)
    rgb = cv2.addWeighted(rgb,1.6,cv2.GaussianBlur(rgb,(0,0),1.1),-.6,0)
    solid = cv2.erode(mask,np.ones((3,3),np.uint8))
    inds = distance_transform_edt(solid==0,return_distances=False,return_indices=True)
    edge = (mask>0)&(solid==0)
    rgb[edge] = rgb[inds[0][edge],inds[1][edge]]
    alpha = cv2.GaussianBlur(mask,(3,3),.55)
    rgba = Image.fromarray(np.dstack([rgb,alpha]))
    master = Image.new('RGBA',(640,640))
    master.paste(rgba.resize((558,595),Image.Resampling.LANCZOS),(41,20))
    return master

def process(name,start,end,reference,polygon):
    frames = {k:read(k) for k in range(start,end+1)}
    # Bread from the neighbouring unit occludes the rooted leaves in 588..599.
    # Restore only that region from the clean surrounding video frames, keeping
    # the original alpha silhouette rather than punching a transparent hole.
    before,after = read(584),read(604)
    yy,xx = np.mgrid[:480,:450]
    leaf_region = (yy>=300)&(yy<464)&(xx>=175)&(xx<450)
    for k in range(max(start,588),min(end,599)+1):
        a=frames[k];b,g,r=[a[...,i].astype(np.float32) for i in range(3)]
        occluded=(r>g*1.07)&(b>g*.48)&(r>110)&leaf_region
        occluded=cv2.dilate(occluded.astype(np.uint8),np.ones((17,17),np.uint8))
        blend=cv2.GaussianBlur(occluded.astype(np.float32),(9,9),2)
        blend*=leaf_region
        weight=(k-584)/20
        clean=cv2.addWeighted(before,1-weight,after,weight,0)
        frames[k]=np.clip(a*(1-blend[...,None])+clean*blend[...,None],0,255).astype(np.uint8)
    masks = {reference:refine(frames[reference],seed(polygon))}
    flow = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM)
    gx,gy = np.meshgrid(np.arange(450,dtype=np.float32),np.arange(480,dtype=np.float32))
    for direction,seq in [(1,range(reference+1,end+1)),(-1,range(reference-1,start-1,-1))]:
        for k in seq:
            previous = k-direction
            f = flow.calc(cv2.cvtColor(frames[k],cv2.COLOR_BGR2GRAY),cv2.cvtColor(frames[previous],cv2.COLOR_BGR2GRAY),None)
            warped = cv2.remap(masks[previous],gx+f[...,0],gy+f[...,1],cv2.INTER_LINEAR,borderMode=cv2.BORDER_CONSTANT)
            masks[k] = refine(frames[k],warped)
            if k%20 == 0: print(name,k,flush=True)
    directory = OUT/name
    directory.mkdir(parents=True,exist_ok=True)
    images=[]
    for k in range(start,end+1):
        im=restore(frames[k],masks[k]);im.save(directory/f'{k:04d}.png');images.append(im)
    return images

def pack(name,images):
    columns=10;cell=320
    atlas=Image.new('RGBA',(columns*cell,((len(images)+columns-1)//columns)*cell))
    descriptors=[]
    for i,im in enumerate(images):
        small=im.resize((cell,cell),Image.Resampling.LANCZOS)
        x=(i%columns)*cell;y=(i//columns)*cell;atlas.paste(small,(x,y))
        box=small.getchannel('A').point(lambda v:255 if v>20 else 0).getbbox()
        descriptors.append(dict(x=x,y=y,w=cell,h=cell,bounds=dict(left=box[0],top=box[1],right=box[2]-1,bottom=box[3]-1)))
    atlas.save(OUT/f'70.video-{name}-20261116.png')
    preview=[]
    for im in images:
        bg=Image.new('RGBA',(320,320),'#365839');bg.alpha_composite(im.resize((320,320),Image.Resampling.LANCZOS));preview.append(bg.convert('RGB'))
    preview[0].save(OUT/f'{name}.webp',save_all=True,append_images=preview[1:],duration=[17 if i%3!=2 else 16 for i in range(len(preview))],loop=0,quality=90)
    return descriptors

def main():
    parser=argparse.ArgumentParser();parser.add_argument('--samples',action='store_true');args=parser.parse_args()
    OUT.mkdir(parents=True,exist_ok=True)
    if args.samples:
        canvas=Image.new('RGB',(1280,640),'#393939')
        for i,(k,p) in enumerate([(100,IDLE),(600,ATTACK)]):
            a=read(k);im=restore(a,refine(a,seed(p)));canvas.paste(im,(i*640,0),im)
        canvas.save(OUT/'samples.png');print(OUT/'samples.png');return
    result={}
    sequence=process('sequence',506,709,600,ATTACK)
    for name,start,end,ims in [('idle',506,575,sequence[:70]),('attack',576,709,sequence[70:])]:
        result[name]={'sourceFrames':[start,end],'frameRate':60,'frames':pack(name,ims)}
    (OUT/'frames.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
    print('DONE',OUT,flush=True)

if __name__=='__main__':main()
