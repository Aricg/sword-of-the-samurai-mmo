// A murder in the night: who learns of it, who can take part, and what each ending does to each career.
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { plan } from "../scripts/campaign/encounter.ts";
import { openStore } from "../scripts/campaign/save.ts";
import { callOff, challengeOf, claim, createWorld, nextFight, open, order, resolve, settle, stand, unasked, view, warOf } from "../scripts/campaign/world.ts";
import type { EncounterRequest, EncounterResult, Fate } from "../src/campaign/encounter.ts";
import type { Order, World } from "../src/campaign/world.ts";
import { ai, human, playMelee, someone } from "./encounter-run.ts";
import { skip } from "./melee-run.ts";

const houses = ["house-1", "house-2", "house-3", "house-4"];
const head = (w: World, h: string) => w.characters[w.households[h].character];
const nobody = () => false;
/** One in another's house with the murder ordered, and perhaps guests there. Everybody has 60 of everything and an even temper. */
function creeping(killer: string, target: string, players = houses, guests: string[] = []) {
  const world = createWorld("w", 21, "Omi"), ids: Record<string, string> = {};
  for (const h of players) {
    const c = claim(world, "P" + h.at(-1), h);
    assert.ok(typeof c !== "string");
    ids[h] = c.player;
  }
  for (const h of houses) Object.assign(head(world, h), { honor: 60, troops: 60, swordsmanship: 60, generalship: 60, land: 60, temperament: 0 });
  const all = (of: (h: string) => Order) => { for (const h of houses) order(world, h, of(h)); };
  assert.ok(!open(world, killer, { action: "assassinate", target }));
  all(h => h === killer || guests.includes(h) ? { action: "visit", target } : { action: "rest" });
  resolve(world);
  all(h => h === killer ? { action: "assassinate", target } : { action: "rest" });
  resolve(world);
  const seen = (h: string) => view(world, ids[h], () => true, nobody, 1);
  return { world, ids, seen };
}
function ended(r: EncounterRequest, winner: string | null, fates: Record<string, Fate> = {}, duel = false, wounds: Record<string, number> = {}): EncounterResult {
  return { ...r, kind: r.setup.kind, winner, ...duel && { duel: { challengers: [] } },
    participants: r.participants.map(({ household, character }) => ({ household, character, fate: fates[household] ?? "survived", wounds: wounds[household] ?? 0 })) };
}
const parts = (r: EncounterRequest) => r.participants.map(p => [p.household, p.side, p.part, p.controller.by]);
const after = (w: World) => houses.map(h => [head(w, h).honor, head(w, h).swordsmanship]);
const successors = (w: World) => houses.filter(h => w.households[h].character !== h + "-1");
/** What everybody is told, by kind, and what only this household is. */
const told = (w: World, own?: string) => w.news.filter(n => n.round >= 1 && (own ? n.private && n.household === own : !n.private)).map(n => n.kind).filter(k => !["acted", "changed", "ended"].includes(k));  // (a player who dies without an heir: campaign-family.test.ts)
const step = (r: EncounterRequest) => r.setup.kind === "melee" ? r.setup.mission : r.setup.kind;

for (const [a, t] of [["house-1", "house-2"], ["house-2", "house-1"]]) test("a player, " + t + ", wakes to " + a + " in his house", () => {
  const { world, seen } = creeping(a, t, houses, ["house-3"]);
  assert.deepEqual([warOf(world)!.kind, unasked(world)], ["murder", []], "both roles are taken: a guest is not asked");
  const copy: World = structuredClone(world), first = nextFight(copy, nobody), again = nextFight(copy, nobody);
  plan(again); // (throws if the program cannot play it)
  assert.deepEqual([first.encounter, step(first), first.secret, first.seed === again.seed], ["murder", 0x0c, true, true]);
  assert.deepEqual(parts(first), [[a, "assault", "intruder", "human"], [t, "defense", "owner", "human"]]);
  assert.ok(!settle(copy, ended(first, "assault")), "a superseded attempt");
  // Nobody else learns more than that something is going on there.
  const others = seen("house-4").elsewhere.map(e => e.war!);
  assert.deepEqual([seen("house-4").war, others.map(w => [w.target, w.aggressor, w.leader])], [undefined, [[t, undefined, undefined]]]);
  assert.equal(seen(a).war!.aggressor, a);

  const endings: [string | null, Record<string, Fate>, string[], string[], number[], number[]][] = [
    // winner, fates, who dies, what everybody hears, honor and swordsmanship of the two (of whoever lives)
    ["assault", { [t]: "fell" }, [t], ["murdered", "succeeded"], [44, 64], []],
    ["defense", { [a]: "fell" }, [a], ["foiled", "succeeded"], [], [60, 64]],
    ["defense", { [a]: "surrendered" }, [a], ["foiled", "succeeded"], [], [60, 64]],
    ["defense", { [a]: "withdrew" }, [], [], [60, 56], [60, 64]],
    ["assault", { [t]: "withdrew" }, [], [], [60, 64], [28, 56]],
    ["assault", { [t]: "surrendered" }, [], [], [60, 64], [28, 56]],
    [null, { [a]: "fell", [t]: "fell" }, [a, t], ["murdered", "foiled", "succeeded", "succeeded"], [], []],
  ];
  for (const [winner, fates, dead, heard, his, other] of endings) {
    const w: World = structuredClone(world), result = ended(nextFight(w, nobody), winner, fates);
    assert.ok(settle(w, result) && !settle(w, result), "once only");
    assert.deepEqual([successors(w), told(w)], [[...dead].sort(), heard], JSON.stringify(fates));
    if (his.length) assert.deepEqual(after(w)[houses.indexOf(a)], his, JSON.stringify(fates));
    if (other.length) assert.deepEqual(after(w)[houses.indexOf(t)], other, JSON.stringify(fates));
    assert.ok(!warOf(w) && head(w, a).at !== head(w, t).at, "he is sent home");
    const open = w.news.filter(n => !n.private && n.round >= 1 && n.kind !== "acted");
    if (!dead.includes(a)) assert.ok(!JSON.stringify(open).includes(head(w, a).name), "nobody hears his name");
  }
  const w: World = structuredClone(world);
  settle(w, ended(nextFight(w, nobody), "assault", { [t]: "fell" }));
  assert.deepEqual([told(w, t), told(w, a)], [["murdered"], []], "the victim knows");
});

test("an AI sleeps among his guards: killed in his bed, or awake for a duel", () => {
  const { world, seen } = creeping("house-1", "house-2", ["house-1", "house-3"]);
  assert.equal(seen("house-3").elsewhere[0].war!.aggressor, undefined);
  const request = nextFight(world, nobody);
  plan(request);
  assert.deepEqual([step(request), parts(request)], [1, [["house-1", "assault", "intruder", "human"]]]);
  const asleep: World = structuredClone(world);
  assert.ok(settle(asleep, ended(request, "assault")));
  assert.deepEqual([successors(asleep), told(asleep), after(asleep)[0]], [["house-2"], ["murdered", "succeeded"], [44, 64]]);

  const left: World = structuredClone(world);
  settle(left, ended(request, null, { "house-1": "withdrew" }));
  assert.deepEqual([successors(left), told(left), told(left, "house-1"), after(left)[0]], [[], [], ["crept"], [60, 56]]);

  assert.ok(settle(world, ended(request, "assault", {}, true, { "house-1": 1 })));
  const restarted: World = JSON.parse(JSON.stringify(world)), duel = nextFight(restarted, nobody);
  plan(duel);
  assert.deepEqual([step(duel), duel.step, parts(duel), duel.participants[0].wounded], ["duel", 2, [["house-1", "assault", "fighter", "human"], ["house-2", "defense", "fighter", "ai"]], true]);
  assert.ok(!settle(restarted, ended(request, "assault")), "a result of the step before");
  for (const [winner, fates, dead, honor, skill] of [["assault", { "house-2": "fell" }, ["house-2"], 44, 68], ["defense", { "house-1": "fell" }, ["house-1"]], ["defense", { "house-1": "withdrew" }, [], 60, 60]] as const) {
    const w: World = structuredClone(world);
    assert.ok(settle(w, ended(nextFight(w, nobody), winner, fates)));
    assert.deepEqual(successors(w), dead);
    if (honor) assert.deepEqual(after(w)[0], [honor, skill]);
  }
});

test("a guest in the house goes in with him, rouses the guards or sees nothing", () => {
  const { world, seen } = creeping("house-1", "house-2", ["house-1", "house-3", "house-4"], ["house-3"]);
  assert.deepEqual([unasked(world), seen("house-3").own!.asked, seen("house-3").war!.aggressor], [["house-3"], { men: 0, reward: 4, shame: 16, owed: 0, sides: ["assault", "defense"] }, "house-1"]);
  assert.ok(!seen("house-4").own!.asked && !seen("house-4").elsewhere[0].war!.aggressor);
  const joined = (side: "assault" | "defense" | "away") => {
    const w: World = structuredClone(world);
    stand(w, "house-3", side);
    const request = nextFight(w, nobody);
    plan(request);
    return { w, request };
  };
  assert.equal(joined("away").request.participants.length, 1);

  const roused = joined("defense");
  assert.deepEqual(parts(roused.request)[1], ["house-3", "defense", "guards", "human"]);
  const gave: World = structuredClone(roused.w);
  settle(roused.w, ended(roused.request, "defense", { "house-1": "fell" }));
  assert.deepEqual([successors(roused.w), after(roused.w)[2], told(roused.w)], [["house-1"], [64, 60], ["foiled", "succeeded"]]);
  settle(gave, ended(roused.request, "assault", { "house-3": "surrendered" }));
  assert.deepEqual([warOf(gave)!.stage, successors(gave)], ["duel", []], "without his guards he still wakes");

  const pair = joined("assault");
  assert.deepEqual(parts(pair.request).map(p => p[2]), ["intruder", "intruder"]);
  const both: World = structuredClone(pair.w);
  settle(both, ended(pair.request, "assault"));
  assert.deepEqual([successors(both), after(both)[0], after(both)[2]], [["house-2"], [44, 64], [44, 64]]);
  // The ally goes on to the duel without him who began it.
  settle(pair.w, ended(pair.request, "assault", { "house-1": "fell" }, true));
  assert.deepEqual([warOf(pair.w)!.leader, successors(pair.w), told(pair.w)], ["house-3", ["house-1"], ["foiled", "succeeded"]]);
  settle(pair.w, ended(nextFight(pair.w, nobody), "assault", { "house-2": "fell" }));
  assert.deepEqual([successors(pair.w), head(pair.w, "house-3").honor], [["house-1", "house-2"], 44]);
});

test("a murder that cannot be held changes nothing, and one by a player who is away is decided by dice", () => {
  const { world } = creeping("house-1", "house-2", ["house-1"]);
  const off: World = structuredClone(world);
  callOff(off);
  assert.ok(!warOf(off) && head(off, "house-1").at === "estate-1" && head(off, "house-1").honor === 60 && !told(off).length);
  assert.deepEqual(parts(nextFight(world, () => true)), [["house-1", "assault", "intruder", "ai"]]);
});

test("a save from before murders is read, a raid under way included", () => {
  const file = join(mkdtempSync(join(tmpdir(), "opensamurai-")), "old.json"), world = createWorld("w", 1, "Omi");
  const war = { action: 1, aggressor: "house-1", target: "house-2", leader: "house-1", stage: "battle", attempts: 0, stands: {}, lent: {}, wounded: [], cast: [] };
  writeFileSync(file, JSON.stringify({ ...world, version: 4, war }));
  const store = openStore(file), now = store.load()!;
  store.close();
  assert.deepEqual([now.version, warOf(now)!.kind, nextFight(now, nobody).encounter], [9, "raid", "raid"]);
});

const inside = (mission: number, lord?: string) => ({ kind: "melee", mission, difficulty: 1, lord }) as const;
test("the program: a sleeping rival dies in his bed or asks for his duel", { skip }, async () => {
  const run = (difficulty: number, seed: number) => playMelee([someone("aki", "assault", ai, { part: "intruder" })], { ...inside(1, "shogen"), difficulty }, { seed, seconds: 200 });
  const [awake, asleep] = await Promise.all([run(1, 3), run(0, 8)]);
  assert.deepEqual([awake.result?.winner, awake.result?.duel], ["assault", { challengers: ["aki"], opponent: "shogen" }]);
  assert.deepEqual([asleep.result?.winner, asleep.result?.duel], ["assault", undefined]);
});

test("the program: the night attack between the murderer and the master of the house", { skip }, async () => {
  const people = [someone("aki", "assault", ai, { part: "intruder" }), someone("bun", "defense", human("p1"), { part: "owner" })];
  const { result, planned } = await playMelee(people, inside(0x0c), { seed: 2, seconds: 200 });
  assert.deepEqual([planned.seats, result?.winner, result?.participants.map(p => p.fate)], [["bun", "aki"], "assault", ["survived", "fell"]]);
});

test("an ally who gives up after the murderer fell: the dead stay dead, and whoever is left goes on", () => {
  const { world } = creeping("house-1", "house-2", ["house-1", "house-3", "house-4"], ["house-3", "house-4"]);
  stand(world, "house-3", "assault");
  const alone: World = structuredClone(world);
  stand(alone, "house-4", "away");
  const only = nextFight(alone, nobody);
  assert.ok(settle(alone, ended(only, null, { "house-1": "fell", "house-3": "surrendered" }, false, { "house-1": 2 })));
  assert.deepEqual([warOf(alone), successors(alone), told(alone)], [undefined, ["house-1"], ["foiled", "succeeded"]]);
  assert.deepEqual([after(alone)[2], alone.characters["house-1-1"].died], [[28, 60], 2]);

  const wounded: World = structuredClone(world);
  stand(wounded, "house-4", "away");
  assert.ok(settle(wounded, ended(nextFight(wounded, nobody), null, { "house-3": "surrendered" }, false, { "house-1": 1 })));
  const again = nextFight(wounded, nobody);
  assert.deepEqual([parts(again), again.participants[0].wounded, successors(wounded)], [[["house-1", "assault", "intruder", "human"]], true, []]);

  stand(world, "house-4", "assault");
  const first = nextFight(world, nobody), [, ally] = first.participants, other = ally.household === "house-3" ? "house-4" : "house-3";
  assert.ok(settle(world, ended(first, null, { "house-1": "fell", [ally.household]: "surrendered" }, false, { "house-1": 2 })));
  const rest = nextFight(world, nobody);
  plan(rest);
  assert.deepEqual([parts(rest), successors(world), rest.attempt > first.attempt + 1], [[[other, "assault", "intruder", "human"]], ["house-1"], true]);
  assert.ok(settle(world, ended(rest, "assault")));
  assert.deepEqual([successors(world), head(world, other).honor], [["house-1", "house-2"], 44]);
});

/** house-1 in the lord's castle, in disguise unless `mode` says otherwise. */
function atCastle(mode: "alone" | "disguised" | "troops" = "disguised", players = ["house-1"]) {
  const world = createWorld("w", 21, "Omi"), ids = players.map(h => {
    const c = claim(world, "P" + h.at(-1), h);
    assert.ok(typeof c !== "string");
    return c.player;
  });
  for (const h of houses) Object.assign(head(world, h), { honor: 60, troops: 60, swordsmanship: 60, generalship: 60, land: 60, temperament: 0 });
  for (const h of houses) order(world, h, players.includes(h) ? { action: "visit", target: "lord" } : { action: "rest" });
  resolve(world);
  head(world, "house-1").travelMode = mode;
  return { world, seen: () => view(world, ids[0], () => true, nobody, 1) };
}
const strike = (world: World) => {
  for (const h of houses) order(world, h, h === "house-1" ? { action: "assassinate", target: "lord" } : { action: "rest" });
  resolve(world);
};
test("the lord can be murdered by one of his samurai who came in disguise, and is succeeded as if he had died", () => {
  for (const mode of ["alone", "troops"] as const) assert.ok(!open(atCastle(mode).world, "house-1", { action: "assassinate", target: "lord" }), mode);
  const { world, seen } = atCastle();
  assert.ok(seen().own!.options.some(o => o.order.action === "assassinate" && o.order.target === "lord"));
  strike(world);
  assert.deepEqual([warOf(world)!.kind, warOf(world)!.target, seen().war!.target], ["murder", "lord", "lord"]);
  const melee = nextFight(world, nobody);
  plan(melee);
  assert.deepEqual([step(melee), parts(melee)], [1, [["house-1", "assault", "intruder", "human"]]]);
  const old = world.offices.lord.holder;

  const asleep: World = structuredClone(world);
  assert.ok(settle(asleep, ended(melee, "assault")));
  assert.deepEqual([asleep.characters[old].died, warOf(asleep), told(asleep).slice(0, 2)], [2, undefined, ["murdered", "inherited"]]);
  assert.notEqual(asleep.offices.lord.holder, old);

  for (const fate of ["fell", "surrendered", "withdrew"] as Fate[]) {
    const w: World = structuredClone(world);
    assert.ok(settle(w, ended(melee, "defense", { "house-1": fate })));
    assert.deepEqual([w.offices.lord.holder, successors(w), warOf(w)], [old, ["house-1"], undefined], fate);
  }
  assert.ok(settle(world, ended(melee, "assault", {}, true)));
  const duel = nextFight(world, nobody);
  plan(duel);
  assert.deepEqual(parts(duel), [["house-1", "assault", "fighter", "human"], ["lord", "defense", "fighter", "ai"]]);
  assert.ok(settle(world, ended(duel, "assault", { lord: "fell" })));
  assert.ok(world.characters[old].died === 2 && !warOf(world));
  assert.equal(world.round, 2);
});

test("a guest in the castle may rouse the lord's guards", () => {
  const { world } = atCastle("disguised", ["house-1", "house-3"]);
  for (const h of houses) order(world, h, h === "house-1" ? { action: "assassinate", target: "lord" } : { action: "rest" });
  resolve(world);
  assert.deepEqual(unasked(world), ["house-3"]);
  stand(world, "house-3", "defense");
  const request = nextFight(world, nobody);
  plan(request);
  assert.deepEqual(parts(request)[1], ["house-3", "defense", "guards", "human"]);
  assert.ok(settle(world, ended(request, "defense", { "house-1": "fell" })));
  assert.deepEqual([successors(world), head(world, "house-3").honor], [["house-1"], 64]);
});
