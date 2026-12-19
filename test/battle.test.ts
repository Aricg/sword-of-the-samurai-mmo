import { gridSize } from "../src/battle/field.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { Battle, fx, fy, fieldMorale, type Side } from "../src/battle/model.ts";
import { OrderCode, UnitState } from "../src/battle/native.ts";

// Fixture in BATTLE.EXE's native word layout. The actual browser test uses
// the campaign's real armies and renderer (test/battle-smoke.ts).
function encounter(playerCount = 2, commander?: Side) {
  const b = new Battle({ enemyAi: false, commander }); // enemy.test.ts covers the AI
  const info = Int16Array.of(8, 2, 0, 0, 106, 93, 64, 39, 4, 1, 1, 0, 0, 3);
  const records = new Int16Array(32 * 4);
  const terrain = new Int8Array(gridSize);
  const visible = new Uint8Array(gridSize);
  const put = (i: number, x: number, y: number, state = 1) => {
    records.set([i, state, i > playerCount ? 9 : 1, 30, 0, x * 16, y * 16], (i - 1) * 32);
    records[(i - 1) * 32 + 26] = 30;
    visible[b.cell({ x: x * fx, y: y * fy })] = i;
  };
  put(1, 130, 160);
  put(2, 190, 160);
  put(3, 130, 40);
  put(4, 190, 40);
  const step = (live = 1) => {
    const out = new Int16Array(4 * 5);
    b.read(live, info, records, terrain, visible, out);
    return out;
  };
  return { b, put, info, visible, terrain, records, step };
}

test("two commanders share the native order buffer without overwriting the other side", () => {
  const { b: red, info, records, terrain, visible } = encounter(2, "B");
  const blue = new Battle({ commander: "A" });
  const orders = new Int16Array(20);
  const step = () => {
    orders.fill(0);
    for (const b of [red, blue]) b.read(1, info, records, terrain, visible, orders);
  };
  step();
  assert.equal(red.general, undefined);
  assert.equal(blue.general, undefined);
  red.select(red.troops);
  blue.select(blue.troops);
  assert.deepEqual([...red.selected], [1, 2]);
  assert.deepEqual([...blue.selected], [3, 4]);
  assert.equal(blue.command("attack", undefined, blue.get(4)), false);
  assert.ok(red.command("stop"));
  assert.ok(blue.command("move", { x: 200, y: 300 }));
  step();
  assert.deepEqual([orders[0], orders[5], orders[10], orders[15]],
    [OrderCode.Stop, OrderCode.Stop, OrderCode.March, OrderCode.March]);
  visible.fill(0);
  step();
  assert.deepEqual(red.snapshot().troops.map(u => u.index), [1, 2]);
  assert.deepEqual(blue.snapshot().troops.map(u => u.index), [3, 4]);
  for (const b of [red, blue]) for (const u of b.troops)
    assert.equal(orders[(u.index - 1) * 5 + 4], u.modifier);
  records[2 * 32 + 1] = UnitState.Gone;
  step();
  assert.equal(blue.get(4)!.number, 2);
  assert.deepEqual([...blue.selected], [4]);
});

test("placement keeps its own snapshot, terrain and side-specific deployment", () => {
  const { b, info, terrain, visible, step } = encounter();
  const p = { x: 130 * fx, y: 40 * fy };
  terrain[b.cell(p)] = -7;
  const output = step(0);
  terrain.fill(0);
  info.fill(0);
  assert.equal(b.at(p), "Marsh");
  assert.equal(b.setup.enemyGeneralship, 39);
  assert.equal(b.setup.mirror, 1);
  assert.equal(b.hit(p)?.index, 3);
  assert.equal(b.front.length > 0, true);
  assert.ok(output.every(n => !n));
  visible.fill(0);
  step();
  assert.equal(b.get(3), undefined);
  assert.equal(b.hit(p), undefined);
  assert.equal(b.front.length, 0);
  assert.equal(b.field.units.length, 2);
});

test("exposure rewards support, penalizes encirclement, and resets every tick", () => {
  const { b, put, step } = encounter();
  const output = step();
  assert.ok(output[4] > 0);
  assert.equal(output[4], output[14]);
  assert.deepEqual(step(), output);
  assert.equal(fieldMorale(35), 0);
  put(2, 290, 160);
  put(3, 115, 160);
  put(4, 145, 160);
  const encircled = step();
  assert.ok(encircled[4] < 0);
  assert.ok(b.get(1)!.exposure > 60);
  assert.equal(b.get(1)!.modifier, encircled[4]);
});

test("a rout can spread one rank per native check beyond the first break's radius", () => {
  const { b, put, step } = encounter(3);
  put(1, 60, 130, 13);
  put(2, 120, 130, 13);
  put(3, 180, 130, 13);
  put(4, 60, 110, 13);
  step();
  put(1, 60, 130, 11);
  const first = step();
  assert.deepEqual(b.troops.map(u => u.shock), [0, -7, 0, 0]);
  const middle = b.get(2)!;
  assert.equal(first[9], middle.modifier - 7);
  // A rank with one point left after field support crosses the native threshold.
  const beforeField = 1 - middle.modifier;
  assert.ok(beforeField + first[9] < 0);
  assert.equal(middle.state, 13);
  // Only propagate further when the native game reports the second break.
  put(2, 120, 130, 11);
  const second = step();
  assert.deepEqual(b.troops.map(u => u.shock), [0, 0, -7, 0]);
  assert.equal(second[14], b.get(3)!.modifier - 7);
  assert.equal(second[9], 0);
});

test("blue ranks take a single distance-based shock and recover while the ally flees", () => {
  const { b, put, step } = encounter(1);
  put(2, 100, 40);
  step();
  put(3, 130, 40, 11);
  step();
  assert.deepEqual(b.troops.map(u => u.shock), [0, -13, 0, -7]);
  for (let i = 1; i <= 13; i++) {
    const out = step();
    assert.equal(b.get(2)!.shock, -13 + i);
    assert.equal(out[9], b.get(2)!.modifier - 13 + i);
  }
  assert.ok(b.troops.every(u => u.shock === 0));
});

test("simultaneous breaks are capped and a general retreat clears all penalties", () => {
  const { b, put, step, info } = encounter(3);
  put(1, 110, 160);
  put(2, 130, 160);
  put(3, 150, 160);
  step();
  put(1, 110, 160, 11);
  put(3, 150, 160, 11);
  step();
  assert.equal(b.get(2)!.shock, -24);
  info[12] = 1;
  assert.ok(step().every(n => !n));
  assert.equal(b.get(2)!.shock, 0);
});

test("deployment, lost ranks and already routed enemies emerging from cover cause no shock", () => {
  const { b, put, step, visible } = encounter();
  step(0);
  put(1, 130, 160, 11);
  step(0);
  assert.equal(b.get(2)!.shock, 0);
  visible[b.cell(b.get(3)!)] = 0;
  put(1, 130, 160, 0);
  step();
  assert.equal(b.get(3), undefined);
  assert.ok(b.troops.every(u => u.shock === 0));
  put(3, 130, 40, 11);
  step();
  assert.equal(b.get(4)!.shock, 0);
});

test("multi-select filters enemies, translates the group once and stops", () => {
  const { b, step } = encounter();
  step();
  b.select(b.troops);
  assert.deepEqual([...b.selected], [1, 2]);
  assert.equal(b.command("move", { x: 180 * fx, y: 90 * fy }), true);
  const out = step();
  assert.deepEqual([...out.slice(0, 5)], [5, 150 * 16, 90 * 16, 0, 5]);
  assert.deepEqual([...out.slice(5, 10)], [5, 210 * 16, 90 * 16, 0, 5]);
  assert.equal(out[10], 0);
  assert.equal(step()[0], 0);
  b.select([b.get(1)!], true, true);
  b.command("stop");
  const stopped = step();
  assert.equal(stopped[0], 0);
  assert.deepEqual([...stopped.slice(5, 10)], [2, 0, 0, 0, 5]);
});

test("strafe replaces a line attack with one facing-preserving march per free rank", () => {
  const { b, step, put } = encounter();
  step();
  b.select(b.troops);
  b.command("attack", undefined, b.get(3));
  step();
  const goal = { x: 160 * fx, y: 120 * fy };
  assert.ok(b.command("strafe", goal));
  const out = step();
  assert.deepEqual([...out.slice(0, 4)], [15, 130 * 16, 120 * 16, 0]);
  assert.deepEqual([...out.slice(5, 9)], [15, 190 * 16, 120 * 16, 0]);
  assert.equal(b.orders.size, 0);
  assert.deepEqual([...b.selected], [1, 2]);

  put(2, 190, 160, 13); // committed to melee
  step();
  assert.ok(b.command("strafe", goal));
  const single = step();
  assert.deepEqual([...single.slice(0, 4)], [15, 160 * 16, 120 * 16, 0]);
  assert.equal(single[5], 0);
});

test("line attack uses individual sectors, single attack uses the clicked target", () => {
  const { b, step } = encounter();
  step();
  b.select(b.troops);
  b.command("attack", undefined, b.get(4));
  const out = step();
  assert.deepEqual([...out.slice(0, 10)], [12, 0, 0, 3, 5, 12, 0, 0, 4, 5]);
  b.select([b.get(1)!]);
  b.command("attack", undefined, b.get(4));
  assert.equal(step()[3], 4);
});

test("F cancels movement and line attacks, turning each unit toward its own nearest front once", () => {
  const { b, step } = encounter();
  step();
  b.select(b.troops);
  b.command("attack", undefined, b.get(3));
  step();
  b.select([b.get(1)!]);
  b.command("move", { x: 220, y: 240 });
  b.select(b.troops);
  // The first rank faces north across a horizontal section, the second east.
  b.front = [[[200, 200], [165, 200]], [[300, 260], [300, 225]]];
  assert.ok(b.command("reform"));
  const out = step();
  assert.deepEqual([...out.slice(0, 5)], [3, 0, 0, -16384, 5]);
  assert.deepEqual([...out.slice(5, 10)], [3, 0, 0, 0, 5]);
  assert.equal(b.orders.size, 0);
  assert.equal(b.group(b.get(1)!).length, 2);
  const next = step();
  assert.equal(next[0], 0);
  assert.equal(next[5], 0);
});

test("F on a single unit keeps its group and stops without turning when there is no front", () => {
  const { b, visible, step } = encounter();
  step();
  b.select(b.troops);
  b.command("reform");
  visible.fill(0);
  step();
  b.select([b.get(1)!]);
  b.command("reform");
  const out = step();
  assert.deepEqual([...out.slice(0, 4)], [2, 0, 0, 0]);
  assert.equal(out[5], 0);
  assert.equal(b.group(b.get(1)!).length, 2);
});

test("routed, dead and retreating units give up orders", () => {
  const { b, step, put, info } = encounter();
  step();
  b.select(b.troops);
  assert.equal(b.command("reform"), true);
  put(2, 190, 160, 11);
  const arrival = step();
  assert.equal(arrival[0], 3);
  assert.equal(arrival[3], -16384);
  assert.equal(arrival[5], 0);
  assert.equal(arrival[9], 0);
  b.command("stop");
  put(1, 130, 160, 0);
  assert.equal(step()[0], 0);
  assert.deepEqual([...b.selected], [2]);
  info[12] = 1;
  assert.ok(step().every(n => !n));
  assert.equal(b.orders.size, 0);
});

test("a blocked line charge yields to the native idle-to-melee transition", () => {
  const { b, step, put } = encounter();
  step();
  b.select(b.troops);
  b.command("attack", undefined, b.get(3));
  assert.equal(step()[0], 12);
  put(1, 130, 60, 2);
  assert.equal(step()[0], 0);
  assert.ok(!b.orders.has(1));
  put(1, 130, 60, 13);
  assert.equal(step()[0], 0);
  b.select([b.get(1)!]);
  assert.equal(b.command("move", { x: 450, y: 300 }), false);
});

test("the four quadrants have independent terrain, footprints and order destinations", () => {
  const { b, terrain, visible, put, step } = encounter();
  assert.equal(terrain.length, 164 * 104);
  visible.fill(0);
  const positions = [[80, 80], [400, 80], [80, 280], [400, 280]];
  for (const [i, [x, y]] of positions.entries()) {
    put(i + 1, x, y);
    terrain[(y / 4 + 2) * 164 + x / 4 + 2] = [-2, -3, -7, -9][i];
  }
  step();
  for (const [i, [x, y]] of positions.entries()) {
    const p = { x: x * fx, y: y * fy };
    assert.equal(b.hit(p)?.index, i + 1);
    assert.equal(b.at(p), ["Stream bank", "Slope", "Marsh", "Woods"][i]);
  }
  b.select([b.get(1)!]);
  for (const [x, y] of [[610, 370], [20, 380], [620, 20], [20, 20]]) {
    assert.ok(b.command("move", { x: x * fx, y: y * fy }));
    assert.deepEqual([...step().slice(0, 3)], [5, x * 16, y * 16]);
  }
});
