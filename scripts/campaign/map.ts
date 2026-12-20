// Use the host's copy of RP to paint just this province. No catalog or executable is served.
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import type { ProvinceMap } from "../../src/campaign/travel.ts";
import { hostModule } from "../host-module.ts";
import { provinces } from "./provinces.ts";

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
      maps.push({ type: "province", tiles, gates, picture: encode(picture), ...kept });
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
