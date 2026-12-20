// Use the host's copy of RP to paint just this province. No catalog or executable is served.
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import type { ProvinceMap } from "../../src/campaign/travel.ts";
import { hostModule } from "../host-module.ts";
import { provinces } from "./provinces.ts";

export async function provinceMap(dir: string, province: string, seed: number): Promise<ProvinceMap> {
  const index = Object.keys(provinces).indexOf(province) + 1;
  const files = await readdir(dir);
  let map: ProvinceMap | undefined;
  const encode = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");
  const engine = await hostModule({ onTravel(grid, stamps, picture, walkers, portraits, palette) {
    const tiles = Array.from(grid, (_, i) => {
      const tile = grid[i % 20 * 20 + Math.floor(i / 20)];
      // Some maps only mark the rim of the sea impassable. Keep its interior out of click routes too.
      const center = (Math.floor(i / 20) * 10 + 5)*320 + i % 20 * 16 + 8;
      return tile === 0x35 && picture[center] === 9 ? 0xff : tile;
    });
    const gates = Array.from({ length: 5 }, (_, i) => {
      const x = stamps[3*i] + (stamps[3*i+1] & 1)*256 + 8, y = stamps[3*i+2] + 7;
      const cells = tiles.flatMap((tile, c) => tile === 0x66 + i ? [c] : []);
      if (!cells.length) throw new Error("Missing estate on the map of " + province);
      const distance = (c: number) => Math.hypot(c % 20 * 16 + 8 - x, Math.floor(c / 20) * 10 + 5 - y);
      return { x, y, cell: cells.sort((a, b) => distance(a) - distance(b))[0], household: i === 4 ? "lord" : "house-" + (i + 1) };
    });
    map = { type: "province", tiles, gates, picture: encode(picture), walkers: encode(walkers), portraits: encode(portraits), palette: encode(palette) };
  } });
  for (const name of ["MISC.EXE", "NSOUND.SAM", "MGRAPHIC.EXE", "FONTS.SAM", "START.CAT", "RP.CAT", "RP.EXE"]) {
    const file = files.find(f => f.toUpperCase() === name);
    if (!file) throw new Error("Missing " + name + " in " + dir);
    engine.FS.writeFile("/" + name, await readFile(join(dir, file)));
  }
  if (!engine._campaign_map(index, seed % 16) || !map) throw new Error("Could not draw " + province + ".");
  return map;
}
