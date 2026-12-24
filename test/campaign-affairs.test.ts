// Several challenges and wars of one round at once: that the season goes on, when it does not, that the order in which they end changes nothing, and their rooms.
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { WebSocket } from "ws";
import { campaignRoom, type CampaignRoom, type Times } from "../scripts/campaign/campaign-room.ts";
import { openStore } from "../scripts/campaign/save.ts";
import { answer, challengeOf, claim, createWorld, due, elapse, free, heldBy, muster, nextFight, order, pace, peers, resolve, settle, stand, startClock, unasked, view, warOf } from "../scripts/campaign/world.ts";
import type { Seat } from "../scripts/play-server.ts";
import type { EncounterRequest, EncounterResult, Fate } from "../src/campaign/encounter.ts";
import type { EncounterState } from "../src/campaign/protocol.ts";
import type { CampaignView, Order, World } from "../src/campaign/world.ts";
import { game, skip } from "./melee-run.ts";

const four = ["house-1", "house-2", "house-3", "house-4"];
const head = (w: World, h: string) => w.characters[w.households[h].character];
const nobody = () => false;
/** Four players, or more. They ride as `rides` says, and in the round after that (which begins with house-2) do what `deeds` says. */
function begun(rides: Record<string, string>, deeds: Record<string, Order>, between = (_: World) => {}, houses = four) {
  const world = createWorld("w", 21, "Omi"), ids: Record<string, string> = {}, keys: string[] = [];
  for (const h of houses) {
    const c = claim(world, "P" + h.at(-1), h);
    assert.ok(typeof c !== "string");
    ids[h] = c.player;
    keys.push(c.credential);
  }
  for (const h of houses) Object.assign(head(world, h), { honor: 60, troops: 60, swordsmanship: 60, generalship: 60, land: 60, temperament: 0 });
  for (const h of peers(world)) order(world, h, rides[h] ? { action: "visit", target: rides[h] } : { action: "rest" });
  resolve(world);
  for (const h of houses) if (deeds[h]?.action === "raid") head(world, h).travelMode = "troops";
  between(world);
  for (const h of peers(world)) order(world, h, deeds[h] ?? { action: "rest" });
  resolve(world);
  return { world, ids, keys };
}
const insult = (target: string): Order => ({ action: "challenge", target });
/** house-3 insults house-4 (1), then house-1 insults house-2 (2), and all want to fight. */
function duels() {
  const all = begun({ "house-1": "house-2", "house-3": "house-4" }, { "house-1": insult("house-2"), "house-3": insult("house-4") });
  assert.deepEqual(all.world.affairs.map(a => [a.action, a.kind, "target" in a && a.target]), [[1, "challenge", "house-4"], [2, "challenge", "house-2"]]);
  answer(all.world, true, 2);
  answer(all.world, true, 1);
  return all;
}
function ended(r: EncounterRequest, winner: string, fates: Record<string, Fate> = {}): EncounterResult {
  return { ...r, kind: r.setup.kind, winner, participants: r.participants.map(({ household, character }) => ({ household, character, fate: fates[household] ?? "survived", wounds: 1 })) };
}

test("two duels at once end alike whichever ends first, each once only", () => {
  const { world, ids } = duels();
  const seen = view(world, ids["house-1"], () => true, nobody, null);
  assert.deepEqual([seen.challenge!.action, seen.elsewhere.map(a => a.challenge!.action), seen.own!.fight], [2, [1], "2.0"]);
  assert.deepEqual([world.round, world.resolving], [2, undefined], "the season does not wait");
  const ends = [[1, 2], [2, 1]].map(actions => {
    const w: World = structuredClone(world), requests = [1, 2].map(a => nextFight(w, nobody, a));
    for (const a of actions) {
      const result = a === 1 ? ended(requests[0], "house-3", { "house-4": "fell" }) : ended(requests[1], "house-2", { "house-1": "surrendered" });
      assert.ok(settle(w, result));
      assert.ok(!settle(w, result), "once only");
    }
    assert.deepEqual([w.round, w.affairs, w.resolving, w.settled.map(s => s.action)], [2, [], undefined, actions]);
    return w;
  });
  for (const what of ["characters", "households", "offices"] as const) assert.deepEqual(ends[0][what], ends[1][what]);
  const ties = (w: World) => [...w.ties].sort((a, b) => (a.from + a.to).localeCompare(b.from + b.to));
  assert.deepEqual(ties(ends[0]), ties(ends[1]));
});

test("the season goes on beside a fight, and an order for somebody in it waits for the next one", () => {
  const { world, ids } = begun({ "house-1": "house-2", "house-3": "house-2" }, { "house-1": insult("house-2"), "house-3": insult("house-2"), "house-4": { action: "recruit" } });
  const mine = () => view(world, ids["house-1"], () => true, nobody, null).own!;
  assert.deepEqual([world.round, world.resolving, challengeOf(world)!.challenger, world.delayed], [2, undefined, "house-3", ["house-1"]]);
  assert.deepEqual([mine().order, mine().delayed], [insult("house-2"), "house-2"], "and he is told for whom");
  resolve(world);
  assert.deepEqual([world.round, world.affairs.length, mine().delayed], [3, 1, "house-2"]);
  answer(world, false);
  resolve(world);
  assert.deepEqual([challengeOf(world)!.challenger, challengeOf(world)!.action, mine().delayed], ["house-1", 2, undefined]);
  // He can think of something else in the meantime.
  const other = begun({ "house-1": "house-2", "house-3": "house-2" }, { "house-1": insult("house-2"), "house-3": insult("house-2") }).world;
  order(other, "house-1", { action: "home" });
  assert.deepEqual(other.delayed, []);
});

test("only an attack on the house of a player who is in another fight holds the season, and the attacker learns why", () => {
  const { world, ids } = begun({ "house-1": "house-2", "house-3": "house-2" }, { "house-3": insult("house-2"), "house-1": { action: "raid", target: "house-2" } }, w => {
    // (the raider has his turn after the insult)
    w.households["house-1"].player ??= "x";
  });
  const seen = (h: string) => view(world, ids[h], () => true, nobody, null).clock?.held;
  assert.deepEqual([world.round, world.resolving?.left, heldBy(world), due(world)], [1, ["house-1"], { by: "house-1", target: "house-2" }, false]);
  startClock(world, 1000);
  assert.deepEqual(seen("house-1"), { target: "house-2", mine: { action: "raid", target: "house-2" } });
  assert.deepEqual([seen("house-2"), seen("house-4")], [{ target: "house-2" }, { target: "house-2" }], "the others do not learn who or what it is");
  answer(world, false);
  assert.ok(due(world));
  resolve(world);
  assert.deepEqual([warOf(world)!.kind, warOf(world)!.aggressor, warOf(world)!.target, world.round, world.resolving], ["raid", "house-1", "house-2", 2, undefined]);
});

test("the clock runs at its normal pace while anybody fights, and whoever does gets no work done", () => {
  const { world } = duels();
  startClock(world, 1000);
  world.clock!.speed = 4;
  assert.equal(pace(world), 1);
  for (const h of four) world.households[h].estate!.effort = { ...world.households[h].estate!.effort };
  const before = structuredClone(world.households);
  elapse(world, 100);
  assert.equal(world.clock!.elapsed, 100);
  for (const h of four) assert.deepEqual(world.households[h].estate, before[h].estate);
  world.affairs = [];
  elapse(world, 100);
  assert.equal(world.clock!.elapsed, 500);
});

test("whoever is in a fight is not asked for help in a raid, and whoever is asked can still go his way", () => {
  const raid: Order = { action: "raid", target: "house-2" }, rides = { "house-1": "house-2", "house-3": "house-4" };
  const { world, ids } = begun(rides, { "house-1": raid, "house-3": insult("house-4") });
  assert.deepEqual([unasked(world), warOf(world)!.stage, world.affairs.length, world.round], [[], "battle", 2, 2]);
  assert.equal(view(world, ids["house-4"], () => true, nobody, null).own!.insulted!.by, "house-3");

  const near = begun({ "house-1": "house-2", "house-3": "house-2" }, { "house-1": raid }, w => { head(w, "house-3").travelMode = "troops"; }).world;
  assert.deepEqual([unasked(near), free(near, "house-3"), free(near, "house-1"), free(near, "house-2")], [["house-3"], true, false, false]);
  head(near, "house-3").at = "estate-3";
  assert.deepEqual(unasked(near), []);
  muster(near);
  assert.deepEqual([warOf(near)!.stage, warOf(near)!.lent], ["battle", {}]);
});

test("a guest who was outside when a murder began can still go in, and finds out what is going on", () => {
  const { world, ids } = begun({ "house-1": "house-2", "house-3": "house-2" }, { "house-1": { action: "assassinate", target: "house-2" } }, w => {
    // (only an AI's house has guests who may take part)
    delete w.households["house-2"].player;
    head(w, "house-3").walk = { cell: 0 };
  });
  assert.deepEqual([warOf(world)!.kind, warOf(world)!.stage, unasked(world)], ["murder", "melee", []]);
  nextFight(world, nobody);
  const seen = () => view(world, ids["house-3"], () => true, nobody, null);
  assert.deepEqual([seen().war, seen().elsewhere[0].war!.aggressor, seen().own!.asked], [undefined, undefined, undefined]);
  delete head(world, "house-3").walk;
  assert.deepEqual([seen().war!.aggressor, seen().own!.asked!.sides, seen().own!.asked!.late], ["house-1", ["assault", "defense"], true]);
});

test("nothing begins beside the fight for the castle", () => {
  const { world } = begun({ "house-1": "house-3" }, { "house-1": insult("house-3") }, w => { Object.assign(head(w, "house-2"), { at: "castle", travelMode: "troops" }); }, four);
  assert.equal(world.affairs.length, 1);
  answer(world, false);
  for (const h of four) order(world, h, h === "house-2" ? { action: "usurp" } : h === "house-4" ? { action: "visit", target: "house-3" } : { action: "rest" });
  resolve(world);
  assert.deepEqual([warOf(world)!.kind, warOf(world)!.stage, world.affairs.length], ["usurpation", "battle", 1]);
  Object.assign(head(world, "house-1"), { at: head(world, "house-3").at });
  order(world, "house-1", insult("house-3"));
  resolve(world);
  assert.deepEqual([world.affairs.map(a => a.kind), world.delayed], [["usurpation"], ["house-1"]]);
});

// With connections.
const open: CampaignRoom[] = [], dir = mkdtempSync(join(tmpdir(), "opensamurai-"));
after(() => { for (const room of open) room.close(); });
function host(file: string, world: World, more: Partial<Times> = {}) {
  const room = campaignRoom(openStore(join(dir, file + ".json")), () => world, () => game!, { turn: 60_000, answer: 60_000, grace: 60_000, fights: 3, ...more });
  open.push(room);
  return room;
}
function connection(join: (socket: WebSocket) => Seat<any> | string) {
  const messages: any[] = [];
  let seat: Seat<any> | string | undefined;
  const socket = { readyState: WebSocket.OPEN as number, bufferedAmount: 0, terminate() {},
    close() {
      if (this.readyState === WebSocket.CLOSED) return;
      this.readyState = WebSocket.CLOSED;
      if (typeof seat === "object") seat.leave();
    },
    send(data: string | Uint8Array, done?: () => void) {
      if (typeof data === "string") messages.push(JSON.parse(data));
      if (done) setTimeout(done, 0);
    } };
  seat = join(socket as unknown as WebSocket);
  assert.ok(typeof seat !== "string", seat as string);
  return { seat, socket, live: () => messages.some(m => m.type === "battle" && m.live), last: () => messages.filter(m => m.type === "state").at(-1), leave: () => socket.close() };
}
function enter(room: CampaignRoom, credential: string) {
  const { seat, last, leave } = connection(s => room.join(s, { type: "join" }));
  seat.receive({ type: "return", credential });
  return { leave, get now() { return last() as CampaignView; } };
}
function fighter(room: CampaignRoom, credential: string) {
  const { seat, last, live, leave, socket } = connection(s => room.fights.join(s, { type: "join", credential }));
  let { seq } = last();
  return { leave, socket, live, get now() { return last() as EncounterState; },
    send(act: string | { battle: object }) {
      const { id, character } = last();
      seat.receive({ type: "input", ...id, character, seq: ++seq, ...typeof act === "string" ? { act } : act });
    } };
}
async function until(met: () => unknown, what: string, most = 15000) {
  const limit = Date.now() + most;
  while (!met()) {
    assert.ok(Date.now() < limit, "timed out: " + what);
    await new Promise(r => setTimeout(r, 10));
  }
}

test("two duels side by side: each with its own players, pauses and end, and a restart plays the open one again", { skip, timeout: 60000 }, async () => {
  const { world, keys } = duels();
  let room = host("pair", world), pages = keys.map(k => enter(room, k)), [a, b, c, d] = keys.map(k => fighter(room, k));
  assert.deepEqual([a, b, c, d].map(f => [f.now.id.action, f.now.people.map(p => p.household)]),
    [["2", ["house-1", "house-2"]], ["2", ["house-1", "house-2"]], ["1", ["house-3", "house-4"]], ["1", ["house-3", "house-4"]]]);
  for (const f of [a, b, c, d]) f.send("ready");
  await until(() => a.now.phase === "fight" && c.now.phase === "fight", "both duels");
  d.leave();
  assert.deepEqual([c.now.paused, a.now.paused], [true, false]);
  a.send("surrender");
  await until(() => a.now.phase === "over" && !pages[0].now.own!.fight, "the end of one");
  assert.deepEqual([c.now.phase, pages[2].now.own!.fight, pages[0].now.challenge, pages[0].now.elsewhere[0].challenge!.action], ["fight", "1.0", undefined, 1]);

  for (const p of [...pages, a, b, c]) p.leave();
  room.close();
  room = host("pair", world);
  pages = keys.map(k => enter(room, k));
  [c, d] = keys.slice(2).map(k => fighter(room, k));
  assert.deepEqual([c.now.id.action, c.now.id.attempt, pages[0].now.elsewhere.length], ["1", 1, 1]);
  for (const f of [c, d]) f.send("ready");
  await until(() => c.now.phase === "fight", "the duel again");
  d.send("surrender");
  await until(() => !pages[2].now.own!.fight, "the end of the other");
  assert.equal(pages[0].now.news.filter(n => n.kind === "duelled").length, 2);
});

test("a host with room for one fight holds the next one afterwards", { skip, timeout: 60000 }, async () => {
  const { world, keys } = duels(), room = host("queue", world, { fights: 1 }), pages = keys.map(k => enter(room, k));
  assert.deepEqual([pages[0].now.own!.fight, pages[0].now.challenge!.queued, pages[2].now.own!.fight, pages[2].now.challenge!.queued], [undefined, true, "1.0", undefined]);
  const [c, d] = keys.slice(2).map(k => fighter(room, k));
  for (const f of [c, d]) f.send("ready");
  await until(() => c.now.phase === "fight", "the first");
  c.send("surrender");
  await until(() => pages[0].now.own!.fight === "2.0", "the second");
  const a = fighter(room, keys[0]);
  assert.deepEqual([a.now.id.action, a.now.phase], ["2", "gathering"]);
  assert.equal(c.now.phase, "over", "they can still read how theirs ended");
});

test("two duels beside a battle, with six players", { skip, concurrency: 2 }, async t => void await Promise.all(["the battle first", "the battle last"].map(order => t.test(order, { timeout: 60000 }, async () => {
  const six = [...four, "house-5", "house-6"];
  const { world, keys } = begun({ "house-1": "house-2", "house-3": "house-4", "house-5": "house-6" },
    { "house-1": insult("house-2"), "house-3": { action: "raid", target: "house-4" }, "house-5": insult("house-6") }, undefined, six);
  // (whoever comes first may be asked about the raid, and chooses to stay out of it)
  for (let i = 0; i < 9 && world.affairs.length < 3; i++) {
    for (const h of unasked(world)) stand(world, h, "away");
    resolve(world);
  }
  assert.deepEqual(world.affairs.map(a => [a.kind, "target" in a && a.target]).sort(), [["challenge", "house-2"], ["challenge", "house-6"], ["raid", "house-4"]]);
  for (const a of [...world.affairs]) if (a.kind === "challenge") answer(world, true, a.action);
  const file = "six " + order;
  let room = host(file, world), pages = keys.map(k => enter(room, k)), all = keys.map(k => fighter(room, k));
  const battle = (type: string) => ({ battle: { type } }), kinds = () => all.map(f => f.now.kind);
  assert.deepEqual(kinds(), ["duel", "duel", "battle", "battle", "duel", "duel"]);
  for (const f of all) assert.equal(f.now.people.filter(p => p.player).length, 2, "each sees his own fight only");
  const begin = async () => {
    for (const [i, f] of all.entries()) f.send(i === 2 || i === 3 ? battle("ready") : "ready");
    await until(() => all.every(f => f.now.phase === "fight") && all[2].live(), "all three");
  };
  await begin();
  // One player drops out: only his own fight waits. Then the host goes down with all of them under way.
  all[4].leave();
  assert.deepEqual(all.map(f => f.now.paused).slice(0, 4).concat(all[5].now.paused), [false, false, false, false, true]);
  for (const p of [...pages, ...all.filter((_, i) => i !== 4)]) p.leave();
  room.close();
  room = host(file, world);
  pages = keys.map(k => enter(room, k));
  all = keys.map(k => fighter(room, k));
  assert.deepEqual([kinds(), all.map(f => f.now.id.attempt)], [["duel", "duel", "battle", "battle", "duel", "duel"], [1, 1, 1, 1, 1, 1]]);
  await begin();
  const ends = [() => all[2].send(battle("withdraw")), () => all[0].send("surrender"), () => all[5].send("surrender")];
  for (const [n, end] of (order === "the battle first" ? ends : ends.reverse()).entries()) {
    end();
    if (n < 2) await until(() => pages.filter(p => p.now.own!.fight).length === 4 - 2 * n, "the end of one", 45000);
  }
  await until(() => !pages.some(p => p.now.own!.fight), "the end of all", 45000);
  const news = pages[0].now.news;
  assert.deepEqual(news.filter(n => n.kind === "duelled" || n.kind === "fought").map(n => [n.household, "won" in n && n.won]).sort(), [["house-1", false], ["house-3", false], ["house-5", true]]);
}))));
