// RP's province is 320 × 200, divided into 20 × 20 cells. Here the cell number is y * 20 + x.
export const travelModes = ["alone", "disguised", "troops"] as const;
export type TravelMode = typeof travelModes[number];

/** `household`: whose it is. Below the castles of the neighbouring lords their samurai live too. */
export type Gate = { x: number; y: number; cell: number; household: string };
/** The way to a neighbouring province: the cells under its arrow, where RP's traveller comes out of it first, and its painted name. */
export type Exit = { province: string; cells: number[]; sign?: { x: number; y: number; w: number; h: number } };
/** What we have planted on RP's maps. It changes only what a cell is called: RP's terrain below it still decides the pace and whom one meets. */
export type Wood = "Forest" | "Bamboo";
export type Roads = { tiles: number[]; gates: Gate[]; exits?: Exit[]; woods?: Record<number, Wood> };
/** Sent on joining, on entering a province, and when another lord's castle is added. Indexed pixels, the VGA palette, and only the frames used on this page. */
export type ProvinceMap = Roads & { type: "province"; picture: string; walkers: string; portraits: string; palette: string;
  /** Away from the campaign's province: the neighbour through which the way back is shortest. */
  homeward?: string };
/** RP's window pictures for the events the campaign shows, sent once on joining: by window number, each picture once, its indexed pixels, and RP's palette, which they share. */
export type WindowArt = { type: "art"; font?: string; windows: Record<number, string>; pictures: Record<string, { width: number; height: number; pixels: string }>; palette: string };

export const col = (cell: number) => cell % 20;
export const row = (cell: number) => Math.floor(cell / 20);
export const validCell = (cell: number) => Number.isInteger(cell) && cell >= 0 && cell < 400;
export const near = (a: number, b: number) => Math.abs(col(a) - col(b)) <= 1 && Math.abs(row(a) - row(b)) <= 1;
export const gateAt = (roads: Roads, cell: number) => roads.gates[roads.tiles[cell] - 0x66];
export const exitAt = (roads: Roads, cell: number) => roads.exits?.find(e => e.cells.includes(cell));
export const seatOf = (roads: Roads, household: string) => roads.gates.find(g => g.household === household)!.cell;
/** Izumi has two landings, each two cells high. */
export function ferry({ tiles }: Roads, cell: number) {
  const tile = tiles[cell];
  return tile === 0x28 || tile === 0x29 ? tiles.findIndex((t, i) => t === (tile ^ 1) && row(i) === row(cell)) : -1;
}

export function terrain(tile: number) {
  switch (tile) {
    case 8: return "Wooded hills";
    case 0x13: return "Bridge";
    case 0x14: return "Bandit fortress";
    case 0x16: case 0x17: return "Village";
    case 0x18: case 0x19: return "Shrine";
    case 0x28: case 0x29: return "Ferry";
    case 0x32: return "Coast";
    case 0x33: return "River";
    case 0x34: return "High road";
    // (in a province that is not the campaign's own nobody is at home to him)
    case 0x66: case 0x67: case 0x68: case 0x69: return "A stranger’s estate";
    case 0x6a: case 0x6b: case 0x6c: case 0x6d: return "A strange lord’s castle";
    case 0xff: return "Impassable";
    default: return "Open country";
  }
}

/** What the ground of a cell is called, for whoever stands on it or points at it. */
export const landAt = ({ tiles, woods }: Roads, cell: number) => woods?.[cell] ?? terrain(tiles[cell]);

export function canStep(roads: Roads, from: number, to: number) {
  const { tiles } = roads;
  if (!validCell(from) || !validCell(to) || from === to || tiles[to] === 0xff) return false;
  if (!near(from, to)) return ferry(roads, from) === to;
  // No cutting diagonally between two cells of open sea.
  return tiles[row(from)*20 + col(to)] !== 0xff || tiles[row(to)*20 + col(from)] !== 0xff;
}

/** Relative speeds from RP 2706:028F. One step moves a full cell, longer east-west than north-south. */
export function duration({ tiles }: Roads, from: number, to: number) {
  if (!near(from, to)) return 1500;
  const tile = tiles[from], pace = tile === 8 || tile === 0x33 ? 2 : tile === 0x34 || tile === 0x13 ? 0.5 : 1;
  return pace * (col(from) === col(to) ? 200 : row(from) === row(to) ? 260 : 320);
}

/** Cheapest walk in game time. Same rule for a click across the province and an AI samurai. */
export function route(roads: Roads, from: number, to: number): number[] {
  if (!validCell(to) || roads.tiles[to] === 0xff || from === to) return [];
  const cost = new Array<number>(400).fill(Infinity), previous = new Array<number>(400);
  cost[from] = 0;
  const frontier = new Set([from]);
  while (frontier.size) {
    let cell = -1;
    for (const n of frontier) if (cell < 0 || cost[n] < cost[cell]) cell = n;
    if (cell === to) {
      const path: number[] = [];
      for (let n = to; n !== from; n = previous[n]) path.push(n);
      return path.reverse();
    }
    frontier.delete(cell);
    for (const offset of [-20, 1, 20, -1, -19, 21, 19, -21, ferry(roads, cell) - cell]) {
      const n = cell + offset;
      if (!canStep(roads, cell, n)) continue;
      const step = cost[cell] + duration(roads, cell, n);
      if (step >= cost[n]) continue;
      cost[n] = step;
      previous[n] = cell;
      frontier.add(n);
    }
  }
  return [];
}
