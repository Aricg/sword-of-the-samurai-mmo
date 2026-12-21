// RP's window pictures for what the campaign page shows in place of the map. The font and pictures are prepared once per host.
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import type { WindowArt } from "../../src/campaign/travel.ts";
import { hostModule } from "../host-module.ts";
import { campaignFont } from "./font.ts";
import { roadside, brides, windows } from "../../src/campaign/windows.ts";
import { foes } from "../../src/campaign/world.ts";

export const shownWindows = [...Object.values(windows), ...foes.map((_, i) => roadside + i),
  ...Array.from({ length: 5 }, (_, i) => brides + i)];

export async function windowArt(dir: string): Promise<WindowArt> {
  const files = await readdir(dir), art: WindowArt = { type: "art", windows: {}, pictures: {}, palette: "" };
  const inputs = new Map<string, Buffer>();
  for (const name of ["MISC.EXE", "NSOUND.SAM", "MGRAPHIC.EXE", "FONTS.SAM", "START.CAT", "RP.CAT", "RP.EXE"]) {
    const file = files.find(f => f.toUpperCase() === name);
    if (!file) throw new Error("Missing " + name + " in " + dir);
    inputs.set(name, await readFile(join(dir, file)));
  }
  art.font = campaignFont(inputs.get("FONTS.SAM")!);
  for (const rank of [1, 3]) {
    const engine = await hostModule({ onWindowArt(window, name, page, palette) {
      if (rank === 3) window += 0x300;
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
    for (const [name, data] of inputs) engine.FS.writeFile("/" + name, data);
    if (!engine._campaign_windows(rank)) throw new Error("Could not read RP's windows.");
  }
  return art;
}
