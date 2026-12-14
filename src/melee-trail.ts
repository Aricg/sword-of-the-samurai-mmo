import type { MeleeFrame } from "./generated/opensamurai.mjs";

// Small, irregular clusters in the original 320x200 pixel grid. The offsets are
// relative to each fighter's feet and never consume the game's random numbers.
const drops = [
  { dx: -2, dy: 2, gap: 6, pixels: [[0, 0], [1, 0], [0, 1], [3, 1]] },
  { dx: 1, dy: -1, gap: 8, pixels: [[0, 0], [0, 1]] },
  { dx: 0, dy: 1, gap: 5, pixels: [[0, 0], [1, 0], [1, 1]] },
  { dx: -1, dy: -2, gap: 7, pixels: [[0, 0]] },
  { dx: 2, dy: 0, gap: 6, pixels: [[0, 0], [1, 0], [0, 1], [-2, -1]] },
  { dx: 0, dy: -1, gap: 8, pixels: [[0, 0], [1, 0]] },
];

type Mark = { x: number; y: number; shape: number };

export class MeleeTrail {
  private floor = -1;
  private readonly trails: Mark[][] = [];
  private readonly finishedTrails: Mark[][] = [];

  draw(frame: Uint8ClampedArray, melee: MeleeFrame | null) {
    if (!melee || melee.floor !== this.floor) {
      this.trails.length = 0;
      this.finishedTrails.length = 0;
      this.floor = melee?.floor ?? -1;
    }
    if (!melee || melee.paused) return;

    for (const [slot, actor] of melee.actors.entries()) {
      const marks = this.trails[slot] ??= [];
      if (!actor || actor.wounds !== 1) {
        // MELEE can remove a dead guard before the next frame and reuse its slot.
        // Keep the old trail intact, independent of the next occupant.
        if (marks.length) {
          if (slot !== 0) this.finishedTrails.push(marks);
          this.trails[slot] = [];
        }
        continue;
      }
      const last = marks.at(-1);
      if (actor.visible && (!last || Math.hypot(actor.x - last.x, actor.y - last.y) >= drops[last.shape].gap)) {
        marks.push({ x: actor.x, y: actor.y, shape: last ? (last.shape + 1) % drops.length : 0 });
        if (marks.length > 24) marks.shift();
      }
    }
    for (const marks of this.finishedTrails) this.drawMarks(frame, melee, marks);
    for (const marks of this.trails) this.drawMarks(frame, melee, marks);
  }

  private drawMarks(frame: Uint8ClampedArray, melee: MeleeFrame, marks: Mark[]) {
    for (const [i, mark] of marks.entries()) {
      const drop = drops[mark.shape];
      const age = marks.length - i - 1;
      for (const [dx, dy] of drop.pixels) {
        const x = mark.x + 3 + drop.dx + dx;
        const y = mark.y + 8 + drop.dy + dy;
        const row = y - melee.scroll;
        if (x < 0 || x >= 320 || row < 0 || row >= 200) continue;
        // Any visible fighter can walk across someone else's trail.
        if (melee.actors.some(a => a?.visible && Math.abs(x - a.x - 3) <= 5 && y >= a.y - 3 && y <= a.y + 9)) continue;
        const k = 4 * (row * 320 + x);
        frame[k] = age < 4 && !dx && !dy ? 255 : age < 14 ? 170 : 119;
        frame[k + 1] = 0;
        frame[k + 2] = 0;
      }
    }
  }
}
