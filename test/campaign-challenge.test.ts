// Visits, insults and duels: what they do to each career, once only, whoever plays it and however often the host restarts.
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, test } from "node:test";
import { WebSocket } from "ws";
import { campaignRoom, type CampaignRoom, type Times } from "../scripts/campaign/campaign-room.ts";
import { openStore, type Store } from "../scripts/campaign/save.ts";
import { answer, callOff, challengeOf, claim, createWorld, nextDuel, open, order, peers, release, resolve, settle, view } from "../scripts/campaign/world.ts";
import type { FightGame } from "../scripts/fight-engine.mjs";
import type { Seat } from "../scripts/play-server.ts";
import type { EncounterRequest, EncounterResult, Fate } from "../src/campaign/encounter.ts";
import type { EncounterState } from "../src/campaign/protocol.ts";
import type { CampaignReply, CampaignView, Order, Skills, World } from "../src/campaign/world.ts";
import { game, skip } from "./melee-run.ts";

const houses = ["house-1", "house-2", "house-3", "house-4"];
const head = (w: World, h: string) => w.characters[w.households[h].character];
const skills = ({ honor, troops, swordsmanship, generalship, land }: Skills) => ({ honor, troops, swordsmanship, generalship, land });
/** Four players, the challenger at the target's estate and the insult ordered. */
function facing(challenger: string, target: string, players = houses) {
  const world = createWorld("w", 21, "Omi"), ids: Record<string, string> = {};
  for (const h of players) {
    const c = claim(world, "P" + h.at(-1), h);
    assert.ok(typeof c !== "string");
    ids[h] = c.player;
  }
  for (const h of houses) Object.assign(head(world, h), { honor: 60 + Number(h.at(-1)), swordsmanship: 70 });
  const all = (special: Record<string, Order>) => { for (const h of houses) order(world, h, special[h] ?? { action: "rest" }); };
  all({ [challenger]: { action: "visit", target } });
  resolve(world);
  all({ [challenger]: { action: "challenge", target } });
  return { world, ids };
}
const ended = (r: EncounterRequest, winner: string | null, fates: [Fate, Fate], wounds = [0, 0]): EncounterResult =>
  ({ ...r, kind: "duel", winner, participants: r.participants.map((p, i) => ({ household: p.household, character: p.character, fate: fates[i], wounds: wounds[i] })) });
const ai = () => false;

test("riding out, waiting and riding home: what is open where", () => {
  const { world } = facing("house-1", "house-2");
  const c = head(world, "house-1");
  assert.equal(c.at, head(world, "house-2").at);
  assert.ok(open(world, "house-1", { action: "rest" }) && open(world, "house-1", { action: "home" }) && open(world, "house-2", { action: "challenge", target: "house-1" }));
  for (const no of [{ action: "recruit" }, { action: "visit", target: "house-2" }, { action: "challenge", target: "house-3" }, { action: "challenge", target: "house-1" },
    { action: "usurp" }, { action: "visit", target: "constructor" }] as Order[]) assert.ok(!open(world, "house-1", no), JSON.stringify(no));
  // The other one rides away first: round 1 begins with house-2.
  order(world, "house-2", { action: "visit", target: "house-3" });
  resolve(world);
  assert.ok(!challengeOf(world) && world.challenges === 0 && c.at !== head(world, "house-2").at);
  assert.ok(world.news.some(n => n.kind === "missed" && n.private));
  order(world, "house-1", { action: "home" });
  resolve(world);
  assert.ok(open(world, "house-1", { action: "kenjutsu" }));
  assert.equal(world.round, 3);
});

for (const [c, t] of [["house-1", "house-3"], ["house-3", "house-1"]]) test("an ignored insult, " + c + " to " + t, () => {
  const { world, ids } = facing(c, t), before = structuredClone(world);
  resolve(world);
  const challenge = challengeOf(world);
  assert.deepEqual([challenge!.stage, challenge!.challenger, challenge!.target, world.round], ["answer", c, t, 1], "the round waits");
  const seen = (h?: string) => view(world, h && ids[h], () => true, () => false, 1);
  const cost = head(world, c).honor;
  assert.deepEqual([seen(t).own!.insulted, seen(c).own!.insulted, !!seen(t).own!.fight], [{ by: c, refusal: { honor: 1 - head(world, t).honor > -cost ? 1 - head(world, t).honor : -cost } }, undefined, false]);
  // Others decide for the round to come, and what they decided for this one is safe.
  order(world, "house-2", { action: "give" });
  assert.equal(seen("house-2").planning, 2);
  answer(world, false);
  resolve(world);
  assert.deepEqual([world.round, challengeOf(world), world.resolving, world.orders], [2, undefined, undefined, { "house-2": { action: "give" } }]);
  assert.equal(head(world, t).honor, Math.max(1, head(before, t).honor - head(before, c).honor));
  assert.deepEqual(skills(head(world, c)), skills(head(before, c)));
  assert.notEqual(head(world, c).at, head(world, t).at, "he is sent home");
  for (const h of houses) if (h !== t) assert.deepEqual(skills(head(world, h)), skills(head(before, h)), h);
  assert.equal(world.ties.find(x => x.from === c && x.to === t)!.favor, 12, "the lord likes a bold man");
  assert.ok(seen("house-2").news.some(n => n.kind === "refused") && !seen("house-2").news.some(n => n.kind === "changed") && seen(t).news.some(n => n.kind === "changed"));
});

for (const [c, t] of [["house-1", "house-3"], ["house-3", "house-1"]]) for (const fallen of [0, 1]) test("a duel " + c + " against " + t + ", of whom " + [c, t][fallen] + " falls", () => {
  const { world } = facing(c, t), before = structuredClone(world);
  resolve(world);
  answer(world, true);
  const request = nextDuel(world, ai), winner = [c, t][1 - fallen], loser = [c, t][fallen];
  assert.deepEqual(request.participants.map(p => [p.household, p.controller.by]), [[c, "human"], [t, "human"]]);
  const result = ended(request, winner, fallen ? ["survived", "fell"] : ["fell", "survived"], fallen ? [2, 4] : [4, 1]);
  for (const stale of [{ ...result, attempt: 1 }, { ...result, action: "2" }, { ...result, world: "x" }, { ...result, step: 1 }, { ...result, participants: result.participants.slice(1) }])
    assert.ok(!settle(world, stale));
  // A restarted host has it played again as the next attempt, and then the first one's result is worth nothing.
  const restarted: World = JSON.parse(JSON.stringify(world)), again = nextDuel(restarted, ai);
  assert.deepEqual([again.attempt, again.seed], [1, request.seed]);
  assert.ok(!settle(restarted, result) && settle(restarted, { ...result, attempt: 1 }));

  assert.ok(settle(world, result));
  const once = structuredClone(world);
  assert.ok(!settle(world, result), "once only");
  assert.deepEqual(world, once);
  assert.equal(head(world, winner).swordsmanship, 74);
  assert.deepEqual([world.households[loser].character, world.characters[loser + "-1"].died, head(world, loser).age, Object.keys(world.players).length], [loser + "-2", 1, 150, 3]);
  assert.ok(Object.values(world.offices).some(o => o.holder === loser + "-2") && peers(world).length === 4);
  assert.ok(!world.ties.some(x => x.from === loser || x.to === loser), "nothing between them outlives him");
  assert.deepEqual(world.settled.map(s => [s.action, s.winner, s.people.map(p => p.wounds)]), [[1, winner, fallen ? [2, 4] : [4, 1]]]);
  resolve(world);
  for (const h of houses) if (h !== c && h !== t) assert.deepEqual(skills(head(world, h)), skills(head(before, h)), h);
  assert.deepEqual([world.round, world.characters[loser + "-1"].age, head(world, winner).age], [2, 152, 154], "the dead grow no older");
});

test("whoever flees or surrenders lives with the shame, and a debt to the other costs its debtor double", () => {
  for (const fate of ["withdrew", "surrendered"] as const) {
    const { world } = facing("house-1", "house-2");
    world.ties.push({ from: "house-2", to: "house-1", debt: 5, favor: 0 });
    resolve(world);
    const c = head(world, "house-1"), { honor } = c;
    answer(world, true);
    assert.ok(settle(world, ended(nextDuel(world, ai), "house-2", [fate, "survived"], [3, 0])));
    assert.deepEqual([c.honor, c.swordsmanship, head(world, "house-2").swordsmanship, world.ties[0].debt], [honor - 32 - 10, 66, 74, 0]);
  }
  const { world } = facing("house-1", "house-2");
  resolve(world);
  answer(world, true);
  assert.match(release(world, world.households["house-2"].player!) as string, /duel first/);
  assert.ok(settle(world, ended(nextDuel(world, ai), null, ["fell", "fell"], [4, 4])));
  assert.deepEqual([head(world, "house-1").name !== world.characters["house-1-1"].name, world.households["house-2"].character], [true, "house-2-2"]);
});

test("the AI insults, answers and fights by the same rules, but never risks a late player's life", () => {
  let duels = 0, refusals = 0;
  for (let seed = 0; seed < 40; seed++) {
    const world = createWorld("w", seed, "Kai"), copy = createWorld("w", seed, "Kai");
    claim(copy, "Aki", "house-1");
    while (world.round < 180) {
      resolve(world);
      for (const n of world.news) if (n.round === world.round - 1) duels += +(n.kind === "duelled"), refusals += +(n.kind === "refused");
    }
    while (copy.round < 179) {
      const challenge = challengeOf(copy);
      if (challenge) {
        assert.equal(challenge.target, "house-1", "no insult but his own stops the world");
        answer(copy);
        if (challengeOf(copy)) callOff(copy);
      }
      // (raids and invaders have tests of their own: campaign-raid.test.ts, campaign-invaders.test.ts)
      for (const affair of copy.affairs.filter(a => a.kind !== "challenge")) callOff(copy, affair.action);
      assert.equal(head(copy, "house-1").after, undefined);
      resolve(copy);
    }
    for (const n of copy.news) assert.ok(!(n.kind === "visited" && n.household === "house-1"));
    for (const h of houses) assert.ok(head(world, h).died === undefined && Object.values(world.offices).some(o => o.holder === world.households[h].character));
  }
  assert.ok(duels > 0 && duels + refusals > 5, duels + " duels, " + refusals + " refusals");
});

// With connections.
const rooms: CampaignRoom[] = [], dir = mkdtempSync(join(tmpdir(), "opensamurai-"));
afterEach(() => { for (const room of rooms.splice(0)) room.close(); });
const timing: Times = { turn: 250, answer: 60_000, grace: 60_000 };
function host(file: string, times = timing, load: () => FightGame = () => game!, wrap = (s: Store) => s) {
  const room = campaignRoom(wrap(openStore(join(dir, file + ".json"))), () => createWorld(file, 42, "Omi"), load, times);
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
  return { messages, socket, seat, leave() {
    socket.readyState = WebSocket.CLOSED;
    seat.leave();
  } };
}
function enter(room: CampaignRoom, credential?: string) {
  const { messages, seat, leave } = connection(s => room.join(s, { type: "join" }));
  const last = <T extends CampaignReply["type"]>(type: T) => messages.filter(r => r.type === type).at(-1) as Extract<CampaignReply, { type: T }>;
  if (credential) seat.receive({ type: "return", credential });
  return {
    leave, last, get now() { return last("state") as CampaignView; },
    claim(household: string) {
      seat.receive({ type: "claim", name: household, household });
      return last("welcome").credential;
    },
    speed(speed: 0 | 1) { seat.receive({ type: "speed", speed }); },
    decide(order: Order) { seat.receive({ type: "order", round: last("state").planning, order }); },
    answer(accept: boolean, challenge = last("state").challenge!.action) { seat.receive({ type: "answer", challenge, accept }); },
  };
}
function fighter(room: CampaignRoom, credential: string) {
  const { messages, seat, leave, socket } = connection(s => room.fights.join(s, { type: "join", credential }));
  let seq = messages.filter(m => m.type === "state").at(-1)!.seq;
  return { leave, socket, get now() { return messages.filter(m => m.type === "state").at(-1) as EncounterState; },
    send(action: object) {
      const { id, character } = this.now;
      seat.receive({ type: "input", ...id, character, seq: ++seq, ...action } as never);
    } };
}
async function until(test: () => unknown, what: string, ms = 15000) {
  const limit = Date.now() + ms;
  while (!test()) {
    assert.ok(Date.now() < limit, "timed out: " + what);
    await new Promise(r => setTimeout(r, 10));
  }
}

/** Three players and the AI, up to the insult of house-1's to house-2. */
async function insulted(file: string, times?: Times, load?: () => FightGame, wrap?: (s: Store) => Store) {
  const room = host(file, times, load, wrap), [a, b, c] = [1, 2, 3].map(() => enter(room)), keys = [a.claim("house-1"), b.claim("house-2"), c.claim("house-3")];
  a.decide({ action: "visit", target: "house-2" });
  await until(() => a.now.round === 1, "the visit");
  assert.equal(a.now.households[0].host, "house-2");
  a.decide({ action: "challenge", target: "house-2" });
  await until(() => b.now.own!.insulted, "the insult");
  assert.ok(b.now.own!.insulted && !a.now.own!.insulted);
  return { room, a, b, c, keys };
}

test("a duel between two players: the third plans on, the host restarts before it and after it", { skip }, async () => {
  let { room, a, b, c, keys } = await insulted("duel");
  const visit = { action: "visit", target: "house-2" } as const;
  c.decide(visit);
  assert.deepEqual([c.now.round, c.now.planning, c.now.own!.order], [1, 2, visit]);
  a.answer(true);
  b.answer(true, 7);
  assert.equal(b.now.challenge!.stage, "answer", "only his own answer, to this insult");
  const back = () => {
    for (const p of [a, b, c]) p.leave();
    room.close();
    room = host("duel");
    [a, b, c] = keys.map(k => enter(room, k));
  };
  back();
  assert.ok(b.now.own!.insulted && b.now.remaining! > 0);
  b.answer(true);
  assert.ok(a.now.own!.fight && b.now.own!.fight && !c.now.own!.fight);
  assert.deepEqual(c.now.challenge, { action: 1, challenger: "house-1", target: "house-2", stage: "duel" });
  const first = fighter(room, keys[0]);
  assert.equal(first.now.id.attempt, 0);
  assert.throws(() => fighter(room, "guess"), /not one of this campaign/);
  back();
  const [one, two, three] = keys.map(k => fighter(room, k));
  assert.deepEqual([one.now.id.attempt, one.now.character, two.now.character, three.now.character], [1, "house-1-1", "house-2-1", undefined]);
  assert.ok(!JSON.stringify(one.now).includes("swordsmanship"));
  // Isolate the duel result from any job due immediately after play resumes.
  c.speed(0);
  const before = [a, b, c].map(p => p.now.own!.skills);
  one.send({ act: "ready" });
  two.send({ act: "ready" });
  await until(() => one.now.phase === "fight", "the duel");
  two.send({ act: "surrender" });
  await until(() => one.now.phase === "over" && a.now.round === 2, "its end");
  assert.deepEqual([a.now.own!.skills, b.now.own!.skills], [{ ...before[0], swordsmanship: Math.min(128, before[0].swordsmanship + 4) },
    { ...before[1], honor: Math.max(1, before[1].honor - 32), swordsmanship: before[1].swordsmanship - 4 }]);
  assert.deepEqual([c.now.own!.skills, c.now.own!.order, a.now.challenge, a.now.households[0].host], [before[2], visit, undefined, "house-1"]);
  const after = [a, b, c].map(p => p.now.own);
  back();
  assert.deepEqual([a, b, c].map(p => p.now.own), after, "nothing twice");
  assert.ok(!a.now.own!.fight);
});

test("the AI goes on for a duellist who went away, and fights for one who never came", { skip }, async () => {
  const { room, a, b, keys } = await insulted("gone", { ...timing, grace: 300 });
  b.answer(true);
  const one = fighter(room, keys[0]), two = fighter(room, keys[1]);
  one.send({ act: "ready" });
  two.send({ act: "ready" });
  await until(() => one.now.phase === "fight", "the duel");
  two.leave();
  assert.ok(one.now.paused);
  await until(() => !one.now.people[1].player && !one.now.paused, "the AI");
  const again = fighter(room, keys[1]);
  assert.equal(again.now.character, undefined, "it has his part to the end");
  // He who stands still falls without an heir: his game is over, and his house goes on for the AI under another name.
  await until(() => a.now.round === 2, "the end", 60000);
  assert.deepEqual(one.now.result!.participants.map(p => [p.fate, p.wounds]), [["fell", 4], ["survived", 0]]);
  assert.ok(!a.now.own && a.now.news.some(n => n.kind === "ended" && n.household === "house-1") && a.now.news.some(n => n.kind === "succeeded" && n.household === "house-1"));
  assert.equal(b.now.own!.household, "house-2");
});

test("a player against an AI household, which demands its duel at once", { skip }, async () => {
  const room = host("alone"), a = enter(room), key = a.claim("house-1");
  a.decide({ action: "visit", target: "house-4" });
  await until(() => a.now.round === 1, "the visit");
  a.decide({ action: "challenge", target: "house-4" });
  await until(() => a.now.challenge, "the insult");
  // (nobody ignores an insult while the reign is young)
  assert.deepEqual([a.now.challenge!.stage, a.now.own!.fight], ["duel", a.now.challenge!.action + ".0"]);
  const one = fighter(room, key);
  assert.deepEqual(one.now.people.map(p => [p.household, !!p.player, p.ready]), [["house-1", true, false], ["house-4", false, true]]);
  one.send({ act: "ready" });
  // (his game is over then, and with nobody left to play the round waits)
  await until(() => a.now.news.some(n => n.kind === "ended" && n.household === "house-1"), "the AI's victory", 60000);
  assert.equal(one.now.result!.participants[0].fate, "fell");
  assert.ok(!a.now.own && a.now.news.some(n => n.kind === "succeeded" && n.household === "house-1"));
});

test("an insult to somebody away is the AI's to answer, and a duel the host cannot hold changes nothing", async () => {
  const { room: _, a, b, c, keys } = await insulted("away", { ...timing, answer: 150 }, () => { throw new Error("no files"); });
  c.speed(0);
  const error = console.error, before = [a, b].map(p => p.now.own!.skills);
  console.error = () => {};
  try {
    b.answer(true);
    await until(() => a.now.round === 2, "the next round");
  } finally { console.error = error; }
  assert.ok(c.now.news.some(n => n.kind === "parted"));
  assert.deepEqual([a, b].map(p => p.now.own!.skills), before);
  a.decide({ action: "visit", target: "house-2" });
  c.speed(1);
  await until(() => a.now.round === 3, "the second visit");
  a.decide({ action: "challenge", target: "house-2" });
  console.error = () => {};
  try { await until(() => b.now.round === 4, "his steward's answer"); } finally { console.error = error; }
  assert.ok(b.now.news.some(n => n.kind === "covered" && n.insult) && !a.now.news.some(n => n.kind === "covered"));
  assert.ok(keys.length);
});

test("a result that cannot be saved is told to nobody until it is", { skip, timeout: 30000 }, async () => {
  let broken = false;
  const { room, a, b, keys } = await insulted("disk", timing, undefined, store => ({ ...store, save(world) {
    if (broken) throw new Error("disk full");
    store.save(world);
  } }));
  b.answer(true);
  const one = fighter(room, keys[0]), two = fighter(room, keys[1]), error = console.error;
  one.send({ act: "ready" });
  two.send({ act: "ready" });
  await until(() => one.now.phase === "fight", "the duel");
  console.error = () => {};
  try {
    broken = true;
    one.send({ act: "surrender" });
    await new Promise(r => setTimeout(r, 300));
    assert.ok(one.now.phase === "fight" && a.now.round === 1 && a.now.own!.fight);
    broken = false;
    await until(() => a.now.round === 2 && one.now.phase === "over", "the second try");
  } finally { console.error = error; }
});
