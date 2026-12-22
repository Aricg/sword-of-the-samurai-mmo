// The two screens of a melee, from the program's whole map and from what it alone may know: each player sees the
// part around his own samurai, and of a castle where he is the intruder only what he has come across.
import type { MeleeFrame } from "../src/generated/opensamurai.mjs";
import { pixels, screenBytes } from "../src/fight/protocol.ts";
import { MeleeTrail } from "../src/melee-trail.ts";

export type MeleeMap = MeleeFrame & {
  /** The first row of each player's screen. */
  views: [number, number];
  /** Of two enemies in a castle: the cells each one knows, 14 rows of 11, 28 pixels wide. */
  seen: [Uint8Array, Uint8Array] | null;
  /** A village's houses that can be entered: each roof's colour numbers, 0xff where somebody outside stands over it. */
  roofs?: { x: number; y: number; width: number; height: number; pixels: Uint8Array;
    /** Its doorways: the cell inside (11 to a row) and the way out, 0 up, 2 right, 4 down, 6 left. */
    doors: { cell: number; way: number }[] }[];
  /** The house each player is in, whose roof is open to him, or -1. */
  inside?: [number, number];
};
export const mapPixels = 320 * 400;

// Colour numbers the program's 16 colours leave free: three reds, the mark's yellow and the hired ninja's green.
const blood = 250, mark = 253, hiredMark = 254;
const colours = [[63, 0, 0], [42, 0, 0], [29, 0, 0], [63, 63, 10], [16, 63, 24]];
const cell = 28, wall = 4;

/** Puts a roof over the map's rows in view. A forest's is as large as the map and mostly clear: four pixels at a time. */
function cover(map: Uint8Array, { x, y, width, height, pixels: roof }: NonNullable<MeleeMap["roofs"]>[number], from: number, to: number) {
  const four = width % 4 || roof.byteOffset % 4 ? undefined : new Uint32Array(roof.buffer, roof.byteOffset, roof.length >> 2);
  for (let row = Math.max(0, from - y); row < Math.min(height, to - y); row++)
    for (let column = 0, at = row * width, on = (y + row) * 320 + x; column < width; column++) {
      if (four && !(column & 3) && four[(at + column) >> 2] === 0xffffffff) {
        column += 3;
        continue;
      }
      const c = roof[at + column];
      if (c !== 0xff) map[on + column] = c;
    }
}

export class MeleeScreens {
  private readonly trail = new MeleeTrail();

  /** Role 0's and role 1's. `guard` is the slot of the one role 1 directs. */
  compose(drawn: Uint8Array, melee: MeleeMap, guard?: number): [Uint8Array, Uint8Array] {
    const map = drawn.slice();
    const palette = map.subarray(mapPixels);
    for (const [i, rgb] of colours.entries()) palette.set(rgb, (blood + i) * 3);
    this.trail.mark(melee, (x, row, shade) => { map[row * 320 + x] = blood + shade; }, 400);
    const actor = guard ? melee.actors[guard] : undefined;
    // (over the trail: blood in a house is seen from inside it)
    const { roofs, inside, views } = melee, open = [0, 1].map(role => roofs?.[inside?.[role] ?? -1] ? inside![role] : -1);
    const covered = (role: 0 | 1, from: number, to: number) => {
      if (!roofs?.some((_, k) => k !== open[role])) return map;
      const above = map.slice();
      for (const [k, roof] of roofs.entries()) if (k !== open[role]) cover(above, roof, from, to);
      return above;
    };
    // (the same for both, unless one of them is in a house)
    const first = covered(0, Math.min(...views), Math.max(...views) + 200);
    const second = open[0] === open[1] ? first : covered(1, views[1], views[1] + 200);
    return [this.screen(first, melee, 0), this.screen(second, melee, 1, actor?.visible ? actor : undefined)];
  }

  private screen(map: Uint8Array, { views, seen, actors }: MeleeMap, role: 0 | 1, marked?: { x: number; y: number }) {
    const screen = new Uint8Array(screenBytes), from = views[role];
    screen.set(map.subarray(mapPixels), pixels);
    if (!seen) screen.set(map.subarray(from * 320, from * 320 + pixels));
    else
      for (const [i, known] of seen[role].entries()) {
        if (!known) continue;
        const x = i % 11 * cell, y = Math.floor(i / 11) * cell;
        const left = Math.max(0, x - wall), right = Math.min(320, x + cell + wall);
        for (let row = Math.max(from, y - wall); row < Math.min(from + 200, y + cell + wall); row++)
          screen.set(map.subarray(row * 320 + left, row * 320 + right), (row - from) * 320 + left);
      }
    // A bar over the head of each ninja on his side: an ambush has others who look the same.
    for (const actor of actors) {
      if (!actor?.hired?.[role]) continue;
      const row = actor.y - from - 7;
      for (let y = Math.max(0, row); y < Math.min(200, row + 2); y++)
        for (let x = Math.max(0, actor.x); x < Math.min(320, actor.x + 7); x++) screen[y * 320 + x] = hiredMark;
    }
    if (!marked) return screen;
    const top = marked.y - from, below = top < 10;
    for (let k = 0; k < 4; k++)
      for (let x = marked.x + 3 - k; x <= marked.x + 3 + k; x++) {
        const row = below ? top + 12 + k : top - 5 - k;
        if (x >= 0 && x < 320 && row >= 0 && row < 200) screen[row * 320 + x] = mark;
      }
    return screen;
  }
}
