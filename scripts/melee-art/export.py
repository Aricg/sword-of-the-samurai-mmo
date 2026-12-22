"""Writes the melee tiles of tiles.py as native/melee_art.h, two pixels a byte.
Run from the repository's root: python3 scripts/melee-art/export.py (needs numpy)."""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
from tiles import *

# name: its variants, all of one size
ART = {
    "FLOOR": [forest_floor(s) for s in range(1, 7)],
    "PATH": [forest_path(s) for s in range(1, 5)],
    "FERN": [fern(s) for s in range(7, 11)],
    "TRUNK": [trunk(4, 11)],
    "GREAT_TRUNK": [trunk(9, 16)],
    "CROWN": [crown(22, s) for s in range(1, 6)],
    "CEDAR": [cedar(22, s) for s in range(1, 4)],
    "GREAT_CROWN": [crown(42, s) for s in range(1, 5)],
    "GREAT_CEDAR": [cedar(42, s) for s in range(1, 4)],
    "BOULDER": [boulder(s) for s in range(6, 9)],
    "STUMP": [stump()],
    "LOG": [log()],
    "BAMBOO_FLOOR": [bamboo_floor(s) for s in range(1, 7)],
    "BAMBOO": [bamboo(s, 7) for s in range(1, 8)],
    "BAMBOO_CLUMP": [bamboo(s, 4, 18 / C) for s in range(1, 5)],
    "BAMBOO_THIN": [bamboo(s, 2) for s in range(1, 6)],
    "BAMBOO_SHOOTS": [shoots(s) for s in range(1, 4)],
    "BAMBOO_CUT": [cut(1)],
    "BAMBOO_DOWN": [bamboo_down()],
}
out = ["// Written by scripts/melee-art/export.py: the melee's new tiles in its sheets' colour numbers, two pixels a byte, 0 clear.",
       "enum { " + ", ".join("ART_" + n for n in ART) + ", ARTS };", "static const uint8_t art_pixels[] = {"]
table, at = [], 0
for name, variants in ART.items():
    h, w = variants[0].shape
    assert all(v.shape == (h, w) for v in variants), name
    flat = np.concatenate([v.ravel() for v in variants])
    if len(flat) % 2: flat = np.append(flat, 0)
    packed = (flat[::2] | flat[1::2] << 4).tolist()
    table.append(f"  {{ {w}, {h}, {len(variants)}, {at} }},  // {name}")
    for k in range(0, len(packed), 32): out.append(",".join(map(str, packed[k:k + 32])) + ",")
    at += len(packed)
out += ["};", "static const struct { uint8_t width, height, variants; int at; } arts[ARTS] = {", *table, "};", ""]
Path("native/melee_art.h").write_text("\n".join(out))
print(at, "bytes")
