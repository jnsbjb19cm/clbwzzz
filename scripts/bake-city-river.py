"""Bake a looping transparent water layer from the blue channels of the city painting."""
from pathlib import Path
import cv2
import numpy as np
from PIL import Image

assets = Path(__file__).resolve().parents[1] / "assets/background"
source = Image.open(assets / "hallbackground.png").convert("RGB")
w, h = 818, 481
rgb = np.array(source.resize((w, h), Image.Resampling.LANCZOS))
x, y = np.meshgrid(np.arange(w, dtype=np.float32), np.arange(h, dtype=np.float32))
hue, sat, val = cv2.split(cv2.cvtColor(rgb, cv2.COLOR_RGB2HSV))
water = ((hue > 77) & (hue < 108) & (sat > 56) & (val > 42)).astype("uint8")
# Exclude the sky and the blue details on buildings. Keep the connected stream surfaces.
region = np.zeros((h,w),np.uint8)
outline = [(135,115),(185,105),(200,174),(242,201),(265,226),(305,246),
           (390,246),(437,212),(464,178),(424,146),(465,107),(492,118),
           (469,156),(484,179),(522,209),(498,252),(418,292),(378,286),
           (355,317),(292,314),(266,286),(210,264),(137,223),(130,159)]
cv2.fillPoly(region,[np.rint(np.array(outline)*[w/660,h/370]).astype("int32")],1)
water *= region
n,labels,stats,_ = cv2.connectedComponentsWithStats(water)
keep = np.flatnonzero(stats[1:,cv2.CC_STAT_AREA] > 30)+1
depth = cv2.distanceTransform(np.isin(labels,keep).astype("uint8"),cv2.DIST_L2,5)
weight = np.clip((depth-1)/6,0,1)
alpha = (weight*250).astype("uint8")
frames = []
for i in range(48):
    phase = np.float32(2*np.pi*i/48)
    # Both tributaries feed the lower pool. Displace the painting's reflections
    # along each bank and carry narrow glints downstream with the same phase.
    downstream = np.tanh((406-x)/83)
    u = x*downstream*.042 + y*.18
    crest = np.sin(u-phase*2 + .8*np.sin(x*.042+y*.045-phase))
    cross = np.sin(y*.36+x*.019-phase*3)
    dx = (5.1*crest+2.0*cross)*weight*downstream
    dy = (3.2*crest + 1.25*np.sin(x*.058-phase))*weight
    warped = cv2.remap(rgb,x+dx,y+dy,cv2.INTER_LINEAR).astype("float32")
    glint = (np.maximum(0, crest)**10 * (.5+.5*cross)**2 * 27 - 3)*weight
    # Narrow neighbouring crests form broken ribbons that travel over the broader reflection.
    ribbon = np.sin(y*.29 + x*.031 + 1.8*np.sin(x*.047 - phase) - phase*4)
    glint += (np.maximum(0, ribbon)**7 * np.maximum(0, crest*.65+.35) * 70 - 4)*weight
    warped += glint[:,:,None] * np.array([.72,1,1.12],dtype="float32")
    pixels = np.dstack((warped.clip(0,255).astype("uint8"), alpha))
    frames.append(Image.fromarray(pixels))
frames[0].save(assets/"city-river.webp",save_all=True,append_images=frames[1:],
               duration=80,loop=0,quality=86,method=4)

# Store the same decoded frames in a static atlas. The city advances this on its
# own timeline, including in browsers configured to pause animated images.
from PIL import ImageSequence
with Image.open(assets / "city-river.webp") as animation:
    tiles = [frame.convert("RGBA") for frame in ImageSequence.Iterator(animation)]
    bounds = tiles[0].getchannel("A").getbbox()
    left, top, right, bottom = bounds
    crop = (left - 1, top - 1, right + 1, bottom + 1)
    tile_w, tile_h = crop[2] - crop[0], crop[3] - crop[1]
    columns = 8
    rows = len(tiles) // columns
    assert len(tiles) == columns * rows and all(t.getchannel("A").getbbox() == bounds for t in tiles)
    atlas = Image.new("RGBA", (tile_w * columns, tile_h * rows))
    for index, tile in enumerate(tiles):
        atlas.paste(tile.crop(crop), (index % columns * tile_w, index // columns * tile_h))
    atlas.save(assets / "city-river-frames.webp", lossless=True, method=4)
    import json
    layout = {"width": animation.width, "height": animation.height, "x": crop[0], "y": crop[1],
              "frameWidth": tile_w, "frameHeight": tile_h, "columns": columns, "rows": rows,
              "frameMs": animation.info["duration"]}
    path = assets.parents[1] / "src/data/cityRiverFrames.json"
    path.write_text(json.dumps(layout, indent=2) + "\n", encoding="utf8")
