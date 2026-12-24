// A player becomes lord and the others rise with him: what it does to everybody, and how the lords and their samurai go on.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { plan } from "../scripts/campaign/encounter.ts";
import { provinceMaps } from "../scripts/campaign/map.ts";
import { fromBelow, promoted } from "../scripts/campaign/rules.ts";
import { answer, callOff, challengeOf, claim, createWorld, gateOf, nextFight, offered, open, order, peers, position, release, resolve, reignOf, settle, stand, unasked, view, walk, warOf } from "../scripts/campaign/world.ts";
import { route, seatOf } from "../src/campaign/travel.ts";
import type { Fate } from "../src/campaign/encounter.ts";
import type { CampaignView, Order, World } from "../src/campaign/world.ts";

const head = (w: World, h: string) => w.characters[w.households[h].character];
const all = Array.from({ length: 16 }, (_, i) => "house-" + (i + 1)), rest: Order = { action: "rest" }, nobody = () => false;
const lords = (w: World) => Object.values(w.offices).filter(o => o.title === "lord").map(o => w.characters[o.holder].household);
const office = (w: World, h: string) => Object.values(w.offices).find(o => o.holder === w.households[h].character)!;
const look = (w: World, player?: string): CampaignView => view(w, player, () => true, nobody, null);
const numbers = ({ honor, troops, swordsmanship, generalship, land }: World["characters"][string]) => [honor, troops, swordsmanship, generalship, land];
function campaign(players: number, seed = 21) {
  const world = createWorld("w", seed, "Omi"), ids: Record<string, string> = {};
  for (const h of all.slice(0, players)) {
    const c = claim(world, "P" + h, h);
    assert.ok(typeof c !== "string", c as string);
    ids[h] = c.player;
  }
  return { world, ids };
}
function round(w: World, orders: Record<string, Order> = {}) {
  for (const h of peers(w)) order(w, h, orders[h] ?? rest);
  resolve(w);
}
/** `winner`'s side wins every step, and `fates` of whoever is named. */
function fight(w: World, winner: string, fates: Record<string, Fate> = {}) {
  const requests = [];
  while (warOf(w)) {
    const request = nextFight(w, nobody);
    plan(request); // (throws if the programs cannot play it)
    requests.push(request);
    assert.ok(settle(w, { ...request, winner, ...request.setup.kind === "battle" && { forces: request.setup.forces.map(f => ({ ...f, lost: 10 })) },
      participants: request.participants.map(({ household, character }) => ({ household, character, fate: request.setup.kind === "duel" && fates[household] || "survived", wounds: 0 })) }));
  }
  return requests;
}
/** At his house already, at the head of his men. */
const come = (w: World, target: string, h: string) => { Object.assign(head(w, h), { at: head(w, target).at, travelMode: "troops" }); };
function usurp(w: World, household: string) {
  const { seat } = w.offices[office(w, household).under!];
  Object.assign(head(w, household), { at: seat, travelMode: "troops" });
  round(w, { [household]: { action: "usurp" } });
  for (const h of unasked(w)) stand(w, h, "away");
  return fight(w, "assault");
}
/** Everybody has one office, one home and a gate, and nobody is out of bounds. */
function sound(w: World) {
  assert.equal(new Set(peers(w)).size, peers(w).length);
  for (const [id, o] of Object.entries(w.offices)) {
    const c = w.characters[o.holder];
    assert.ok(c.died === undefined && w.households[c.household].character === o.holder && w.holdings[o.seat].household === c.household, id);
    assert.ok(w.holdings[c.at], id + " is nowhere");
    assert.ok(numbers(c).every(v => Number.isInteger(v) && v >= 1 && v <= 128), id + ": " + numbers(c));
    if (o.under) assert.equal(w.offices[o.under].title, "lord");
  }
  for (const t of w.ties) if (t.favor) assert.ok(peers(w, t.from).includes(t.to));
}

test("a lord's numbers: RP's cuts, smaller ones for whoever won, and back again for his samurai", () => {
  const c = { honor: 60, troops: 60, swordsmanship: 60, generalship: 60, land: 60 };
  assert.deepEqual(promoted(c), { honor: 45, troops: 12, swordsmanship: 36, generalship: 30, land: 12 });
  assert.deepEqual(promoted(c, true), { honor: 51, troops: 18, swordsmanship: 42, generalship: 36, land: 18 });
  assert.deepEqual(fromBelow(promoted(c)), c);
});

test("a player takes the castle: all four households rise, with what they were and owed", () => {
  const { world, ids } = campaign(2);
  world.ties.push({ from: "house-2", to: "house-3", debt: 7, favor: 0 });
  const before = structuredClone(world);
  usurp(world, "house-1");
  sound(world);
  assert.deepEqual([world.tier, world.over, lords(world).sort(), peers(world).length], [2, false, all.slice(0, 4), 4]);
  assert.deepEqual([office(world, "house-1").seat, world.holdings.castle.name, gateOf(world, "house-1")], ["castle", "Omi Castle", "lord"]);
  // (a player's castle comes before an AI's)
  assert.equal(gateOf(world, "house-2"), "lord-2");
  for (const h of all.slice(0, 4)) {
    const was = head(before, h), now = head(world, h);
    assert.deepEqual([now.name, world.households[h].player, now.at], [was.name, ids[h], office(world, h).seat]);
    if (h !== "house-1") assert.deepEqual(numbers(now), numbers(promoted(was)));
  }
  assert.equal(world.ties.find(t => t.from === "house-2" && t.to === "house-3")!.debt, 7);
  assert.deepEqual([world.round, world.orders, reignOf(world)], [before.round + 1, {}, 0]);
  const seen = look(world, ids["house-2"]);
  assert.deepEqual([seen.lord.id, seen.lords.length, seen.households.map(h => h.rank).sort(), seen.households.every(h => h.castle)], ["house-2", 4, [1, 2, 3, 4], true]);
  assert.equal(seen.news.filter(n => n.kind === "ascended").length, 4);
  const options = seen.own!.options.map(o => o.order);
  assert.ok(!options.some(o => o.action === "usurp") && options.filter(o => o.action === "visit").length === 3 && options.some(o => o.action === "recruit" || o.action === "kenjutsu"));
});

test("the lord dies of age: a player who is first rises with the others, behind an AI they serve on", () => {
  for (const first of ["house-1", "house-4"]) {
    const { world } = campaign(2);
    world.round = 179;
    for (const h of all.slice(0, 4)) Object.assign(head(world, h), { honor: 40, troops: 40, land: 40, swordsmanship: 40, generalship: 40 });
    Object.assign(head(world, first), { honor: 100, land: 100, troops: 100 });
    round(world);
    sound(world);
    if (first === "house-1") assert.deepEqual([world.tier, office(world, first).seat], [2, "castle"]);
    else {
      assert.deepEqual([world.tier, lords(world), peers(world).sort()], [1, ["house-4"], ["house-1", "house-2", "house-3", "lord"]]);
      assert.deepEqual([world.holdings["estate-4"].household, reignOf(world)], ["lord", 4]);
      // And they try again.
      usurp(world, "house-2");
      sound(world);
      assert.deepEqual([world.tier, office(world, "house-2").seat, lords(world).length], [2, "castle", 4]);
    }
  }
});

test("with sixteen players four have castles, and the others serve and can take them", () => {
  const { world, ids } = campaign(16);
  usurp(world, "house-6");
  resolve(world);
  sound(world);
  assert.deepEqual([lords(world).length, lords(world)[0], gateOf(world, "house-6")], [4, "house-6", "lord-2"]);
  const samurai = peers(world).filter(h => !lords(world).includes(h));
  assert.equal(samurai.length, 12);
  const [lord] = lords(world), mine = samurai.filter(h => office(world, h).under === "lord-2");
  assert.deepEqual([mine.length, look(world, ids[mine[0]]).lord.id], [4, "house-6"]);
  assert.ok(!open(world, mine[0], { action: "visit", target: lords(world)[1] }) && !open(world, lord, { action: "visit", target: mine[0] }));

  // His samurai against him, whose men count five times. He leads them himself, then directs his guards and fights the duel.
  Object.assign(head(world, lord), { troops: 14 });
  const lent = { troops: 60, swordsmanship: 60, generalship: 60, honor: 60, land: 60 };
  Object.assign(head(world, mine[0]), lent);
  head(world, lord).at = office(world, lords(world)[1]).seat;
  head(world, mine[0]).at = "castle-2";
  assert.ok(!open(world, mine[0], { action: "usurp" }), "he is away");
  head(world, lord).at = "castle-2";
  const requests = usurp(world, mine[0]), [battle, melee, duel] = requests;
  assert.ok(battle.setup.kind === "battle" && battle.setup.rank === 1 && battle.setup.forces.find(f => f.owner === lord)!.troops === 70);
  assert.deepEqual(battle.participants.map(p => [p.household, p.controller.by]), [[mine[0], "human"], [lord, "human"]]);
  assert.deepEqual([melee.participants[1].household, melee.participants[1].part, duel.participants[1].controller.by], [lord, "guards", "human"]);
  sound(world);
  assert.deepEqual([gateOf(world, mine[0]), world.holdings["castle-2"].household, office(world, lord).under], ["lord-2", mine[0], "lord-2"]);
  // (the old lord fell without an heir: his player's game is over)
  assert.deepEqual([world.households[lord].player, head(world, mine[0]).troops, world.tier], [undefined, 15, 2], "he lost ten men of sixty");
  resolve(world);
  for (let i = 0; i < 5; i++) round(world);
  sound(world);
});

test("a raid between lords is fought in their measure, and their samurai can lend men", () => {
  const { world } = campaign(5);
  usurp(world, "house-5");
  resolve(world);
  const [a, b] = lords(world), samurai = peers(world).find(h => !lords(world).includes(h) && world.households[h].player)!;
  Object.assign(head(world, a), { troops: 30 });
  Object.assign(head(world, b), { troops: 20 });
  Object.assign(head(world, samurai), { troops: 50 });
  // (the AI's samurai stay at home)
  for (const h of peers(world)) if (!world.households[h].player) Object.assign(head(world, h), { temperament: 0, honor: 50 });
  Object.assign(head(world, a), { at: office(world, b).seat, travelMode: "troops" });
  come(world, b, samurai);
  round(world, { [a]: { action: "raid", target: b } });
  assert.ok(unasked(world).includes(samurai));
  for (const h of unasked(world)) stand(world, h, h === samurai ? "assault" : "away");
  const [{ setup }] = fight(world, "assault");
  assert.ok(setup.kind === "battle" && setup.rank === 2);
  assert.deepEqual(setup.kind === "battle" && setup.forces.map(f => [f.owner, f.troops]), [[a, 30], [b, 20], [samurai, 10]]);
  assert.deepEqual([head(world, a).troops, head(world, b).troops, head(world, samurai).troops], [20, 10, 1]);
});

test("whoever arrives late takes over an AI's castle, or serves a lord", () => {
  const { world } = campaign(3);
  usurp(world, "house-1");
  assert.notEqual(typeof claim(world, "Dai", "house-4"), "string");
  const free = look(world).households.filter(h => !h.player);
  assert.deepEqual(free.map(h => [h.id, h.lord]), all.slice(4, 8).map(h => [h, "house-1"]));
  assert.notEqual(typeof claim(world, "Emi", "house-5"), "string");
  sound(world);
  resolve(world);
  for (let i = 0; i < 3; i++) round(world);
  assert.deepEqual(look(world, world.households["house-5"].player).own!.options.filter(o => o.order.action === "visit").map(o => "target" in o.order && o.order.target).sort(), ["house-1", "house-6", "house-7", "house-8"]);
});

test("the lords play 36 years more by themselves, and the first of them is daimyo", () => {
  let fights = 0;
  for (let seed = 0; seed < 12; seed++) {
    const { world, ids } = campaign(seed % 2 ? 2 : 9, seed), players = Object.keys(ids);
    usurp(world, "house-1");
    const began = world.round, before = world.challenges;
    for (const h of players) release(world, ids[h]);
    while (!world.over) {
      resolve(world);
      if (challengeOf(world)) answer(world);
      if (warOf(world)) callOff(world);
      sound(world);
      assert.ok(world.round <= began + 180);
    }
    fights += world.challenges - before;
    assert.equal(world.round, began + 180);
    const end = look(world);
    assert.deepEqual([end.households.find(h => h.id === world.victor)!.rank, lords(world).includes(world.victor!)], [1, true]);
    assert.match(claim(world, "Late", world.victor!) as string, /over/);
  }
  assert.ok(fights > 20, fights + " fights");
});

test("on the map the lords walk from castle to castle", { skip: !existsSync("OpenSamurai-data/RP.CAT") && "needs the game's files" }, async () => {
  const roads = (await provinceMaps("OpenSamurai-data", "Omi", 21))[3], { world } = campaign(2);
  usurp(world, "house-1");
  resolve(world, roads);
  const at = (h: string) => position(world, roads, h), visit: Order = { action: "visit", target: "house-2" };
  assert.deepEqual([at("house-1"), at("house-2")], ["lord", "lord-2"].map(g => seatOf(roads, g)));
  for (const cell of route(roads, at("house-1"), at("house-2"))) {
    assert.ok(!offered(world, "house-1", visit, roads));
    assert.ok(walk(world, roads, "house-1", at("house-1"), cell, { mode: head(world, "house-1").walk ? undefined : "alone" }));
  }
  assert.ok(offered(world, "house-1", visit, roads));
});

test("a samurai who leads an AI lord's men, or fights beside them, loses no more than he lent", () => {
  for (const side of ["assault", "defense"] as const) for (const leads of [true, false]) {
    const { world, ids } = campaign(5);
    usurp(world, "house-5");
    resolve(world);
    const [a, b] = lords(world), samurai = peers(world).find(h => !lords(world).includes(h) && world.households[h].player)!, master = side === "assault" ? a : b;
    for (const h of peers(world)) if (!world.households[h].player) Object.assign(head(world, h), { temperament: 0, honor: 50 });
    Object.assign(head(world, a), { troops: 30 });
    Object.assign(head(world, b), { troops: 20 });
    Object.assign(head(world, samurai), { troops: 12 });
    Object.assign(head(world, a), { at: office(world, b).seat, travelMode: "troops" });
    come(world, b, samurai);
    if (leads) assert.equal(release(world, ids[master]) ?? "", "");
    round(world, { [a]: { action: "raid", target: b } });
    for (const h of unasked(world)) stand(world, h, h === samurai ? side : "away");
    const request = nextFight(world, nobody);
    assert.ok(request.setup.kind === "battle");
    assert.deepEqual([request.setup.forces.find(f => f.owner === samurai)!.troops, request.participants.find(p => p.household === samurai)!.part], [3, leads ? "commander" : "ally"]);
    assert.ok(settle(world, { ...request, winner: null, forces: request.setup.forces.map(f => ({ ...f, lost: f.owner === samurai ? 2 : 0 })),
      participants: request.participants.map(({ household, character }) => ({ household, character, fate: "survived" as const, wounds: 0 })) }));
    assert.equal(head(world, samurai).troops, 2, side + ", " + leads);
  }
});
