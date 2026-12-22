// Hired ninja: a few seconds to see that they come, on the right side, and what they cost.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ninjaLimit } from "../src/campaign/encounter.ts";
import { ai, human, request, someone } from "./encounter-run.ts";
import { idle, melee, skip } from "./melee-run.ts";

const village = { kind: "melee", mission: 0x12, difficulty: 1 } as const;

test("three hired ninja stand by their samurai, in slots of their own", { skip }, async () => {
  let hired: number[] = [];
  const { states } = await melee({ mission: 0x12, play: 2, nativeGuards: true, ninjas: [3, 0] }, idle, idle, 2, idle,
    ({ actors }) => { hired = actors.flatMap((a, slot) => a?.hired?.[0] ? [slot] : []); });
  const [samurai, ...others] = states[0].actors, near = [3, 4, 5].map(slot => others[slot - 1]);
  assert.deepEqual(hired, [3, 4, 5]);
  assert.ok(near.every(n => n.state === 2 && Math.abs(n.x - samurai.x) + Math.abs(n.y - samurai.y) < 100));
});

test("honour and company limit how many he hires", () => {
  const limit = (honor: number | undefined, ...others: ReturnType<typeof someone>[]) =>
    ninjaLimit(request([someone("aki", "a", human("p1"), { honor }), ...others], village), "aki");
  assert.deepEqual([limit(undefined), limit(40), limit(5), limit(2)], [3, 3, 2, 0]);
  assert.deepEqual([limit(40, someone("bun", "a", ai)), limit(40, someone("bun", "a", human("p2")))], [2, 1]);
});
