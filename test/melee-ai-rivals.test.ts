// Two enemies, one or both an AI's samurai (native/melee_ai.c), in either role: every such melee comes to an end.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { MeleeStep } from "../src/campaign/encounter.ts";
import { ai, human, playMelee as play, someone } from "./encounter-run.ts";
import { skip } from "./melee-run.ts";

const castle = 0x05, home = 0x0c, fields = 0x11;
const step = (mission: number, more: Partial<MeleeStep> = {}): MeleeStep => ({ kind: "melee", mission, difficulty: 0, ...more });
const rivals = [someone("aki", "a", ai, { part: "intruder" }), someone("bun", "b", ai, { part: "owner" })];

test("AI enemies fight it out in either role, in a castle, at home and in the open", { skip }, async () => {
  const runs = await Promise.all([castle, home, fields].flatMap(mission => [false, true].map(alone => play(rivals, step(mission, { alone })))));
  for (const { result, states } of runs) {
    assert.ok(result, "never ended, at " + states.at(-1)!.t);
    assert.ok(result.participants.some(p => p.fate === "fell"));
  }
});

test("an AI plays against a person from either role", { skip }, async () => {
  for (const who of [0, 1]) for (const mission of [castle, home]) {
    const people = rivals.map((p, i) => i === who ? { ...p, controller: human("p1") } : p);
    const { result } = await play(people, step(mission, { alone: true }));
    assert.ok(result, "never ended");
    assert.deepEqual([result.winner, result.participants[who].fate], [people[1 - who].side, "fell"]);
  }
});

test("the same request plays out the same way", { skip }, async () => {
  const [one, two] = await Promise.all([1, 2].map(() => play(rivals, step(fields, { alone: true }), { seed: 3 })));
  assert.deepEqual(one.result, two.result);
  assert.deepEqual(one.states.at(-1), two.states.at(-1));
});
