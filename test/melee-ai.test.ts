// The AI's samurai (native/melee_ai.c) on a mission: alone, with another AI and with a person.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { MeleeStep } from "../src/campaign/encounter.ts";
import { ai, human, playMelee as play, someone } from "./encounter-run.ts";
import { gamblers, gap, skip, up, type Player } from "./melee-run.ts";

const castle = 0x05, fortress = 0x15, pirates = 0x16;
const step = (mission: number): MeleeStep => ({ kind: "melee", mission, difficulty: 0 });
const allies = [someone("aki", "a", ai, { part: "intruder" }), someone("bun", "a", ai, { part: "intruder" })];

test("alone he beats the gamblers", { skip }, async () => {
  const { result } = await play([someone("aki", "a", ai)], step(gamblers));
  assert.deepEqual([result?.winner, result && result.participants[0].fate], ["a", "survived"]);
});

test("two AI allies clear a fortress, opening its doors", { skip }, async () => {
  const { result } = await play(allies, step(fortress));
  assert.equal(result?.winner, "a");
  assert.ok(result!.guards!.felled > 5);
});

test("they take the stairs to the pirates' leader", { skip }, async () => {
  const { result, states } = await play(allies, step(pirates));
  assert.ok(result?.duel, JSON.stringify(result));
  assert.ok(states.some(m => m.floor === 1));
});

test("with a person he follows, and leaves the stairs and the door to him", { skip }, async () => {
  for (const swap of [false, true]) {
    const walk: Player = m => m.t < 3 ? up : 0;
    const { states, planned } = await play([{ ...allies[0], controller: human("p1") }, allies[1]], step(castle), { seconds: 12, players: [walk, walk], swap });
    assert.deepEqual(planned.seats, swap ? ["bun", "aki"] : ["aki", "bun"]);
    assert.ok(states.every(m => m.floor === 0));
    const last = states.filter(m => !m.slots.includes(-1)).at(-1)!;
    assert.ok(gap(last.actors[last.slots[0]], last.actors[last.slots[1]]) < 100);
  }
});
