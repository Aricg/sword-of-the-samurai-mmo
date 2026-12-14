import type { MeleeFrame } from "./generated/opensamurai.mjs";

// Small, irregular clusters in the original 320x200 pixel grid. The offsets are
// relative to the player's feet and never consume the game's random numbers.
const drops = [
  { dx: -2, dy: 2, gap: 6, pixels: [[0, 0], [1, 0], [0, 1], [3, 1]] },
  { dx: 1, dy: -1, gap: 8, pixels: [[0, 0], [0, 1]] },
  { dx: 0, dy: 1, gap: 5, pixels: [[0, 0], [1, 0], [1, 1]] },
  { dx: -1, dy: -2, gap: 7, pixels: [[0, 0]] },
  { dx: 2, dy: 0, gap: 6, pixels: [[0, 0], [1, 0], [0, 1], [-2, -1]] },
  { dx: 0, dy: -1, gap: 8, pixels: [[0, 0], [1, 0]] },
];

export class MeleeTrail {
  private floor = -1;
  private marks: { x: number; y: number; shape: number }[] = [];

  draw(frame: Uint8ClampedArray, player: MeleeFrame | null) {
    if (!player || player.wounds !== 1) {
      this.marks.length = 0;
      return;
    }
    if (player.floor !== this.floor) {
      this.marks.length = 0;
      this.floor = player.floor;
    }
    if (player.paused) return;

    const last = this.marks.at(-1);
    if (!last || Math.hypot(player.x - last.x, player.y - last.y) >= drops[last.shape].gap) {
      this.marks.push({ x: player.x, y: player.y, shape: last ? (last.shape + 1) % drops.length : 0 });
      if (this.marks.length > 24) this.marks.shift();
    }

    for (const [i, mark] of this.marks.entries()) {
      const drop = drops[mark.shape];
      const age = this.marks.length - i - 1;
      for (const [dx, dy] of drop.pixels) {
        const x = mark.x + 3 + drop.dx + dx;
        const y = mark.y + 8 + drop.dy + dy;
        const row = y - player.scroll;
        if (x < 0 || x >= 320 || row < 0 || row >= 200) continue;
        // Keep the player's sprite in front of the trail when doubling back.
        if (Math.abs(x - player.x - 3) <= 5 && y >= player.y - 3 && y <= player.y + 9) continue;
        const k = 4 * (row * 320 + x);
        frame[k] = age < 4 && !dx && !dy ? 255 : age < 14 ? 170 : 119;
        frame[k + 1] = 0;
        frame[k + 2] = 0;
      }
    }
  }
}
