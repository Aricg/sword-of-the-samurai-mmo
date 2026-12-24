// Fights that others travel to and join while they are under way: where they are, who can come into them, on which side, and what it brings him.
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join as path } from "node:path";
import { after, test } from "node:test";
import { WebSocket } from "ws";
import { campaignRoom, type CampaignRoom } from "../scripts/campaign/campaign-room.ts";
import { plan } from "../scripts/campaign/encounter.ts";
import { provinceMaps } from "../scripts/campaign/map.ts";
import { openStore } from "../scripts/campaign/save.ts";
import { claim, createWorld, decline, face, join, joinable, nextFight, order, resolve, settle, spotOf, view, warOf } from "../scripts/campaign/world.ts";
import type { Seat } from "../scripts/play-server.ts";
import type { EncounterRequest, EncounterResult, Fate } from "../src/campaign/encounter.ts";
import type { EncounterState } from "../src/campaign/protocol.ts";
import { canStep, gateAt, seatOf, type ProvinceMap } from "../src/campaign/travel.ts";
import type { CampaignView, Encounter, Order, World } from "../src/campaign/world.ts";
import { game, skip } from "./melee-run.ts";

const four = ["house-1", "house-2", "house-3", "house-4"], nobody = () => false;
const head = (w: World, h: string) => w.characters[w.households[h].character];
/** Everybody has 60 of everything, and nobody else is moved to help. */
function campaign(players: string[]) {
  const world = createWorld("w", 21, "Omi"), ids: Record<string, string> = {}, keys: Record<string, string> = {};
  for (const h of players) {
    const c = claim(world, "P" + h.at(-1), h);
    assert.ok(typeof c !== "string");
    ids[h] = c.player;
    keys[h] = c.credential;
  }
  for (const h of four) Object.assign(head(world, h), { honor: 60, troops: 60, swordsmanship: 60, generalship: 60, land: 60, temperament: 0 });
  return { world, ids, keys, seen: (h: string) => view(world, ids[h], () => true, nobody, 1) };
}
const at = (world: World, h: string, target: string, travelMode: "troops" | "alone" = "troops") => Object.assign(head(world, h), { at: head(world, target).at, travelMode });
function round(world: World, orders: Record<string, Order>) {
  for (const h of four) order(world, h, orders[h] ?? { action: "rest" });
  resolve(world);
}
const ended = (r: EncounterRequest, winner: string | null, fates: Record<string, Fate> = {}, lost = 0): EncounterResult => ({ ...r, kind: r.setup.kind, winner,
  participants: r.participants.map(({ household, character }) => ({ household, character, fate: fates[household] ?? "survived", wounds: 0 })), ...r.setup.kind === "battle" && { forces: r.setup.forces.map(f => ({ ...f, lost })) } });

test("whoever comes to a raid with his men joins the battle on either side, and leads an army that the AI leads", () => {
  const { world, seen } = campaign(["house-1", "house-2", "house-3"]);
  at(world, "house-1", "house-4");
  round(world, { "house-1": { action: "raid", target: "house-4" } });
  const { action } = warOf(world)!;
  assert.deepEqual([warOf(world)!.stage, spotOf(world, warOf(world)!), seen("house-2").elsewhere[0].at], ["battle", { gate: "house-4" }, { gate: "house-4" }]);
  const request = nextFight(world, nobody);
  // From home he cannot do anything about it, and without his men neither.
  assert.deepEqual([joinable(world, "house-2"), join(world, "house-2", action, "defense"), seen("house-2").own!.asked], [undefined, false, undefined]);
  at(world, "house-2", "house-4", "alone");
  assert.deepEqual([join(world, "house-2", action, "defense"), seen("house-2").own!.barred], [false, { action, why: "men" }]);
  at(world, "house-2", "house-4");
  assert.deepEqual(seen("house-2").own!.asked, { men: 60, reward: 4, shame: 32, owed: 30, sides: ["assault", "defense"], late: true });
  assert.equal(join(world, "house-2", action, "person"), false, "there is nothing to meet anybody in with his own sword");
  const came = join(world, "house-2", action, "defense", true);
  assert.ok(came);
  assert.deepEqual([came.participant.part, came.participant.side, came.force], ["commander", "defense", { owner: "house-2", side: "defense", troops: 60 }]);
  assert.deepEqual([seen("house-2").own!.asked, seen("house-2").own!.fight, seen("house-2").own!.busy], [undefined, action + ".0", true]);
  // Another one only looks on, and is not asked again.
  at(world, "house-3", "house-4");
  assert.ok(seen("house-3").own!.asked);
  decline(world, "house-3", action);
  assert.deepEqual([seen("house-3").own!.asked, join(world, "house-3", action, "assault")], [undefined, false]);

  // The fight has to begin anew: he is in it from the start.
  const again = nextFight(structuredClone(world), nobody);
  plan(again);
  assert.deepEqual(again.participants.map(p => [p.household, p.side, p.part, p.controller.by]), [["house-1", "assault", "commander", "human"], ["house-2", "defense", "commander", "human"], ["house-4", "defense", "ally", "ai"]]);
  // As it went on, with the room's own request, to which he was added.
  request.participants.find(p => p.household === "house-4")!.part = "ally";
  request.participants.push(came.participant);
  assert.ok(request.setup.kind === "battle");
  request.setup.forces.push(came.force!);
  assert.ok(settle(world, ended(request, "defense", {}, 10)));
  assert.deepEqual([head(world, "house-2").honor, head(world, "house-2").troops, head(world, "house-2").generalship, head(world, "house-4").generalship], [64, 50, 64, 60]);
  assert.equal(world.ties.find(t => t.from === "house-2" && t.to === "house-4")!.debt, 30);
});

test("the second place in a melee goes to whoever comes first, at the attacker's side or against him", () => {
  const { world, seen } = campaign(["house-1", "house-2", "house-3"]);
  at(world, "house-1", "house-4");
  round(world, { "house-1": { action: "assassinate", target: "house-4" } });
  const { action } = warOf(world)!;
  nextFight(world, nobody);
  assert.equal(seen("house-2").elsewhere[0].war!.aggressor, undefined);
  for (const h of ["house-2", "house-3"]) at(world, h, "house-4", "alone");
  assert.deepEqual([seen("house-2").war!.aggressor, seen("house-2").own!.asked!.sides], ["house-1", ["assault", "defense"]]);
  const other: World = structuredClone(world);
  const ally = join(world, "house-2", action, "assault"), guards = join(other, "house-2", action, "defense");
  assert.ok(ally && guards);
  assert.deepEqual([ally.participant.part, ally.participant.side, guards.participant.part, guards.participant.side], ["intruder", "assault", "guards", "defense"]);
  assert.deepEqual([join(world, "house-3", action, "assault"), seen("house-3").own!.barred], [false, { action, why: "full" }]);
  for (const w of [world, other]) plan(nextFight(w, nobody));
});

test("nobody comes into a duel", () => {
  const { world, seen } = campaign(["house-1", "house-2", "house-3"]);
  at(world, "house-1", "house-4", "alone");
  round(world, { "house-1": { action: "challenge", target: "house-4" } });
  at(world, "house-3", "house-4");
  const [a] = seen("house-3").elsewhere;
  assert.deepEqual([a.challenge!.stage, a.at], ["duel", { gate: "house-4" }], "but everybody sees where it is");
  assert.deepEqual([joinable(world, "house-3"), seen("house-3").own!.asked, seen("house-3").own!.joins, seen("house-3").own!.barred], [undefined, undefined, undefined, undefined]);
});

/** house-1 has met bandits on the way, at a cell, and fights them. */
function met() {
  const all = campaign(["house-1", "house-2", "house-3"]), { world } = all;
  Object.assign(head(world, "house-1"), { travelMode: "alone", walk: { cell: 105, foe: "bandits" } });
  face(world, "house-1", true, () => true);
  nextFight(world, nobody);
  return { ...all, encounter: world.affairs[0] as Encounter };
}
test("a fight on the road is where the two met, and one more can come to it", () => {
  const { world, seen, encounter } = met(), { action } = encounter;
  assert.deepEqual([encounter.stage, seen("house-2").elsewhere[0].at], ["melee", { cell: 105 }]);
  assert.equal(joinable(world, "house-2"), undefined);
  for (const h of ["house-2", "house-3"]) Object.assign(head(world, h), { travelMode: "alone", walk: { cell: 106 } });
  const { joins } = seen("house-2").own!;
  assert.ok(joins && joins.action === action && joins.gain > 0 && !joins.men);
  const came = join(world, "house-2", action, "assault");
  assert.ok(came && came.participant.part === "fighter");
  assert.deepEqual([encounter.people, seen("house-3").own!.barred!.why], [["house-1", "house-2"], "full"]);
  const request = nextFight(world, nobody);
  plan(request);
  const before = head(world, "house-2").honor;
  settle(world, ended(request, "travellers"));
  assert.ok(head(world, "house-2").honor > before && !world.affairs.length);
});

// With connections and the native programs.
const rooms: CampaignRoom[] = [], dir = mkdtempSync(path(tmpdir(), "opensamurai-"));
after(() => { for (const room of rooms) room.close(); });
function connection(join: (socket: WebSocket) => Seat<any> | string) {
  const messages: any[] = [], socket = { readyState: WebSocket.OPEN as number, bufferedAmount: 0, terminate() {}, close() { this.readyState = WebSocket.CLOSED; },
    send(data: string | Uint8Array, done?: () => void) {
      if (typeof data === "string") messages.push(JSON.parse(data));
      if (done) setTimeout(done, 0);
    } };
  const seat = join(socket as unknown as WebSocket);
  assert.ok(typeof seat !== "string", seat as string);
  return { messages, seat };
}
function enter(room: CampaignRoom, credential: string) {
  const { messages, seat } = connection(s => room.join(s, { type: "join" }));
  seat.receive({ type: "return", credential });
  return { send: (message: object) => seat.receive(message), messages, get now() { return messages.filter(r => r.type === "state").at(-1) as CampaignView; } };
}
function fighter(room: CampaignRoom, credential: string) {
  const { messages, seat } = connection(s => room.fights.join(s, { type: "join", credential }));
  let seq = 0;
  return { battle: () => messages.filter(m => m.type === "battle").at(-1), get now() { return messages.filter(m => m.type === "state").at(-1) as EncounterState; },
    send(action: object) {
      const { id, character } = this.now;
      seat.receive({ type: "input", ...id, character, seq: ++seq, ...action });
    } };
}
async function until(test: () => unknown, what: string, ms = 15000) {
  const limit = Date.now() + ms;
  while (!test()) {
    assert.ok(Date.now() < limit, "timed out: " + what);
    await new Promise(r => setTimeout(r, 10));
  }
}
const host = (file: string, world: World, turn: number, maps?: ProvinceMap[]) => {
  const room = campaignRoom(openStore(path(dir, file + ".json")), () => world, () => game!, { turn, answer: 60_000, grace: 60_000 }, undefined, maps);
  rooms.push(room);
  return room;
};

test("a player marches into a battle that is under way, and commands the men he found there", { skip, timeout: 36000 }, async () => {
  const { world, keys } = campaign(["house-1", "house-2"]);
  at(world, "house-1", "house-4");
  round(world, { "house-1": { action: "raid", target: "house-4" } });
  // (he set out at the head of his men, and is a step from the gate)
  const maps = await provinceMaps("OpenSamurai-data", "Omi", 21), [roads] = maps, gate = seatOf(roads, "house-4"), last = [-1, 1, -20, 20].map(d => gate + d).find(c => canStep(roads, c, gate) && !gateAt(roads, c))!;
  Object.assign(head(world, "house-2"), { travelMode: "troops", walk: { cell: last } });
  const room = host("battle", world, 60_000, maps), a = enter(room, keys["house-1"]), b = enter(room, keys["house-2"]), one = fighter(room, keys["house-1"]);
  await until(() => one.battle(), "the battlefield");
  one.send({ battle: { type: "ready" } });
  await until(() => one.battle().live, "the battle");
  assert.ok(!b.now.own!.asked);
  b.send({ type: "walk", from: last, to: gate, round: b.now.planning });
  assert.ok(b.now.own!.asked!.late && one.battle().live && !a.now.own!.asked);
  b.send({ type: "stand", war: b.now.war!.action, stand: "defense" });
  assert.equal(b.now.own!.fight, a.now.own!.fight);
  const two = fighter(room, keys["house-2"]);
  await until(() => two.battle()?.live && two.battle().frame.troops.length, "his view of it");
  assert.deepEqual([two.now.id.attempt, two.now.phase, two.now.people.filter(p => p.part === "commander").map(p => p.household)], [0, "fight", ["house-1", "house-2"]]);
  const his = () => two.battle().frame.troops.filter((u: { side: string }) => u.side === "A").length, found = his();
  await until(() => his() > found, "his own men");
  two.send({ battle: { type: "withdraw" } });
  await until(() => one.now.result, "its end", 25000);
  assert.equal(one.now.result!.winner, "assault");
  assert.equal(one.now.result!.forces!.length, 3);
});

test("a player comes to another one's fight on the road, and stands beside him in it", { skip, timeout: 30000 }, async () => {
  const { world, keys } = met();
  Object.assign(head(world, "house-2"), { travelMode: "alone", walk: { cell: 106 } });
  const room = host("melee", world, 60_000), a = enter(room, keys["house-1"]), b = enter(room, keys["house-2"]);
  // (before it has begun as well as after it)
  const one = fighter(room, keys["house-1"]);
  one.send({ act: "ready" });
  await until(() => one.now.phase === "fight", "the fight");
  b.send({ type: "face", round: b.now.planning, fight: true, encounter: b.now.own!.joins!.action });
  assert.equal(b.now.own!.fight, a.now.own!.fight);
  const two = fighter(room, keys["house-2"]);
  await until(() => !one.now.paused, "both to be there");
  assert.deepEqual([two.now.phase, two.now.id.attempt, two.now.people.map(p => p.household)], ["fight", world.affairs[0] && one.now.id.attempt, ["house-1", "house-2"]]);
  await new Promise(r => setTimeout(r, 1000));
  two.send({ act: "surrender" });
  one.send({ act: "surrender" });
  await until(() => one.now.result, "its end", 20000);
  assert.deepEqual(one.now.result!.participants.map(p => p.household), ["house-1", "house-2"]);
});
