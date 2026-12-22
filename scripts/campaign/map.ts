// Use the host's copy of RP to paint just this province. No catalog or executable is served.
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import type { Exit, ProvinceMap } from "../../src/campaign/travel.ts";
import { hostModule } from "../host-module.ts";
import { provinces } from "./provinces.ts";
import { plant, woodsOf } from "./woods.ts";

/** RP's terrain has a number for each province, under the arrows that lead there. Their names are painted blue on white, each by its arrow. */
function exitsOf(tiles: number[], picture: Uint8Array): Exit[] {
  const signs: NonNullable<Exit["sign"]>[] = [], seen = new Set<number>();
  for (let p = 0; p < picture.length; p++) {
    if (picture[p] !== 15 || seen.has(p)) continue;
    let left = 320, right = 0, top = 200, bottom = 0, ink = 0;
    const patch = [p];
    seen.add(p);
    for (let n = patch.pop(); n !== undefined; n = patch.pop()) {
      const x = n % 320, y = Math.floor(n / 320);
      left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
      for (const next of [x > 0 ? n - 1 : -1, x < 319 ? n + 1 : -1, n - 320, n + 320])
        if (picture[next] === 15 && !seen.has(next)) { seen.add(next); patch.push(next); }
    }
    for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++) ink += +(picture[y * 320 + x] === 1);
    if (ink > 10 && right - left >= 10 && bottom - top >= 5) signs.push({ x: left, y: top, w: right - left + 1, h: bottom - top + 1 });
  }
  return Object.keys(provinces).flatMap((province, i) => {
    // (down each column in turn, as RP looks for where a traveller arrives)
    const cells = tiles.flatMap((tile, c) => tile === 0x36 + i ? [c] : []).sort((a, b) => a % 20 - b % 20 || a - b);
    if (!cells.length) return [];
    const x = cells[0] % 20 * 16 + 8, y = Math.floor(cells[0] / 20) * 10 + 5;
    const away = (s: typeof signs[number]) => Math.hypot(Math.max(s.x - x, 0, x - s.x - s.w), Math.max(s.y - y, 0, y - s.y - s.h));
    return [{ province, cells, sign: signs.sort((a, b) => away(a) - away(b))[0] }];
  });
}

/** The maps of the provinces around, each drawn when somebody first goes there. Nobody lives in them yet. */
export type Atlas = { at(province: string): ProvinceMap | undefined; load(province: string): Promise<void> };
export function atlas(dir: string, seed: number, home: string): Atlas {
  const drawn = new Map<string, ProvinceMap>(), bare = new Map<string, Promise<ProvinceMap>>();
  const draw = (province: string) => {
    if (!bare.has(province)) bare.set(province, provinceMaps(dir, province, seed).then(maps => ({ ...maps[0], gates: [] })));
    return bare.get(province)!;
  };
  /** Outward from home, so that only what lies nearer than the province is drawn for it. */
  async function homeward(province: string) {
    const from = new Map([[home, home]]);
    for (const p of from.keys()) for (const { province: next } of (await draw(p)).exits!) {
      if (next === province) return p;
      if (!from.has(next)) from.set(next, p);
    }
  }
  return {
    at: province => drawn.get(province),
    async load(province) { if (!drawn.has(province)) drawn.set(province, { ...await draw(province), homeward: await homeward(province) }); },
  };
}

/** The province with the castles of one to four lords, in that order: the first has the four estates, and the vassals of the others live below their castles. */
export async function provinceMaps(dir: string, province: string, seed: number): Promise<ProvinceMap[]> {
  const index = Object.keys(provinces).indexOf(province) + 1;
  const files = await readdir(dir);
  const maps: ProvinceMap[] = [];
  const encode = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");
  const engine = await hostModule({ onTravel(grid, castles, stamps, screen, full, walkers, portraits, palette) {
    const kept = { walkers: encode(walkers), portraits: encode(portraits), palette: encode(palette) };
    const at = (g: Uint8Array, i: number) => g[i % 20 * 20 + Math.floor(i / 20)], picture = screen.slice();
    const spots = Array.from({ length: 8 }, (_, i) => ({ x: stamps[3*i] + (stamps[3*i+1] & 1)*256 + 8, y: stamps[3*i+2] + 7 }));
    for (let lords = 1; lords <= 4; lords++) {
      // Paint this lord's castle: whatever it changes nearer to it than to the other two.
      if (lords > 1) for (let p = 0; p < full.length; p++) if (full[p] !== screen[p]) {
        const distance = (i: number) => Math.hypot(p % 320 - spots[i].x, Math.floor(p / 320) - spots[i].y);
        if ([5, 6, 7].every(i => distance(lords + 3) <= distance(i))) picture[p] = full[p];
      }
      const tiles = Array.from(grid, (_, i) => {
        const castle = at(castles, i), tile = castle > 0x6a && castle < 0x6a + lords ? castle : at(grid, i);
        // Some maps only mark the rim of the sea impassable. Keep its interior out of click routes too.
        const center = (Math.floor(i / 20) * 10 + 5)*320 + i % 20 * 16 + 8;
        return tile === 0x35 && screen[center] === 9 ? 0xff : tile;
      });
      const gates = spots.slice(0, 4 + lords).map(({ x, y }, i) => {
        const cells = tiles.flatMap((tile, c) => tile === 0x66 + i ? [c] : []);
        if (!cells.length) throw new Error("Missing estate on the map of " + province);
        const distance = (c: number) => Math.hypot(c % 20 * 16 + 8 - x, Math.floor(c / 20) * 10 + 5 - y);
        return { x, y, cell: cells.sort((a, b) => distance(a) - distance(b))[0], household: i < 4 ? "house-" + (i + 1) : i === 4 ? "lord" : "lord-" + (i - 3) };
      });
      const planted = picture.slice();
      plant(province, planted);
      maps.push({ type: "province", tiles, gates, exits: exitsOf(tiles, screen), woods: woodsOf(province, tiles, picture), picture: encode(planted), ...kept });
    }
  } });
  for (const name of ["MISC.EXE", "NSOUND.SAM", "MGRAPHIC.EXE", "FONTS.SAM", "START.CAT", "RP.CAT", "RP.EXE"]) {
    const file = files.find(f => f.toUpperCase() === name);
    if (!file) throw new Error("Missing " + name + " in " + dir);
    engine.FS.writeFile("/" + name, await readFile(join(dir, file)));
  }
  if (!engine._campaign_map(index, seed % 16) || !maps.length) throw new Error("Could not draw " + province + ".");
  return maps;
}
