// Fieldwork coordinates are 900 × 600. BATTLE.EXE stores sixteenths of a
// 640 × 400 pixel. Keep one Fieldwork unit per independently ordered block.
import { Field, width, height, influenceRadius, type Point, type Unit } from "../../TacticalBlocksMk2/sim.ts";
import { columns, rows, traceFront, frontFacing } from "../../TacticalBlocksMk2/front.ts";
import { opponent, type Sector } from "../../TacticalBlocksMk2/line.ts";
import { EnemyGeneral, observeForces, watch, type Force } from "./enemy.ts";
import type { EnemyTuning } from "./tuning.ts";
import { OrderCode, UnitKind, UnitState } from "./native.ts";
import { fx, fy, fieldPoint, fieldScale, fieldWidth, fieldHeight, gridCell, gridSize, cellSize } from "./field.ts";

export { fx, fy };
export const formations = ["Ganko", "Koyaku", "Engetsu", "Hoshi", "Kakuyoku", "Katana"];
export const kinds = ["General", "Infantry", "Cavalry", "Archers", "Musketeers"];
export const states = ["Gone", "Defending", "Idle", "Selected", "Advancing", "Moving", "", "Wheeling",
  "Turning", "", "Falling back", "Routed", "Charging", "Melee", "Shooting"];
export const ground: Record<number, string> = {
  0: "Open ground", [-2]: "Stream bank", [-3]: "Slope", [-6]: "Crest",
  [-7]: "Marsh", [-9]: "Woods", [-11]: "Castle",
};
export type Troop = Unit & {
  index: number; number: number; kind: UnitKind; state: UnitState; men: number; initial: number;
  morale: number; effective: number; exposure: number; modifier: number; shock: number;
  destination: Point; targetId: number; speed: number; facing: number;
};
export type Side = Unit["side"]; // A = blue, B = red in Fieldwork
export type Command = {
  kind: "move" | "strafe" | "attack" | "stop" | "reform";
  units: number[]; point?: Point; target?: number;
};
export type BattleFrame = Pick<Battle, "tick" | "live" | "setup" | "troops" | "orders" | "terrain" | "visible" | "figures">;
type Order = {
  action: OrderCode.Stop | OrderCode.Turn | OrderCode.March | OrderCode.MarchKeepingFacing | OrderCode.Charge;
  point?: Point; target?: number; sector?: Sector; turn?: number; sent?: boolean;
};
// Match commandable() in native/fieldwork.c for live player troops.
const commandable = [UnitState.Defending, UnitState.Idle, UnitState.Selected, UnitState.FormationRoute,
  UnitState.Moving, UnitState.Charging, UnitState.Shooting];
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

// 35 is an isolated unit at peace. Nearby support gives at most +10,
// pressure and encirclement can cost up to 20. Never accumulate across ticks.
export function fieldMorale(exposure: number) {
  return clamp(Math.round((35 - exposure) * 0.32), -20, 10);
}

// A break costs nearby allies up to 18 morale, tapering to zero at the
// influence radius. Multiple breaks cap at 24. Recover one point per tick.
function routShock(u: Troop, previous: number, breaks: Troop[], radius: number) {
  let shock = Math.min(0, previous + 1);
  for (const ally of breaks) {
    if (ally.side !== u.side) continue;
    const distance = Math.hypot(ally.x - u.x, ally.y - u.y);
    shock -= Math.round(18 * Math.max(0, 1 - distance / radius));
  }
  return Math.max(-24, shock);
}

// A test arrangement applied at the first live step, in native pixels
// (640 × 400) and degrees (0 east, 90 south). Writes the game's own unit
// records and terrain grid. Painted terrain affects both rendering and combat.
export type Scenario = {
  terrain?: { x: number; y: number; w: number; h: number; code: number }[];
  units?: {
    index: number; x: number; y: number; facing?: number; men?: number;
    state?: UnitState.Defending | UnitState.Idle | UnitState.FormationRoute | UnitState.Moving;
    to?: Point; // FormationRoute seeks after arrival, Moving stops.
  }[];
  remove?: number[];
};

function arrange(s: Scenario, records: Int16Array, terrain: Int8Array) {
  const angle = (degrees: number) => Math.round(degrees * 65536 / 360) << 16 >> 16;
  for (const t of s.terrain ?? [])
    for (let y = Math.max(0, t.y); y < Math.min(fieldHeight, t.y + t.h); y += cellSize)
      for (let x = Math.max(0, t.x); x < Math.min(fieldWidth, t.x + t.w); x += cellSize)
        terrain[gridCell(x, y)] = t.code;
  for (const index of s.remove ?? []) {
    const r = records.subarray((index - 1) * 32, index * 32);
    if (!r.length) continue;
    r[1] = UnitState.Gone;
    r[3] = r[5] = r[6] = r[7] = r[8] = 0;
  }
  for (const u of s.units ?? []) {
    const r = records.subarray((u.index - 1) * 32, u.index * 32);
    if (!r.length || r[1] === UnitState.Gone) continue;
    const state = u.state ?? UnitState.Defending;
    const to = state === UnitState.FormationRoute || state === UnitState.Moving ? u.to ?? u : u;
    const facing = u.facing !== undefined ? angle(u.facing)
      : to !== u ? angle(Math.atan2(to.y - u.y, to.x - u.x) * 180 / Math.PI) : r[4];
    if (u.men) r[3] = r[26] = u.men;
    r[1] = state;
    r[4] = r[9] = facing;
    r[5] = Math.round(u.x * 16); r[6] = Math.round(u.y * 16);
    r[7] = r[29] = Math.round(to.x * 16); r[8] = r[30] = Math.round(to.y * 16);
    r[31] = facing;
    r[12] = r[15] = r[18] = r[19] = 0; // blocker, target, pending turn, counter
    // Defenders tolerate their first losses (battle_setup.c), others react at once.
    r[27] = state === UnitState.Defending ? r[3] - (r[3] >> 4) : r[3];
  }
}

export class Battle {
  readonly field = new Field(fieldScale);
  // Traced when somebody looks: it takes most of a step, and a server draws nothing.
  private readonly influence = new Uint8ClampedArray((columns + 1) * (rows + 1) * 4);
  private traced?: ReturnType<typeof traceFront>;
  get front() { return this.traced ??= traceFront(this.field, this.influence); }
  set front(front) { this.traced = front; }
  get pixels() {
    void this.front;
    return this.influence;
  }
  troops: Troop[] = [];
  terrain = new Int8Array(gridSize);
  visible = new Uint8Array(gridSize);
  figures = new Int16Array(); // draw order, triples of centre x, centre y, ICONS.PIC index
  selected = new Set<number>();
  orders = new Map<number, Order>();
  forces: Force[] = []; // every unit, hidden blue included: for the AI and diagnostics, never the UI
  tick = 0;
  live = false;
  finished = false;
  retreat = false;
  setup = { type: 0, rank: 0, difficulty: 0, castle: 0, playerSize: 0, enemySize: 0,
    generalship: 0, enemyGeneralship: 0, formation: 0, enemyFormation: 0, mirror: 0, enemyMirror: 0, season: 0 };

  // An AI's post-deployment decisions (enemy.ts): blue's in single player, the commander's own in a battle of two.
  // Absent: the native AI alone.
  general?: EnemyGeneral;
  // The general's own view: his whole army and only the enemies the native grid shows.
  readonly aiField = new Field(fieldScale);
  aiFront: ReturnType<typeof traceFront> = [];

  readonly side: Side;
  readonly multiplayer: boolean;
  private readonly send?: (order: Command) => void;
  constructor({ commander, enemyAi = !commander, attacks, scenario, tuning, send }: {
    /** In a battle of two commanders: the AI is this one. */
    enemyAi?: boolean;
    /** The AI presses on until the enemy is beaten. */
    attacks?: boolean; scenario?: Scenario; tuning?: EnemyTuning;
    commander?: Side; send?: (order: Command) => void;
  } = {}) {
    this.field.units = this.aiField.units = []; // discard the prototype's demonstration armies
    this.side = commander ?? "B";
    this.multiplayer = commander !== undefined;
    this.send = send;
    if (enemyAi) this.general = new EnemyGeneral({ tuning, attacks });
    this.scenario = scenario;
  }
  private scenario?: Scenario;

  /** An AI goes on for the commander, from how things stand. */
  takeOver(attacks: boolean) {
    this.orders.clear();
    this.general ??= new EnemyGeneral({ attacks, home: this.side === "A" ? 0 : fieldHeight });
  }

  /** A player leads the army on instead of the AI. */
  handBack() {
    this.orders.clear();
    this.general = undefined;
    this.aiFront = [];
  }

  cell(p: Point) {
    return gridCell(p.x / fx, p.y / fy);
  }
  at(p: Point) {
    return ground[this.terrain[this.cell(p)]] ?? "Field edge";
  }
  get(index: number) {
    return this.troops.find(u => u.index === index);
  }
  hit(p: Point) {
    // The game's footprint grid includes the ends of wide and rotated ranks.
    const direct = this.get(this.visible[this.cell(p)]);
    if (direct) return direct;
    let nearest: Troop | undefined, distance = 15;
    for (const u of this.troops) {
      const d = Math.hypot(u.x - p.x, u.y - p.y);
      if (d < distance) nearest = u, distance = d;
    }
    return nearest;
  }
  members() {
    return this.troops.filter(u => this.selected.has(u.index));
  }
  select(units: Troop[], shift = false, toggle = false) {
    if (!shift) this.selected.clear();
    for (const u of units) {
      if (u.side !== this.side) continue;
      if (toggle && shift && this.selected.has(u.index)) this.selected.delete(u.index);
      else this.selected.add(u.index);
    }
  }
  group(u: Troop) {
    return u.group ? this.troops.filter(v => v.side === u.side && v.group === u.group) : [u];
  }

  // Only public information for this commander goes to the browser.
  // The full force list, AI and local selection stay with their owners.
  snapshot(): BattleFrame {
    const { tick, live, setup, troops, orders, terrain, visible, figures } = this;
    return { tick, live, setup, troops, orders, terrain, visible, figures };
  }
  receive(frame: BattleFrame) {
    // (a new army. While both deploy, each change of the other's comes as a frame too: refreshField() drops whoever is gone)
    if (this.live && !frame.live) this.selected.clear();
    Object.assign(this, frame);
    this.refreshField();
  }
  private refreshField() {
    for (const i of this.selected) if (this.get(i)?.side !== this.side) this.selected.delete(i);
    for (const i of this.orders.keys()) if (!this.get(i)) this.orders.delete(i);
    this.field.units = this.troops.filter(u => u.state !== UnitState.Routed);
    this.traced = undefined;
  }

  // Called synchronously by native/fieldwork.c after the original drawing
  // pass. Copy all retained data because the wasm heap may grow at any time.
  read(live: number, info: Int16Array, records: Int16Array, terrain: Int8Array,
       visible: Uint8Array, output: Int16Array, figures?: Int16Array) {
    if (terrain.length !== gridSize || visible.length !== gridSize)
      throw new Error("Battle grid size mismatch. Rebuild WebAssembly with npm run wasm.");
    this.figures = figures?.slice() ?? new Int16Array();
    const [type, rank, difficulty, castle, playerSize, enemySize, generalship, enemyGeneralship,
      formation, enemyFormation, mirror, enemyMirror, retreat, season] = info;
    this.setup = { type, rank, difficulty, castle, playerSize, enemySize, generalship, enemyGeneralship,
      formation, enemyFormation, mirror, enemyMirror, season };
    this.live = !!live;
    this.retreat = !!(retreat & (this.multiplayer && this.side === "A" ? 2 : 1));
    if (!live || this.retreat) {
      this.selected.clear();
      this.orders.clear();
    }
    if (live) this.tick++;
    if (live && this.tick === 1 && this.scenario) arrange(this.scenario, records, terrain);
    this.terrain.set(terrain);
    this.visible.set(visible);
    const troops: Troop[] = [], forces: Force[] = [];
    const numbers = { A: 0, B: 0 };
    for (let k = 0; k < records.length; k += 32) {
      const r = records.subarray(k, k + 32); // BattleUnit (battle.h), in words
      const [index, state, flags, men, facing, x, y, destX, destY] = r;
      const side = flags & 8 ? "A" : "B"; // blue enemy, red player
      const number = ++numbers[side]; // keep each side's hotkeys stable across casualties
      if (state === UnitState.Gone || !men) continue;
      const kind = flags & 7;
      forces.push({ index, side, kind, state, men, x: x / 16, y: y / 16, facing,
        target: r[15], morale: r[24], exposure: 0, terrainMod: r[13] });
      if (side !== this.side && !visible.includes(index)) continue;
      troops.push({ index, number, id: side + index, side, state, kind, men, initial: r[26],
        group: live ? this.get(index)?.group : undefined, hp: 100 * men / r[26], nextHit: 0,
        x: x * fx / 16, y: y * fy / 16, facing: facing * Math.PI / 32768, speed: r[16] / 16,
        destination: { x: destX * fx / 16, y: destY * fy / 16 }, targetId: r[15],
        morale: r[23], effective: this.tick > 1 ? r[24] : r[23], exposure: 0, modifier: 0, shock: 0 });
    }
    if (live && !this.retreat) {
      // Compare consecutive snapshots before replacing this.troops. Only an
      // observed transition into rout counts, never a lost or reappearing rank.
      // Native rout checks decide which units break on the next step.
      const breaks = troops.filter(u => {
        const before = this.get(u.index);
        return u.state === UnitState.Routed && before && before.state !== UnitState.Routed;
      });
      for (const u of troops) {
        if (u.state === UnitState.Routed) continue;
        u.shock = routShock(u, this.get(u.index)?.shock ?? 0, breaks, influenceRadius * this.field.scale);
      }
    }
    this.troops = troops;
    this.forces = forces;
    this.refreshField();
    for (const u of troops) {
      if (u.state === UnitState.Routed) continue;
      u.exposure = this.field.exposure(u.id).total;
      u.modifier = this.retreat ? 0 : fieldMorale(u.exposure);
      // In a skirmish both commanders write to the same native buffer.
      if (live && (!this.multiplayer || u.side === this.side)) output[(u.index - 1) * 5 + 4] = u.modifier + u.shock;
    }
    if (!live) return;
    this.flush(output);
    if (this.retreat || !this.general) return;
    const own = this.multiplayer ? this.side : "A";
    // The general's own army is always blue to him.
    const decisions = this.general.step(this.observe(own === "A" ? forces
      : forces.map(f => ({ ...f, side: f.side === "A" ? "B" : "A" }))));
    for (const o of decisions) {
      if (forces.find(f => f.index === o.index)?.side !== own) continue; // never command the enemy
      const offset = (o.index - 1) * 5;
      output[offset] = o.action;
      if (o.x !== undefined && o.y !== undefined) {
        output[offset + 1] = Math.round(clamp(o.x, 8, fieldWidth - 6) * 16);
        output[offset + 2] = Math.round(clamp(o.y, 3, fieldHeight - 9) * 16);
      }
      output[offset + 3] = o.turn ?? o.target ?? 0;
    }
  }

  // Exposure and the angle across the nearest front, from the general's field.
  private observe(forces: Force[]) {
    const view = observeForces({ tick: this.tick, forces, terrain: this.terrain, visible: this.visible }, this.aiField);
    // The general faces it only with an enemy in reach.
    this.aiFront = view.blue.some(u => view.nearest(u) <= watch) ? traceFront(this.aiField) : [];
    for (const f of view.forces) {
      f.exposure = view.exposures.get(f.index)!.total;
      if (!this.aiFront.length) continue;
      const forward = frontFacing(this.aiFront, fieldPoint(f), f.side);
      f.front = Math.round(Math.atan2(forward.y / fy, forward.x / fx) * 32768 / Math.PI) << 16 >> 16;
    }
    return view;
  }

  private canOrder(u: Troop) {
    return u.side === this.side && commandable.includes(u.state);
  }
  command(kind: Command["kind"], p?: Point, enemy?: Troop) {
    const group = this.members().filter(u => this.canOrder(u));
    if (!this.live || this.finished || this.retreat || !group.length) return false;
    if (kind === "attack" && (!enemy || enemy.side === this.side)) return false;
    if (this.send) {
      this.send({ kind, units: group.map(u => u.index), point: p, target: enemy?.index });
      return true;
    }
    const ids = group.map(u => u.id);
    if (kind === "attack" && enemy) {
      const line = group.length > 1 && enemy.state !== UnitState.Routed;
      if (line) this.field.attackGroup(ids, enemy.id);
      for (const u of group) {
        const sector = line ? u.sector : undefined;
        const target = line ? this.troops.find(v => v.id === u.enemy)?.index : enemy.index;
        this.orders.set(u.index, { action: OrderCode.Charge, target, sector, point: target ? undefined : sector?.front });
      }
    } else if ((kind === "move" || kind === "strafe") && p) {
      this.field.moveGroup(ids, clamp(p.x, 0, width), clamp(p.y, 0, height));
      const action = kind === "strafe" ? OrderCode.MarchKeepingFacing : OrderCode.March;
      for (const u of group) this.orders.set(u.index, { action, point: u.target });
    } else if (kind === "reform") {
      // Keep double-click recall for a multi-selection without relocating anyone.
      const sameGroup = group.every(u => u.group === group[0].group) && this.group(group[0]).length === group.length;
      if (group.length > 1 && !sameGroup) {
        const next = 1 + Math.max(0, ...this.troops.map(u => u.group ?? 0));
        for (const u of group) u.group = next;
      }
      for (const u of group) {
        if (!this.front.length) {
          this.orders.set(u.index, { action: OrderCode.Stop });
          continue;
        }
        // Sample each block's local normal once. The native turn anchors
        // the pivot at the unit's actual position when the order is applied.
        const forward = frontFacing(this.front, u, u.side);
        const turn = Math.round(Math.atan2(forward.y / fy, forward.x / fx) * 32768 / Math.PI);
        this.orders.set(u.index, { action: OrderCode.Turn, turn });
      }
    } else if (kind === "stop") {
      for (const u of group) this.orders.set(u.index, { action: OrderCode.Stop });
    } else return false;
    return true;
  }

  // Commands are consumed once. A line attack keeps its original sectors
  // while opponents move. Never restart a shot or break a native melee.
  private flush(output: Int16Array) {
    for (const [i, order] of this.orders) {
      const u = this.get(i)!;
      if (!this.canOrder(u)) {
        this.orders.delete(i);
        continue;
      }
      let { action, point, target, sector } = order;
      const offset = (i - 1) * 5;
      if (sector) {
        // A blocked charge drops into idle for the native contact check.
        // Reissuing it here every tick would prevent the unit entering melee.
        if (order.sent && (u.state === UnitState.Shooting || (u.state === UnitState.Idle && target))) {
          this.orders.delete(i);
          continue;
        }
        const match = opponent(sector, u, this.field.units) as Troop | undefined;
        if (order.sent && target === match?.index) continue;
        target = order.target = match?.index;
        if (!match) {
          action = OrderCode.March;
          point = order.point = sector.front;
        }
      } else this.orders.delete(i);
      order.sent = true;
      if (action === OrderCode.Charge && (!target || !this.get(target) ||
          (u.targetId === target && (u.state === UnitState.Charging || u.state === UnitState.Shooting)))) continue;
      output[offset] = action;
      if (point) {
        output[offset + 1] = Math.round(clamp(point.x / fx, 8, fieldWidth - 6) * 16);
        output[offset + 2] = Math.round(clamp(point.y / fy, 3, fieldHeight - 9) * 16);
      }
      output[offset + 3] = order.turn ?? target ?? 0;
    }
  }
}
