"""Repack large combat textures without changing their frames, bounds or timing."""
import hashlib
import json
import math
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1] / 'assets' / 'sprites'
GROUPS = {'unit_anim': ['2', '6', '20', '21', '25', '28', '32', '36', '41', '51', '58', '60', '66', '67', '70', '75', 'qualityLightCircle'], 'skill_anim': ['503', '517']}


def write_tight_atlas(directory, name, metadata, cells, frames, references, *, write_metadata=True):
    # One transparent gutter around each trimmed cell prevents adjacent poses
    # bleeding together when the browser scales or mirrors a texture.
    bounds = {i: tuple(frame['paintBounds']) for frame, i in zip(frames, references)}
    tiles = {i: cells[i].crop(box) for i, box in bounds.items() if box[2] > box[0]}
    ordered = sorted(tiles, key=lambda i: (-tiles[i].height, -tiles[i].width))
    min_width = max(tile.width + 2 for tile in tiles.values())

    def shelves(width):
        positions = {}
        x = y = row_height = used_width = 0
        for i in ordered:
            w, h = tiles[i].size
            if x + w + 2 > width:
                x, y, row_height = 0, y + row_height, 0
            positions[i] = (x + 1, y + 1)
            x += w + 2
            row_height = max(row_height, h + 2)
            used_width = max(used_width, x)
        return used_width, y + row_height, positions

    layouts = (shelves(width) for width in range(math.ceil(min_width/64)*64, 4097, 64))
    width, height, positions = min((v for v in layouts if v[1] <= 4096),
                                   key=lambda v: (v[0]*v[1], max(v[0],v[1])))
    texture = Image.new('RGBA', (width, height))
    for i, tile in tiles.items():
        x, y = positions[i]
        texture.paste(tile, (x, y))
        assert texture.crop((x, y, x+tile.width, y+tile.height)).tobytes() == tile.tobytes()
    for frame, i in zip(frames, references):
        frame['paintAt'] = positions.get(i, (0, 0))
    if 'sheetLayout' in metadata:
        metadata['sheetLayout'].update(mode='alpha-packed', width=width, height=height)
    out = directory / (name + '.tight.webp')
    texture.save(out, lossless=True, method=4, exact=True)
    with Image.open(out) as decoded:
        assert decoded.convert('RGBA').tobytes() == texture.tobytes()
    if write_metadata:
        (directory / (name + '.tight.json')).write_text(
            json.dumps(metadata, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print(name, 'tight texture', texture.size)


def pack_state_pages(directory, name, metadata):
    # Corn has two independent HD sheets. Keep the existing 60 fps timelines
    # and put consecutive poses on small pages to bound each texture upload.
    for state, filename in metadata['stateSheets'].copy().items():
        with Image.open(directory / filename) as source:
            original = source.convert('RGBA')
        frames = metadata['animations'][state]['frames']
        names = []
        for start in range(0, len(frames), 16):
            chunk = frames[start:start + 16]
            tiles = []
            for frame in chunk:
                x, y, w, h = (frame[k] for k in ('x', 'y', 'w', 'h'))
                cell = original.crop((x, y, x+w, y+h))
                bounds = cell.getchannel('A').getbbox()
                if bounds:
                    l, t, r, b = bounds
                    bounds = [max(0,l-2), max(0,t-2), min(w,r+2), min(h,b+2)]
                else:
                    bounds = [0,0,0,0]
                frame['paintBounds'] = bounds
                tiles.append(cell.crop(bounds))
            cw = max(tile.width for tile in tiles) + 2
            ch = max(tile.height for tile in tiles) + 2
            page = Image.new('RGBA', (min(len(tiles),4)*cw, math.ceil(len(tiles)/4)*ch))
            for idx, (frame,tile) in enumerate(zip(chunk,tiles)):
                x, y = idx%4*cw+1, idx//4*ch+1
                page.paste(tile, (x,y))
                frame.update(page=len(names), paintAt=[x,y])
            filename = f'{name}.{state}.{len(names)}.tight.webp'
            page.save(directory / filename, lossless=True, exact=True, method=4)
            with Image.open(directory / filename) as decoded:
                assert decoded.convert('RGBA').tobytes() == page.tobytes()
            names.append(filename)
        metadata['stateSheets'][state] = names
    (directory / (name + '.tight.json')).write_text(
        json.dumps(metadata, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')


def pack(directory, name):
    metadata = json.loads((directory / (name + '.json')).read_bytes())
    if name == '70':
        return pack_state_pages(directory, name, metadata)
    source = Image.open(directory / (name + '.png')).convert('RGBA')
    frames = metadata.get('frames') or [
        frame for animation in metadata['animations'].values() for frame in animation['frames']
    ]
    w, h = metadata['frameW'], metadata['frameH']
    cells, indexes, references = [], {}, []
    for frame in frames:
        x, y = frame['x'], frame['y']
        assert (w, h) == (frame['w'], frame['h'])
        pixels = source.crop((x, y, x + w, y + h))
        key = hashlib.sha256(pixels.tobytes()).digest()
        if key not in indexes:
            indexes[key] = len(cells)
            cells.append(pixels)
        references.append(indexes[key])

    for frame, i in zip(frames, references):
        # Preserve even faint particles and a transparent sampling border.
        bounds = cells[i].getchannel('A').getbbox()
        if bounds:
            l, t, r, b = bounds
            frame['paintBounds'] = [max(0, l-2), max(0, t-2), min(w, r+2), min(h, b+2)]
        else:
            frame['paintBounds'] = [0, 0, 0, 0]
    if name == '75':
        # Isolate the large boss's idle texture from its attack and death animations.
        # Coordinates and sizing still refer to the original full cells.
        metadata['stateSheets'] = {}
        metadata['fullFrameStateSheets'] = True
        offset = 0
        for state, animation in metadata['animations'].items():
            sequence = animation['frames']
            basename = f'{name}.{state}'
            write_tight_atlas(directory, basename, {}, cells, sequence,
                              references[offset:offset+len(sequence)], write_metadata=False)
            metadata['stateSheets'][state] = basename + '.tight.webp'
            offset += len(sequence)
        (directory / (name + '.tight.json')).write_text(
            json.dumps(metadata, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
        return
    # New combat textures only need the packed layout. Other grid files also serve
    # existing builds that already reference those versioned URLs.
    if name not in {'2', '58', '66', '67', '503', '517', 'qualityLightCircle'}:
        write_tight_atlas(directory, name, metadata, cells, frames, references)
        return

    cols = min(range(1, len(cells) + 1), key=lambda n: (
        max(n*w, math.ceil(len(cells)/n)*h), n*math.ceil(len(cells)/n)))
    atlas = Image.new('RGBA', (cols*w, math.ceil(len(cells)/cols)*h))
    assert max(atlas.size) <= 4096
    for i, pixels in enumerate(cells):
        atlas.paste(pixels, (i % cols*w, i // cols*h))
    for frame, i in zip(frames, references):
        x, y = i % cols*w, i // cols*h
        assert atlas.crop((x,y,x+w,y+h)).tobytes() == cells[i].tobytes()
        frame.update(x=x, y=y)
    if 'sheetLayout' in metadata:
        metadata['sheetLayout'].update(mode='grid-deduplicated', maxHeight=4096,
                                       width=atlas.width, height=atlas.height)
    atlas.save(directory / (name + '.grid.png'), optimize=True)
    (directory / (name + '.grid.json')).write_text(
        json.dumps(metadata, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print(name, source.size, '->', atlas.size, len(frames), 'frames')
    if name != 'qualityLightCircle':
        write_tight_atlas(directory, name, metadata, cells, frames, references)


if __name__ == '__main__':
    for group, names in GROUPS.items():
        for name in names:
            pack(ROOT / group, name)
