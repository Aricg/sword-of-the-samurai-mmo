// Blue (side A) generalship after deployment, read from Fieldwork's field:
// - The white front decides facing. A free block turns across its nearest
//   section of the front, as the player's F does, when it is well off and red
//   is in reach. Turning a flank bends the front, so blue turns to meet it.
// - Exposure decides when to advance. A badly exposed red block (ahead of its
//   line or round a flank) within reach is charged by a better supported block,
//   unless contact would mean fighting on a bank, marsh or slope.
// Contact, melee, shooting, morale and routs stay with BATTLE.EXE. Blocks
// marching their formation's route are left to it until they stop.
//
// Native pixels (320 × 200) and angles (65536 per turn). Deterministic: a
// function of the snapshot and this object's memory.

import { isMeleeKind, OrderCode, UnitKind, UnitState } from "./native.ts";
import { contactPenalty, GroundAdjustment } from "./terrain.ts";

export type Force = {
  index: number; side: "A" | "B"; kind: UnitKind; state: UnitState; men: number;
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
export type AiOrder = {
  index: number;
  action: OrderCode.Hold | OrderCode.Turn | OrderCode.Charge | OrderCode.MarchKeepingFacing;
  x?: number; y?: number; turn?: number; target?: number; reason: string;
};

const watch = 150;     // react only with visible red this close (px)
const near = 40;       // closer than this the native stance already turns to face
const turnBy = 0x1555; // re-face when more than 30° off the front
const exposed = 45;    // a red block this exposed invites a charge (35 is isolated at peace)
const margin = 10;     // ... by a blue block at least this much better supported
const reach = 90;      // ... within this distance (px)
const rest = 8;        // live steps between a block's actions

const apart = (a: number, b: number) => Math.abs((a - b) << 16 >> 16);
const distance = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

type Task = { kind: "turning" | "charging" | "shifting"; since: number; hold: boolean; target?: number };
export type Decision = AiOrder & { tick: number };

export class EnemyGeneral {
  tasks = new Map<number, Task>();
  resting = new Map<number, number>(); // index → first tick it may act again
  private readonly ground?: GroundAdjustment;
  log: Decision[] = [];
  notes: string[] = []; // why a block did not act, for debugging

  constructor({ adjustGround = false }: { adjustGround?: boolean } = {}) {
    if (adjustGround) this.ground = new GroundAdjustment();
  }

  step(s: Snapshot): AiOrder[] {
    const out: AiOrder[] = [];
    // Red as the blue general sees it: in the native visibility grid (red in woods is not).
    const present = new Set(s.visible);
    const activeUnit = (u: Force) => u.state !== UnitState.Gone && u.state !== UnitState.Routed;
    const red = s.forces.filter(u => u.side === "B" && activeUnit(u) && present.has(u.index));
    const nearest = (p: { x: number; y: number }) => Math.min(Infinity, ...red.map(r => distance(r, p)));
    // Drop abandoned tasks before reserving targets, regardless of unit order.
    const blue = s.forces.filter(u => u.side === "A" && activeUnit(u));
    const active = new Set(blue.map(u => u.index));
    for (const index of this.tasks.keys()) if (!active.has(index)) this.tasks.delete(index);
    // Red blocks already being charged by blue, including orders given this step.
    const claimed = new Set(blue.filter(u => u.state === UnitState.Charging).map(u => u.target));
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
        // A finished or blocked turn or march stops in idle, which charges
        // anything within 48 px. Defenders return to their stance, which only turns.
        const elapsed = s.tick - task.since;
        if (task.kind === "charging") {
          // Never reissue: a blocked charge passes through idle on its way into melee.
          if ((u.state !== UnitState.Charging && u.state !== UnitState.Idle) || elapsed > 60) finish(u);
        } else if (u.state === UnitState.Idle) {
          if (task.hold) order({ index: u.index, action: OrderCode.Hold,
            reason: task.kind === "turning" ? "faced the front" : "arrived" });
          finish(u);
        } else if (u.state !== UnitState.Moving) {
          finish(u); // the native AI took over
        } else if (task.kind === "shifting") {
          const reason = this.ground?.stopReason(elapsed, nearest(u));
          if (reason) {
            order({ index: u.index, action: OrderCode.Hold, reason });
            finish(u);
          }
        }
        // A turn stays in Moving for as long as the native turn rate requires.
        continue;
      }
      if ((this.resting.get(u.index) ?? 0) > s.tick) continue;
      if (u.state !== UnitState.Defending && u.state !== UnitState.Idle) continue;
      if (u.kind === UnitKind.General) continue;

      const shift = this.ground?.plan(s, u, nearest);
      if (shift) {
        this.tasks.set(u.index, { kind: "shifting", since: s.tick, hold: true });
        order(shift);
        continue;
      }
      const close = nearest(u);
      if (close > watch) continue;

      // Advance on an exposed red block that this one outmatches in support and men.
      if (isMeleeKind(u.kind) && u.morale > 2) {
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
          order({ index: u.index, action: OrderCode.Charge, target: pick.index,
            reason: `red ${pick.index} exposed ${Math.round(pick.exposure)} vs own ${Math.round(u.exposure)}` });
          continue;
        }
      }

      // Face across the front, like the player's F.
      if (close >= near && u.front !== undefined && apart(u.facing, u.front) > turnBy) {
        this.tasks.set(u.index, { kind: "turning", since: s.tick, hold: u.state === UnitState.Defending });
        order({ index: u.index, action: OrderCode.Turn, turn: u.front,
          reason: `front ${Math.round(apart(u.facing, u.front) * 360 / 65536)}° off` });
      }
    }
    return out;
  }
}
