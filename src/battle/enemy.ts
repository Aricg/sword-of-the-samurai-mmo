// Blue (side A) generalship after deployment, read from Fieldwork's field:
// - The white front decides facing. A free block turns across its nearest
//   section of the front, as the player's F does, when it is well off and red
//   is in reach. Turning a flank bends the front, so blue turns to meet it.
// - Exposure decides when to advance. A badly exposed red block (ahead of its
//   line or round a flank) within reach is charged by a better supported block,
//   unless contact would mean fighting on a bank or slope.
// Contact, melee, shooting, morale and routs stay with BATTLE.EXE. Blocks
// marching their formation's route (4) are left to it until they stop.
//
// Native pixels (320 × 200) and angles (65536 per turn). Deterministic: a
// function of the snapshot and this object's memory.

export type Force = {
  index: number; side: "A" | "B"; kind: number; state: number; men: number;
  x: number; y: number; facing: number; target: number; morale: number;
  // From the general's own field (all blue, visible red), filled by model.ts.
  exposure: number;
  front?: number; // the angle across the nearest front, into enemy ground
  terrainMod: number; // diagnostics only: the native melee terrain modifier (word 13)
};
export type Snapshot = {
  tick: number; forces: Force[];
  terrain: Int8Array; visible: Uint8Array; // 84 × 54, two border cells
};
// 1 hold in the defending stance, 3 turn in place to `turn`, 12 charge
// `target`, 15 march to x, y keeping the facing.
export type AiOrder = {
  index: number; action: 1 | 3 | 12 | 15; x?: number; y?: number; turn?: number; target?: number; reason: string;
};

const W = 84, H = 54;
const watch = 150;     // react only with visible red this close (px)
const near = 40;       // closer than this the native stance already turns to face
const turnBy = 0x1555; // re-face when more than 30° off the front
const exposed = 45;    // a red block this exposed invites a charge (35 is isolated at peace)
const margin = 10;     // ... by a blue block at least this much better supported
const reach = 90;      // ... within this distance (px)
const rest = 8;        // live steps between a block's actions
const shift = 32, gain = 4, clear = 100, hurry = 60, patience = 40; // ground adjustment

// Melee score penalty at full coverage (battle.c unit_pass): bank and marsh
// −16, slope −8. The crest, open ground and woods cost nothing.
export function penalty(code: number) {
  return code === -2 || code === -7 ? 16 : code === -3 ? 8 : 0;
}
const cellOf = (x: number, y: number) => {
  const c = Math.floor(x / 4) + 2, r = Math.floor(y / 4) + 2;
  return c < 2 || r < 2 || c >= W - 2 || r >= H - 2 ? -1 : r * W + c;
};
const centre = (cell: number) => ({ x: (cell % W - 2) * 4 + 2, y: (Math.floor(cell / W) - 2) * 4 + 2 });
const heading = (facing: number) => {
  const a = facing * Math.PI / 32768;
  return { x: Math.cos(a), y: Math.sin(a) };
};
const apart = (a: number, b: number) => Math.abs((a - b) << 16 >> 16);
const distance = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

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

// Where a charge from u would meet r: three quarters of the way there.
export function contactPenalty(terrain: Int8Array, u: Force, r: Force) {
  const c = cellOf(u.x + (r.x - u.x) * 0.75, u.y + (r.y - u.y) * 0.75);
  return c < 0 ? 0 : penalty(terrain[c]);
}

type Task = { kind: "turning" | "charging" | "shifting"; since: number; hold: boolean; target?: number };
export type Decision = AiOrder & { tick: number };

export class EnemyGeneral {
  tasks = new Map<number, Task>();
  resting = new Map<number, number>(); // index → first tick it may act again
  adjusted = new Set<number>();        // blocks that had their one ground adjustment
  log: Decision[] = [];
  notes: string[] = []; // why a block did not act, for debugging

  constructor(readonly options: { adjustGround?: boolean } = {}) {}

  step(s: Snapshot): AiOrder[] {
    const out: AiOrder[] = [];
    // Red as the blue general sees it: in the native visibility grid (red in woods is not).
    const present = new Set(s.visible);
    const red = s.forces.filter(u => u.side === "B" && u.state && u.state !== 11 && present.has(u.index));
    const nearest = (p: { x: number; y: number }) => Math.min(Infinity, ...red.map(r => distance(r, p)));
    // Drop abandoned tasks before reserving targets, regardless of unit order.
    const blue = s.forces.filter(u => u.side === "A" && u.state && u.state !== 11);
    const active = new Set(blue.map(u => u.index));
    for (const index of this.tasks.keys()) if (!active.has(index)) this.tasks.delete(index);
    // Red blocks already being charged by blue, including orders given this step.
    const claimed = new Set(blue.filter(u => u.state === 12).map(u => u.target));
    for (const t of this.tasks.values()) if (t.target) claimed.add(t.target);
    const order = (o: AiOrder) => {
      out.push(o);
      this.log.push({ ...o, tick: s.tick });
    };
    const finish = (u: Force) => {
      this.tasks.delete(u.index);
      this.resting.set(u.index, s.tick + rest);
    };

    for (const u of blue) {
      const task = this.tasks.get(u.index);
      if (task) {
        // A finished or blocked turn or march stops in idle (2), which charges
        // anything within 48 px. Defenders return to their stance, which only turns.
        const elapsed = s.tick - task.since;
        if (task.kind === "charging") {
          // Never reissue: a blocked charge passes through idle (2) on its way into melee.
          if ((u.state !== 12 && u.state !== 2) || elapsed > 60) finish(u);
        } else if (u.state === 2) {
          if (task.hold) order({ index: u.index, action: 1, reason: task.kind === "turning" ? "faced the front" : "arrived" });
          finish(u);
        } else if (u.state !== 5) {
          finish(u); // the native AI took over
        } else if (task.kind === "shifting" && (nearest(u) < hurry || elapsed > patience)) {
          order({ index: u.index, action: 1, reason: elapsed > patience ? "too slow" : "attacker close" });
          finish(u);
        }
        // A turn stays in state 5 for as long as the native turn rate requires.
        continue;
      }
      if ((this.resting.get(u.index) ?? 0) > s.tick) continue;
      if ((u.state !== 1 && u.state !== 2) || u.kind === 0) continue; // never the general's own block
      const holds = u.state === 1;
      const close = nearest(u);

      if (this.options.adjustGround && holds && !this.adjusted.has(u.index) && (u.kind === 1 || u.kind === 2)) {
        this.adjusted.add(u.index);
        const best = close >= clear ? bestShift(s, u) : undefined;
        if (best && nearest(best) >= clear) {
          this.tasks.set(u.index, { kind: "shifting", since: s.tick, hold: true });
          order({ index: u.index, action: 15, x: best.x, y: best.y,
            reason: `${best.d > 0 ? "forward" : "back"} ${Math.abs(best.d)}: attacker ` +
              `${best.here.theirs.toFixed(1)}→${best.theirs.toFixed(1)}, own ${best.here.ours.toFixed(1)}→${best.ours.toFixed(1)}` });
          continue;
        }
      }
      if (close > watch) continue;

      // Advance on an exposed red block that this one outmatches in support and men.
      if ((u.kind === 1 || u.kind === 2) && u.morale > 2) {
        let pick: Force | undefined;
        for (const r of red) {
          if (claimed.has(r.index) || r.exposure < exposed || r.exposure < u.exposure + margin) continue;
          if (distance(u, r) > reach || u.men * 3 < r.men * 2) continue;
          if (contactPenalty(s.terrain, u, r) >= 8) {
            this.notes.push(`t${s.tick} blue ${u.index}: not charging red ${r.index} across bad ground`);
            continue;
          }
          if (!pick || distance(u, r) < distance(u, pick)) pick = r;
        }
        if (pick) {
          claimed.add(pick.index);
          this.tasks.set(u.index, { kind: "charging", since: s.tick, hold: false, target: pick.index });
          order({ index: u.index, action: 12, target: pick.index,
            reason: `red ${pick.index} exposed ${Math.round(pick.exposure)} vs own ${Math.round(u.exposure)}` });
          continue;
        }
      }

      // Face across the front, like the player's F.
      if (close >= near && u.front !== undefined && apart(u.facing, u.front) > turnBy) {
        this.tasks.set(u.index, { kind: "turning", since: s.tick, hold: holds });
        order({ index: u.index, action: 3, turn: u.front,
          reason: `front ${Math.round(apart(u.facing, u.front) * 360 / 65536)}° off` });
      }
    }
    return out;
  }
}
