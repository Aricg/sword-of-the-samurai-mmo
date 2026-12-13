import { test } from "node:test";
import assert from "node:assert/strict";
import { Battle, fx, fy, fieldMorale } from "../src/battle/model.ts";

// Fixture in BATTLE.EXE's native word layout. The actual browser test uses
// the campaign's real armies and renderer (test/battle-smoke.ts).
function encounter() {
  const b = new Battle();
  const info = Int16Array.of(8, 2, 0, 0, 106, 93, 64, 39, 4, 1, 1, 0, 0, 3);
  const records = new Int16Array(32 * 4);
  const terrain = new Int8Array(84 * 54);
  const visible = new Uint8Array(84 * 54);
  const put = (i: number, x: number, y: number, state = 1) => {
    records.set([i, state, i > 2 ? 9 : 1, 30, 0, x * 16, y * 16], (i - 1) * 32);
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
  return { b, put, info, visible, terrain, step };
}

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

test("multi-select filters enemies, translates the group once and stops", () => {
  const { b, step } = encounter();
  step();
  b.select(b.troops);
  assert.deepEqual([...b.selected], [1, 2]);
  assert.equal(b.command("move", { x: 180 * fx, y: 90 * fy }), true);
  const out = step();
  assert.deepEqual([...out.slice(0, 4)], [5, 150 * 16, 90 * 16, 0]);
  assert.deepEqual([...out.slice(5, 9)], [5, 210 * 16, 90 * 16, 0]);
  assert.equal(out[10], 0);
  assert.equal(step()[0], 0);
  b.select([b.get(1)!], true, true);
  b.command("stop");
  const stopped = step();
  assert.equal(stopped[0], 0);
  assert.equal(stopped[5], 2);
});

test("line attack uses individual sectors, single attack uses the clicked target", () => {
  const { b, step } = encounter();
  step();
  b.select(b.troops);
  b.command("attack", undefined, b.get(4));
  const out = step();
  assert.deepEqual([out[0], out[3], out[5], out[8]], [12, 3, 12, 4]);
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
  b.front = [[[400, 400], [330, 400]], [[600, 520], [600, 450]]];
  assert.ok(b.command("reform"));
  const out = step();
  assert.deepEqual([...out.slice(0, 4)], [3, 0, 0, -16384]);
  assert.deepEqual([...out.slice(5, 9)], [3, 0, 0, 0]);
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
