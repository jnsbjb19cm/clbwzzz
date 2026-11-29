"""Pack game sheets from the retained full-size video cutouts."""
import json
import math
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
DEST = ROOT / "assets/sprites/unit_anim"
CORN = ROOT / "output/corn-video-20261116"
FROST = ROOT / "output/frost-mage-video-v2-20261117"


def frost_frame(index, size):
    img = Image.open(FROST / f"candidate-{index:04}.png").convert("RGBA")
    bottom = img.getchannel("A").point(lambda a: 255 if a > 100 else 0).getbbox()[3] - 1
    aligned = Image.new("RGBA", img.size)
    aligned.alpha_composite(img, (0, 660 - bottom))
    return aligned.resize(size, Image.Resampling.LANCZOS)


def frost_idle(size, count):
    poses = []
    for index in range(514, 523, 2):
        pixels = np.array(frost_frame(index, size), dtype=np.float32)
        pixels[:, :, :3] *= pixels[:, :, 3:4] / 255
        poses.append(pixels)
    for index in range(count):
        phase = (1 - math.cos(math.tau * index / count)) * .5 * (len(poses) - 1)
        lo = int(phase)
        mix = phase - lo
        frame = .85 * poses[2] + .15 * (poses[lo] * (1-mix) + poses[min(lo+1,4)] * mix)
        alpha = frame[:, :, 3:4]
        frame[:, :, :3] = np.divide(frame[:, :, :3] * 255, alpha, out=np.zeros_like(frame[:, :, :3]), where=alpha>0)
        yield Image.fromarray(np.rint(frame).clip(0,255).astype("uint8"))


def pack_frost_pages(meta, dest):
    # Keep the logical canvas and frame anchors. Only stored pixels move.
    import hashlib
    for state, source in list(meta["stateSheets"].items()):
        with Image.open(dest / source) as original:
            entries = meta["animations"][state]["frames"]
            frames = [original.crop((e["x"], e["y"], e["x"]+e["w"], e["y"]+e["h"])) for e in entries]
        boxes = [im.getchannel("A").getbbox() for im in frames]
        bounds = meta["uniformBounds"]
        boxes.append((bounds["left"], bounds["top"], bounds["right"]+1, bounds["bottom"]+1))
        box = tuple(fn(b[i] for b in boxes) for i,fn in enumerate((min,min,max,max)))
        w,h = box[2]-box[0], box[3]-box[1]
        unique, locations = [], {}
        for frame,entry in zip(frames,entries,strict=True):
            cropped = frame.crop(box)
            key = hashlib.sha256(cropped.tobytes()).digest()
            if key not in locations:
                locations[key] = len(unique)
                unique.append(cropped)
            slot = locations[key]
            entry.update(page=slot//4,x=(slot%2)*w,y=((slot%4)//2)*h,w=w,h=h)
        pages = []
        for start in range(0,len(unique),4):
            group = unique[start:start+4]
            page = Image.new("RGBA",(min(2,len(group))*w,math.ceil(len(group)/2)*h))
            for i,frame in enumerate(group):
                page.paste(frame,((i%2)*w,(i//2)*h))
            name = f"77.{state}-{start//4}.png"
            page.save(dest / name)
            pages.append(name)
        meta["stateSheets"][state] = pages
        meta.setdefault("stateSheetOrigins",{})[state] = list(box[:2])


def pack(card, size, source_size, base_bounds, state_frames):
    meta_path = DEST / f"{card}.json"
    meta = json.loads(meta_path.read_text(encoding="utf-8"))
    w, h = size
    for state, frames in state_frames.items():
        entries = meta["animations"][state]["frames"]
        cols = math.ceil(math.sqrt(len(entries) * h / w))
        sheet = Image.new("RGBA", (cols*w, math.ceil(len(entries)/cols)*h))
        for i, (img, entry) in enumerate(zip(frames, entries, strict=True)):
            alpha = img.getchannel("A")
            body = img.convert("RGB").filter(ImageFilter.UnsharpMask(radius=1, percent=48, threshold=4))
            body.putalpha(alpha)
            x, y = i%cols*w, i//cols*h
            sheet.paste(body,(x,y))
            l,t,r,b = alpha.point(lambda a: 255 if a > (20 if card == 70 else 100) else 0).getbbox()
            entry.update(x=x,y=y,w=w,h=h,bounds=dict(left=l,top=t,right=r-1,bottom=b-1))
        name = f"{card}.hd-{state}.png"
        sheet.save(DEST/name, compress_level=6)
        meta["stateSheets"][state] = name
    meta.update(frameW=w, frameH=h)
    scale_x, scale_y = w / source_size[0], h / source_size[1]
    meta["uniformBounds"] = {
        "left": round(base_bounds["left"] * scale_x),
        "top": round(base_bounds["top"] * scale_y),
        "right": round((base_bounds["right"] + 1) * scale_x) - 1,
        "bottom": round((base_bounds["bottom"] + 1) * scale_y) - 1,
    }
    if card == 77:
        pack_frost_pages(meta, DEST)
    meta_path.write_text(json.dumps(meta, ensure_ascii=False, indent=2)+"\n",encoding="utf-8")


if __name__ == "__main__":
    info = json.loads((CORN/"frames.json").read_text())
    bounds = [f["bounds"] for a in info.values() for f in a["frames"]]
    corn_bounds = {k:(min if k in ("left","top") else max)(b[k] for b in bounds) for k in bounds[0]}
    def corn_frames(name):
        start,end = info[name]["sourceFrames"]
        for index in range(start,end+1):
            with Image.open(CORN/"sequence"/f"{index:04}.png") as img:
                yield img.resize((400,400),Image.Resampling.LANCZOS)
    pack(70,(400,400),(320,320),corn_bounds,{"default":corn_frames("idle"),"attacking":corn_frames("attack")})
    size = (520,584)
    pack(77,size,(390,438),dict(left=90,top=66,right=246,bottom=396),
         {"default":frost_idle(size,48),"attacking":(frost_frame(i,size) for i in range(398,511,2))})
