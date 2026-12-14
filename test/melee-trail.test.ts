import assert from "node:assert/strict";
import { test } from "node:test";
import type { MeleeFrame } from "../src/generated/opensamurai.mjs";
import { MeleeTrail } from "../src/melee-trail.ts";

const wounded: MeleeFrame = { x: 96, y: 204, scroll: 104, floor: 0, wounds: 1, paused: false };

function render(trail: MeleeTrail, player: MeleeFrame | null) {
  const frame = new Uint8ClampedArray(320 * 200 * 4).fill(255);
  trail.draw(frame, player);
  const pixels: number[] = [];
  for (let i = 0; i < frame.length; i += 4) {
    if (frame[i] > frame[i + 1]) pixels.push(i / 4);
  }
  return pixels;
}

test("the first wound leaves a mark, movement adds drops and camera scroll only shifts them", () => {
  const trail = new MeleeTrail();
  assert.deepEqual(render(trail, { ...wounded, wounds: 0 }), []);
  const first = render(trail, wounded);
  assert.ok(first.length > 0);
  assert.deepEqual(render(trail, wounded), first);
  assert.deepEqual(render(trail, { ...wounded, paused: true }), []);
  assert.deepEqual(render(trail, { ...wounded, scroll: 114 }), first.map(p => p - 3200));
  render(trail, { ...wounded, x: 104 });
  const moved = render(trail, { ...wounded, x: 112 });
  assert.ok(first.every(p => moved.includes(p)));
  assert.ok(moved.length > first.length);
});

test("death, recovery, leaving melee and changing floors clear old marks", () => {
  const next = { ...wounded, x: 160 };
  for (const end of [{ ...wounded, wounds: 2 }, { ...wounded, wounds: 0 }, null]) {
    const trail = new MeleeTrail();
    render(trail, wounded);
    assert.deepEqual(render(trail, end), []);
    assert.deepEqual(render(trail, next), render(new MeleeTrail(), next));
  }
  const trail = new MeleeTrail();
  render(trail, wounded);
  const upstairs = { ...next, floor: 1 };
  assert.deepEqual(render(trail, upstairs), render(new MeleeTrail(), upstairs));
});

test("a long walk retires the oldest drops and clips the trail to the viewport", () => {
  const trail = new MeleeTrail();
  const start = render(trail, wounded);
  for (let x = 104; x <= 296; x += 8) render(trail, { ...wounded, x });
  const end = { ...wounded, x: 296 };
  const pixels = render(trail, end);
  assert.ok(pixels.length > 0);
  assert.ok(start.every(p => !pixels.includes(p)));
  assert.deepEqual(render(trail, { ...end, scroll: 0 }), []);
  assert.deepEqual(render(trail, end), pixels);
});
