// The forests and bamboo that RP's maps do not have. Their places were chosen by hand for each province in vegetation-clusters.json,
// from which woods.py makes the list of trees in woods.json.
import { readFileSync } from "node:fs";
import { terrain, type Wood } from "../../src/campaign/travel.ts";

/** Each tree is a stamp and its top left corner, from back to front. */
const trees: Record<string, [stamp: number, x: number, y: number][]> = JSON.parse(readFileSync(new URL("./woods.json", import.meta.url), "utf8"));
// EGA colours in RP's own inks, 'a' for the light green of the ground. The same stamps in the same order as in woods.py.
const stamps = [
  ["..444..", ".42222.", "4222222", "2222222", ".22222.", "...4..."],
  [".444.", "42222", "22222", ".222.", "..4.."],
  ["...444...", ".4422224.", "422222222", "222222222", ".2222222.", "..4...4.."],
  ["....2...", ".2..2.2.", "2.2.2..2", "...22.2.", "....2.2.", "....a.2.", "....2.a.", "....2.2.", "....2.2.", "...44.4."],
  ["..2..", ".22.2", "2.2.2", "..2a.", "..a.2", "..2.2", "..2.2", ".44.4"],
  ["...2.", "2.22.", ".2.2.2", "...2.", "..2..", "..a.2", "..2.a", "..2.2", ".44.4"],
];
const kinds: Wood[] = ["Forest", "Forest", "Forest", "Bamboo", "Bamboo", "Bamboo"];
const ground = 10;

/** Paint the province's trees on its picture. */
export function plant(province: string, picture: Uint8Array) {
  for (const [stamp, x, y] of trees[province] ?? []) stamps[stamp].forEach((line, j) => {
    for (let i = 0; i < line.length; i++) if (line[i] !== ".") picture[(y + j)*320 + x + i] = parseInt(line[i], 16);
  });
}

/** The cells a traveller would call a wood: trees stand on a quarter of the cell or more, and on more of it than whatever else RP has painted there. A road stays a road. */
export function woodsOf(province: string, tiles: number[], bare: Uint8Array): Record<number, Wood> {
  const cover = new Uint8Array(320*200); // 1 forest, 2 bamboo
  for (const [stamp, x, y] of trees[province] ?? []) stamps[stamp].forEach((line, j) => {
    // (the gaps between the culms are bamboo too)
    const from = line.search(/[^.]/), to = line.length - [...line].reverse().join("").search(/[^.]/);
    cover.fill(kinds[stamp] === "Forest" ? 1 : 2, (y + j)*320 + x + from, (y + j)*320 + x + to);
  });
  const woods: Record<number, Wood> = {};
  tiles.forEach((tile, cell) => {
    if (!["Open country", "Wooded hills", "River", "Coast"].includes(terrain(tile))) return;
    let forest = 0, bamboo = 0, other = 0;
    const left = cell % 20 * 16, top = Math.floor(cell / 20) * 10;
    for (let y = top; y < top + 10; y++) for (let x = left; x < left + 16; x++) {
      const p = y*320 + x;
      if (cover[p] === 1) forest++;
      else if (cover[p] === 2) bamboo++;
      else if (bare[p] !== ground) other++;
    }
    if (forest + bamboo >= 40 && forest + bamboo > other) woods[cell] = forest >= bamboo ? "Forest" : "Bamboo";
  });
  return woods;
}
