"""Inspect the user's replacement video. Does not modify any runtime assets."""
from pathlib import Path
import cv2
from PIL import Image, ImageDraw
ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'output/frost-mage-video-v2-20261117'
OUT.mkdir(parents=True,exist_ok=True)
cap=cv2.VideoCapture(r'D:\视频\202611172150.mp4')
times=[6+i*.5 for i in range(24)]
sheet=Image.new('RGB',(260*6,312*4),'#222')
draw=ImageDraw.Draw(sheet)
for i,t in enumerate(times):
    cap.set(cv2.CAP_PROP_POS_MSEC,t*1000)
    ok,frame=cap.read()
    if not ok:raise RuntimeError(f'Missing video frame at {t}')
    crop=frame[650:2110,850:2150]
    im=Image.fromarray(cv2.cvtColor(crop,cv2.COLOR_BGR2RGB)).resize((650,730),Image.Resampling.LANCZOS)
    im.save(OUT/f'original-{round(t*60):04d}.png')
    x,y=i%6*260,i//6*312
    sheet.paste(im.resize((260,292)),(x,y))
    draw.text((x+6,y+294),f'{t:.1f}s / {round(t*60)}',fill='white')
cap.release()
sheet.save(OUT/'timeline.jpg',quality=85)
print(OUT)
