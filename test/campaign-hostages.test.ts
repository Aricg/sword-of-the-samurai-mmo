// Kidnappings and rescues in the night: who is taken, what each ending does to each career, who learns of it, and what becomes of hostages.
import assert from "node:assert/strict";
import { test } from "node:test";
import { plan } from "../scripts/campaign/encounter.ts";
import { hostageWorth } from "../scripts/campaign/rules.ts";
import { agree, bargainOf, callOff, challengeOf, claim, createWorld, nextFight, open, order, resolve, settle, stand, unasked, view, warOf } from "../scripts/campaign/world.ts";
import type { EncounterRequest, EncounterResult, Fate } from "../src/campaign/encounter.ts";
import type { Order, Relative, World } from "../src/campaign/world.ts";
import { ai, human, playMelee, someone } from "./encounter-run.ts";
import { skip } from "./melee-run.ts";

const houses = ["house-1", "house-2", "house-3", "house-4"], [a, t, c, d] = houses;
const head = (w: World, h: string) => w.characters[w.households[h].character];
const nobody = () => false;
const wife: Relative = { name: "Hana", kind: "wife", age: 300 }, heir: Relative = { name: "Taro", kind: "son", age: 170, heir: true }, girl: Relative = { name: "Kiku", kind: "daughter", age: 130 };
/** The kidnapper (house-1) at the estate of house-2, which has a family. Everybody has 60 of everything, the family's part of the honor included. */
function ready(players: string[], families: Record<string, Relative[]> = { [t]: [wife, heir, girl] }) {
  const world = createWorld("w", 21, "Omi"), ids: Record<string, string> = {};
  for (const h of players) {
    const claimed = claim(world, "P" + h.at(-1), h);
    assert.ok(typeof claimed !== "string");
    ids[h] = claimed.player;
  }
  for (const h of houses) Object.assign(head(world, h), { honor: 60, troops: 60, swordsmanship: 60, generalship: 60, land: 60, temperament: 0, family: families[h] ?? [] });
  Object.assign(head(world, a), { at: head(world, t).at, travelMode: "troops" });
  return { world, seen: (h: string) => view(world, ids[h], () => true, nobody, 1) };
}
function go(world: World, action: "kidnap" | "rescue" | "raid", others: (h: string) => Order = () => ({ action: "rest" })) {
  for (const h of houses) order(world, h, h === a ? { action, target: t } : others(h));
  resolve(world);
  return warOf(world)!;
}
const ended = (r: EncounterRequest, winner: string | null, fates: Record<string, Fate> = {}, duel = false): EncounterResult => ({ ...r, kind: r.setup.kind, winner, ...duel && { duel: { challengers: [] } },
  participants: r.participants.map(({ household, character }) => ({ household, character, fate: fates[household] ?? "survived", wounds: 0 })) });
const parts = (r: EncounterRequest) => r.participants.map(p => [p.household, p.part, p.controller.by]);
const step = (r: EncounterRequest) => r.setup.kind === "melee" ? r.setup.mission : r.setup.kind;
const held = (w: World, h: string) => head(w, h).family.filter(r => r.held).map(r => [r.name, r.held]);
const dead = (w: World) => houses.filter(h => w.households[h].character !== h + "-1");
const debt = (w: World, from: string, to: string) => w.ties.find(x => x.from === from && x.to === to)?.debt ?? 0;
const told = (w: World, own?: string) => w.news.filter(n => own ? n.private && n.household === own : !n.private).map(n => n.kind).filter(k => !["acted", "changed", "claimed", "bride"].includes(k));
const held1: Relative = { ...heir, held: t };

test("a kidnapping: the heir goes first, and the master need not be at home", () => {
  const { world, seen } = ready(houses);
  assert.ok(open(world, a, { action: "kidnap", target: t }) && !open(world, a, { action: "rescue", target: t }) && !open(world, c, { action: "kidnap", target: t }));
  assert.ok(!open(ready(houses, {}).world, a, { action: "kidnap", target: t }), "nobody to take");
  const away: World = structuredClone(world);
  assert.deepEqual([go(world, "kidnap").absent, unasked(world)], [undefined, []]);
  const request = nextFight(world, nobody);
  plan(request);
  assert.deepEqual([step(request), request.encounter, request.secret, parts(request)], [0x0d, "kidnap", true, [[a, "intruder", "human"], [t, "owner", "human"]]]);
  // Others learn neither who it is nor what for.
  const elsewhere = seen(d).elsewhere[0].war!;
  assert.deepEqual([elsewhere.kind, elsewhere.aggressor, seen(a).war!.kind], ["murder", undefined, "kidnap"]);

  settle(world, ended(request, "assault", { [t]: "withdrew" }));
  assert.deepEqual([held(world, t), dead(world), told(world), told(world, a), told(world, t)], [[["Taro", a]], [], [], ["kidnapped"], ["kidnapped"]]);
  assert.deepEqual([head(world, t).honor, head(world, a).honor], [60 - 8 - 32, 60]);
  assert.deepEqual([seen(a).own!.hostages, seen(t).own!.hostages, seen(t).own!.family.map(r => r.honor)], [[{ name: "Taro", kind: "son", heir: true, household: t, worth: 12 }], [], [4, 8, 2]]);
  assert.ok(!seen(t).own!.options.some(o => o.order.action === "retire"), "an heir who is not there cannot take over");

  // Someone who is away leaves the guards, whom he directs.
  head(away, t).at = "castle";
  assert.equal(go(away, "kidnap").absent, true);
  const guarded = nextFight(away, nobody);
  plan(guarded);
  assert.deepEqual([step(guarded), parts(guarded), guarded.setup.kind === "melee" && guarded.setup.lord], [8, [[a, "intruder", "human"], [t, "guards", "human"]], undefined]);
  const gaveUp: World = structuredClone(away);
  settle(away, ended(guarded, "defense", { [a]: "fell" }));
  assert.deepEqual([dead(away), held(away, t), told(away)], [[a], [], ["foiled", "ended", "succeeded"]]);
  // (a player's man without an heir ends his game)
  assert.equal(away.households[a].player, undefined);
  settle(gaveUp, ended(guarded, "assault", { [t]: "surrendered" }));
  assert.deepEqual([held(gaveUp, t).length, head(gaveUp, t).honor], [1, 52], "giving up for the guards is no disgrace");
});

test("a kidnapper who is caught pays, one who runs away is ashamed, and the master's death ends it", () => {
  const { world } = ready([a, c]);
  assert.deepEqual([go(world, "kidnap").stage, parts(nextFight(world, nobody))], ["melee", [[a, "intruder", "human"]]]);
  world.ties.find(x => x.from === a && x.to === t)!.debt = 9;
  const request = nextFight(world, nobody), after = (winner: string | null, fates: Record<string, Fate>, duel = false) => {
    const w: World = structuredClone(world);
    assert.ok(settle(w, ended(request, winner, fates, duel)) && !settle(w, ended(request, winner, fates, duel)), "once only");
    return w;
  };
  assert.equal(step(request), 8);
  const caught = after("defense", { [a]: "surrendered" }), land = 60 - head(caught, a).land;
  assert.ok(land >= 12 && land <= 20);
  assert.deepEqual([head(caught, a).troops, head(caught, t).land, head(caught, a).honor, debt(caught, a, t), debt(caught, t, a), dead(caught)], [60 - land, 60 + land, 30, 0, 16, []]);
  assert.deepEqual([told(caught), told(caught, a), told(caught, t)], [[], ["ransomed"], ["ransomed"]]);
  const left = after(null, { [a]: "withdrew" });
  assert.deepEqual([head(left, a).honor, head(left, a).land, debt(left, a, t), told(left, a), told(left)], [45, 60, 9, ["crept"], []]);

  const met = after("assault", {}, true), duel = nextFight(met, nobody);
  plan(duel);
  assert.deepEqual([warOf(met)!.stage, parts(duel)], ["duel", [[a, "fighter", "human"], [t, "fighter", "ai"]]]);
  const slain: World = structuredClone(met);
  settle(slain, ended(duel, "assault", { [t]: "fell" }));
  assert.deepEqual([dead(slain), head(slain, t).family, told(slain)], [[t], [], ["murdered", "succeeded"]]);
  settle(met, ended(duel, "defense", { [a]: "withdrew" }));
  assert.deepEqual([head(met, a).honor, head(met, t).swordsmanship, held(met, t)], [45, 64, []]);
});

test("a rescue: a guest can help, and the captor's death brings the hostage home", () => {
  const { world, seen } = ready([a, c], { [a]: [held1, { ...wife, held: t }] });
  head(world, c).at = head(world, t).at;
  assert.deepEqual(seen(a).own!.options.find(o => o.order.action === "rescue")!.change, { honor: 8 });
  go(world, "rescue");
  assert.deepEqual([unasked(world), seen(c).own!.asked!.shame], [[c], 32]);
  stand(world, c, "assault");
  const request = nextFight(world, nobody), alone: World = structuredClone(world), slain: World = structuredClone(world);
  plan(request);
  assert.deepEqual([step(request), parts(request).map(p => p[1])], [7, ["intruder", "intruder"]]);
  settle(world, ended(request, "assault"));
  assert.deepEqual([held(world, a), head(world, a).honor, told(world, a), told(world, t)], [[["Hana", t]], 68, ["freed"], ["freed"]]);

  // He is dead, and so his family is nobody's any more: his friend has nobody to bring home.
  settle(alone, ended(request, "assault", { [a]: "fell" }));
  assert.deepEqual([dead(alone), head(alone, a).family, warOf(alone)], [[a], [], undefined]);

  settle(slain, ended(request, "assault", {}, true));
  settle(slain, ended(nextFight(slain, nobody), "assault", { [t]: "fell" }));
  assert.deepEqual([dead(slain), held(slain, a)], [[t], [["Hana", t]]]);

  const caught = ready([a], { [a]: [held1] }).world;
  go(caught, "rescue");
  settle(caught, ended(nextFight(caught, nobody), "defense", { [a]: "surrendered" }));
  const land = 60 - head(caught, a).land;
  assert.ok(land >= 20 && land <= 28);
  assert.deepEqual([head(caught, a).honor, debt(caught, t, a), held(caught, a).length], [60, 0, 1]);
});

test("a raid on an AI who holds hostages kills them, and a battle won against a player frees them", () => {
  const brother: Relative = { name: "Jiro", kind: "son", age: 120 };
  const { world, seen } = ready([a], { [a]: [held1, brother] });
  assert.ok(seen(a).own!.options.find(o => o.order.action === "raid")!.change.honor! < -8);
  go(world, "raid");
  assert.deepEqual([head(world, a).family, told(world).includes("avenged")], [[{ ...brother, age: 122, heir: true }], true]);

  for (const [winner, left] of [["assault", 0], ["defense", 1], [null, 1]] as const) {
    const { world } = ready([a, t], { [a]: [held1], [t]: [{ ...wife, held: a }] });
    go(world, "raid");
    assert.equal(held(world, a).length, 1);
    const request = nextFight(world, nobody);
    settle(world, { ...ended(request, winner), forces: request.setup.kind === "battle" ? request.setup.forces.map(f => ({ ...f, lost: 1 })) : [] });
    assert.deepEqual([held(world, a).length, held(world, t).length], [left, winner === "defense" ? 0 : 1]);
  }
  // The lord finds a raid on a man without honor just, if he keeps hostages.
  const cost = (family: Relative[]) => {
    const { world, seen } = ready([a, t], { [a]: family });
    head(world, t).honor = 30;
    return seen(a).own!.options.find(o => o.order.action === "raid")!.change.honor;
  };
  assert.deepEqual([cost([held1]), cost([heir])], [undefined, -16]);
});

test("hostages count for the ranks, and go home to whoever is no rival any more", () => {
  const { world, seen } = ready([a], {}), rank = () => seen(a).households.find(h => h.id === a)!.rank, before = rank();
  for (const h of [t, c, d]) head(world, h).family = [{ ...heir, held: a }];
  assert.ok(before > 1 || rank() === 1);
  assert.equal(rank(), 1);
  assert.deepEqual(seen(a).own!.hostages.map(h => h.worth), [12, 12, 12]);
  // The reign ends, and an AI takes the lord's place.
  Object.assign(head(world, d), { honor: 128, troops: 128, swordsmanship: 128, generalship: 128, land: 128 });
  while (world.tier === 1 && !world.news.some(n => n.kind === "inherited")) {
    // (nor is he lost to what the lord asks)
    world.requests = [];
    for (const h of [a, t, c]) order(world, h, { action: "rest" });
    resolve(world);
    // (and a defence against invaders, which waits for its player)
    while (world.affairs.length) callOff(world, world.affairs[0].action);
  }
  const riser = world.news.find(n => n.kind === "inherited")!.household;
  for (const h of Object.keys(world.households)) for (const r of head(world, h).family) if (r.held) assert.ok(h !== riser && r.held !== riser, "nobody keeps one from a lord, or for him");
});

test("an AI wants land before it comes for a player's family", () => {
  const ready2 = () => {
    const all = ready([t, c]);
    head(all.world, a).after = { action: "kidnap", target: t };
    for (const h of [t, c, d]) order(all.world, h, { action: "rest" });
    resolve(all.world);
    return all;
  };
  const { world, seen } = ready2(), bargain = bargainOf(world)!, { land } = bargain;
  assert.deepEqual([bargain.aggressor, bargain.target, bargain.what, warOf(world)], [a, t, "threat", undefined]);
  assert.ok(land >= 12 && land <= 20);
  assert.deepEqual(seen(t).own!.bargain, { by: a, what: "threat", land, relative: { name: "Taro", kind: "son", heir: true }, change: { troops: -land, land: -land } });
  assert.deepEqual([seen(c).elsewhere[0].bargain, seen(c).own!.bargain], [{ action: bargain.action, target: t }, undefined], "nobody else learns who it is");
  const refused: World = structuredClone(world), late: World = structuredClone(world);

  agree(world, true, bargain.action);
  assert.deepEqual([head(world, t).land, head(world, a).land, head(world, a).at, held(world, t), world.households[a].schemed, told(world), told(world, t)], [60 - land, 60 + land, "estate-1", [], [t], [], ["bribed"]]);
  assert.deepEqual([world.round, world.affairs], [1, []]);

  agree(refused, false);
  assert.deepEqual([warOf(refused)!.kind, warOf(refused)!.stage, refused.households[a].schemed, head(refused, t).land], ["kidnap", "melee", [t], 60]);
  plan(nextFight(refused, nobody));
  agree(late);
  assert.deepEqual([warOf(late)!.kind, told(late, t)], ["kidnap", ["covered"]], "a steward gives nothing away");
});

test("a captor gives a hostage back for land or honor, if the family wants that", () => {
  const go2 = (players: string[], action: "ransom" | "restore") => {
    const all = ready(players, { [t]: [{ ...heir, held: a }, wife] });
    head(all.world, t).honor = 52 + 12;
    const option = all.seen(a).own!.options.find(o => o.order.action === action)!;
    for (const h of houses) order(all.world, h, h === a ? { action, target: t } : { action: "rest" });
    resolve(all.world);
    return { ...all, option };
  };
  const sold = go2([a, t], "ransom");
  assert.deepEqual(sold.option.change, { land: 12 });
  assert.deepEqual(sold.seen(t).own!.bargain, { by: a, what: "ransom", land: 12, relative: { name: "Taro", kind: "son", heir: true }, change: { honor: 8, troops: -12, land: -12 } });
  const kept: World = structuredClone(sold.world);
  agree(sold.world, true);
  assert.deepEqual([held(sold.world, t), head(sold.world, t).honor, head(sold.world, t).land, head(sold.world, a).land, told(sold.world), told(sold.world, a)], [[], 72, 48, 72, [], ["freed"]]);
  agree(kept, false);
  assert.deepEqual([held(kept, t), head(kept, t).land, told(kept, a), told(kept, t), kept.affairs], [[["Taro", a]], 60, ["declined"], ["declined"], []]);

  const given = go2([a, t], "restore");
  agree(given.world, true);
  assert.deepEqual([head(given.world, a).honor, head(given.world, t).honor, head(given.world, t).land], [76, 64 + 8 - 16, 60]);
  // An AI decides at once. He has to be at home, and the hostage still there.
  const ai = go2([a], "ransom").world;
  assert.ok(["freed", "declined"].includes(told(ai, a)[0]) && !ai.affairs.length);
  const away = ready([a], { [t]: [{ ...heir, held: a }] }).world;
  head(away, t).at = "castle";
  assert.ok(!open(away, a, { action: "ransom", target: t }));
});

test("the AI kidnaps once from each and fetches its own back, and never in a player's name", () => {
  let taken = 0, freed = 0;
  for (let seed = 0; seed < 12; seed++) {
    const world = createWorld("w", seed, "Kai");
    claim(world, "Aki", a);
    while (world.round < 179 && !world.over) {
      resolve(world);
      const war = warOf(world);
      if (war) assert.notEqual(war.aggressor, a);
      while (world.affairs.length) callOff(world, world.affairs[0].action);
      const now = world.news.filter(n => n.round === world.round - 1);
      taken += now.filter(n => n.kind === "kidnapped" && n.whose).length;
      freed += now.filter(n => n.kind === "freed" && n.whose).length;
      for (const h of houses) for (const r of head(world, h).family) if (r.held) assert.ok(r.held !== h && houses.includes(r.held) && hostageWorth(r));
    }
    for (const h of houses) assert.equal(new Set(world.households[h].schemed).size, world.households[h].schemed?.length ?? 0);
  }
  console.log(taken + " taken, " + freed + " freed in 12 campaigns");
  assert.ok(taken > 0);
});

const inside = (mission: number, lord?: string) => ({ kind: "melee", mission, difficulty: 1, lord }) as const;
test("the program: somebody is carried off, or the master asks for his duel", { skip }, async () => {
  const run = (mission: number, seed: number, lord?: string) => playMelee([someone("aki", "assault", ai, { part: "intruder" })], inside(mission, lord), { seed, seconds: 240 });
  const [taken, met] = await Promise.all([run(8, 3), run(7, 2, "shogen")]);
  assert.deepEqual([taken.result?.winner, taken.result?.duel], ["assault", undefined]);
  assert.deepEqual([met.result?.winner, met.result?.duel], ["assault", { challengers: ["aki"], opponent: "shogen" }]);
});
test("the program: the master of the house meets the kidnapper", { skip }, async () => {
  const people = [someone("aki", "assault", ai, { part: "intruder" }), someone("bun", "defense", human("p1"), { part: "owner" })];
  const { result, planned } = await playMelee(people, inside(0x0d), { seed: 2, seconds: 200 });
  assert.deepEqual([planned.seats, result?.winner, result?.participants.map(p => p.fate)], [["bun", "aki"], "assault", ["survived", "fell"]]);
});

test("what a caught man pays has nothing to do with what others are up to", () => {
  for (const kind of ["kidnap", "rescue"] as const) {
    const paid = [false, true].map(busy => {
      const { world } = ready(houses, kind === "kidnap" ? undefined : { [a]: [held1] });
      head(world, c).at = head(world, d).at;
      go(world, kind, h => busy && h === c ? { action: "challenge", target: d } : { action: "rest" });
      const { action } = warOf(world)!, request = nextFight(world, nobody, action);
      assert.equal(!!challengeOf(world), busy);
      assert.ok(settle(world, ended(request, "defense", { [a]: "surrendered" })));
      return [action, request.seed, head(world, a).land];
    });
    assert.deepEqual(paid[0], paid[1]);
  }
});
