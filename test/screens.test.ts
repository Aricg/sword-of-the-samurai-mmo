import assert from "node:assert/strict";
import test from "node:test";
import { pixels, screenBytes } from "../src/fight/protocol.ts";
import { change, follow } from "../src/fight/screens.ts";

test("a screen comes back whole from what changed", () => {
  let n = 1;
  const random = (below: number) => (n = n * 48271 % 2147483647) % below;
  const first = Uint8Array.from({ length: screenBytes }, () => random(16));
  let last = first, shown = follow(undefined, change(undefined, first));
  assert.deepEqual(shown, first);
  for (const [rows, spots, most] of [[0, 0, 1], [0, 1, 300], [1, 30, 1500], [-1, 30, 1500], [5, 200, 9000], [-8, 3, 6000], [0, 30000, screenBytes]]) {
    const next = last.slice();
    for (let at = 0; at < pixels; at++) next[at] = last[at + rows * 320] ?? random(16);
    if (rows > 0) for (let at = pixels - rows * 320; at < pixels; at++) next[at] = random(16);
    for (let k = 0; k < spots; k++) next[random(screenBytes)] = random(256);
    if (spots === 1) next[0] = 99, next[255] = 98, next[screenBytes - 1] = 97; // (the ends, and a gap as long as a byte tells)
    const data = change(last, next);
    assert.ok(data.length <= most, `${rows} rows, ${spots} spots: ${data.length} bytes`);
    shown = follow(shown, data);
    assert.deepEqual(shown, next);
    last = next;
  }
  assert.equal(change(last, Uint8Array.from({ length: screenBytes }, () => random(256))).length, screenBytes);
  assert.equal(follow(undefined, change(first, first)), undefined);
});
