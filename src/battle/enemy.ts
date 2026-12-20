// Blue (side A) generalship after deployment, read from Fieldwork's field. In a battle of two commanders either can be
// the AI: model.ts shows him his own army as blue.
// - The white front decides facing. A free block turns across its nearest
//   section of the front, as the player's F does, when it is well off and red
//   is in reach. Turning a flank bends the front, so blue turns to meet it.
// - Exposure decides when to advance. A badly exposed red block (ahead of its
//   line or round a flank) within reach is charged by a better supported block,
//   unless contact would mean fighting on a bank, marsh or slope.
// - Compare possible support marches on a copy of the field before turning.
// Contact, melee, shooting, morale and routs stay with BATTLE.EXE. Blocks
// marching their formation's route are left to it until they stop.
//
// Native pixels (640 × 400) and angles (65536 per turn). Deterministic: a
// function of the snapshot and this object's memory.

import { Field, type Point } from "../../TacticalBlocksMk2/sim.ts";
import { fieldPoint, fieldScale } from "./field.ts";
import { SupportPlanner, supportStop } from "./support.ts";
import { isMeleeKind, OrderCode, UnitKind, UnitState } from "./native.ts";
import { contactPenalty, GroundAdjustment } from "./terrain.ts";
import { defaults, type EnemyTuning } from "./tuning.ts";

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
  terrain: Int8Array; visible: Uint8Array; // 164 × 104, two border cells
};
export type AiOrder = {
  index: number;
  action: OrderCode.Hold | OrderCode.Turn | OrderCode.Charge | OrderCode.MarchKeepingFacing;
  x?: number; y?: number; turn?: number; target?: number; reason: string;
};
/** An attacker also searches for enemies out of sight. */
export type GeneralOrder = AiOrder | (Omit<AiOrder, "action"> & { action: OrderCode.March });

export const watch = 150;     // react only with visible red this close (px)
const near = 40;       // closer than this the native stance already turns to face
const turnBy = 0x1555; // re-face when more than 30° off the front
const rest = 8;        // live steps between a block's actions
const quiet = 64;      // live steps without a loss before an attacker presses on (10 s)

const apart = (a: number, b: number) => Math.abs((a - b) << 16 >> 16);
const distance = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

// Keep native record order for the field, target ties and order delivery.
// Both the field and the general use these same Force objects.
export function observeForces(s: Snapshot, field = new Field(fieldScale)) {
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
  field.units = forces.map(f => ({ id: f.side + f.index, side: f.side, ...fieldPoint(f), hp: 100, nextHit: 0 }));
  const exposures = new Map(forces.map(f => [f.index, field.exposure(f.side + f.index)]));
  return { ...s, forces, blue, red, nearest, field, exposures };
}
export type Observation = ReturnType<typeof observeForces>;

function chargeTarget(s: Observation, u: Force, claimed: ReadonlySet<number>, notes: string[],
                      { exposed, margin, reach }: EnemyTuning) {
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

// After their opening routes the native ranks wait for orders, which the original's player gives. Left alone, most
// battles stop there. An attacking general sends everybody on whenever nobody has fallen for a while: each block to
// the nearest enemy, then to others, as one may be out of reach behind a friend.
class Assault {
  private readonly men = new Map<number, number>(); // as last seen: who goes out of sight has not fallen
  private since = 0;
  private attempt = 0;
  constructor(private home?: number) {}
  private readonly seen = new Map<number, Point>(); // where each enemy was last seen

  plan(s: Observation): GeneralOrder[] {
    this.home ??= s.blue.reduce((sum, u) => sum + u.y, 0) / s.blue.length;
    for (const r of s.red) this.seen.set(r.index, { x: r.x, y: r.y });
    for (const u of [...s.blue, ...s.red]) {
      if (this.men.get(u.index) === u.men) continue;
      this.men.set(u.index, u.men);
      this.since = s.tick;
      this.attempt = 0;
    }
    if (s.tick - this.since < quiet) return [];
    this.since = s.tick;
    const attempt = this.attempt++;
    const orders: GeneralOrder[] = [];
    // Nobody in sight: they are in the woods where they were last seen, or somewhere on their own side.
    const places = s.red.length ? [] : [...this.seen.values(), ...[320, 160, 480].map(x => ({ x, y: this.home! < 200 ? 340 : 60 }))];
    s.blue.forEach((u, i) => {
      if (![UnitState.Defending, UnitState.Idle, UnitState.Moving, UnitState.Charging, UnitState.Shooting].includes(u.state)) return;
      const turn = attempt && attempt + i;
      if (s.red.length) {
        const near = [...s.red].sort((a, b) => distance(a, u) - distance(b, u));
        const r = near[turn % near.length];
        orders.push({ index: u.index, action: OrderCode.Charge, target: r.index, reason: `press on to ${r.index}` });
      } else orders.push({ index: u.index, action: OrderCode.March, ...places[turn % places.length], reason: "search" });
    });
    return orders;
  }
}

type Task =
  | { kind: "charging"; since: number; target: number }
  | { kind: "turning"; hold: boolean }
  | { kind: "shifting"; since: number }
  | { kind: "supporting"; ally: number; hold: boolean; deadline: number };
export type Decision = GeneralOrder & { tick: number };

export class EnemyGeneral {
  private readonly tasks = new Map<number, Task>();
  private readonly resting = new Map<number, number>(); // index → first tick it may act again
  private readonly ground?: GroundAdjustment;
  private readonly support = new SupportPlanner();
  private readonly assault?: Assault;
  readonly tuning: EnemyTuning;
  readonly log: Decision[] = [];
  readonly notes: string[] = []; // why a block did not act, for debugging

  constructor({ adjustGround = false, attacks = false, home, tuning = { ...defaults } }:
      { adjustGround?: boolean; attacks?: boolean; /** Where his army came from (y), if he takes it over later. */ home?: number; tuning?: EnemyTuning } = {}) {
    this.tuning = tuning;
    if (attacks) this.assault = new Assault(home);
    if (adjustGround) this.ground = new GroundAdjustment();
  }

  step(snapshot: Snapshot | Observation): GeneralOrder[] {
    // Battle has already built the observation to measure the front and exposure.
    const s = "blue" in snapshot ? snapshot : observeForces(snapshot);
    const { orders, claimed, reserved } = this.updateTasks(s);
    // Commit shifts and charges first, then match available helpers across
    // the army before spending any of them on individual turns.
    const free: Force[] = [];
    for (const u of s.blue) {
      if (this.tasks.has(u.index) || (this.resting.get(u.index) ?? 0) > s.tick) continue;
      if (u.kind === UnitKind.General || (u.state !== UnitState.Defending && u.state !== UnitState.Idle)) continue;
      // Approaching support can make a charge look favourable mid-march.
      // Let the helper arrive before sending the ally forward.
      const order = reserved.has(u.index) ? undefined : this.advance(s, u, claimed);
      if (order) {
        orders.set(u.index, order);
        reserved.add(u.index);
      } else free.push(u);
    }
    for (const { helper, ally, to, gain, net } of this.support.plan(s, free, reserved, this.tuning)) {
      this.tasks.set(helper.index, { kind: "supporting", ally: ally.index,
        hold: helper.state === UnitState.Defending,
        // Sideways infantry cover half a pixel per step. Allow longer tuned marches.
        deadline: s.tick + Math.max(96, Math.ceil(distance(helper, to) * 2.4)) });
      orders.set(helper.index, { index: helper.index, action: OrderCode.MarchKeepingFacing, ...to,
        reason: `support blue ${ally.index}: exposure −${gain.toFixed(1)}, net gain ${net.toFixed(1)}` });
    }
    for (const u of free) {
      if (orders.has(u.index)) continue;
      const close = s.nearest(u);
      if (close > watch) continue;
      const turn = faceFront(u, close);
      if (!turn) continue;
      this.tasks.set(u.index, { kind: "turning", hold: u.state === UnitState.Defending });
      orders.set(u.index, turn);
    }
    for (const order of this.assault && s.blue.length ? this.assault.plan(s) : []) {
      this.tasks.delete(order.index);
      orders.set(order.index, order);
    }
    const out: GeneralOrder[] = [];
    for (const u of s.blue) {
      const order = orders.get(u.index);
      if (!order) continue;
      out.push(order);
      this.log.push({ ...order, tick: s.tick });
    }
    return out;
  }

  private updateTasks(s: Observation) {
    const active = new Set(s.blue.map(u => u.index));
    for (const index of this.tasks.keys()) if (!active.has(index)) this.tasks.delete(index);

    const claimed = new Set<number>(), reserved = new Set<number>(), orders = new Map<number, GeneralOrder>();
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
        else if (task.hold) reason = task.kind === "supporting" ? "support march ended" : "faced the front";
      } else if (u.state === UnitState.Moving) {
        if (task.kind === "turning") continue; // wait for the native turn, however long it takes
        if (task.kind === "supporting") {
          // A turn in place also reports Moving. The ally is still there.
          const turning = this.tasks.get(task.ally)?.kind === "turning";
          reason = supportStop(s, u, task, turning, this.tuning);
          if (!reason) reserved.add(task.ally);
        } else reason = this.ground?.stopReason(s.tick - task.since, s.nearest(u));
        if (!reason) continue;
      }

      // Completed or interrupted by native combat. Deliver holds in unit order.
      this.tasks.delete(u.index);
      this.resting.set(u.index, s.tick + rest);
      if (reason) orders.set(u.index, { index: u.index, action: OrderCode.Hold, reason });
    }
    return { orders, claimed, reserved };
  }

  private advance(s: Observation, u: Force, claimed: Set<number>): AiOrder | undefined {
    const shift = this.ground?.plan(s, u, s.nearest);
    if (shift) {
      this.tasks.set(u.index, { kind: "shifting", since: s.tick });
      return shift;
    }
    const close = s.nearest(u);
    if (close > watch) return;

    const target = chargeTarget(s, u, claimed, this.notes, this.tuning);
    if (target) {
      claimed.add(target.index);
      this.tasks.set(u.index, { kind: "charging", since: s.tick, target: target.index });
      return { index: u.index, action: OrderCode.Charge, target: target.index,
        reason: `red ${target.index} exposed ${Math.round(target.exposure)} vs own ${Math.round(u.exposure)}` };
    }
  }
}
