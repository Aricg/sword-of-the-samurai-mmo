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

// Keep native record order for the field, target ties and order delivery.
// Both the field and the general use these same Force objects.
export function observeForces(s: Snapshot) {
  const present = new Set(s.visible);
  const forces: Force[] = [], blue: Force[] = [], red: Force[] = [];
  for (const u of s.forces) {
    if (u.state === UnitState.Gone || u.state === UnitState.Routed) continue;
    if (u.side === "A") blue.push(u);
    else if (present.has(u.index)) red.push(u);
    else continue;
    forces.push(u);
  }
  const nearest = (p: { x: number; y: number }) => Math.min(...red.map(r => distance(r, p)));
  return { ...s, forces, blue, red, nearest };
}
type Observation = ReturnType<typeof observeForces>;

function chargeTarget(s: Observation, u: Force, claimed: ReadonlySet<number>, notes: string[]) {
  if (!isMeleeKind(u.kind) || u.morale <= 2) return;
  let pick: Force | undefined;
  for (const r of s.red) {
    if (claimed.has(r.index) || r.exposure < exposed || r.exposure < u.exposure + margin) continue;
    if (distance(u, r) > reach || u.men * 3 < r.men * 2) continue;
    if (contactPenalty(s.terrain, u, r) >= 8) {
      notes.push(`t${s.tick} blue ${u.index}: not charging red ${r.index} across bad ground`);
      continue;
    }
    if (!pick || distance(u, r) < distance(u, pick)) pick = r;
  }
  return pick;
}

function faceFront(u: Force, close: number): AiOrder | undefined {
  if (close < near || u.front === undefined) return;
  const angle = apart(u.facing, u.front);
  if (angle <= turnBy) return;
  return { index: u.index, action: OrderCode.Turn, turn: u.front,
    reason: `front ${Math.round(angle * 360 / 65536)}° off` };
}

type Task =
  | { kind: "charging"; since: number; target: number }
  | { kind: "turning"; hold: boolean }
  | { kind: "shifting"; since: number };
export type Decision = AiOrder & { tick: number };

export class EnemyGeneral {
  private readonly tasks = new Map<number, Task>();
  private readonly resting = new Map<number, number>(); // index → first tick it may act again
  private readonly ground?: GroundAdjustment;
  readonly log: Decision[] = [];
  readonly notes: string[] = []; // why a block did not act, for debugging

  constructor({ adjustGround = false }: { adjustGround?: boolean } = {}) {
    if (adjustGround) this.ground = new GroundAdjustment();
  }

  step(snapshot: Snapshot | Observation): AiOrder[] {
    // Battle has already built the observation to measure the front and exposure.
    const s = "blue" in snapshot ? snapshot : observeForces(snapshot);
    const { holds, claimed } = this.updateTasks(s);
    const out: AiOrder[] = [];
    for (const u of s.blue) {
      const order = holds.get(u.index) ?? this.choose(s, u, claimed);
      if (!order) continue;
      out.push(order);
      this.log.push({ ...order, tick: s.tick });
    }
    return out;
  }

  private updateTasks(s: Observation) {
    const active = new Set(s.blue.map(u => u.index));
    for (const index of this.tasks.keys()) if (!active.has(index)) this.tasks.delete(index);

    const claimed = new Set<number>(), holds = new Map<number, AiOrder>();
    for (const u of s.blue) {
      if (u.state === UnitState.Charging) claimed.add(u.target);
      const task = this.tasks.get(u.index);
      if (!task) continue;

      let reason: string | undefined;
      if (task.kind === "charging") {
        // A live charger keeps its claim through idle and the tick it enters melee.
        claimed.add(task.target);
        if ((u.state === UnitState.Charging || u.state === UnitState.Idle) && s.tick - task.since <= 60) continue;
      } else if (u.state === UnitState.Idle) {
        if (task.kind === "shifting") reason = "arrived";
        else if (task.hold) reason = "faced the front";
      } else if (u.state === UnitState.Moving) {
        if (task.kind === "turning") continue; // wait for the native turn, however long it takes
        reason = this.ground?.stopReason(s.tick - task.since, s.nearest(u));
        if (!reason) continue;
      }

      // Completed or interrupted by native combat. Deliver holds in unit order.
      this.tasks.delete(u.index);
      this.resting.set(u.index, s.tick + rest);
      if (reason) holds.set(u.index, { index: u.index, action: OrderCode.Hold, reason });
    }
    return { holds, claimed };
  }

  private choose(s: Observation, u: Force, claimed: Set<number>): AiOrder | undefined {
    if (this.tasks.has(u.index) || (this.resting.get(u.index) ?? 0) > s.tick) return;
    if (u.state !== UnitState.Defending && u.state !== UnitState.Idle) return;
    if (u.kind === UnitKind.General) return;

    // Priority: optional defensive shift, then charge, then face the front.
    const shift = this.ground?.plan(s, u, s.nearest);
    if (shift) {
      this.tasks.set(u.index, { kind: "shifting", since: s.tick });
      return shift;
    }
    const close = s.nearest(u);
    if (close > watch) return;

    const target = chargeTarget(s, u, claimed, this.notes);
    if (target) {
      claimed.add(target.index);
      this.tasks.set(u.index, { kind: "charging", since: s.tick, target: target.index });
      return { index: u.index, action: OrderCode.Charge, target: target.index,
        reason: `red ${target.index} exposed ${Math.round(target.exposure)} vs own ${Math.round(u.exposure)}` };
    }

    const turn = faceFront(u, close);
    if (turn) this.tasks.set(u.index, { kind: "turning", hold: u.state === UnitState.Defending });
    return turn;
  }
}
