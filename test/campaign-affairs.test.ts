// Several challenges and wars of one round at once: who waits for whom, that the order in which they end changes nothing, and their rooms.
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { WebSocket } from "ws";
import { campaignRoom, type CampaignRoom, type Times } from "../scripts/campaign/campaign-room.ts";
import { openStore } from "../scripts/campaign/save.ts";
import { answer, challengeOf, claim, createWorld, due, nextFight, order, peers, resolve, settle, stand, unasked, view, warOf } from "../scripts/campaign/world.ts";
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
  assert.ok(!due(world), "house-4 has a fight before its turn");
  const ends = [[1, 2], [2, 1]].map(actions => {
    const w: World = structuredClone(world), requests = [1, 2].map(a => nextFight(w, nobody, a));
    for (const a of actions) {
      assert.equal(w.round, 1);
      const result = a === 1 ? ended(requests[0], "house-3", { "house-4": "fell" }) : ended(requests[1], "house-2", { "house-1": "surrendered" });
      assert.ok(settle(w, result));
      assert.ok(!settle(w, result), "once only");
    }
    assert.ok(due(w));
    resolve(w);
    assert.deepEqual([w.round, w.affairs, w.resolving, w.settled.map(s => s.action)], [2, [], undefined, actions]);
    return w;
  });
  for (const what of ["characters", "households", "offices"] as const) assert.deepEqual(ends[0][what], ends[1][what]);
  const ties = (w: World) => [...w.ties].sort((a, b) => (a.from + a.to).localeCompare(b.from + b.to));
  assert.deepEqual(ties(ends[0]), ties(ends[1]));
});

test("whoever goes to somebody who has a fight waits for its end", () => {
  const { world } = begun({ "house-1": "house-2", "house-3": "house-2" }, { "house-1": insult("house-2"), "house-3": insult("house-2"), "house-4": { action: "recruit" } });
  assert.deepEqual([world.affairs.map(a => a.action), world.resolving!.left], [[1], ["house-1"]], "house-4 has had its turn");
  assert.equal(challengeOf(world)!.challenger, "house-3");
  resolve(world);
  assert.equal(world.affairs.length, 1);
  answer(world, false);
  assert.ok(due(world));
  resolve(world);
  assert.deepEqual([challengeOf(world)!.challenger, challengeOf(world)!.action, world.round], ["house-1", 2, 1]);
});

test("whoever has a fight is not asked for help in a raid, and whoever is asked fights his own battles once he has chosen", () => {
  const raid: Order = { action: "raid", target: "house-2" }, rides = { "house-1": "house-2", "house-3": "house-4" };
  const { world, ids } = begun(rides, { "house-1": raid, "house-3": insult("house-4") });
  assert.deepEqual([unasked(world), warOf(world)!.stage, warOf(world)!.busy!.sort()], [[], "battle", ["house-3", "house-4"]]);
  assert.equal(view(world, ids["house-4"], () => true, nobody, null).own!.insulted!.by, "house-3");

  // The raid comes first now: all are asked before house-1 can insult anybody.
  const other = begun(rides, { "house-3": { action: "raid", target: "house-4" }, "house-1": insult("house-2") }).world;
  assert.deepEqual([other.affairs.length, unasked(other), other.resolving!.left], [1, ["house-1", "house-2"], ["house-4", "house-1"]]);
  const helps: World = structuredClone(other);
  for (const w of [other, helps]) stand(w, "house-2", "away");
  stand(other, "house-1", "away");
  assert.ok(due(other));
  resolve(other);
  assert.deepEqual(other.affairs.map(a => a.kind), ["raid", "challenge"]);
  stand(helps, "house-1", "defense");
  assert.ok(!due(helps), "he is in the battle himself");
});

test("a guest who was outside when a murder began does not learn of it by walking back in", () => {
  const { world, ids } = begun({ "house-1": "house-2", "house-3": "house-2" }, { "house-1": { action: "assassinate", target: "house-2" } }, w => {
    // (only an AI's house has guests who may take part)
    delete w.households["house-2"].player;
    head(w, "house-3").walk = { cell: 0 };
  });
  assert.deepEqual([warOf(world)!.kind, warOf(world)!.stage, unasked(world)], ["murder", "melee", []]);
  delete head(world, "house-3").walk;
  const seen = view(world, ids["house-3"], () => true, nobody, null);
  assert.deepEqual([seen.war!.target, seen.war!.aggressor, seen.war!.leader, seen.own!.asked], ["house-2", undefined, undefined, undefined]);
});

test("nothing goes on beside the fight for the castle", () => {
  const world = createWorld("w", 21, "Omi");
  for (const h of four) claim(world, "P" + h.at(-1), h);
  for (const h of four) order(world, h, h === "house-2" ? { action: "visit", target: "lord" } : { action: "rest" });
  resolve(world);
  head(world, "house-2").travelMode = "troops";
  for (const h of four) order(world, h, h === "house-2" ? { action: "usurp" } : { action: "rest" });
  resolve(world);
  for (const h of ["house-1", "house-3", "house-4"]) stand(world, h, "away");
  assert.deepEqual([warOf(world)!.stage, world.resolving!.left, due(world)], ["battle", ["house-3", "house-4", "house-1"], false]);
});

// With connections.
const open: CampaignRoom[] = [], dir = mkdtempSync(join(tmpdir(), "opensamurai-"));
after(() => { for (const room of open) room.close(); });
function host(file: string, world: World, more: Partial<Times> = {}) {
  const room = campaignRoom(openStore(join(dir, file + ".json")), () => world, () => game!, { turn: 60_000, answer: 60_000, grace: 60_000, ...more });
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
  assert.deepEqual([c.now.phase, pages[2].now.own!.fight, pages[0].now.round, pages[0].now.challenge!.action], ["fight", "1.0", 1, 1]);

  for (const p of [...pages, a, b, c]) p.leave();
  room.close();
  room = host("pair", world);
  pages = keys.map(k => enter(room, k));
  [c, d] = keys.slice(2).map(k => fighter(room, k));
  assert.deepEqual([c.now.id.action, c.now.id.attempt, pages[0].now.elsewhere], ["1", 1, []]);
  for (const f of [c, d]) f.send("ready");
  await until(() => c.now.phase === "fight", "the duel again");
  d.send("surrender");
  await until(() => pages[0].now.round === 2, "the next round");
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
    assert.equal(pages[0].now.round, 1);
    end();
    if (n < 2) await until(() => pages.filter(p => p.now.own!.fight).length === 4 - 2 * n, "the end of one", 45000);
  }
  await until(() => pages.every(p => p.now.round === 2), "the next round", 45000);
  const news = pages[0].now.news;
  assert.deepEqual(news.filter(n => n.kind === "duelled" || n.kind === "fought").map(n => [n.household, "won" in n && n.won]).sort(), [["house-1", false], ["house-3", false], ["house-5", true]]);
}))));
