import assert from "node:assert/strict";
import { test } from "node:test";
import type { MeleeActor, MeleeFrame } from "../src/generated/opensamurai.mjs";
import { MeleeTrail } from "../src/melee-trail.ts";

const wounded: MeleeActor = { x: 96, y: 204, wounds: 1, visible: true };
const healthy = { ...wounded, wounds: 0 };
const scene = (...actors: MeleeFrame["actors"]): MeleeFrame => ({ scroll: 104, floor: 0, paused: false, actors });

function render(trail: MeleeTrail, melee: MeleeFrame | null) {
  const frame = new Uint8ClampedArray(320 * 200 * 4).fill(255);
  trail.draw(frame, melee);
  const pixels: number[] = [];
  for (let i = 0; i < frame.length; i += 4) {
    if (frame[i] > frame[i + 1]) pixels.push(i / 4);
  }
  return pixels;
}

test("the first wound leaves a mark, movement adds drops and camera scroll only shifts them", () => {
  const trail = new MeleeTrail();
  assert.deepEqual(render(trail, scene(healthy)), []);
  const first = render(trail, scene(wounded));
  assert.ok(first.length > 0);
  assert.deepEqual(render(trail, scene(wounded)), first);
  assert.deepEqual(render(trail, { ...scene(wounded), paused: true }), []);
  assert.deepEqual(render(trail, { ...scene(wounded), scroll: 114 }), first.map(p => p - 3200));
  render(trail, scene({ ...wounded, x: 104 }));
  const moved = render(trail, scene({ ...wounded, x: 112 }));
  assert.ok(first.every(p => moved.includes(p)));
  assert.ok(moved.length > first.length);
});

test("player death, recovery, leaving melee and changing floors clear the player's marks", () => {
  const next = scene({ ...wounded, x: 160 });
  for (const end of [scene({ ...wounded, wounds: 2 }), scene(healthy), null]) {
    const trail = new MeleeTrail();
    render(trail, scene(wounded));
    assert.deepEqual(render(trail, end), []);
    assert.deepEqual(render(trail, next), render(new MeleeTrail(), next));
  }
  const trail = new MeleeTrail();
  render(trail, scene(wounded));
  const upstairs = { ...next, floor: 1 };
  assert.deepEqual(render(trail, upstairs), render(new MeleeTrail(), upstairs));
});

test("a long walk retires the oldest drops and clips the trail to the viewport", () => {
  const trail = new MeleeTrail();
  const start = render(trail, scene(wounded));
  for (let x = 104; x <= 296; x += 8) render(trail, scene({ ...wounded, x }));
  const end = scene({ ...wounded, x: 296 });
  const pixels = render(trail, end);
  assert.ok(pixels.length > 0);
  assert.ok(start.every(p => !pixels.includes(p)));
  assert.deepEqual(render(trail, { ...end, scroll: 0 }), []);
  assert.deepEqual(render(trail, end), pixels);
});

test("wounded enemies and player leave independent trails, even when guard slots are reused", () => {
  const trail = new MeleeTrail();
  const guard = { ...wounded, x: 160 };
  const other = { ...wounded, x: 240 };
  const playerOnly = render(new MeleeTrail(), scene(wounded));
  const guardOnly = render(new MeleeTrail(), scene(healthy, guard));
  const otherOnly = render(new MeleeTrail(), scene(healthy, null, other));
  assert.ok(guardOnly.length && otherOnly.length);
  assert.deepEqual(render(trail, scene(wounded, guard, other)),
    [...playerOnly, ...guardOnly, ...otherOnly].sort((a, b) => a - b));
  const both = [...guardOnly, ...otherOnly].sort((a, b) => a - b);
  assert.deepEqual(render(trail, scene(healthy, { ...guard, wounds: 2 }, other)), both);
  assert.deepEqual(render(trail, scene(healthy, null, null)), both);
  const replacement = scene(healthy, { ...guard, x: 200 }, { ...other, x: 280 });
  assert.deepEqual(render(trail, replacement),
    [...both, ...render(new MeleeTrail(), replacement)].sort((a, b) => a - b));
});

test("a guard removed directly on death leaves the full trail on this floor until melee ends", () => {
  for (const exit of [null, { ...scene(healthy, null), floor: 1 }]) {
    const trail = new MeleeTrail();
    const first = render(trail, scene(healthy, { ...wounded, x: 160 }));
    for (const x of [168, 176]) render(trail, scene(healthy, { ...wounded, x }));
    const empty = scene(healthy, null);
    const marks = render(trail, empty);
    assert.ok(marks.length > first.length && first.every(p => marks.includes(p)));
    assert.deepEqual(render(trail, { ...empty, paused: true }), []);
    assert.deepEqual(render(trail, { ...empty, scroll: 114 }), marks.map(p => p - 3200));
    assert.deepEqual(render(trail, scene(healthy, { ...healthy, x: 240 })), marks);
    assert.deepEqual(render(trail, exit), []);
    assert.deepEqual(render(trail, empty), []);
  }
});

test("concealed enemies leave no new drops and visible fighters cover dots underfoot", () => {
  const trail = new MeleeTrail();
  const guard = { ...wounded, x: 160 };
  const first = render(trail, scene(healthy, guard));
  const hidden = { ...guard, x: 176, visible: false };
  assert.deepEqual(render(trail, scene(healthy, hidden)), first);
  assert.deepEqual(render(trail, scene({ ...healthy, x: 160, y: 208 }, hidden)), []);
  const reappeared = scene(healthy, { ...guard, x: 192 });
  const reference = new MeleeTrail();
  render(reference, scene(healthy, guard));
  assert.deepEqual(render(trail, reappeared), render(reference, reappeared));
});
