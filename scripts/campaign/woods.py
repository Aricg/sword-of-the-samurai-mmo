#!/usr/bin/env python3
"""Draw the hand-placed forest and bamboo of vegetation-clusters.json onto the province maps.

Usage (from the repository root; needs Pillow and the export from PROVINCIAL_MAPS.txt):
  python3 scripts/campaign/woods.py [--export DIR] [--clusters FILE] [--out DIR] [Province ...]
With no provinces, renders every province in the clusters file and a contact sheet, and writes woods.json
beside this script: the trees that woods.ts draws in the game, so run it after changing a cluster.
Each tree is [stamp, x, y], back to front. Stamps 0-2 are forest and 3-5 bamboo, in the order below.
"""
import argparse, base64, glob, json, math, os, random, sys
from PIL import Image, ImageDraw

W, H, GROUND = 320, 200, 10

def S(rows): return rows.strip('\n').split('\n')

# '.' transparent, hex digit = palette index. 2 dark green, 4 dark red, a light green.
FOREST = [S("""
..444..
.42222.
4222222
2222222
.22222.
...4...
"""), S("""
.444.
42222
22222
.222.
..4..
"""), S("""
...444...
.4422224.
422222222
222222222
.2222222.
..4...4..
""")]
BAMBOO = [S("""
....2...
.2..2.2.
2.2.2..2
...22.2.
....2.2.
....a.2.
....2.a.
....2.2.
....2.2.
...44.4.
"""), S("""
..2..
.22.2
2.2.2
..2a.
..a.2
..2.2
..2.2
.44.4
"""), S("""
...2.
2.22.
.2.2.2
...2.
..2..
..a.2
..2.a
..2.2
.44.4
""")]
FOREST_WEIGHTS, BAMBOO_WEIGHTS = [3, 3, 2], [3, 3, 2]
# Scatter settings: x step, y step, density threshold. Do not tune per province; move clusters instead.
FOREST_GRID = (4, 4, 0.36)
BAMBOO_GRID = (4, 5, 0.30)

def size(st): return max(len(r) for r in st), len(st)

# Smooth value noise: ragged edges and clearings. Fixed seed, so every province shares one texture.
_rng = random.Random(1989)
_NG = [[_rng.random() for _ in range(40)] for _ in range(30)]
def noise(x, y, s=18):
    gx, gy = max(0, x)/s, max(0, y)/s; i, j = int(gx), int(gy); fx, fy = gx-i, gy-j
    fx, fy = fx*fx*(3-2*fx), fy*fy*(3-2*fy)
    a, b, c, d = _NG[j][i], _NG[j][i+1], _NG[j+1][i], _NG[j+1][i+1]
    return a + (b-a)*fx + (c-a)*fy + (a-b-c+d)*fx*fy

def grow(mask, n):
    for _ in range(n):
        new = mask[:]
        for i, on in enumerate(mask):
            if not on: continue
            x, y = i % W, i // W
            if x > 0: new[i-1] = True
            if x < W-1: new[i+1] = True
            if y > 0: new[i-W] = True
            if y < H-1: new[i+W] = True
        mask = new
    return mask

def keepout_for(variants):
    """Ground only. 2 px clear of roads, rivers, coast, labels, arrows; 1 px clear of red/green inks
    (mountains and icon rims). The union of all four castle-count variants, so no icon is ever covered."""
    pics = [base64.b64decode(v['picture']) for v in variants]
    solid = [any(p[i] != GROUND for p in pics) for i in range(W*H)]
    inks = [solid[i] and all(p[i] in (2, 4, GROUND) for p in pics) for i in range(W*H)]
    other = [s and not k for s, k in zip(solid, inks)]
    return [a or b for a, b in zip(grow(other, 2), grow(inks, 1))]

def field(blobs, x, y):
    return sum(k * math.exp(-(((x-cx)/rx)**2 + ((y-cy)/ry)**2)) for cx, cy, rx, ry, k in blobs)

def scatter(blobs, stamps, weights, grid, seed):
    step, ystep, thresh = grid
    r = random.Random(seed); pts = []
    for gy in range(0, H, ystep):
        for gx in range(0, W, step):
            x = gx + r.randint(-step//2, step//2) + (step//2 if (gy//ystep) % 2 else 0)
            y = gy + r.randint(-1, 1)
            d = field(blobs, x, y) * (0.55 + 0.9*noise(x, y))
            if d > thresh + 0.25*r.random():
                st = r.choices(stamps, weights=weights)[0]
                w, h = size(st)
                pts.append((y + h, x - w//2, y, st))
    return pts

def fits(keep, st, x0, y0):
    for j, row in enumerate(st):
        for i, ch in enumerate(row):
            if ch == '.': continue
            X, Y = x0+i, y0+j
            if not (0 <= X < W and 0 <= Y < H) or keep[Y*W+X]: return False
    return True

def place(keep, spec, forest=True, bamboo=True):
    seed = spec.get('seed', 7); pts = []
    if forest and spec.get('forest'): pts += scatter(spec['forest'], FOREST, FOREST_WEIGHTS, FOREST_GRID, seed)
    if bamboo and spec.get('bamboo'): pts += scatter(spec['bamboo'], BAMBOO, BAMBOO_WEIGHTS, BAMBOO_GRID, seed+1)
    pts.sort(key=lambda p: (p[0], p[1]))              # back to front by foot line, as RP draws its ranges
    ok = [p for p in pts if fits(keep, p[3], p[1], p[2])]
    # A lone stamp reads as an icon, not terrain: keep only those with two neighbours of their own kind.
    return [p for p in ok if sum(1 for q in ok if q is not p and (q[3] in FOREST) == (p[3] in FOREST)
                                  and abs(q[1]-p[1]) <= 9 and abs(q[2]-p[2]) <= 7) >= 2]

def compose(picture, keep, spec, **kinds):
    px = list(picture); ok = place(keep, spec, **kinds)
    for _, x0, y0, st in ok:
        for j, row in enumerate(st):
            for i, ch in enumerate(row):
                if ch != '.': px[(y0+j)*W + x0+i] = int(ch, 16)
    return px, sum(p[3] in FOREST for p in ok), sum(p[3] in BAMBOO for p in ok)

def image(px, pal, scale):
    im = Image.new('RGB', (W, H)); im.putdata([pal[p] for p in px])
    return im.resize((W*scale, H*scale), Image.NEAREST)

def guide(px, pal, spec, keep):
    """4x picture with a 10 px grid labelled every 20 px, the keep-out area tinted, and the clusters outlined."""
    im = image(px, pal, 4); d = ImageDraw.Draw(im, 'RGBA')
    for i, k in enumerate(keep):
        if k and px[i] == GROUND: d.rectangle([i % W*4, i//W*4, i % W*4+3, i//W*4+3], fill=(255, 0, 255, 50))
    for x in range(0, W, 10): d.line([x*4, 0, x*4, H*4], fill=(0, 0, 0, 90 if x % 20 == 0 else 35))
    for y in range(0, H, 10): d.line([0, y*4, W*4, y*4], fill=(0, 0, 0, 90 if y % 20 == 0 else 35))
    for x in range(0, W, 20): d.text((x*4+2, 2), str(x), fill=(0, 0, 0))
    for y in range(20, H, 20): d.text((2, y*4+2), str(y), fill=(0, 0, 0))
    for kind, col in (('forest', (120, 0, 0, 255)), ('bamboo', (0, 0, 160, 255))):
        for n, (cx, cy, rx, ry, k) in enumerate(spec.get(kind, [])):
            d.ellipse([(cx-rx)*4, (cy-ry)*4, (cx+rx)*4, (cy+ry)*4], outline=col, width=2)
            d.text((cx*4-6, cy*4-5), kind[0].upper() + str(n), fill=col)
    return im

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--export', help='a test/generated/provincial-* directory (default: newest)')
    ap.add_argument('--clusters', default='vegetation-clusters.json')
    ap.add_argument('--out', default='test/generated/vegetation')
    ap.add_argument('provinces', nargs='*')
    a = ap.parse_args()
    export = a.export or max(glob.glob('test/generated/provincial-*'), key=os.path.getmtime, default=None)
    if not export: sys.exit('No province export. Run the BEGIN EXPORT block in PROVINCIAL_MAPS.txt first.')
    clusters = json.load(open(a.clusters)) if os.path.exists(a.clusters) else {}
    names = a.provinces or [k for k in clusters if not k.startswith('_')]
    os.makedirs(a.out, exist_ok=True)
    sheet = []; trees = {}
    for name in names:
        variants = json.load(open(os.path.join(export, name + '.json')))
        m = variants[0]
        pal6 = base64.b64decode(m['palette'])
        pal = [tuple((pal6[k*3+j] << 2) | (pal6[k*3+j] >> 4) for j in range(3)) for k in range(256)]
        pic = base64.b64decode(m['picture']); keep = keepout_for(variants)
        spec = clusters.get(name, {})
        both, nf, nb = compose(pic, keep, spec)
        trees[name] = [[(FOREST + BAMBOO).index(st), x, y] for _, x, y, st in place(keep, spec)]
        image(list(pic), pal, 4).save(os.path.join(a.out, name + '-original.png'))
        image(compose(pic, keep, spec, bamboo=False)[0], pal, 4).save(os.path.join(a.out, name + '-forest.png'))
        image(compose(pic, keep, spec, forest=False)[0], pal, 4).save(os.path.join(a.out, name + '-bamboo.png'))
        image(both, pal, 4).save(os.path.join(a.out, name + '-combined.png'))
        guide(both, pal, spec, keep).save(os.path.join(a.out, name + '-guide.png'))
        image(both, pal, 1).save(os.path.join(a.out, name + '.png'))
        sheet.append((name, image(both, pal, 1)))
        print(f'{name}: {nf} forest, {nb} bamboo stamps')
    if len(sheet) > 1:
        cols = 6; rows = (len(sheet) + cols - 1) // cols
        cs = Image.new('RGB', (cols*(W*2+8), rows*(H*2+22)), (20, 25, 35)); d = ImageDraw.Draw(cs)
        for i, (name, im) in enumerate(sheet):
            x, y = i % cols*(W*2+8), i//cols*(H*2+22)
            cs.paste(im.resize((W*2, H*2), Image.NEAREST), (x+4, y+18)); d.text((x+6, y+4), name, fill=(240, 230, 200))
        cs.save(os.path.join(a.out, 'contact-sheet.png'))
    if not a.provinces:
        with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'woods.json'), 'w') as f:
            f.write('{\n' + ',\n'.join(f'  {json.dumps(k)}: {json.dumps(v, separators=(",", ":"))}' for k, v in trees.items()) + '\n}\n')
    print(a.out)

main()
