// A campaign's melees on the native program: what became of each character, apart from how the mission went.
import assert from "node:assert/strict";
import { test } from "node:test";
import { meleeResult, plan } from "../scripts/campaign/encounter.ts";
import { meleeEnd } from "../scripts/fight-engine.mjs";
import type { EncounterRequest, MeleeStep, Participant } from "../src/campaign/encounter.ts";
import { ai, fight, human, request, someone } from "./encounter-run.ts";
import { down, gamblers, gap, hunter, idle, melee, skip, strike, toward, type Melee, type Player } from "./melee-run.ts";

const samurai = (m: Melee, role: number) => m.actors[m.slots[role]];
const brawler: Player = m => {
  const me = samurai(m, 0);
  if (!me) return 0;
  const near = m.actors.filter((a, e) => a !== me && a.state && a.wounds < 2 && e !== m.slots[1]).sort((a, b) => gap(a, me) - gap(b, me))[0];
  return near && gap(near, me) < 70 ? (gap(near, me) > 22 ? toward(me, near) : 0) | strike : 0;
};
async function play(participants: Participant[], setup: MeleeStep, players: [Player, Player], more: Partial<EncounterRequest> = {}, swap = false) {
  const asked = request(participants, setup, more), planned = plan(asked, swap);
  assert.ok(planned.mode === "melee");
  const { end } = await melee(planned.setup, ...players, 80);
  assert.ok(end, "never ended");
  const raw = meleeEnd(end);
  return { raw, planned, result: meleeResult(asked, planned, raw) };
}
const p1 = human("p1"), p2 = human("p2");
const fates = (r: { participants: { character: string; fate: string; wounds: number }[] }) =>
  Object.fromEntries(r.participants.map(p => [p.character, [p.fate, p.wounds]]));

test("the winner of a fight between rivals is not felled by the program's flags", { skip }, async () => {
  const hunt: Player = m => toward(samurai(m, 0), samurai(m, 1)) | (gap(samurai(m, 0), samurai(m, 1)) < 40 ? strike : 0);
  const pair = [someone("aki", "a", p1), someone("bun", "b", p2)];
  const runs = await Promise.all([false, true].map(swap =>
    play(pair, { kind: "melee", mission: 0x11, difficulty: 1, alone: true }, [hunt, idle], { seed: 2 }, swap)));
  for (const [k, { raw, result }] of runs.entries()) {
    assert.ok(raw.won && raw.fell, "both flags");
    const [winner, loser] = k ? ["bun", "aki"] : ["aki", "bun"];
    assert.equal(result.winner, k ? "b" : "a");
    assert.deepEqual(fates(result), { [winner]: ["survived", 0], [loser]: ["fell", 2] });
    assert.equal(result.guards!.felled, 0);
  }
});

test("an ally who fell stays fallen when the other finishes the mission", { skip }, async () => {
  const { result } = await play([someone("aki", "a", p1), someone("bun", "a", p2)],
    { kind: "melee", mission: gamblers, difficulty: 0 }, [brawler, idle]);
  assert.equal(result.winner, "a");
  assert.deepEqual(fates(result), { aki: ["survived", 0], bun: ["fell", 2] });
});

test("whoever directs the guards is in no danger himself", { skip }, async () => {
  const people = [someone("aki", "a", p1), someone("bun", "b", p2, { part: "guards" })];
  const [won, given, alone] = await Promise.all([
    play(people, { kind: "melee", mission: gamblers, difficulty: 1 }, [idle, hunter]),
    play(people, { kind: "melee", mission: 0x1a, difficulty: 1 }, [() => down, idle]),
    play([people[0], { ...people[1], controller: ai }], { kind: "melee", mission: gamblers, difficulty: 1 }, [idle, idle]),
  ]);
  for (const { result } of [won, alone]) {
    assert.equal(result.winner, "b");
    assert.deepEqual(fates(result), { aki: ["fell", 2], bun: ["survived", 0] });
    assert.equal(result.escaped, false);
  }
  assert.equal(given.result.winner, "b");
  assert.deepEqual(fates(given.result), { aki: ["withdrew", 0], bun: ["survived", 0] });
});

test("his dead guards are no wounds of their director's", () => {
  const asked = request([someone("aki", "a", p1), someone("bun", "b", p2, { part: "guards" })], { kind: "melee", mission: gamblers, difficulty: 1 });
  const planned = plan(asked);
  assert.ok(planned.mode === "melee");
  const result = meleeResult(asked, planned, { won: true, fell: false, wounded: true, duel: false, escaped: true, fled: false,
    cleared: true, kills: 9, guards: 27, loser: -1, loserFell: false, wounds: [1, 0] });
  assert.deepEqual([result.winner, result.guards, fates(result)],
    ["a", { felled: 9, total: 27 }, { aki: ["survived", 1], bun: ["survived", 0] }]);
});

test("two allies who walk out gave the mission up alive, and an owner can fall at home", { skip }, async () => {
  const [left, home] = await Promise.all([
    play([someone("aki", "a", p1, { part: "intruder" }), someone("bun", "a", p2, { part: "intruder" })],
      { kind: "melee", mission: 5, difficulty: 1 }, [() => down, idle]),
    play([someone("thief", "a", p1, { part: "intruder" }), someone("owner", "b", p2, { part: "owner" })],
      { kind: "melee", mission: 0x0c, difficulty: 1 }, [idle, idle]),
  ]);
  assert.equal(left.result.winner, null);
  assert.deepEqual(fates(left.result), { aki: ["withdrew", 0], bun: ["withdrew", 0] });
  assert.deepEqual(home.planned.seats, ["owner", "thief"]);
  assert.equal(home.result.winner, "a");
  assert.deepEqual(fates(home.result), { owner: ["fell", 2], thief: ["survived", 0] });
});

test("a samurai enters a melee with the wound he brought, whatever his seat", { skip }, async () => {
  const hurt = (p: Participant, wounded: boolean) => ({ ...p, wounded });
  const watch = async (people: Participant[], setup: MeleeStep, seconds: number, swap = false) => {
    const asked = request(people, setup), planned = plan(asked, swap);
    assert.ok(planned.mode === "melee");
    return { asked, planned, ...await melee(planned.setup, idle, idle, seconds) };
  };
  const fields: MeleeStep = { kind: "melee", mission: 0x11, difficulty: 1 };
  const sides = [["a", "a"], ["a", "b"]];
  for (const [one, other] of sides) for (const who of [0, 1]) for (const swap of [false, true]) {
    const pair = [hurt(someone("aki", one, p1), who === 0), hurt(someone("bun", other, p2), who === 1)];
    const { planned, states } = await watch(pair, { ...fields, alone: one !== other }, 1, swap);
    const expected = planned.seats.map(c => +(c === ["aki", "bun"][who]));
    for (const m of [states[0], states.at(-1)!]) assert.deepEqual(m.wounds, expected, [one, other, who, swap].join());
  }

  // the owner's old wound does not get him out of his seat
  const owner = await watch([someone("thief", "a", p1, { part: "intruder" }), hurt(someone("owner", "b", p2, { part: "owner" }), true)],
    { kind: "melee", mission: 5, difficulty: 1, alone: true }, 2);
  assert.ok(owner.states.every(m => m.seated && m.wounds[0] === 0 && m.wounds[1] === 1));

  // against the guards: one more blow fells him, and their director keeps his own wound
  const people = [hurt(someone("aki", "a", p1), true), hurt(someone("bun", "b", p2, { part: "guards" }), true)];
  const { asked, planned, states, end } = await watch(people, { kind: "melee", mission: gamblers, difficulty: 1 }, 80);
  assert.equal(states[0].wounds[0], 1);
  assert.ok(end, "never ended");
  assert.deepEqual(fates(meleeResult(asked, planned, meleeEnd(end))), { aki: ["fell", 2], bun: ["survived", 1] });

  // and one who leaves has the wound he came with
  const left = await play([hurt(someone("aki", "a", p1, { part: "intruder" }), true), someone("bun", "a", p2, { part: "intruder" })],
    { kind: "melee", mission: 5, difficulty: 1 }, [() => down, idle]);
  assert.deepEqual(fates(left.result), { aki: ["withdrew", 1], bun: ["withdrew", 0] });
});

test("the lord of a real castle asks for a duel, which the wounded one enters wounded in either seat", { skip }, async () => {
  const pair = ["aki", "bun"].map(who => someone(who, "attack", ai, { part: "intruder" }));
  const { raw, result } = await play(pair, { kind: "melee", mission: 5, difficulty: 0, lord: "shogen" }, [idle, idle], { seed: 8 });
  assert.ok(raw.duel && !raw.won, "the program asked for it");
  assert.equal(result.winner, "attack");
  assert.deepEqual(result.duel, { challengers: ["aki", "bun"], opponent: "shogen" });
  assert.deepEqual(fates(result), { aki: ["survived", 1], bun: ["survived", 0] });

  // the campaign chooses one of the challengers, and hands on what he came out of the melee with
  for (const who of result.duel.challengers) {
    const wounds = result.participants.find(p => p.character === who)!.wounds;
    const next = request([someone(who, "attack", p1, { wounded: wounds > 0 }), someone(result.duel.opponent!, "defense", ai)],
      { kind: "duel", background: 2, fighters: { [who]: { swordsmanship: 64 }, shogen: { swordsmanship: 100 } } }, { step: 1 });
    const runs = await Promise.all([false, true].map(swap => fight(next, undefined, { swap })));
    for (const { planned, seen } of runs) assert.deepEqual(seen[0].wounds, planned.seats.map(c => c === who ? wounds : 0));
    assert.ok(runs[0].result, "never ended");
    assert.deepEqual(runs[0].result, runs[1].result);
  }
});
