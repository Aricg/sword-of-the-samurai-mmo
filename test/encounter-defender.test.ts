// The lord's castle with two samurai against each other: one is after the lord, the other defends him (native/melee_versus.c).
import assert from "node:assert/strict";
import { test } from "node:test";
import { plan } from "../scripts/campaign/encounter.ts";
import type { MeleeStep, Participant } from "../src/campaign/encounter.ts";
import { ai, human, playMelee, request, someone } from "./encounter-run.ts";
import { down, gap, idle, skip, strike, toward, type Player } from "./melee-run.ts";

const castle: MeleeStep = { kind: "melee", mission: 5, difficulty: 0, lord: "shogen" };
const people = (intruder: Participant["controller"], defender: Participant["controller"]) =>
  [someone("aki", "attack", intruder, { part: "intruder" }), someone("bun", "defense", defender, { part: "defender" })];
const person = human("p1"), fates = (r?: { participants: { fate: string }[] }) => r?.participants.map(p => p.fate);

test("the roles are the mission's, and a defender needs a lord", () => {
  for (const order of [people(ai, ai), people(ai, ai).reverse()]) for (const swap of [false, true]) {
    const planned = plan(request(order, castle), swap);
    assert.ok(planned.mode === "melee" && planned.setup.defended);
    assert.deepEqual(planned.seats, ["aki", "bun"]);
  }
  for (const bad of [{ ...castle, lord: undefined }, { ...castle, alone: true }, { ...castle, mission: 0x0c }, { ...castle, mission: 0x11 }])
    assert.throws(() => plan(request(people(ai, ai), bad)), /lord in his castle/);
});

test("past a defender who falls, the intruder climbs to the lord and may ask for the duel", { skip }, async () => {
  const { states, result } = await playMelee(people(ai, person), castle, { seed: 2, seconds: 300 });
  assert.deepEqual([result?.winner, fates(result), result?.duel], ["attack", ["survived", "fell"], { challengers: ["aki"], opponent: "shogen" }]);
  assert.deepEqual([...new Set(states.map(s => s.floor))], [0, 1, 2]);
});

test("a defender falls back before an intruder who takes the stairs, and can win there", { skip }, async () => {
  const { states, result } = await playMelee(people(ai, ai), castle, { seed: 4, seconds: 200 });
  const climbed = states.findIndex(s => s.floor === 1), { actors, slots } = states[climbed];
  assert.ok(climbed > 0 && slots[1] > 0 && gap(actors[0], actors[slots[1]]) > 20, "he waits for him, some way off");
  assert.deepEqual([result?.winner, fates(result), result?.duel], ["defense", ["fell", "survived"], undefined]);
});

test("the defender can take neither the stairs nor the fight from the intruder, who can leave", { skip }, async () => {
  // (he begins by the stairs up, whose steps are at the bottom of their room)
  const stands: Player = m => m.t < 3.2 ? 0 : down;
  const { states, result } = await playMelee(people(person, human("p2")), castle, { seed: 4, seconds: 40, players: [stands, () => down] });
  const [first, later] = [states[0], states.find(s => s.t > 3)!], of = (s: typeof first) => s.actors[s.slots[1]];
  assert.ok(of(later).y > of(first).y, "he went down to them");
  assert.ok(states.every(s => s.floor === 0));
  assert.deepEqual([result?.winner, fates(result)], ["defense", ["withdrew", "survived"]]);
});

test("guards do not hurt the lord's defender, and he does not hurt them", { skip }, async () => {
  const brawler: Player = m => {
    const me = m.actors[m.slots[1]], near = me && m.actors.filter((a, e) => e && a !== me && a.state && a.state !== 4 && a.wounds < 2).sort((a, b) => gap(a, me) - gap(b, me))[0];
    return near ? toward(me, near) | strike : strike;
  };
  const { states } = await playMelee(people(person, human("p2")), castle, { seed: 2, seconds: 25, players: [idle, brawler] });
  assert.ok(states.every(s => s.wounds[1] === 0));
  assert.equal(states.at(-1)!.felled, 0);
});
