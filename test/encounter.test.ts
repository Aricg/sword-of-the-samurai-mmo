// A campaign's duels: requests in, each character's own result out, whatever his seat or who plays him.
import assert from "node:assert/strict";
import { test } from "node:test";
import { duelResult, meleeResult, plan, start } from "../scripts/campaign/encounter.ts";
import { duelSkill, EncounterLedger, stepSeed, type DuelStep, type EncounterRequest, type MeleeEnd } from "../src/campaign/encounter.ts";
import { ai, fight, human, request, someone, type Seen } from "./encounter-run.ts";
import { down, game, skip, strike, up } from "./melee-run.ts";

const setup: DuelStep = { kind: "duel", background: 1, fighters: { aki: { swordsmanship: 64 }, bun: { swordsmanship: 80 } } };
const of = (r: { participants: { character: string }[] } | undefined, who: string) => r!.participants.find(p => p.character === who) as any;
/** Walks into reach and cuts, from either seat. */
const attack = (_who: string, f: Seen, role: number) => {
  const forward = role ? down : up;
  return f.y[0] - f.y[1] >= 0x18 ? forward : f.n % 12 < 4 ? strike | forward : 0;
};
const leave = (_who: string, _f: Seen, role: number) => role ? up : down;

test("a challenge between two players has the same result for each of them in either seat", { skip }, async () => {
  const asked = request([someone("aki", "challenger", human("p1")), someone("bun", "target", human("p2"), { wounded: true })], setup);
  const [one, two] = await Promise.all([false, true].map(swap =>
    fight(asked, (who, f, role) => who === "aki" ? attack(who, f, role) : 0, { swap })));
  assert.deepEqual([one.planned.seats, two.planned.seats], [["aki", "bun"], ["bun", "aki"]]);
  assert.deepEqual(one.result, two.result);
  assert.equal(one.result!.winner, "challenger");
  assert.deepEqual(one.seen[0].wounds, [0, 1], "bun brings a wound");
  assert.deepEqual(one.result!.participants, [
    { household: "house of aki", character: "aki", fate: "survived", wounds: 0 },
    { household: "house of bun", character: "bun", fate: "fell", wounds: 4 }]);
});

test("the AI plays either seat alike, against a player and against itself", { skip }, async () => {
  for (const seed of [1, 2, 3, 4]) {
    for (const controller of [human("p1"), ai]) {
      const asked = request([someone("aki", "a", controller), someone("bun", "b", ai)], setup, { seed });
      const [one, two] = await Promise.all([false, true].map(swap => fight(asked, attack, { swap })));
      assert.ok(one.result, "seed " + seed + " never ended");
      assert.deepEqual(one.result, two.result);
      assert.deepEqual(one.seen.map(f => f.wounds), two.seen.map(f => [...f.wounds].reverse()));
    }
  }
});

test("the AI fells somebody who stands still, and never withdraws", { skip }, async () => {
  for (const swordsmanship of [1, 128]) {
    const asked = request([someone("aki", "a", human("p1")), someone("bun", "b", ai)], { ...setup, fighters: { aki: { swordsmanship: 64 }, bun: { swordsmanship } } });
    const { result } = await fight(asked);
    assert.equal(result!.winner, "b");
    assert.deepEqual([of(result, "aki").fate, of(result, "bun").fate], ["fell", "survived"]);
  }
});

test("withdrawing loses the duel but nobody's life", { skip }, async () => {
  const asked = request([someone("aki", "a", human("p1")), someone("bun", "b", human("p2"))], setup);
  for (const swap of [false, true]) {
    const { result } = await fight(asked, (who, f, role) => who === "bun" ? leave(who, f, role) : 0, { swap });
    assert.equal(result!.winner, "a");
    assert.deepEqual([of(result, "aki").fate, of(result, "bun").fate], ["survived", "withdrew"]);
  }
});

test("both falling or leaving at once is a draw", () => {
  const asked = request([someone("aki", "a", ai), someone("bun", "b", ai)], setup);
  const both = duelResult(asked, plan(asked), { wounds: [4, 4], fell: 3, withdrew: 0 });
  assert.deepEqual([both.winner, ...both.participants.map(p => p.fate)], [null, "fell", "fell"]);
});

test("a samurai wounded in a melee enters the duel it asks for wounded, in either seat", { skip }, async () => {
  const asked = request([someone("aki", "attack", human("p1"), { part: "intruder" }), someone("bun", "attack", human("p2"), { part: "intruder" })],
    { kind: "melee", mission: 5, difficulty: 1, lord: "shogen" });
  const planned = plan(asked);
  assert.ok(planned.mode === "melee");
  // bun fell; aki, wounded, met the lord
  const end: MeleeEnd = { won: false, fell: false, wounded: true, duel: true, escaped: false, fled: false, cleared: false,
    kills: 3, guards: 61, loser: -1, loserFell: false, wounds: [1, 2] };
  const result = meleeResult(asked, planned, end);
  assert.deepEqual(result.duel, { challengers: ["aki"], opponent: "shogen" });
  assert.deepEqual(result.participants.map(p => p.fate), ["survived", "fell"]);
  const next = request([someone("aki", "attack", human("p1"), { wounded: of(result, "aki").wounds > 0 }), someone("shogen", "defense", ai)],
    { ...setup, fighters: { aki: { swordsmanship: 64 }, shogen: { swordsmanship: 100 } } }, { step: 1 });
  for (const swap of [false, true]) {
    const { planned, seen } = await fight(next, undefined, { swap });
    assert.deepEqual(seen[0].wounds, planned.seats.map(c => +(c === "aki")));
  }
});

test("the worker plays a request; one who surrenders loses it alive", { skip }, async () => {
  const asked = request([someone("aki", "a", human("p1")), someone("bun", "b", ai)], setup);
  let screens = 0;
  const running = start(game!, asked, { show: message => { screens += +("screen" in message); } });
  const limit = Date.now() + 10000;
  while (!screens && Date.now() < limit) await new Promise(r => setTimeout(r, 20));
  assert.ok(screens);
  running.input("aki", strike, 0);
  assert.throws(() => running.input("nobody", 0, 0));
  running.surrender("aki");
  const result = await running.result;
  assert.deepEqual([result.winner, of(result, "aki").fate, of(result, "bun").fate], ["b", "surrendered", "survived"]);

  const left = start(game!, asked);
  left.input("aki", down, 0);
  const hold = setInterval(() => left.input("aki", down, 0), 200);
  const gone = await left.result;
  clearInterval(hold);
  assert.deepEqual([gone.winner, of(gone, "aki").fate], ["b", "withdrew"]);
});

test("requests the programs cannot play are refused", () => {
  const two = [someone("aki", "a", human("p1")), someone("bun", "b", human("p2"))];
  const melee = { kind: "melee", mission: 5, difficulty: 1 } as const;
  for (const bad of [
    request([two[0]], setup), request([two[0], { ...two[1], side: "a" }], setup), request([two[0], two[0]], setup),
    request(two, melee), request([...two, someone("chie", "a", ai)], melee),
    request([two[0]], { ...melee, mission: 99 }),
  ]) assert.throws(() => plan(bad));
});

test("in a castle and at home the native roles follow the mission, not the colours or the order", () => {
  const people = [someone("owner", "d", human("p1"), { part: "owner" }), someone("thief", "a", human("p2"), { part: "intruder" })];
  const seats = (mission: number, order: EncounterRequest["participants"]) =>
    plan(request(order, { kind: "melee", mission, difficulty: 1 })).seats;
  for (const order of [people, [...people].reverse()]) {
    assert.deepEqual(seats(0x05, order), ["thief", "owner"]);
    assert.deepEqual(seats(0x0c, order), ["owner", "thief"]);
  }
});

test("an AI's skill is his own swordsmanship, whoever he faces", () => {
  assert.deepEqual([1, 16, 17, 64, 65, 112, 113, 128].map(duelSkill), [0, 0, 1, 3, 4, 6, 7, 7]);
  const skill = (enemy: number) => {
    const planned = plan(request([someone("aki", "a", human("p1")), someone("bun", "b", ai)],
      { ...setup, fighters: { aki: { swordsmanship: enemy }, bun: { swordsmanship: 40 } } }));
    return planned.mode === "duel" && planned.setup.ai![1]!.skill;
  };
  assert.deepEqual([1, 40, 128].map(skill), [2, 2, 2]);
});

test("the better swordsman wins most duels between AIs", { skip }, async () => {
  const wins = (await Promise.all(Array.from({ length: 24 }, (_, seed) =>
    fight(request([someone("aki", "strong", ai), someone("bun", "weak", ai)],
      { ...setup, fighters: { aki: { swordsmanship: 120 }, bun: { swordsmanship: 10 } } }, { seed }))))).filter(r => r.result?.winner === "strong").length;
  assert.ok(wins > 14, wins + " of 24");
});

test("a step's seed is its own, and the same when it is restarted", () => {
  const seeds = [[1, 1, 0], [1, 1, 1], [1, 2, 0], [2, 1, 0]].map(([c, a, s]) => stepSeed(c, a, s));
  assert.equal(new Set(seeds).size, 4);
  assert.equal(stepSeed(1, 1, 1), seeds[1]);
  assert.ok(seeds.every(s => Number.isSafeInteger(s) && s >= 0));
});

test("one result and one stream of controls count for each step", () => {
  const ledger = new EncounterLedger();
  const first = request([someone("aki", "a", human("p1")), someone("bun", "b", ai)], setup);
  const { world, action, encounter } = first;
  const input = { world, action, encounter, step: 0, attempt: 0, seq: 1, character: "aki", held: 1, tapped: 0 };
  assert.ok(!ledger.accepts("p1", input), "nothing is under way");
  ledger.open(first);
  assert.ok(ledger.accepts("p1", input));
  assert.ok(!ledger.accepts("p1", input), "the same again");
  assert.ok(!ledger.accepts("p2", { ...input, seq: 2 }), "another player's character");
  assert.ok(!ledger.accepts("p1", { ...input, seq: 2, character: "bun" }), "the AI's");
  assert.ok(!ledger.accepts("p1", { ...input, seq: 2, held: 64 }));
  assert.throws(() => ledger.open({ ...first, encounter: "e2" }), "one at a time");
  assert.throws(() => ledger.open(first), "the same attempt twice");
  ledger.open({ ...first, attempt: 1 });
  assert.ok(!ledger.settle(first), "a superseded attempt");
  assert.ok(ledger.settle({ ...first, attempt: 1 }));
  assert.ok(!ledger.settle({ ...first, attempt: 1 }), "twice");
  assert.throws(() => ledger.open({ ...first, attempt: 2 }), "settled");
  assert.throws(() => ledger.open({ ...first, step: 2 }), "a step skipped");
  ledger.open({ ...first, step: 1 });
  assert.ok(!ledger.accepts("p1", { ...input, seq: 9 }), "keys from the step before");
  assert.ok(ledger.accepts("p1", { ...input, step: 1 }));
});

test("nobody gives up a duel while somebody falls in it", { skip, timeout: 60000 }, async () => {
  const asked = request([someone("aki", "a", human("p1")), someone("bun", "b", ai)], { ...setup, fighters: { aki: { swordsmanship: 64 }, bun: { swordsmanship: 120 } } });
  for (const swap of [false, true]) for (const who of ["aki", "bun"]) {
    let tried = 0;
    const running = start(game!, asked, { swap, show(message) {
      if ("status" in message && message.status.wounds.aki! >= 4 && !tried++) running.surrender(who);
    } });
    running.hurry();
    const result = await running.result;
    assert.deepEqual([tried > 0, result.winner, of(result, "aki").fate, of(result, "aki").wounds >= 4, of(result, "bun").fate], [true, "b", "fell", true, "survived"]);
  }
});
