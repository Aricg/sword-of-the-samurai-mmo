// RP's window pictures for what the campaign page shows in place of the map. Only the pictures leave the host.
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import type { WindowArt } from "../../src/campaign/travel.ts";
import { hostModule } from "../host-module.ts";

/** RP's windows (rank 1) whose pictures the page shows: the ten meetings on the road (0xF1..0xFA, in the order of `foes`),
 * a gang cut down (0x37), death in a fight (0x3D), a battle won (0x4B) and lost (0x4C), a wedding (0x9B), the matchmaker (0x9C),
 * a son (0x9D) and a daughter (0x9E) born, and the lord's place taken by force (0xCB). */
export const shownWindows = [...Array.from({ length: 10 }, (_, i) => 0xf1 + i), 0x37, 0x3d, 0x4b, 0x4c, 0x9b, 0x9c, 0x9d, 0x9e, 0xcb];

export async function windowArt(dir: string): Promise<WindowArt> {
  const files = await readdir(dir), art: WindowArt = { type: "art", windows: {}, pictures: {}, palette: "" };
  const engine = await hostModule({ onWindowArt(window, name, page, palette) {
    if (!shownWindows.includes(window)) return;
    const key = name.toUpperCase().replace(/\.PIC$/, "");
    art.windows[window] = key;
    if (art.pictures[key]) return;
    // (the page is 0xff wherever the picture did not reach: it starts at the top left)
    let width = 0, height = 0;
    for (let p = 0; p < page.length; p++) if (page[p] !== 0xff) { width = Math.max(width, p % 320 + 1); height = Math.max(height, Math.floor(p / 320) + 1); }
    const pixels = new Uint8Array(width * height);
    for (let y = 0; y < height; y++) pixels.set(page.subarray(y * 320, y * 320 + width), y * width);
    art.pictures[key] = { width, height, pixels: Buffer.from(pixels).toString("base64") };
    // (RP's master palette: every picture's own picks among it as it is loaded)
    const colours = Buffer.from(palette).toString("base64");
    if (art.palette && art.palette !== colours) throw new Error(name + " changed RP's palette.");
    art.palette = colours;
  } });
  for (const name of ["MISC.EXE", "NSOUND.SAM", "MGRAPHIC.EXE", "FONTS.SAM", "START.CAT", "RP.CAT", "RP.EXE"]) {
    const file = files.find(f => f.toUpperCase() === name);
    if (!file) throw new Error("Missing " + name + " in " + dir);
    engine.FS.writeFile("/" + name, await readFile(join(dir, file)));
  }
  if (!engine._campaign_windows(1)) throw new Error("Could not read RP's windows.");
  return art;
}
