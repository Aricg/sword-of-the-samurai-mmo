// The campaign's room with its players' connections faked: who decides, who is waited for, and what a restart keeps.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, test } from "node:test";
import { WebSocket } from "ws";
import { campaignRoom, validCampaignMessage, type CampaignRoom, type Times } from "../scripts/campaign/campaign-room.ts";
import type { FightGame } from "../scripts/fight-engine.mjs";
import { openStore, type Store } from "../scripts/campaign/save.ts";
import { claim, createWorld, order } from "../scripts/campaign/world.ts";
import { atlas, provinceMaps, type Atlas } from "../scripts/campaign/map.ts";
import type { ProvinceMap } from "../src/campaign/travel.ts";
import { allocate, balanced, tasks, type CampaignMessage, type CampaignReply, type CampaignView, type Order } from "../src/campaign/world.ts";

const rooms: CampaignRoom[] = [];
afterEach(() => { for (const room of rooms.splice(0)) room.close(); });
const dir = mkdtempSync(join(tmpdir(), "opensamurai-"));
const long = { turn: 60_000, answer: 60_000, grace: 60_000 };
const noGame = (): never => { throw new Error("no game"); };
function host(file: string, times: Times = long, wrap = (s: Store) => s, load: () => FightGame = noGame, maps?: ProvinceMap[], around?: Atlas) {
  const room = campaignRoom(wrap(openStore(join(dir, file + ".json"))), () => createWorld(file, 42, "Omi"), load, times, undefined, maps, around);
  rooms.push(room);
  return room;
}
function enter(room: CampaignRoom) {
  const replies: CampaignReply[] = [];
  const socket = { readyState: WebSocket.OPEN as number, send(data: string) { replies.push(JSON.parse(data)); }, close() { this.readyState = WebSocket.CLOSED; } };
  const seat = room.join(socket as unknown as WebSocket, { type: "join" });
  assert.ok(typeof seat !== "string");
  const last = <T extends CampaignReply["type"]>(type: T) => replies.filter(r => r.type === type).at(-1) as Extract<CampaignReply, { type: T }> | undefined;
  return {
    replies, last, get now() { return last("state") as CampaignView; },
    send(message: CampaignMessage) { seat.receive(message); },
    claim(name: string, household: string) {
      seat.receive({ type: "claim", name, household });
      return last("welcome")!.credential;
    },
    decide(order: Order["action"] | Order | null) {
      seat.receive({ type: "order", round: last("state")!.planning, order: typeof order === "string" ? { action: order } as Order : order });
    },
    leave() {
      socket.readyState = WebSocket.CLOSED;
      seat.leave();
    },
  };
}
const pause = (ms: number) => new Promise(r => setTimeout(r, ms));

test("a saved walk, an AI intercepted on its way to Bun, and no skipping ahead", { skip: !existsSync("OpenSamurai-data/RP.CAT") }, async t => {
  const maps = await provinceMaps("OpenSamurai-data", "Omi", 42);
  t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
  const start = () => host("road", long, undefined, noGame, maps);
  const room = start(), a = enter(room), b = enter(room), watching = enter(room);
  const key = b.claim("Bun", "house-2");
  a.claim("Aki", "house-1");
  assert.deepEqual(a.last("province"), maps[0]);
  b.decide({ action: "visit", target: "house-1" });
  assert.equal(b.now.own!.order, undefined);
  b.send({ type: "walk", round: 0, from: 269, to: 325 });
  assert.equal(b.now.households[1].cell, undefined);
  t.mock.timers.tick(long.turn);
  assert.equal(b.now.round, 1);
  // The AI's second step would take it through Bun's gate. Meet it on the first.
  assert.equal(b.now.households[2].cell, 290);
  b.send({ type: "walk", round: 0, from: 269, to: 289 });
  assert.equal(b.now.households[1].cell, undefined);
  b.send({ type: "walk", round: 1, from: 269, to: 289 });
  assert.equal(b.now.households[1].cell, undefined);
  b.send({ type: "walk", round: 1, from: 269, to: 289, mode: "troops" });
  assert.equal(watching.now.households[1].travelMode, "troops");
  b.send({ type: "walk", round: 1, from: 289, to: 290 });
  assert.match(b.last("refused")!.message, /step/);
  const cells = [undefined, 289, 290, undefined];
  assert.deepEqual(watching.now.households.map(h => h.cell), cells);
  assert.equal(watching.now.own, undefined);
  assert.ok(!JSON.stringify(watching.now.households).includes('"to"'));
  room.close();
  const again = start(), back = enter(again);
  back.send({ type: "return", credential: key });
  t.mock.timers.tick(500);
  assert.deepEqual(back.now.households.map(h => h.cell), cells);
  assert.equal(back.now.households[1].travelMode, "troops");
  assert.ok(back.now.own!.options.some(o => o.order.action === "challenge" && o.order.target === "house-3"));
  back.send({ type: "walk", round: 1, from: 289, to: 269 });
  assert.equal(back.now.households[1].host, "house-2");
  again.close();
});

test("a player leaves the province, the host restarts, and he walks on there", { skip: !existsSync("OpenSamurai-data/RP.CAT") }, async () => {
  const maps = await provinceMaps("OpenSamurai-data", "Omi", 42), way = maps[3].exits!.find(e => e.province === "Yamato")!;
  // (his way to the border is not what this is about)
  const beginning = (store: Store): Store => ({ ...store, load() {
    const w = store.load() ?? createWorld("abroad", 42, "Omi");
    w.characters[w.households["house-1"].character].walk ??= { cell: way.cells[0] };
    return w;
  } });
  const around = atlas("OpenSamurai-data", 42, "Omi"), room = host("abroad", long, beginning, noGame, maps, around), a = enter(room), b = enter(room);
  const key = a.claim("Aki", "house-1");
  b.claim("Bun", "house-2");
  b.send({ type: "travel", round: 0, from: way.cells[0] });
  assert.match(b.last("refused")!.message, /No road/);
  a.send({ type: "travel", round: 0, from: way.cells[0] });
  a.send({ type: "travel", round: 0, from: way.cells[0] }); // (twice, before the map is there)
  await pause(500);
  const map = around.at("Yamato")!, back = map.exits!.find(e => e.province === "Omi")!;
  assert.deepEqual([a.now.here, a.now.province, a.now.households[0].cell], ["Yamato", "Omi", back.cells[0]]);
  assert.deepEqual(a.last("province"), JSON.parse(JSON.stringify(map)));
  assert.ok(b.now.here === "Omi" && b.now.households[0].cell === undefined && !JSON.stringify(b.replies).includes('"here":"Yamato"'));
  assert.equal(b.replies.filter(r => r.type === "province").length, 1);
  room.close();

  const there = atlas("OpenSamurai-data", 42, "Omi");
  await there.load("Yamato");
  const again = host("abroad", long, undefined, noGame, maps, there), home = enter(again);
  home.send({ type: "return", credential: key });
  assert.equal(home.now.here, "Yamato");
  home.send({ type: "travel", round: 0, from: back.cells[0] });
  assert.deepEqual([home.now.here, home.now.households[0].cell], ["Omi", way.cells[0]]);
  assert.deepEqual(home.last("province"), maps[0]);
  again.close();
});

test("every province knows the first step of a shortest way home", { skip: !existsSync("OpenSamurai-data/RP.CAT") }, async () => {
  const around = atlas("OpenSamurai-data", 42, "Omi"), far = "Satsuma", way: string[] = [];
  await around.load("Ise");
  assert.equal(around.at("Ise")!.homeward, "Omi");
  for (let p = far; p !== "Omi"; p = around.at(p)!.homeward!) {
    await around.load(p);
    way.push(p);
    assert.ok(around.at(p)!.exits!.some(e => e.province === around.at(p)!.homeward));
    assert.ok(way.length < 20);
  }
  assert.ok(way.length > 3);
});

test("three players and the AI, whose household a fourth takes over; then a restart", t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
  const room = host("four"), [a, b, c, d, e] = [1, 2, 3, 4, 5].map(() => enter(room));
  const keys = [a.claim("Aki", "house-1"), b.claim("Bun", "house-2"), c.claim("Chie", "house-3")];
  a.send({ type: "effort", effort: { recruit: 60, drill: 40, kenjutsu: 0 } });
  assert.ok(a.now.remaining && !a.now.households.some(h => h.decided));
  t.mock.timers.tick(long.turn);
  assert.equal(a.now.round, 1);
  assert.ok(d.now.own === undefined && !d.now.news.some(n => n.private));

  // Both ask for the last one.
  const years = d.now.households[3].years;
  keys.push(d.claim("Dai", "house-4"));
  e.send({ type: "claim", name: "Emi", household: "house-4" });
  assert.match(e.last("refused")!.message, /just taken over/);
  assert.deepEqual([d.now.own!.household, e.now.own, d.now.round, d.now.households[3].years], ["house-4", undefined, 1, years]);

  a.decide({ action: "visit", target: "house-2" });
  b.send({ type: "order", round: 0, order: { action: "give" } });
  assert.deepEqual(a.now.households.map(h => h.decided), [true, false, false, false], "a late order for the round before");
  const before = [a, b, c, d].map(p => p.now.own);
  for (const p of [a, b, c, d, e]) p.leave();
  room.close();

  const again = host("four"), back = keys.map(credential => {
    const p = enter(again);
    p.send({ type: "return", credential });
    return p;
  });
  assert.deepEqual(back.map(p => p.now.own), before, "his order too");
  assert.deepEqual([back[0].now.round, back[0].now.households.map(h => [h.player, h.here])],
    [1, [["Aki", true], ["Bun", true], ["Chie", true], ["Dai", true]]]);
  const stranger = enter(again);
  stranger.send({ type: "return", credential: "guess" });
  assert.ok(stranger.last("refused")!.forget && !stranger.now.own);
  t.mock.timers.tick(long.turn);
  assert.equal(back[0].now.round, 2);
});

test("an idle campaign runs on its shared clock until the last player leaves", t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
  const room = host("late", { turn: 1000, answer: 150, grace: 60 }), a = enter(room), b = enter(room), watcher = enter(room);
  t.mock.timers.tick(2000);
  assert.equal(watcher.now.round, 0);
  const key = a.claim("Aki", "house-1");
  b.claim("Bun", "house-2");
  for (const name of ["house-3", "house-4"]) {
    const absent = enter(room);
    absent.claim(name, name);
    absent.leave();
  }
  a.send({ type: "effort", effort: { recruit: 0, kenjutsu: 0, drill: 100 } });
  const before = a.now.own!.skills.generalship;
  watcher.send({ type: "speed", speed: 0 });
  t.mock.timers.tick(300);
  b.send({ type: "speed", speed: 0 });
  t.mock.timers.tick(1000);
  assert.deepEqual([a.now.round, a.now.clock!.elapsed, a.now.remaining], [0, 300, null]);
  b.send({ type: "speed", speed: 2 });
  t.mock.timers.tick(350);
  assert.deepEqual([a.now.round, a.now.own!.skills.generalship], [1, before + 4]);
  assert.ok(!a.now.news.some(n => n.kind === "covered"));
  assert.ok(!JSON.stringify(watcher.now).includes("effort") && !watcher.now.news.some(n => n.private));
  a.leave();
  t.mock.timers.tick(500);
  assert.ok(b.now.households[0].covered && b.now.households[0].player === "Aki");
  t.mock.timers.tick(100);
  b.leave();
  t.mock.timers.tick(2000);
  assert.deepEqual([watcher.now.round, watcher.now.clock!.elapsed, watcher.now.clock!.running], [2, 200, false]);
  const back = enter(room);
  back.send({ type: "return", credential: key });
  assert.equal(back.now.own!.skills.generalship, before + 8, "the allocation kept working during the absence");
  assert.equal(back.now.remaining, 400);
  t.mock.timers.tick(400);
  assert.equal(back.now.round, 3);
  assert.equal(back.now.own!.skills.generalship, before + 8, "training stops at its limit");
});

test("only time inside the estate counts, including partial seasons and a restart away", t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
  const tiles = Array<number>(400).fill(0x34);
  const gates = [1, 2, 3, 4].map((n, i) => {
    tiles[100 + i] = 0x66 + i;
    return { x: 0, y: 0, cell: 100 + i, household: "house-" + n };
  });
  const map = { type: "province", tiles, gates } as ProvinceMap;
  // Keep the three seasons free of invasions, which pause the clock for a battle.
  const start = () => host("work", { ...long, turn: 1000 }, store => ({
    ...store, load: () => store.load() ?? createWorld("work", 7, "Omi"),
  }), noGame, [map]);
  const room = start(), a = enter(room);
  const key = a.claim("Aki", "house-1");
  for (const gate of gates.slice(1)) enter(room).claim(gate.household, gate.household);
  const before = a.now.own!.skills, men = a.now.own!.estate!.yields.recruit!;
  a.send({ type: "effort", effort: { recruit: 50, drill: 50, kenjutsu: 0 } });
  t.mock.timers.tick(400);
  a.send({ type: "walk", round: 0, from: 100, to: 101, mode: "disguised" });
  const partial = { recruit: 20_000, drill: 20_000, kenjutsu: 0 };
  assert.deepEqual(a.now.own!.estate!.progress, partial);
  t.mock.timers.tick(600);
  // A fifth of a season's work pays a fifth of its men, and four fifths of a point of generalship, which waits.
  const recruited = Math.floor(men / 5), paid = { ...before, troops: before.troops + recruited };
  const carried = { ...partial, recruit: 20_000 - recruited * 100_000 / men };
  assert.ok(recruited > 0);
  assert.deepEqual([a.now.round, a.now.own!.skills], [1, paid]);
  a.decide({ action: "visit", target: "house-2" });
  assert.deepEqual([a.now.own!.estate!.home, a.now.households[0].host], [false, "house-2"]);
  t.mock.timers.tick(1000);
  a.decide("give");
  assert.match(a.last("refused")!.message, /cannot/);
  assert.deepEqual([a.now.round, a.now.own!.skills, a.now.own!.estate!.progress], [2, paid, carried]);
  room.close();
  t.mock.timers.tick(5000);
  const again = start(), back = enter(again);
  back.send({ type: "return", credential: key });
  assert.equal(back.now.round, 2);
  assert.equal(back.now.households[0].travelMode, "disguised");
  back.send({ type: "walk", round: 2, from: 101, to: 100 });
  assert.equal(back.now.households[0].travelMode, "disguised");
  assert.equal(back.now.own!.estate!.home, false, "still outside at the gate");
  t.mock.timers.tick(400);
  back.decide("home");
  assert.ok(back.now.own!.estate!.home);
  assert.equal(back.now.households[0].travelMode, undefined);
  t.mock.timers.tick(200);
  back.send({ type: "effort", effort: { recruit: 0, drill: 100, kenjutsu: 0 } });
  assert.equal(back.now.own!.estate!.progress.drill, 30_000);
  t.mock.timers.tick(400);
  // 0.3 + 0.4 of a season: 2.8 points, of which 2 are paid and the rest carried.
  assert.equal(back.now.round, 3);
  assert.equal(back.now.own!.skills.generalship, before.generalship + 2);
  assert.equal(back.now.own!.estate!.progress.drill, 20_000);
});

test("land and taxes take effect once and never replace the standing allocation", t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
  const room = host("taxes"), a = enter(room);
  a.claim("Aki", "house-1");
  for (const n of [2, 3, 4]) enter(room).claim("B" + n, "house-" + n);
  const effort = { recruit: 100, drill: 0, kenjutsu: 0 };
  a.send({ type: "effort", effort });
  const before = a.now.own!.skills;
  a.decide("rents");
  const taxed = a.now.own!.skills;
  assert.deepEqual(taxed, { ...before, land: before.land + 4, honor: before.honor - 8 });
  assert.equal(a.now.own!.order, undefined);
  assert.ok(!a.now.own!.options.some(o => ["give", "rents", ...tasks].includes(o.order.action)));
  a.decide("give");
  assert.deepEqual(a.now.own!.skills, taxed);
  const gained = a.now.own!.estate!.yields.recruit!;
  t.mock.timers.tick(long.turn);
  assert.deepEqual(a.now.own!.skills, { ...taxed, troops: taxed.troops + gained });
  a.decide("give");
  t.mock.timers.tick(long.turn);
  assert.equal(a.now.own!.skills.land, taxed.land - 16);
  assert.deepEqual(a.now.own!.estate!.effort, effort);
  assert.deepEqual(a.now.news.flatMap(n => n.household === "house-1" && n.kind === "acted" ? n.action : []),
    ["rents", "recruit", "give", "recruit"]);
});

test("effort is always a full budget, even when leaving a single focus", () => {
  const initial = balanced({ recruit: 5, kenjutsu: 4, drill: 4 });
  assert.deepEqual(initial, { recruit: 34, kenjutsu: 33, drill: 33 });
  for (const task of tasks) {
    const full = allocate(initial, task, 100);
    assert.equal(full[task], 100);
    for (let share = 0; share <= 100; share++) {
      const effort = allocate(full, task, share);
      assert.equal(effort[task], share);
      assert.ok(validCampaignMessage({ type: "effort", effort }));
    }
  }
  for (const effort of [null, [0, 100, 0], {}, { recruit: 100, drill: 0 }, { ...initial, other: 1 },
    { ...initial, drill: 34 }, { ...initial, drill: "33" }, { ...initial, drill: -1, recruit: 68 }, { ...initial, drill: 33.5, recruit: 33.5 }])
    assert.ok(!validCampaignMessage({ type: "effort", effort }));
  for (const speed of [-1, 3, 20, "2", null]) assert.ok(!validCampaignMessage({ type: "speed", speed }));
  for (const action of [...tasks, "rest"]) assert.ok(!validCampaignMessage({ type: "order", order: { action }, round: 0 }));
});

test("a pre-clock save keeps its next training choice without a second action", t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
  const world = createWorld("old", 42, "Omi"), player = claim(world, "Aki", "house-3");
  assert.ok(typeof player !== "string");
  order(world, "house-3", { action: "kenjutsu" });
  const store = openStore(join(dir, "old.json"));
  store.save(world);
  store.close();
  const room = host("old"), a = enter(room);
  a.send({ type: "return", credential: player.credential });
  assert.equal(a.now.own!.order, undefined);
  assert.deepEqual(a.now.own!.estate!.effort, { recruit: 0, drill: 0, kenjutsu: 100 });
  const before = a.now.own!.skills.swordsmanship;
  t.mock.timers.tick(long.turn);
  assert.equal(a.now.own!.skills.swordsmanship, before + 4);
});

test("one page for each player, and a household given up", () => {
  const room = host("pages"), a = enter(room), key = a.claim("Aki", "house-1"), other = enter(room);
  other.send({ type: "return", credential: key });
  assert.match(a.last("error")!.message, /another window/);
  a.decide({ action: "visit", target: "house-3" });
  assert.ok(!other.now.own!.order, "the page it replaced has no say");
  other.send({ type: "order", round: 0, order: { action: "recruit" } });
  other.send({ type: "claim", name: "Again", household: "house-2" });
  assert.match(other.last("refused")!.message, /already have/);
  a.leave();
  assert.ok(other.now.households[0].here || other.now.round === 1);
  other.send({ type: "release" });
  assert.deepEqual([other.now.own, other.now.households[0].player], [undefined, undefined]);
  other.claim("Aki", "house-1");
});

test("anyone can kick a player, whose household goes to the AI", () => {
  const room = host("kick"), a = enter(room), b = enter(room), watcher = enter(room);
  a.claim("Aki", "house-1");
  b.claim("Bun", "house-2");
  watcher.send({ type: "kick", household: "house-3" });
  assert.match(watcher.last("refused")!.message, /Nobody plays/);
  watcher.send({ type: "kick", household: "house-1" });
  assert.equal(a.now.own, undefined, "his window watches now");
  assert.equal(b.now.households.find(h => h.id === "house-1")!.player, undefined);
  assert.ok(b.now.news.some(n => n.kind === "kicked" && n.player === "Aki"));
  assert.ok(!validCampaignMessage({ type: "kick" }));
  watcher.claim("Cho", "house-1");
});

test("a host that cannot save changes nothing", () => {
  let broken = false;
  const room = host("full", long, store => ({ ...store, save(world) {
    if (broken) throw new Error("disk full");
    store.save(world);
  } })), a = enter(room), b = enter(room), error = console.error;
  a.claim("Aki", "house-1");
  console.error = () => {};
  try {
    broken = true;
    a.decide("give");
    b.send({ type: "claim", name: "Bun", household: "house-2" });
  } finally { console.error = error; }
  assert.match(a.last("refused")!.message, /could not save/);
  assert.equal(b.last("welcome"), undefined);
  broken = false;
  a.decide("give");
  assert.deepEqual([a.now.round, a.now.households[1].player, a.now.own!.skills.land], [0, undefined, 88]);
});

test("what is not a message of the campaign's", () => {
  for (const bad of [null, {}, { type: "walk", round: 1, from: -1, to: 5 }, { type: "walk", round: 1, from: 3, to: 400 },
    { type: "walk", round: 1, from: 3, to: 3.5 }, { type: "walk", from: 2, to: 3 }, { type: "walk", round: 1, from: 3, to: 4, mode: "fly" },
    { type: "claim", name: "", household: "house-1" }, { type: "claim", name: "<b>", household: "house-1" }, { type: "claim", name: "x".repeat(21), household: "a" },
    { type: "order", round: 0, order: { action: "win" } }, { type: "order", round: -0.5, order: { action: "rest" } }, { type: "order", round: 0 }, { type: "order", round: 0, order: { action: "rest", target: "a" } },
    { type: "order", round: 0, order: { action: "challenge" } }, { type: "answer", challenge: 1 }, { type: "return" }, { type: "return", credential: "x".repeat(65) }])
    assert.ok(!validCampaignMessage(bad), JSON.stringify(bad));
  for (const good of [{ type: "join" }, { type: "claim", name: "Élodie 2", household: "house-1" }, { type: "order", round: 3, order: null }, { type: "order", round: 3, order: { action: "visit", target: "house-2" } }, { type: "answer", challenge: 1, accept: false }]) assert.ok(validCampaignMessage(good));
});
