// The fifth player and those after him: the neighbouring lords, whose samurai live below their castles, and what they have to do with the first four.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { WebSocket } from "ws";
import { campaignRoom } from "../scripts/campaign/campaign-room.ts";
import { provinceMaps } from "../scripts/campaign/map.ts";
import { openStore } from "../scripts/campaign/save.ts";
import { answer, claim, createWorld, due, gateOf, nextFight, offered, order, peers, position, release, resolve, settle, stand, unasked, view, walk, warOf } from "../scripts/campaign/world.ts";
import { near, route, seatOf, type ProvinceMap } from "../src/campaign/travel.ts";
import type { CampaignReply, CampaignView, Order, World } from "../src/campaign/world.ts";

const head = (w: World, h: string) => w.characters[w.households[h].character];
const all = Array.from({ length: 16 }, (_, i) => "house-" + (i + 1)), rest: Order = { action: "rest" };
const look = (w: World, player?: string, roads?: ProvinceMap) => view(w, player, () => true, () => false, null, undefined, roads);
function campaign(players: number, seed = 21) {
  const world = createWorld("w", seed, "Omi"), ids: Record<string, string> = {}, keys: string[] = [];
  for (const h of all.slice(0, players)) {
    const c = claim(world, "P" + h, h);
    assert.ok(typeof c !== "string", c as string);
    ids[h] = c.player;
    keys.push(c.credential);
  }
  return { world, ids, keys };
}
/** A round in which everybody rests but those who have something to do. */
function round(w: World, orders: Record<string, Order> = {}, roads?: ProvinceMap) {
  for (const h of peers(w)) order(w, h, orders[h] ?? rest);
  resolve(w, roads);
}

test("the next lord comes with the first player who finds nobody free, and up to sixteen have rivals nearby", () => {
  const { world } = campaign(4), before = structuredClone(world);
  assert.equal(peers(world).length, 4, "nobody is added for those who are there");
  const choice = look(world);
  assert.deepEqual(world, before);
  assert.deepEqual(choice.households.filter(h => !h.player).map(h => [h.id, h.lord, h.gate]), all.slice(4, 8).map(h => [h, "lord-2", "lord-2"]));

  // Two want the same one.
  assert.match(claim(world, "P" + all[0], "house-5") as string, /already a player/);
  assert.equal(peers(world).length, 4, "a refusal changes nothing");
  assert.notEqual(typeof claim(world, "Emi", "house-5"), "string");
  assert.match(claim(world, "Fumi", "house-5") as string, /just taken over/);
  assert.match(claim(world, "Fumi", "house-9") as string, /no such household/);
  assert.notEqual(typeof claim(world, "Fumi", "house-6"), "string");
  for (const what of ["characters", "households", "holdings", "offices"] as const)
    for (const id of Object.keys(before[what])) assert.deepEqual(world[what][id], before[what][id]);
  const chosen = choice.households.find(h => h.id === "house-5")!;
  assert.deepEqual([world.households["house-5"].name, head(world, "house-5").name], ["Emi", chosen.character], "he has whom he was shown, and the house takes his name");

  const full = campaign(16).world;
  assert.deepEqual(peers(full), all);
  for (const h of all) assert.equal(peers(full, h).length, 4);
  const houses = Object.values(full.households).map(h => h.name), people = Object.values(full.characters).map(c => c.name);
  assert.deepEqual([new Set(houses).size, new Set(people).size], [20, 20]);
  assert.match(claim(full, "Late", "house-17") as string, /no such household/);
  assert.ok(look(full).households.every(h => h.player));
});

test("each lord's samurai are ranked among themselves, and their everyday news is their own", () => {
  const { world, ids } = campaign(9);
  for (let i = 0; i < 3; i++) round(world, { "house-1": { action: "give" }, "house-5": { action: "give" } });
  const first = look(world, ids["house-1"]), fifth = look(world, ids["house-5"]);
  for (const lord of ["lord", "lord-2", "lord-3"]) assert.deepEqual(first.households.filter(h => h.lord === lord).map(h => h.rank).sort(), [1, 2, 3, 4]);
  assert.deepEqual([first.lord.id, fifth.lord.id, look(world, ids["house-9"]).lord.id], ["lord", "lord-2", "lord-3"]);
  const gave = (v: CampaignView, h: string) => v.news.some(n => n.kind === "acted" && n.action === "give" && n.household === h);
  assert.deepEqual([gave(first, "house-1"), gave(first, "house-5"), gave(fifth, "house-1"), gave(fifth, "house-5")], [true, false, false, true]);
});

test("a player insults another lord's samurai, whose lord favours nobody for it", () => {
  const { world } = campaign(5);
  round(world, { "house-1": { action: "visit", target: "house-5" } });
  assert.ok(!offered(world, "house-1", { action: "usurp" }), "he is below the castle, not in it, and it is not his lord's");
  round(world, { "house-1": { action: "challenge", target: "house-5" } });
  assert.equal(world.affairs.length, 1);
  assert.deepEqual(world.ties.filter(t => t.favor), []);
  const ignored = structuredClone(world);
  answer(ignored); // (the AI's choice for a player who is late)
  answer(world, true);
  const request = nextFight(world, () => false);
  assert.ok(settle(world, { ...request, winner: "house-5", participants: request.participants.map(({ household, character }) =>
    ({ household, character, fate: household === "house-1" ? "fell" as const : "survived" as const, wounds: 0 })) }));
  assert.deepEqual([world.households["house-1"].character, head(world, "house-1").at, peers(world, "house-1")], ["house-1-2", "estate-1", all.slice(0, 4)]);
});

test("in a raid on a neighbour, players may help whoever they like, and the AI its lord's samurai only", () => {
  const { world } = campaign(6);
  round(world, { "house-1": { action: "visit", target: "house-5" } });
  round(world, { "house-1": { action: "raid", target: "house-5" } });
  const war = warOf(world)!;
  assert.deepEqual([war.target, unasked(world)], ["house-5", ["house-2", "house-3", "house-4", "house-6"]]);
  for (const h of ["house-2", "house-3"]) stand(world, h, "away");
  stand(world, "house-4", "defense");
  stand(world, "house-6", "assault");
  assert.equal(warOf(world)!.stage, "battle");

  // Any player may join any raid, even an AI's on the AI under another lord.
  const { world: other } = campaign(5);
  head(other, "house-7").at = gateHome(other, "house-6");
  round(other, { "house-7": { action: "raid", target: "house-6" } });
  assert.deepEqual([warOf(other)!.target, unasked(other)], ["house-6", [...all.slice(0, 4), "house-5"]]);
  for (const h of [...all.slice(0, 4), "house-5"]) stand(other, h, "away");
  assert.ok(all.slice(0, 4).every(h => (other.households[h], !warOf(other)?.lent[h])));
});
const gateHome = (w: World, h: string) => Object.values(w.offices).find(o => o.holder === w.households[h].character)!.seat;

test("a neighbour takes his own lord's place, and the best three of the other players rise with him", () => {
  const { world } = campaign(5);
  assert.ok(!offered(world, "house-5", { action: "visit", target: "lord" }));
  round(world, { "house-5": { action: "visit", target: "lord-2" } });
  round(world, { "house-5": { action: "usurp" } });
  assert.deepEqual([warOf(world)!.target, unasked(world), due(world)], ["lord-2", all.slice(0, 4), false]);
  for (const h of unasked(world)) stand(world, h, "away");
  while (warOf(world)) {
    const request = nextFight(world, () => false);
    if (request.setup.kind === "battle") assert.ok(request.setup.forces.some(f => f.owner === "lord-2" && f.troops === 122));
    if (request.setup.kind === "melee") assert.equal(request.setup.lord, "lord-2-1");
    assert.ok(settle(world, { ...request, winner: "assault", participants: request.participants.map(({ household, character }) =>
      ({ household, character, fate: household === "lord-2" ? "fell" as const : "survived" as const, wounds: 0 })) }));
  }
  assert.deepEqual([world.tier, world.offices["lord-2"].holder, lordly(world).length], [2, "house-5-1", 4]);
  assert.ok(lordly(world).every(h => world.households[h].player));
  const [left] = all.slice(0, 5).filter(h => !lordly(world).includes(h));
  assert.equal(world.offices[Object.values(world.offices).find(o => o.holder === left + "-1")!.under!].holder, "house-5-1", "the fifth serves the first");
  assert.deepEqual(world.ties.filter(t => t.favor && !peers(world, t.from).includes(t.to)), []);
});
const lordly = (w: World) => Object.values(w.offices).filter(o => o.title === "lord").map(o => w.characters[o.holder].household);

test("sixteen households go on by themselves after their lords' reign", () => {
  const { world, ids } = campaign(16);
  for (const h of all) release(world, ids[h]);
  for (let i = 0; i < 220; i++) resolve(world);
  assert.deepEqual([world.over, world.round, world.affairs, peers(world).length, lordly(world).length], [false, 220, [], 16, 4]);
  assert.equal(world.settled.length > 0 && Object.values(world.characters).filter(c => c.died === 180 && c.household.startsWith("lord")).length, 4);
  for (const { from, to, favor } of world.ties) if (favor) assert.ok(peers(world, from).includes(to), from + " and " + to);
});

const skip = !existsSync("OpenSamurai-data/RP.CAT") && "needs the game's files";
test("on the map: to a house below a castle, from there to the next one, and an AI who does so too", { skip }, async () => {
  const roads = (await provinceMaps("OpenSamurai-data", "Omi", 21))[3], { world } = campaign(5), at = (h: string) => position(world, roads, h);
  assert.deepEqual([at("house-5"), gateOf(world, "house-5")], [seatOf(roads, "lord-2"), "lord-2"]);
  const visit = (target: string): Order => ({ action: "visit", target });
  for (const cell of route(roads, at("house-1"), at("house-5"))) {
    assert.ok(!offered(world, "house-1", visit("house-5"), roads));
    assert.ok(walk(world, roads, "house-1", at("house-1"), cell, { mode: head(world, "house-1").walk ? undefined : "alone" }));
  }
  const open = peers(world).filter(h => offered(world, "house-1", visit(h), roads));
  assert.deepEqual([open, offered(world, "house-1", visit("lord-2"), roads)], [all.slice(4, 8), false]);
  round(world, { "house-1": visit("house-6") }, roads);
  assert.deepEqual([head(world, "house-1").at, head(world, "house-1").walk], ["estate-6", undefined]);
  assert.ok(offered(world, "house-1", visit("house-5"), roads) && !offered(world, "house-1", visit("house-6"), roads) && !offered(world, "house-1", visit("house-2"), roads));
  round(world, { "house-1": visit("house-5"), "house-7": visit("house-8") }, roads);
  assert.deepEqual([head(world, "house-1").at, head(world, "house-7").at, head(world, "house-7").walk], ["estate-5", "estate-8", undefined]);
  assert.ok(offered(world, "house-1", { action: "challenge", target: "house-5" }, roads));
  assert.ok(near(at("house-1"), at("house-5")));
});

test("the fifth player is shown the next castle before he chooses, the others once he has, and a restart keeps it", { skip }, async () => {
  const maps = await provinceMaps("OpenSamurai-data", "Omi", 21), { world, keys } = campaign(4), file = join(mkdtempSync(join(tmpdir(), "opensamurai-")), "five.json");
  const start = () => campaignRoom(openStore(file), () => world, () => { throw new Error("no game"); }, { turn: 60_000, answer: 60_000, grace: 60_000 }, undefined, maps);
  const enter = (room: ReturnType<typeof start>) => {
    const replies: CampaignReply[] = [], seat = room.join({ readyState: WebSocket.OPEN, send(data: string) { replies.push(JSON.parse(data)); }, close() {} } as unknown as WebSocket, { type: "join" });
    assert.ok(typeof seat !== "string");
    const last = <T extends CampaignReply["type"]>(type: T) => replies.filter(r => r.type === type).at(-1) as Extract<CampaignReply, { type: T }>;
    return { seat, replies, last, gates: () => last("province").gates.length, maps: () => replies.filter(r => r.type === "province").length };
  };
  let room = start();
  const a = enter(room), e = enter(room), f = enter(room);
  a.seat.receive({ type: "return", credential: keys[0] });
  assert.deepEqual([a.gates(), e.gates()], [5, 6]);
  e.seat.receive({ type: "claim", name: "Emi", household: "house-5" });
  f.seat.receive({ type: "claim", name: "Fumi", household: "house-5" });
  assert.match(f.last("refused").message, /just taken over/);
  assert.deepEqual([a.gates(), e.gates(), e.maps(), e.last("state").own!.household, a.last("state").lords.length], [6, 6, 1, "house-5", 2]);
  // Every state a page gets is for the map it has by then.
  let gates = 0;
  for (const r of a.replies) if (r.type === "province") gates = r.gates.length; else if (r.type === "state") assert.equal(r.lords.length + 4, gates);
  room.close();
  room = start();
  const back = enter(room);
  back.seat.receive({ type: "return", credential: e.last("welcome").credential });
  assert.deepEqual([back.gates(), back.last("state").own!.household], [6, "house-5"]);
  room.close();
});
