// The fight for the lord's castle: who can take which part, what each step does to each career, and a host that restarts in between.
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { WebSocket } from "ws";
import { campaignRoom, validCampaignMessage, type CampaignRoom, type Times } from "../scripts/campaign/campaign-room.ts";
import { plan } from "../scripts/campaign/encounter.ts";
import { openStore } from "../scripts/campaign/save.ts";
import { callOff, claim, createWorld, decideUnseen, nextFight, open, order, release, resolve, settle, stand, unasked, unseen, view, warOf } from "../scripts/campaign/world.ts";
import type { Seat } from "../scripts/play-server.ts";
import type { EncounterRequest, EncounterResult, Fate } from "../src/campaign/encounter.ts";
import type { EncounterState } from "../src/campaign/protocol.ts";
import type { CampaignReply, CampaignView, Order, Stand, World } from "../src/campaign/world.ts";
import { game, skip } from "./melee-run.ts";

const houses = ["house-1", "house-2", "house-3", "house-4"];
const head = (w: World, h: string) => w.characters[w.households[h].character];
const nobody = () => false;
/** house-1 marches on the castle. Everybody has 60 of everything and an even temper. */
function risen(players = houses) {
  const world = createWorld("w", 21, "Omi"), ids: Record<string, string> = {};
  for (const h of players) {
    const c = claim(world, "P" + h.at(-1), h);
    assert.ok(typeof c !== "string");
    ids[h] = c.player;
  }
  for (const h of houses) Object.assign(head(world, h), { honor: 60, troops: 60, swordsmanship: 60, generalship: 60, land: 60, temperament: 0 });
  const all = (first: Order) => {
    for (const h of houses) order(world, h, h === "house-1" ? first : { action: "rest" });
    resolve(world);
  };
  assert.ok(!open(world, "house-1", { action: "usurp" }));
  all({ action: "visit", target: "lord" });
  head(world, "house-1").travelMode = "troops";
  assert.ok(open(world, "house-1", { action: "usurp" }) && !open(world, "house-1", { action: "visit", target: "lord" }) && !open(world, "house-1", { action: "recruit" }));
  // (the other players have come to the castle at the head of their men)
  for (const h of players) Object.assign(head(world, h), { at: "castle", travelMode: "troops" });
  all({ action: "usurp" });
  return { world, ids };
}
function choose(world: World, stands: Record<string, Stand>) { for (const [h, s] of Object.entries(stands)) stand(world, h, s); }
/** `fates` by household, survived with no wounds if not named. */
function ended(r: EncounterRequest, winner: string | null, fates: Record<string, [Fate, number]> = {}, lost = 0): EncounterResult {
  return { ...r, kind: r.setup.kind, winner, participants: r.participants.map(({ household, character }) => {
    const [fate, wounds] = fates[household] ?? ["survived", 0];
    return { household, character, fate, wounds };
  }), ...r.setup.kind === "battle" && { forces: r.setup.forces.map(f => ({ ...f, lost })) } };
}
const parts = (r: EncounterRequest) => r.participants.map(p => [p.household, p.side, p.part, p.controller.by]);
function step(world: World, winner: string | null, fates?: Record<string, [Fate, number]>, lost?: number) {
  const request = nextFight(world, nobody);
  plan(request); // (throws if the programs cannot play it)
  const result = ended(request, winner, fates, lost);
  assert.ok(settle(world, result));
  assert.ok(!settle(world, result), "once only");
  return request;
}
const news = (w: World, kind: string) => w.news.filter(n => n.kind === kind);

test("everyone chooses in private, and then the armies meet", () => {
  const { world, ids } = risen();
  const seen = (h?: string) => view(world, h && ids[h], () => true, nobody, 1);
  assert.deepEqual([world.round, unasked(world), seen("house-1").own!.asked], [2, houses.slice(1), undefined]);
  assert.deepEqual(seen("house-2").own!.asked, { men: 60, reward: 4, shame: 32, owed: 30, sides: ["assault", "defense", "person"] });
  stand(world, "house-2", "assault");
  assert.deepEqual([seen("house-3").war!.stands, seen("house-2").own!.asked], [{}, undefined]);
  assert.ok(!news(world, "sided").length);
  assert.match(release(world, ids["house-2"]) as string, /fighting/);
  choose(world, { "house-3": "defense", "house-4": "away" });
  assert.deepEqual([warOf(world)!.stage, warOf(world)!.lent, seen().war!.stands["house-3"]], ["battle", { "house-2": 60, "house-3": 60 }, "defense"]);
  order(world, "house-4", { action: "home" });
  assert.equal(seen("house-4").planning, 2);
  assert.match(JSON.stringify(seen("house-4").own!.order), /home/);

  const request = nextFight(world, nobody);
  assert.deepEqual(parts(request), [["house-1", "assault", "commander", "human"], ["house-2", "assault", "ally", "human"], ["house-3", "defense", "commander", "human"]]);
  assert.ok(request.setup.kind === "battle" && request.setup.castle && request.setup.forces.map(f => f.owner + f.troops).join() === "house-160,lord122,house-260,house-360");
  assert.deepEqual([seen("house-1").own!.fight, seen("house-3").own!.fight, seen("house-4").own!.fight], ["1.0", "1.0", undefined]);
  // Without a player who defends him the lord leads his men himself, and a late one's are led by nobody else.
  const gone = nextFight(structuredClone(world), p => p === ids["house-3"]);
  assert.deepEqual(parts(gone).slice(2), [["lord", "defense", "commander", "ai"], ["house-3", "defense", "ally", "ai"]]);
});

test("with an ally and a defender: battle, castle, duel, and the reign ends", () => {
  const { world, ids } = risen();
  choose(world, { "house-2": "assault", "house-3": "defense", "house-4": "away" });
  step(world, "assault", {}, 10);
  const changed = (h: string) => [head(world, h).troops, head(world, h).generalship];
  assert.deepEqual(houses.map(changed), [[50, 64], [50, 60], [50, 56], [60, 60]]);
  assert.equal(head(world, "lord").troops, 122);
  // A restart between steps, and before the result of the one under way.
  let copy: World = JSON.parse(JSON.stringify(world));
  const first = nextFight(copy, nobody), second = nextFight(copy, nobody);
  assert.deepEqual([first.step, first.attempt, second.attempt, second.seed], [1, 0, 1, first.seed]);
  assert.ok(!settle(copy, ended(first, "assault")));
  assert.deepEqual(parts(step(world, "assault", { "house-1": ["survived", 1] })), [["house-1", "assault", "intruder", "human"], ["house-2", "assault", "intruder", "human"]]);
  const duel = step(world, "assault", { "house-1": ["survived", 3], lord: ["fell", 4] });
  assert.deepEqual([parts(duel), duel.participants.map(p => !!p.wounded)], [[["house-1", "assault", "fighter", "human"], ["lord", "defense", "fighter", "ai"]], [true, false]]);
  assert.deepEqual([world.over, world.tier, warOf(world), world.characters["lord-1"].died, world.offices.lord.holder], [false, 2, undefined, 2, "house-1-1"]);
  assert.equal(world.ties.find(t => t.from === "house-2" && t.to === "house-1")!.debt, 30);
  const end = view(world, ids["house-4"], () => true, nobody, null);
  assert.deepEqual(end.households.map(h => h.rank).sort(), [1, 2, 3, 4]);
  assert.deepEqual(world.settled.map(s => [s.action, s.step, s.winner]), [[1, 0, "assault"], [1, 1, "assault"], [1, 2, "assault"]]);
});

test("a failure anywhere costs the aggressor his life, his allies their honor, and serves the lord's men", () => {
  for (const at of [0, 1, 2]) for (const fate of ["survived", "fell", "withdrew", "surrendered"] as Fate[]) {
    if (!at && fate === "fell") continue;
    const { world } = risen();
    choose(world, { "house-2": "assault", "house-3": "defense", "house-4": "away" });
    for (let i = 0; i < at; i++) step(world, "assault");
    step(world, fate === "survived" ? null : "defense", { "house-1": [fate, 0] });
    assert.equal(warOf(world), undefined);
    assert.deepEqual(houses.map(h => world.households[h].character), ["house-1-2", "house-2-1", "house-3-1", "house-4-1"], at + fate);
    assert.deepEqual(houses.slice(1).map(h => head(world, h).honor), [28, 64, 60]);
    assert.equal(news(world, "executed").length, +(fate !== "fell"));
    // (he dies without an heir, and his player's game is over)
    assert.ok(!world.over && world.households["house-1"].player === undefined && !Object.values(world.players).some(p => p.name === "P1") && news(world, "ended").length === 1, at + fate);
    assert.equal(world.round, 2);
  }
});

test("an ally can go on alone, give up or fall without ending it for the others", () => {
  const { world } = risen();
  choose(world, { "house-2": "assault", "house-3": "assault", "house-4": "defense" });
  step(world, "assault");
  // house-2 gives up: the same step again, with house-3.
  step(world, null, { "house-2": ["surrendered", 0] });
  assert.deepEqual([warOf(world)!.stage, warOf(world)!.stands["house-2"], head(world, "house-2").honor], ["melee", "away", 28]);
  // The usurper falls in the castle, and house-3 reaches the lord wounded.
  const again = step(world, "assault", { "house-1": ["fell", 2], "house-3": ["survived", 1] });
  assert.deepEqual([again.attempt, parts(again)[1][0], warOf(world)!.leader, world.households["house-1"].character], [2, "house-3", "house-3", "house-1-2"]);
  const duel = step(world, "assault", { lord: ["fell", 4] });
  assert.ok(duel.participants[0].household === "house-3" && duel.participants[0].wounded);
  assert.equal(world.offices.lord.holder, "house-3-1");

  const other = risen().world;
  choose(other, { "house-2": "assault", "house-3": "away", "house-4": "defense" });
  step(other, "assault");
  step(other, "assault", { "house-2": ["fell", 2] });
  assert.deepEqual([warOf(other)!.leader, warOf(other)!.stands["house-2"], other.households["house-2"].character], ["house-1", "away", "house-2-2"]);
  // Both fall in the duel: the first of the others is lord. (house-1 and house-2 died without heirs, their players' games are over, and the
  // first is nobody's: the province goes on as it was.)
  step(other, null, { "house-1": ["fell", 4], lord: ["fell", 4] });
  assert.deepEqual([other.over, other.tier, other.households["house-1"].character, other.news.filter(n => n.kind === "inherited").length], [false, 1, "house-1-2", 1]);
});

test("without allies a defender directs the castle's guards, and AI households take sides of their own", () => {
  const { world } = risen(["house-1", "house-3"]);
  Object.assign(head(world, "house-2"), { temperament: 1, honor: 70 });
  Object.assign(head(world, "house-4"), { temperament: 1, honor: 40 });
  stand(world, "house-3", "defense");
  assert.deepEqual(warOf(world)!.stands, { "house-2": "defense", "house-3": "defense", "house-4": "assault" });
  step(world, "assault");
  // (a player's part goes before an AI's)
  assert.deepEqual(parts(step(world, "assault"))[1], ["house-3", "defense", "guards", "human"]);
  const alone = risen(["house-1"]).world;
  assert.deepEqual([warOf(alone)!.stage, Object.values(warOf(alone)!.stands)], ["battle", ["away", "away", "away"]]);
  step(alone, "assault");
  assert.equal(nextFight(alone, nobody).participants.length, 1);
  callOff(alone);
  assert.ok(!warOf(alone) && head(alone, "house-1").at === "estate-1");
  for (const bad of [{ type: "stand", war: 1, stand: "x" }, { type: "stand", stand: "away" }, { type: "order", round: 0, order: { action: "usurp", target: "lord" } }])
    assert.ok(!validCampaignMessage(bad));
});

test("a defender can meet the usurper himself, at the risk of his life", () => {
  const at = (people: string[] = [], allies: string[] = []) => {
    const { world, ids } = risen();
    for (const h of houses.slice(1)) stand(world, h, allies.includes(h) ? "assault" : "defense", people.includes(h));
    step(world, "assault");
    return { world, ids };
  };
  const cast = (world: World) => parts(nextFight(structuredClone(world), nobody)).slice(1).map(p => p[0] + " " + p[2]);
  assert.deepEqual(cast(at().world), ["house-3 guards"]);  // (house-2 has lost the battle)
  assert.deepEqual(cast(at(["house-3"]).world), ["house-3 defender"], "before one who directs the guards");
  assert.deepEqual(cast(at(["house-3", "house-4"], ["house-2", "house-4"]).world), ["house-2 intruder"], "after an ally");
  // Without his player the AI fights in nobody's name: another defender takes the place.
  const { world, ids } = at(["house-3"]);
  const late = nextFight(structuredClone(world), p => p === ids["house-3"]);
  assert.deepEqual(parts(late)[1].slice(0, 3), ["house-4", "defense", "guards"]);

  // He gives up: the same step again without him.
  const other = at(["house-3"]).world;
  step(other, "assault", { "house-3": ["surrendered", 0] });
  assert.deepEqual([warOf(other)!.stage, warOf(other)!.attempts, warOf(other)!.stands["house-3"], head(other, "house-3").honor, cast(other)], ["melee", 2, "away", 28, ["house-4 guards"]]);
  // He falls, and the usurper goes on to the lord.
  step(world, "assault", { "house-1": ["survived", 1], "house-3": ["fell", 2] });
  assert.deepEqual([warOf(world)!.stage, warOf(world)!.leader, warOf(world)!.wounded, world.households["house-3"].character, world.households["house-3"].player], ["duel", "house-1", ["house-1"], "house-3-2", undefined]);
  step(world, "defense", { "house-1": ["fell", 4] });
  assert.deepEqual([head(world, "house-2").honor, warOf(world)], [64, undefined]);
  // He holds the castle, or both fall.
  for (const fate of ["survived", "fell"] as Fate[]) {
    const { world } = at(["house-3"]);
    step(world, "defense", { "house-1": ["fell", 2], "house-3": [fate, 2] });
    assert.deepEqual([warOf(world), world.households["house-1"].character, world.households["house-3"].character], [undefined, "house-1-2", fate === "fell" ? "house-3-2" : "house-3-1"]);
    if (fate === "survived") assert.equal(head(world, "house-3").honor, 64);
  }
  assert.ok(validCampaignMessage({ type: "stand", war: 1, stand: "defense", inPerson: true }) && !validCampaignMessage({ type: "stand", war: 1, stand: "defense", inPerson: 1 }));
});

test("what no player has a hand in is decided at once, by dice", () => {
  const ends = { victor: 0, battle: 0, melee: 0, duel: 0 };
  for (let seed = 0; seed < 200; seed++) {
    const { world, ids } = risen(["house-1", "house-2"]);
    world.seed = seed;
    Object.assign(head(world, "house-1"), { troops: 128, generalship: 120, swordsmanship: 120 });
    stand(world, "house-2", "assault");
    const away = (p: string) => p === ids["house-1"];
    // (a player who helps one who is away commands his army)
    assert.deepEqual([unseen(world, nobody), unseen(world, away)], [false, false]);
    let steps = 0, stage = warOf(world)!.stage;
    while (warOf(world)) {
      stage = warOf(world)!.stage;
      assert.equal(unseen(world, away), stage === "duel" && warOf(world)!.leader === "house-1");
      decideUnseen(world);
      steps++;
    }
    assert.ok(steps <= 3 && houses.every(h => head(world, h).troops >= 1 && head(world, h).troops <= 128));
    if (world.tier === 2) ends.victor++;
    else ends[stage as "duel"]++;
  }
  assert.ok(Object.values(ends).every(n => n > 10), JSON.stringify(ends));
});

// With connections and the native programs.
const rooms: CampaignRoom[] = [], dir = mkdtempSync(join(tmpdir(), "opensamurai-"));
after(() => { for (const room of rooms) room.close(); });
function host(file: string, times: Times) {
  const room = campaignRoom(openStore(join(dir, file + ".json")), () => { throw new Error("no file"); }, () => game!, times);
  rooms.push(room);
  return room;
}
function connection(join: (socket: WebSocket) => Seat<any> | string) {
  const messages: any[] = [], socket = { readyState: WebSocket.OPEN as number, bufferedAmount: 0, terminate() {}, close() { this.readyState = WebSocket.CLOSED; },
    send(data: string | Uint8Array, done?: () => void) {
      if (typeof data === "string") messages.push(JSON.parse(data));
      if (done) setTimeout(done, 0);
    } };
  const seat = join(socket as unknown as WebSocket);
  assert.ok(typeof seat !== "string", seat as string);
  return { messages, seat, leave() {
    socket.readyState = WebSocket.CLOSED;
    seat.leave();
  } };
}
function enter(room: CampaignRoom, credential: string) {
  const { messages, seat, leave } = connection(s => room.join(s, { type: "join" }));
  seat.receive({ type: "return", credential });
  return { leave, seat, get now() { return messages.filter((r: CampaignReply) => r.type === "state").at(-1) as CampaignView; } };
}
function fighter(room: CampaignRoom, credential: string) {
  const { messages, seat, leave } = connection(s => room.fights.join(s, { type: "join", credential }));
  let seq = 0;
  return { leave, battle: () => messages.filter(m => m.type === "battle").at(-1), get now() { return messages.filter(m => m.type === "state").at(-1) as EncounterState; },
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
/** Saved as the insult to the lord was about to be answered: two players, the usurper and a defender. */
function begun(file: string) {
  const world = createWorld(file, 42, "Omi"), keys: string[] = [];
  for (const h of ["house-1", "house-2"]) {
    const c = claim(world, h, h);
    assert.ok(typeof c !== "string");
    keys.push(c.credential);
  }
  for (const h of houses) Object.assign(head(world, h), { honor: 60, troops: 60, temperament: 0 });
  for (const h of ["house-1", "house-2"]) Object.assign(head(world, h), { at: "castle", travelMode: "troops" });
  order(world, "house-1", { action: "usurp" });
  order(world, "house-2", { action: "rest" });
  resolve(world);
  writeFileSync(join(dir, file + ".json"), JSON.stringify(world));
  return keys;
}

test("battle, castle and duel between two players, with a restart between the steps", { skip, timeout: 60000 }, async () => {
  const keys = begun("chain"), times = { turn: 60_000, answer: 60_000, grace: 60_000 };
  let room = host("chain", times), [a, b] = keys.map(k => enter(room, k));
  assert.ok(b.now.own!.asked && !a.now.own!.asked && a.now.answer! > 0);
  b.seat.receive({ type: "stand", war: 9, stand: "away" });
  assert.equal(b.now.war!.stage, "choose");
  b.seat.receive({ type: "stand", war: 1, stand: "defense" });
  assert.deepEqual([a.now.own!.fight, b.now.own!.fight], ["1.0", "1.0"]);
  let [one, two] = keys.map(k => fighter(room, k));
  await until(() => one.battle() && two.battle(), "the battlefield");
  assert.equal(one.battle().live, false);
  one.send({ battle: { type: "ready" } });
  two.send({ battle: { type: "ready" } });
  await until(() => one.battle().live, "the battle");
  two.send({ act: "surrender" });
  await until(() => a.now.own!.fight === "1.1" && one.now.id.step === 1, "the castle");
  assert.deepEqual([one.now.kind, one.now.people.map(p => p.part), one.now.result!.winner], ["melee", ["intruder", "guards"], "assault"]);

  for (const p of [a, b]) p.leave();
  room.close();
  room = host("chain", times);
  [a, b] = keys.map(k => enter(room, k));
  [one, two] = keys.map(k => fighter(room, k));
  assert.deepEqual([one.now.id.step, one.now.id.attempt, a.now.own!.fight], [1, 1, "1.1"]);
  one.send({ act: "ready" });
  two.send({ act: "ready" });
  await until(() => one.now.phase === "fight", "the melee");
  two.send({ act: "surrender" });
  await until(() => one.now.id.step === 2, "the duel");
  assert.deepEqual([one.now.people.map(p => [p.household, !!p.player]), two.now.character, b.now.own!.fight], [[["house-1", true], ["lord", false]], undefined, undefined]);
  one.send({ act: "ready" });
  await until(() => one.now.phase === "fight", "the duel's beginning");
  one.send({ act: "surrender" });
  await until(() => a.now.news.some(n => n.kind === "ended"), "the end");
  assert.ok(["executed", "ended", "succeeded"].every(kind => a.now.news.some(n => n.kind === kind && n.household === "house-1")));
  assert.ok(!a.now.over && !a.now.war && !a.now.own && b.now.own!.skills.honor === 64);
});

test("a commander who goes away: the AI goes on in the middle of the battle", { skip, timeout: 60000 }, async () => {
  const keys = begun("gone"), room = host("gone", { turn: 60_000, answer: 1500, grace: 400 }), [a, b] = keys.map(k => enter(room, k));
  b.seat.receive({ type: "stand", war: 1, stand: "defense" });
  const [one, two] = keys.map(k => fighter(room, k));
  await until(() => one.battle(), "the battlefield");
  // (nobody readies: after a while the armies fight as they stand)
  await until(() => one.battle().live, "the battle");
  two.leave();
  b.leave();
  assert.ok(one.now.paused);
  await until(() => !one.now.paused, "the AI in his place");
  assert.deepEqual([one.now.phase, one.now.id.attempt], ["fight", 0]);
  const { tick } = one.battle().frame;
  await until(() => one.battle().frame.tick > tick + 5, "the battle going on");
  assert.deepEqual(one.now.people.filter(p => p.part === "commander").map(p => !!p.player), [true, false]);
  assert.ok(a.now.war!.stage === "battle" && a.now.own!.fight);
});

test("an ally gives up in the castle: a fallen usurper is dead and a wounded one stays wounded", () => {
  const inside = (more: Record<string, Stand>) => {
    const { world } = risen();
    choose(world, { "house-2": "assault", "house-3": "away", "house-4": "away", ...more });
    step(world, "assault");
    return world;
  };
  const lost = inside({});
  step(lost, null, { "house-1": ["fell", 2], "house-2": ["surrendered", 0] });
  assert.deepEqual([warOf(lost), houses.map(h => lost.households[h].character)], [undefined, ["house-1-2", "house-2-1", "house-3-1", "house-4-1"]]);
  assert.deepEqual([head(lost, "house-2").honor, news(lost, "executed").length], [28, 0], "ashamed once");

  const hurt = inside({});
  step(hurt, null, { "house-1": ["survived", 1], "house-2": ["surrendered", 1] });
  const again = nextFight(hurt, nobody);
  assert.deepEqual([again.participants.map(p => [p.household, p.wounded]), warOf(hurt)!.stage], [[["house-1", true]], "melee"]);

  const led = inside({ "house-3": "assault" });
  step(led, null, { "house-1": ["fell", 2], "house-2": ["surrendered", 0] });
  assert.deepEqual([warOf(led)!.leader, parts(step(led, "assault"))], ["house-3", [["house-3", "assault", "intruder", "human"]]]);
  assert.deepEqual([warOf(led)!.stage, led.households["house-1"].character], ["duel", "house-1-2"]);
});
