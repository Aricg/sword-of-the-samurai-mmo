// Two allies fetch somebody from a rival's house: either of them may carry the hostage out.
import assert from "node:assert/strict";
import { test } from "node:test";
import { meleeEnd } from "../scripts/fight-engine.mjs";
import { idle, melee, skip } from "./melee-run.ts";

test("a rescue succeeds when the second samurai carries the hostage out", { skip }, async () => {
  // (with this seed the second samurai is the one who finds him)
  const { end } = await melee({ mission: 7, play: 0, level: 0, seed: 2, nativeGuards: true, ai: [2, 52] }, idle, idle, 260);
  assert.ok(end, "they leave the house");
  const { won, wounds } = meleeEnd(end as Parameters<typeof meleeEnd>[0]);
  assert.deepEqual(wounds, [0, 0]);
  assert.ok(won);
});
