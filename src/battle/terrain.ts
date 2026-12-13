import { isMeleeKind, OrderCode, UnitState } from "./native.ts";
import type { AiOrder, Force, Snapshot } from "./enemy.ts";

// Native pixels on a 4 px grid with two border cells on each side.
const W = 84, H = 54;

// Melee score penalty at full coverage (battle.c unit_pass): bank and marsh
// −16, slope −8. The crest, open ground and woods cost nothing.
export function penalty(code: number) {
  return code === -2 || code === -7 ? 16 : code === -3 ? 8 : 0;
}
const cellOf = (x: number, y: number) => {
  const c = Math.floor(x / 4) + 2, r = Math.floor(y / 4) + 2;
  return c < 2 || r < 2 || c >= W - 2 || r >= H - 2 ? -1 : r * W + c;
};

// Where a charge from u would meet r: three quarters of the way there.
export function contactPenalty(terrain: Int8Array, u: Force, r: Force) {
  const c = cellOf(u.x + (r.x - u.x) * 0.75, u.y + (r.y - u.y) * 0.75);
  return c < 0 ? 0 : penalty(terrain[c]);
}

// Optional defensive repositioning. The charge check above always applies.
const shift = 32, gain = 4, clear = 100, hurry = 60, patience = 40; // ground adjustment

const centre = (cell: number) => ({ x: (cell % W - 2) * 4 + 2, y: (Math.floor(cell / W) - 2) * 4 + 2 });
const heading = (facing: number) => {
  const a = facing * Math.PI / 32768;
  return { x: Math.cos(a), y: Math.sin(a) };
};

// The block's cells in the native footprint grid, moved d pixels forward.
// Undefined if any part leaves the field or enters a castle.
function moved(footprint: number[], terrain: Int8Array, ahead: { x: number; y: number }, d: number) {
  const cells = new Set<number>();
  for (const k of footprint) {
    const p = centre(k), c = cellOf(p.x + ahead.x * d, p.y + ahead.y * d);
    if (c < 0 || terrain[c] === -11) return undefined;
    cells.add(c);
  }
  return [...cells];
}
const average = (cells: number[], terrain: Int8Array) =>
  cells.reduce((sum, c) => sum + penalty(terrain[c]), 0) / cells.length;

// The best place along the facing: the attacker's penalty where it would stand
// at contact (one block depth ahead) minus the block's own, less a small
// charge for distance. Undefined when staying is as good.
export function bestShift(snapshot: Snapshot, u: Force) {
  const footprint: number[] = [];
  snapshot.visible.forEach((id, cell) => { if (id === u.index) footprint.push(cell); });
  if (footprint.length < 2) return undefined; // hidden in woods or overlapped
  const ahead = heading(u.facing);
  const along = footprint.map(c => { const p = centre(c); return p.x * ahead.x + p.y * ahead.y; });
  const depth = Math.max(...along) - Math.min(...along) + 4;
  const score = (d: number) => {
    const own = moved(footprint, snapshot.terrain, ahead, d);
    const foe = moved(footprint, snapshot.terrain, ahead, d + depth + 4);
    if (!own) return undefined;
    // An attacker beyond the field edge cannot come from ahead: no advantage.
    const theirs = foe ? average(foe, snapshot.terrain) : 0, ours = average(own, snapshot.terrain);
    return { d, theirs, ours, value: theirs - ours };
  };
  const here = score(0);
  if (!here) return undefined;
  let best = here, bestValue = here.value;
  for (let d = -shift; d <= shift; d += 4) {
    const s = d && score(d);
    if (!s) continue;
    const value = s.value - Math.abs(d) / 8;
    if (value > bestValue + 1e-9) best = s, bestValue = value;
  }
  if (best === here || bestValue - here.value < gain) return undefined;
  return { ...best, here, x: u.x + ahead.x * best.d, y: u.y + ahead.y * best.d };
}

export class GroundAdjustment {
  private attempted = new Set<number>();

  plan(s: Snapshot, u: Force, nearest: (p: { x: number; y: number }) => number): AiOrder | undefined {
    if (u.state !== UnitState.Defending || !isMeleeKind(u.kind) || this.attempted.has(u.index)) return;
    // Give each defender one opportunity, even if it is already too late to move.
    this.attempted.add(u.index);
    if (nearest(u) < clear) return;
    const best = bestShift(s, u);
    if (!best || nearest(best) < clear) return;
    return { index: u.index, action: OrderCode.MarchKeepingFacing, x: best.x, y: best.y,
      reason: `${best.d > 0 ? "forward" : "back"} ${Math.abs(best.d)}: attacker ` +
        `${best.here.theirs.toFixed(1)}→${best.theirs.toFixed(1)}, own ${best.here.ours.toFixed(1)}→${best.ours.toFixed(1)}` };
  }

  stopReason(elapsed: number, distance: number) {
    if (elapsed > patience) return "too slow";
    if (distance < hurry) return "attacker close";
  }
}

// A support march keeps its facing, so slide the visible footprint along
// the whole route. Also check the centre, even for a rank hidden in woods.
export function supportRouteClear(s: Snapshot, u: Force, to: { x: number; y: number }) {
  const footprint: number[] = [];
  s.visible.forEach((id, cell) => { if (id === u.index) footprint.push(cell); });
  const delta = { x: to.x - u.x, y: to.y - u.y };
  const steps = Math.ceil(Math.hypot(delta.x, delta.y) / 4);
  for (let step = 1; step <= steps; step++) {
    const t = step / steps;
    const cell = cellOf(u.x + delta.x * t, u.y + delta.y * t);
    const cells = moved(footprint, s.terrain, delta, t);
    if (!cells || cell < 0 || s.terrain[cell] === -11 || penalty(s.terrain[cell])) return false;
    if (cells.some(c => penalty(s.terrain[c]))) return false;
  }
  return true;
}
