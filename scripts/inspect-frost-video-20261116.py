"""Extract unaltered video reference frames; no enhancement or repainting."""
from pathlib import Path
import cv2
from PIL import Image, ImageDraw

out = Path('output/frost-mage-video-20261116')
out.mkdir(parents=True, exist_ok=True)
cap = cv2.VideoCapture(r'D:\34434\极寒法师.mp4')
fps = cap.get(cv2.CAP_PROP_FPS)
sheet = Image.new('RGB', (440 * 4, 448 * 5), '#202020')
draw = ImageDraw.Draw(sheet)
for second in range(19):
    cap.set(cv2.CAP_PROP_POS_FRAMES, round(second * fps))
    ok, frame = cap.read()
    if not ok:
        continue
    im = Image.fromarray(cv2.cvtColor(frame, cv2.COLOR_BGR2RGB))
    im.save(out / f'original-{second:02d}s.png')
    x, y = (second % 4) * 440, (second // 4) * 448
    sheet.paste(im, (x, y))
    draw.text((x + 8, y + 423), f'{second}s / frame {round(second * fps)}', fill='white')
sheet.save(out / 'video-contact-sheet.jpg')
cap.release()
print(out.resolve())
