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
};
export const mapPixels = 320 * 400;

// Colour numbers the program's 16 colours leave free: three reds and the mark's yellow.
const blood = 250, mark = 253;
const colours = [[63, 0, 0], [42, 0, 0], [29, 0, 0], [63, 63, 10]];
const cell = 28, wall = 4;

export class MeleeScreens {
  private readonly trail = new MeleeTrail();

  /** Role 0's and role 1's. `guard` is the slot of the one role 1 directs. */
  compose(drawn: Uint8Array, melee: MeleeMap, guard?: number): [Uint8Array, Uint8Array] {
    const map = drawn.slice();
    const palette = map.subarray(mapPixels);
    for (const [i, rgb] of colours.entries()) palette.set(rgb, (blood + i) * 3);
    this.trail.mark(melee, (x, row, shade) => { map[row * 320 + x] = blood + shade; }, 400);
    const actor = guard ? melee.actors[guard] : undefined;
    return [this.screen(map, melee, 0), this.screen(map, melee, 1, actor?.visible ? actor : undefined)];
  }

  private screen(map: Uint8Array, { views, seen }: MeleeMap, role: 0 | 1, marked?: { x: number; y: number }) {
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
