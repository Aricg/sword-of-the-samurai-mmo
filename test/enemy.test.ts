import { gridSize, gridWidth, fieldWidth } from "../src/battle/field.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { OrderCode, UnitKind, UnitState } from "../src/battle/native.ts";
import { EnemyGeneral, type Force, type Snapshot } from "../src/battle/enemy.ts";
import { bestShift } from "../src/battle/terrain.ts";
import { Battle, fx, fy } from "../src/battle/model.ts";

// Native pixels. Blue (A) faces south (+y) towards red coming from below.
const W = gridWidth, down = 0x4000;
const cell = (x: number, y: number) => (Math.floor(y / 4) + 2) * W + Math.floor(x / 4) + 2;
function field() {
  const terrain = new Int8Array(gridSize), visible = new Uint8Array(gridSize);
  const band = (y0: number, y1: number, code: number) => {
    for (let y = y0; y < y1; y += 4) for (let x = 0; x < fieldWidth; x += 4) terrain[cell(x, y)] = code;
  };
  // A 24 × 8 block centred on (x, y), as the native footprint grid records it.
  const place = (f: Force) => { for (let y = f.y - 4; y < f.y + 4; y += 4) for (let x = f.x - 12; x < f.x + 12; x += 4) visible[cell(x, y)] = f.index; };
  return { terrain, visible, band, place };
}
const blue = (index: number, x: number, y: number, state = UnitState.Defending, kind = UnitKind.Infantry): Force =>
  ({ index, side: "A", kind, state, men: 60, x, y, facing: down, target: 0, morale: 50, exposure: 20, terrainMod: 0 });
const red = (index: number, x: number, y: number, state = UnitState.FormationRoute): Force =>
  ({ index, side: "B", kind: UnitKind.Infantry, state, men: 60, x, y, facing: -down, target: 0, morale: 50, exposure: 20, terrainMod: 0 });
function snapshot(forces: Force[], setup: (f: ReturnType<typeof field>) => void = () => {}, tick = 1): Snapshot {
  const f = field();
  setup(f);
  for (const u of forces) f.place(u);
  return { tick, forces, terrain: f.terrain, visible: f.visible };
}

test("a block standing on a bank steps back to dry ground, leaving the bank to the attacker", () => {
  const units = [blue(3, 160, 60), red(1, 160, 180)];
  const s = snapshot(units, f => f.band(52, 72, -2));
  const best = bestShift(s, units[0])!;
  assert.ok(best.d < 0, "moves back, away from the attacker");
  assert.equal(best.ours, 0);
  assert.ok(best.theirs > best.here.theirs);
  assert.deepEqual(new EnemyGeneral().step(s), [], "ground adjustment is off by default");
  const orders = new EnemyGeneral({ adjustGround: true }).step(s);
  assert.equal(orders.length, 1);
  assert.equal(orders[0].action, OrderCode.MarchKeepingFacing);
  assert.equal(orders[0].x, 160);
  assert.ok(orders[0].y! < 60);
});

test("a defender moves up to a slope once and holds if the march takes over 40 steps", () => {
  const g = new EnemyGeneral({ adjustGround: true });
  const u = blue(3, 160, 40), r = red(1, 160, 180);
  const slope = (f: ReturnType<typeof field>) => f.band(68, 80, -3);
  const s = snapshot([u, r], slope);
  const best = bestShift(s, u)!;
  assert.deepEqual([best.d, best.ours, best.theirs], [20, 0, 8]);
  assert.deepEqual(g.step(s).map(o => [o.action, o.x, o.y]), [[OrderCode.MarchKeepingFacing, 160, 60]]);
  const march = (tick: number) => g.step(snapshot([{ ...u, state: UnitState.Moving }, r], slope, tick));
  assert.deepEqual(march(41), []);
  assert.deepEqual(march(42).map(o => [o.action, o.reason]), [[OrderCode.Hold, "too slow"]]);
  assert.deepEqual(g.step(snapshot([u, r], slope, 50)), [], "no retry after resting");
});

test("a block behind a bank moves forward only as far as keeps the bank in front", () => {
  const units = [blue(3, 160, 40), red(1, 160, 180)];
  const s = snapshot(units, f => f.band(68, 80, -2)); // the bank is too far ahead to matter
  const best = bestShift(s, units[0])!;
  assert.ok(best.d > 0);
  assert.equal(best.ours, 0);
  assert.equal(best.theirs, 16);
});

test("open ground, slight gains, an attacker in reach and non-defenders give no orders", () => {
  assert.deepEqual(new EnemyGeneral({ adjustGround: true }).step(snapshot([blue(3, 160, 60), red(1, 160, 180)])), []);
  // A slope beyond the furthest adjustment offers nothing.
  assert.deepEqual(new EnemyGeneral({ adjustGround: true }).step(snapshot([blue(3, 160, 40), red(1, 160, 180)], f => f.band(100, 120, -3))), []);
  const bank = (f: ReturnType<typeof field>) => f.band(52, 72, -2);
  assert.deepEqual(new EnemyGeneral({ adjustGround: true }).step(snapshot([blue(3, 160, 60), red(1, 160, 140)], bank)), []);
  const adjust = (u: Force) => new EnemyGeneral({ adjustGround: true }).step(snapshot([u, red(1, 160, 180)], bank));
  assert.deepEqual(adjust(blue(3, 160, 60, UnitState.Idle)), []);
  assert.deepEqual(adjust(blue(3, 160, 60, UnitState.Defending, UnitKind.Archers)), []);
  assert.deepEqual(adjust(blue(3, 160, 60, UnitState.FormationRoute)), []);
});

test("an attacker hidden in woods does not stop the move; the march ends in the defending stance", () => {
  const bank = (f: ReturnType<typeof field>) => f.band(52, 72, -2);
  const g = new EnemyGeneral({ adjustGround: true });
  const hidden = snapshot([blue(3, 160, 60), red(1, 160, 140)], bank);
  hidden.visible.forEach((id, k) => { if (id === 1) hidden.visible[k] = 0; });
  assert.equal(g.step(hidden)[0].action, OrderCode.MarchKeepingFacing);
  // Marching: no repeated order.
  assert.deepEqual(g.step(snapshot([blue(3, 160, 56, UnitState.Moving), red(1, 160, 170)], bank, 2)), []);
  // Arrived and idle: hold once, then leave the block to the native AI.
  const held = g.step(snapshot([blue(3, 160, 48, UnitState.Idle), red(1, 160, 160)], bank, 3));
  assert.deepEqual(held.map(o => [o.index, o.action, o.reason]), [[3, OrderCode.Hold, "arrived"]]);
  assert.deepEqual(g.step(snapshot([blue(3, 160, 48, UnitState.Idle), red(1, 160, 150)], bank, 4)), []);
  assert.deepEqual(g.log.map(d => [d.tick, d.action]), [[1, OrderCode.MarchKeepingFacing], [3, OrderCode.Hold]]);
});

test("a march holds where it stands when an attacker closes, and never overrides melee", () => {
  const bank = (f: ReturnType<typeof field>) => f.band(52, 72, -2);
  const g = new EnemyGeneral({ adjustGround: true });
  g.step(snapshot([blue(3, 160, 60), blue(4, 220, 60), red(1, 160, 180), red(2, 220, 180)], bank));
  const orders = g.step(snapshot([
    blue(3, 160, 56, UnitState.Moving), blue(4, 220, 56, UnitState.Melee),
    red(1, 160, 100), red(2, 220, 68, UnitState.Melee),
  ], bank, 2));
  assert.deepEqual(orders.map(o => [o.index, o.action, o.reason]), [[3, OrderCode.Hold, "attacker close"]]);
  assert.deepEqual(g.step(snapshot([blue(3, 160, 56, UnitState.Idle), blue(4, 220, 56, UnitState.Idle), red(1, 160, 100)], bank, 3)), []);
});

// Keep expected words literal and independent of the TypeScript order codes.
// native/fieldwork.c reads action, x, y, target or signed angle, then morale.
function readOrders(b: Battle, { forces, terrain, visible }: Snapshot) {
  const info = Int16Array.of(8, 2, 0, 0, 106, 93, 64, 39, 4, 1, 1, 0, 0, 3);
  const records = new Int16Array(32 * forces.length);
  for (const u of forces) {
    const offset = (u.index - 1) * 32;
    const flags = u.kind | (u.side === "A" ? 8 : 0);
    records.set([u.index, u.state, flags, u.men, u.facing, u.x * 16, u.y * 16], offset);
    records[offset + 24] = u.morale;
    records[offset + 26] = u.men;
  }
  const out = new Int16Array(5 * forces.length);
  b.read(1, info, records, terrain, visible, out);
  return [...out];
}

test("the adapter turns blue south across its own front", () => {
  const b = new Battle();
  const s = snapshot([red(1, 160, 180), { ...blue(2, 160, 60), facing: 0 }]);
  assert.deepEqual(readOrders(b, s), [0, 0, 0, 0, 0, 3, 0, 0, 16384, 0]);
});

test("blue sees its own concealed defender but a hidden red flanker cannot change its front or orders", () => {
  const b = new Battle();
  const s = snapshot([red(1, 160, 180), red(2, 190, 60), { ...blue(3, 160, 60), facing: 0 }]);
  s.visible.forEach((id, k) => { if (id !== 1) s.visible[k] = 0; });
  // The nearby flanker would suppress the turn even if only the distance check could see it.
  assert.deepEqual(readOrders(b, s).slice(10), [3, 0, 0, 16384, 0]);
  assert.deepEqual(b.aiField.units.map(u => u.id), ["B1", "A3"]);
  assert.deepEqual(b.field.units.map(u => u.id), ["B1", "B2"]);
  assert.equal(b.forces[1].front, undefined);
  assert.equal(b.forces[1].exposure, 0);
});

test("the adapter writes blue charge, turn and hold records, preserving morale in both AI modes", () => {
  for (const enemyAi of [true, false]) {
    const b = new Battle({ enemyAi });
    const target = red(1, 160, 100), charger = blue(2, 120, 100), defender = blue(3, 200, 100);
    const first = readOrders(b, snapshot([target, charger, defender]));
    const noOrders = [0, 0, 0, 0, -14, 0, 0, 0, 0, -2, 0, 0, 0, 0, -2];
    assert.deepEqual(first, enemyAi ? [
      0, 0, 0, 0, -14,
      12, 0, 0, 1, -2,
      3, 0, 0, -32768, -2,
    ] : noOrders);
    if (enemyAi) assert.ok(b.forces.every(f => f.front !== undefined && f.exposure > 0));
    charger.state = UnitState.Charging;
    defender.state = UnitState.Idle;
    const next = readOrders(b, snapshot([target, charger, defender]));
    assert.deepEqual(next, enemyAi ? [
      0, 0, 0, 0, -14,
      0, 0, 0, 0, -2,
      1, 0, 0, 0, -2,
    ] : noOrders);
  }
});

test("the adapter writes a defensive shift in native sixteenths of a pixel", () => {
  const b = new Battle();
  const general = new EnemyGeneral({ adjustGround: true });
  b.general!.step = s => general.step(s);
  const s = snapshot([red(1, 130, 160), red(2, 190, 160), blue(3, 130, 40), blue(4, 190, 40)],
    f => f.band(68, 80, -3));
  assert.deepEqual(readOrders(b, s), [
    0, 0, 0, 0, 5, 0, 0, 0, 0, 5,
    15, 2080, 960, 0, 5, 15, 3040, 960, 0, 5,
  ]);
});

test("a scenario paints terrain and places units in the native records at the first live step only", () => {
  const b = new Battle({ enemyAi: false, scenario: {
    terrain: [{ x: 0, y: 52, w: 320, h: 20, code: -2 }],
    units: [
      { index: 1, x: 160, y: 180, state: UnitState.FormationRoute, to: { x: 160, y: 60 } },
      { index: 2, x: 100, y: 40, facing: 90, men: 80 },
    ],
  } });
  const info = Int16Array.of(8, 2, 0, 0, 106, 93, 64, 39, 4, 1, 1, 0, 0, 3);
  const records = new Int16Array(32 * 3), terrain = new Int8Array(gridSize), visible = new Uint8Array(gridSize);
  records.set([1, 4, 1, 60, 0, 10 * 16, 10 * 16], 0);
  records.set([2, 1, 9, 60, 0, 20 * 16, 20 * 16], 32);
  records.set([3, 1, 9, 60, 0, 30 * 16, 30 * 16], 64);
  const out = new Int16Array(15);
  b.read(0, info, records, terrain, visible, out); // deployment: untouched
  assert.equal(records[5], 160);
  b.read(1, info, records, terrain, visible, out);
  assert.deepEqual([...records.subarray(0, 10)], [1, 4, 1, 60, -16384, 2560, 2880, 2560, 960, -16384]);
  assert.deepEqual([records[29], records[30]], [2560, 960]);
  assert.deepEqual([...records.subarray(32 + 1, 32 + 10)], [1, 9, 80, 16384, 1600, 640, 1600, 640, 16384]);
  assert.deepEqual([records[32 + 26], records[32 + 27]], [80, 75]);
  assert.equal(records[64 + 5], 30 * 16);
  assert.equal(b.at({ x: 160 * fx, y: 60 * fy }), "Stream bank");
  assert.equal(b.at({ x: 160 * fx, y: 80 * fy }), "Open ground");
  records[5] = 0;
  b.read(1, info, records, terrain, visible, out);
  assert.equal(records[5], 0);
});

// Front and exposure as model.ts computes them, set directly here.
const east = 0, defending = (f: Force, front: number) => ({ ...f, front });

test("a free block turns across the front when red is in reach, then returns to its stance", () => {
  const g = new EnemyGeneral();
  const u = { ...blue(3, 160, 60), facing: east };
  const first = g.step(snapshot([defending(u, down), red(1, 160, 160)]));
  assert.deepEqual(first.map(o => [o.index, o.action, o.turn]), [[3, OrderCode.Turn, down]]);
  assert.deepEqual(g.step(snapshot([defending({ ...u, state: UnitState.Moving }, down), red(1, 160, 150)], undefined, 2)), []);
  const done = g.step(snapshot([defending({ ...u, state: UnitState.Idle, facing: down }, down), red(1, 160, 140)], undefined, 3));
  assert.deepEqual(done.map(o => [o.action, o.reason]), [[OrderCode.Hold, "faced the front"]]);
  // Rest before acting again, even if the front swings.
  assert.deepEqual(g.step(snapshot([defending({ ...u, facing: down }, east), red(1, 160, 140)], undefined, 4)), []);
  assert.equal(g.step(snapshot([defending({ ...u, facing: down }, east), red(1, 160, 140)], undefined, 11))[0].action, OrderCode.Turn);
});

test("a defender finishes a 155° turn before holding, unless native combat takes over", () => {
  for (const interrupted of [false, true]) {
    const g = new EnemyGeneral();
    const u = { ...blue(3, 150, 44), facing: -11833, front: down };
    const step = (tick: number, state: UnitState, facing: number) =>
      g.step(snapshot([{ ...u, state, facing }, red(1, 150, 160)], undefined, tick)).map(o => o.action);
    assert.deepEqual(step(1, UnitState.Defending, u.facing), [OrderCode.Turn]);
    // Native infantry turns 1024 angle units per step and goes idle one step after arrival.
    for (let tick = 2; tick <= 29; tick++) {
      const facing = Math.min(down, u.facing + (tick - 1) * 1024);
      assert.deepEqual(step(tick, interrupted && tick >= 23 ? UnitState.Melee : UnitState.Moving, facing), []);
    }
    assert.deepEqual(step(30, UnitState.Idle, down), interrupted ? [] : [OrderCode.Hold]);
    assert.deepEqual(step(31, UnitState.Idle, down), []);
  }
});

test("no turn when red is far, already in contact range, the front is close to the facing, or the block is busy", () => {
  const u = blue(3, 160, 60);
  const turn = (f: Force, front: number, r: Force) => new EnemyGeneral().step(snapshot([defending(f, front), r]));
  assert.deepEqual(turn({ ...u, facing: east }, down, red(1, 160, 220)), []);
  assert.deepEqual(turn({ ...u, facing: east }, down, red(1, 160, 90)), []);
  assert.deepEqual(turn(u, down + 0x1000, red(1, 160, 160)), []);
  for (const state of [UnitState.FormationRoute, UnitState.Moving, UnitState.Charging, UnitState.Melee, UnitState.Shooting])
    assert.deepEqual(turn({ ...u, facing: east, state }, down, red(1, 160, 160)), []);
  assert.deepEqual(turn({ ...u, facing: east, kind: UnitKind.General }, down, red(1, 160, 160)), []);
  // An idle block turns but stays idle.
  const g = new EnemyGeneral();
  g.step(snapshot([defending({ ...u, facing: east, state: UnitState.Idle }, down), red(1, 160, 160)]));
  assert.deepEqual(g.step(snapshot([defending({ ...u, state: UnitState.Idle }, down), red(1, 160, 160)], undefined, 2)), []);
});

test("an exposed red block in reach is charged once, by one better supported block", () => {
  const g = new EnemyGeneral();
  const flanker = { ...red(1, 230, 70), exposure: 60 };
  const orders = g.step(snapshot([blue(3, 160, 60), blue(4, 180, 60), flanker]));
  assert.deepEqual(orders.map(o => [o.index, o.action, o.target]), [[3, OrderCode.Charge, 1]]);
  // While charging (and passing through idle on the way into melee) nothing is reissued.
  assert.deepEqual(g.step(snapshot([{ ...blue(3, 190, 62, UnitState.Charging), target: 1 }, blue(4, 180, 60), flanker], undefined, 2)), []);
  assert.deepEqual(g.step(snapshot([blue(3, 220, 66, UnitState.Idle), blue(4, 180, 60), flanker], undefined, 3)), []);
});

test("a native charge reserves first, then new charges, holds and turns are logged in unit order", () => {
  const g = new EnemyGeneral();
  const defender = defending(blue(4, 160, 60), east);
  g.step(snapshot([defender, red(1, 260, 60)]));
  const orders = g.step(snapshot([
    defending(blue(3, 120, 60), east), { ...defender, state: UnitState.Idle },
    defending(blue(5, 200, 60), east), { ...blue(6, 240, 60, UnitState.Charging), target: 1 },
    { ...red(1, 140, 100), exposure: 60 }, { ...red(2, 180, 100), exposure: 60 },
  ], undefined, 2));
  assert.deepEqual(orders.map(o => [o.index, o.action, o.target ?? o.turn]), [
    [3, OrderCode.Charge, 2], // nearer target 1 is already taken
    [4, OrderCode.Hold, undefined],
    [5, OrderCode.Turn, east], // both targets now taken
  ]);
  assert.deepEqual(g.log.slice(1), orders.map(o => ({ ...o, tick: 2 })));
});

test("cooldowns, orders and skipped charge notes belong to one battle", () => {
  const first = new EnemyGeneral(), second = new EnemyGeneral();
  const u = defending(blue(3, 160, 60), east), target = { ...red(1, 160, 140), exposure: 60 };
  const bank = (f: ReturnType<typeof field>) => f.band(120, 124, -2);
  assert.equal(first.step(snapshot([u, target], bank))[0].action, OrderCode.Turn);
  assert.equal(first.step(snapshot([{ ...u, state: UnitState.Idle }, target], bank, 2))[0].action, OrderCode.Hold);
  const open = snapshot([u, target], undefined, 3);
  assert.deepEqual(first.step(open), []);
  assert.equal(second.step(open)[0].action, OrderCode.Charge);
  assert.deepEqual(first.log.map(o => o.action), [OrderCode.Turn, OrderCode.Hold]);
  assert.deepEqual(second.log.map(o => o.action), [OrderCode.Charge]);
  assert.equal(first.notes.length, 1);
  assert.deepEqual(second.notes, []);
});

test("a routed or missing charger releases its target before another block acts", () => {
  for (const remaining of [[blue(4, 180, 60, UnitState.Routed)], []]) {
    const g = new EnemyGeneral();
    const target = { ...red(1, 230, 70), exposure: 60 };
    const orders = (tick: number, ...units: Force[]) =>
      g.step(snapshot([...units, target], undefined, tick)).map(o => [o.index, o.action, o.target]);
    assert.deepEqual(orders(1, blue(4, 180, 60)), [[4, OrderCode.Charge, 1]]);
    // The replacement is processed first, even when the routed unit is still on the map.
    assert.deepEqual(orders(2, blue(3, 160, 60), ...remaining), [[3, OrderCode.Charge, 1]]);
  }
});

test("no charge at a supported, distant, hidden or stronger block, or by archers", () => {
  const charge = (forces: Force[]) =>
    new EnemyGeneral().step(snapshot(forces)).filter(o => o.action === OrderCode.Charge);
  const u = blue(3, 160, 60), r = { ...red(1, 230, 70), exposure: 60 };
  assert.equal(charge([u, r]).length, 1);
  assert.deepEqual(charge([u, { ...r, exposure: 40 }]), []);
  assert.deepEqual(charge([{ ...u, exposure: 55 }, r]), []);
  assert.deepEqual(charge([u, { ...r, x: 260 }]), []);
  assert.deepEqual(charge([u, { ...r, men: 100 }]), []);
  assert.deepEqual(charge([{ ...u, kind: UnitKind.Archers }, r]), []);
  assert.deepEqual(charge([{ ...u, morale: 0 }, r]), []);
  const g = new EnemyGeneral(), hidden = snapshot([u, r]);
  hidden.visible.forEach((id, k) => { if (id === 1) hidden.visible[k] = 0; });
  assert.deepEqual(g.step(hidden), []);
});

test("default charges avoid banks, marsh and slopes at contact but allow open ground", () => {
  const u = blue(3, 160, 60), r = { ...red(1, 160, 140), exposure: 60 };
  for (const code of [-2, -7, -3, 0]) {
    const g = new EnemyGeneral();
    // Only the cell three quarters of the way to red changes.
    const s = snapshot([u, r], f => { f.terrain[cell(160, 120)] = code; });
    const orders = g.step(s);
    if (code === 0) {
      assert.deepEqual(orders.map(o => [o.action, o.target]), [[OrderCode.Charge, 1]]);
    } else {
      assert.deepEqual(orders, []);
      assert.match(g.notes[0], /not charging red 1 across bad ground/);
    }
  }
});

// An isolated rank faces a visible enemy. A second rank can close the gap
// without engaging or taking over its ally's fight.
const supportOrders = (s: Snapshot, g = new EnemyGeneral()) =>
  g.step(s).filter(o => o.action === OrderCode.MarchKeepingFacing);

test("a support march reduces computed isolation without moving either live field in advance", () => {
  const r = red(1, 160, 160), ally = blue(2, 160, 108), helper = blue(3, 160, 28);
  const b = new Battle();
  const first = snapshot([r, ally, helper]);
  const words = readOrders(b, first);
  assert.deepEqual(words.slice(10), [15, 2560, 1024, 0, 1]);
  assert.match(b.general!.log[0].reason, /support blue 2/);
  assert.deepEqual(words.slice(0, 10), readOrders(new Battle({ enemyAi: false }), first).slice(0, 10));
  assert.equal(b.aiField.unit("A3").y, 28 * fy);
  assert.equal(b.field.unit("A3").y, 28 * fy);
  const before = b.aiField.exposure("A2");
  assert.ok(before.isolation > 30);
  helper.state = UnitState.Moving;
  helper.y = 48;
  assert.equal(readOrders(b, snapshot([r, ally, helper]))[10], 0);
  helper.state = UnitState.Idle;
  helper.y = 64;
  assert.equal(readOrders(b, snapshot([r, ally, helper]))[10], 1);
  assert.ok(before.total - b.aiField.exposure("A2").total > 15);
  helper.state = UnitState.Defending;
  for (let i = 0; i < 12; i++) readOrders(b, snapshot([r, ally, helper]));
  assert.deepEqual(b.general!.log.map(o => o.action), [15, 1]);
});

test("support needs both isolation and visible pressure and a safe free helper", () => {
  const ally = blue(3, 160, 108, UnitState.Melee), helper = blue(4, 160, 28), r = red(1, 160, 140);
  const move = (h: Force, ...others: Force[]) => supportOrders(snapshot([r, ally, h, ...others]));
  assert.equal(move(helper).length, 1);
  assert.equal(move({ ...helper, kind: UnitKind.Cavalry, state: UnitState.Idle }).length, 1);
  const hidden = snapshot([r, ally, helper]);
  hidden.visible.fill(0);
  assert.deepEqual(supportOrders(hidden), []);
  assert.deepEqual(supportOrders(snapshot([ally, helper, red(1, 160, 190)])), []);
  assert.deepEqual(move(helper, blue(5, 200, 108), red(2, 128, 108)), [], "supported even under crossfire");
  assert.deepEqual(move(helper, red(2, 200, 28)), [], "helper has its own threat");
  assert.deepEqual(move({ ...helper, x: 40 }), []);
  assert.deepEqual(move({ ...helper, morale: 2 }), []);
  for (const kind of [UnitKind.General, UnitKind.Archers, UnitKind.Musketeers])
    assert.deepEqual(move({ ...helper, kind }), []);
  for (const state of [UnitState.FormationRoute, UnitState.Moving, UnitState.Charging, UnitState.Melee,
    UnitState.Shooting, UnitState.Routed, UnitState.Gone]) assert.deepEqual(move({ ...helper, state }), []);
  for (const code of [-2, -3, -7, -11])
    assert.deepEqual(supportOrders(snapshot([r, ally, helper], f => f.band(44, 48, code))), []);
});

test("the general weighs lost support elsewhere and picks one helper before individual turns", () => {
  const ally = blue(3, 160, 108), left = blue(4, 80, 108), right = blue(5, 240, 108);
  const flank = blue(6, 40, 108, UnitState.Shooting, UnitKind.Archers), r = red(1, 160, 160);
  assert.deepEqual(supportOrders(snapshot([r, ally, left, flank])), [], "leaving the archers costs too much");
  const g = new EnemyGeneral();
  const first = g.step(snapshot([r, ally, left, defending(right, east), flank]));
  assert.deepEqual(first.map(o => [o.index, o.action, o.x, o.y]), [[5, 15, 204, 108]]);
  // The left rank is now free to move, but help is already on its way.
  right.state = UnitState.Moving;
  assert.deepEqual(g.step(snapshot([r, ally, left, right], undefined, 2)), []);
  right.state = UnitState.Routed;
  assert.deepEqual(g.step(snapshot([r, ally, left, right], undefined, 3)).map(o => o.index), [4]);
  right.state = UnitState.Defending;
  assert.deepEqual(supportOrders(snapshot([r, ally, left, right])).map(o => o.index), [4], "native order breaks ties");
});

test("one reserve goes to the more exposed ally, even if that ally appears last", () => {
  const reserve = blue(4, 160, 60), left = blue(3, 80, 60), right = blue(5, 240, 60);
  const orders = supportOrders(snapshot([red(1, 80, 112), red(2, 240, 88), left, reserve, right]));
  assert.deepEqual(orders.map(o => [o.index, o.x]), [[4, 196]]);
  assert.match(orders[0].reason, /support blue 5/);
});

test("support survives an ally's turn, stops on lost need or timeout, and yields to native combat", () => {
  const r = red(1, 160, 160);
  for (const end of ["rout", "hidden", "timeout", "melee", "idle"]) {
    const ally = defending(blue(3, 160, 108), east);
    const helper = blue(4, 160, 28, end === "idle" ? UnitState.Idle : UnitState.Defending);
    const g = new EnemyGeneral();
    assert.deepEqual(g.step(snapshot([r, ally, helper])).map(o => o.action), [3, 15]);
    ally.state = helper.state = UnitState.Moving;
    assert.deepEqual(g.step(snapshot([r, ally, helper], undefined, 2)), []);
    if (end === "rout") ally.state = UnitState.Routed;
    if (end === "melee") helper.state = UnitState.Melee;
    if (end === "idle") helper.state = UnitState.Idle;
    const final = snapshot([r, ally, helper], undefined, end === "timeout" ? 97 : 3);
    if (end === "hidden") final.visible.fill(0);
    const orders = g.step(final);
    assert.deepEqual(orders.map(o => [o.index, o.action]), end === "melee" || end === "idle" ? [] : [[4, 1]], end);
  }
});

test("an ally waits for committed support before charging on the strength of it", () => {
  const b = new Battle();
  const r = red(1, 160, 160), ally = blue(2, 160, 108), helper = blue(3, 80, 108);
  const step = () => readOrders(b, snapshot([r, ally, helper]));
  assert.equal(step()[10], 15);
  helper.x = 95;
  helper.state = UnitState.Moving;
  const halfway = step();
  assert.ok(b.forces[0].exposure >= 45 && b.forces[0].exposure - b.forces[1].exposure >= 10);
  assert.equal(halfway[5], 0);
  helper.x = 116;
  helper.state = UnitState.Idle;
  const arrived = step();
  assert.deepEqual([arrived[5], arrived[10]], [12, 1]);
});

test("two distant fights can each get support, delivered in native order", () => {
  const units = [red(1, 72, 160), red(2, 248, 144), blue(3, 72, 108), blue(4, 72, 28),
    blue(5, 248, 108), blue(6, 248, 28)];
  const orders = supportOrders(snapshot(units));
  assert.deepEqual(orders.map(o => [o.index, o.x, o.y]), [[4, 72, 64], [6, 248, 64]]);
});

test("support thresholds and distance controls apply to the next decision", () => {
  const s = snapshot([red(1, 160, 160), blue(2, 160, 108), blue(3, 160, 28)]);
  const general = new EnemyGeneral();
  const original = { ...general.tuning };
  for (const limit of [{ minIsolation: 35 }, { minPressure: 10 }, { minGain: 16 }, { minNet: 16 }]) {
    Object.assign(general.tuning, original, limit);
    assert.deepEqual(supportOrders(s, general), []);
  }
  Object.assign(general.tuning, original, { maxMarch: 24 });
  assert.equal(supportOrders(s, general)[0].y, 52);
  const close = new EnemyGeneral();
  Object.assign(close.tuning, { spacing: 20, maxMarch: 80 });
  assert.equal(supportOrders(s, close)[0].y, 88);
  assert.equal(supportOrders(s)[0].y, 64, "other generals retain defaults");
  close.tuning.minPressure = 0;
  assert.deepEqual(supportOrders(snapshot(s.forces.slice(1)), new EnemyGeneral({ tuning: close.tuning })), []);
});

test("charge tuning changes target eligibility without replacing the general", () => {
  const g = new EnemyGeneral();
  const s = snapshot([blue(3, 160, 60), { ...red(1, 160, 160), exposure: 40 }]);
  g.tuning.reach = 100;
  assert.deepEqual(g.step(s), [], "target exposure is too low");
  g.tuning.exposed = 40;
  g.tuning.margin = 21;
  assert.deepEqual(g.step(s), [], "advantage is too small");
  g.tuning.margin = 20;
  g.tuning.reach = 99;
  assert.deepEqual(g.step(s), [], "out of reach");
  g.tuning.reach = 100;
  assert.deepEqual(g.step(s).map(o => o.action), [OrderCode.Charge]);
});
