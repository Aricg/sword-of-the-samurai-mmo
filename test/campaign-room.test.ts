// The campaign's room with its players' connections faked: who decides, who is waited for, and what a restart keeps.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { WebSocket } from "ws";
import { campaignRoom, validCampaignMessage, type CampaignRoom, type Times } from "../scripts/campaign/campaign-room.ts";
import type { FightGame } from "../scripts/fight-engine.mjs";
import { openStore, type Store } from "../scripts/campaign/save.ts";
import { createWorld } from "../scripts/campaign/world.ts";
import { atlas, provinceMaps, type Atlas } from "../scripts/campaign/map.ts";
import type { ProvinceMap } from "../src/campaign/travel.ts";
import type { CampaignMessage, CampaignReply, CampaignView, Order } from "../src/campaign/world.ts";

const rooms: CampaignRoom[] = [];
after(() => { for (const room of rooms) room.close(); });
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
    decide(order: Order["action"] | Order | null = "rest") {
      seat.receive({ type: "order", round: last("state")!.planning, order: typeof order === "string" ? { action: order } as Order : order });
    },
    leave() {
      socket.readyState = WebSocket.CLOSED;
      seat.leave();
    },
  };
}
const pause = (ms: number) => new Promise(r => setTimeout(r, ms));

test("a saved walk, an AI intercepted on its way to Bun, and no skipping ahead", { skip: !existsSync("OpenSamurai-data/RP.CAT") }, async () => {
  const maps = await provinceMaps("OpenSamurai-data", "Omi", 42);
  const start = () => host("road", long, undefined, noGame, maps);
  const room = start(), a = enter(room), b = enter(room), watching = enter(room);
  const key = b.claim("Bun", "house-2");
  a.claim("Aki", "house-1");
  assert.deepEqual(a.last("province"), maps[0]);
  b.decide({ action: "visit", target: "house-1" });
  assert.equal(b.now.own!.order, undefined);
  b.send({ type: "walk", round: 0, from: 269, to: 325 });
  assert.equal(b.now.households[1].cell, undefined);
  a.decide();
  b.decide();
  assert.equal(b.now.round, 1);
  // The AI's second step would take it through Bun's gate. Meet it on the first.
  assert.equal(b.now.households[2].cell, 290);
  b.send({ type: "walk", round: 0, from: 269, to: 289 });
  assert.equal(b.now.households[1].cell, undefined);
  b.send({ type: "walk", round: 1, from: 269, to: 289 });
  b.send({ type: "walk", round: 1, from: 289, to: 290 });
  assert.match(b.last("refused")!.message, /step/);
  const cells = [undefined, 289, 290, undefined];
  assert.deepEqual(watching.now.households.map(h => h.cell), cells);
  assert.equal(watching.now.own, undefined);
  assert.ok(!JSON.stringify(watching.now.households).includes('"to"'));
  room.close();
  const again = start(), back = enter(again);
  back.send({ type: "return", credential: key });
  await pause(500);
  assert.deepEqual(back.now.households.map(h => h.cell), cells);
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

test("three players and the AI, whose household a fourth takes over; then a restart", () => {
  const room = host("four"), [a, b, c, d, e] = [1, 2, 3, 4, 5].map(() => enter(room));
  const keys = [a.claim("Aki", "house-1"), b.claim("Bun", "house-2"), c.claim("Chie", "house-3")];
  a.decide();
  b.decide();
  assert.deepEqual([a.now.round, a.now.households.map(h => h.decided)], [0, [true, true, false, false]]);
  c.decide();
  assert.equal(a.now.round, 1);
  assert.ok(d.now.own === undefined && !d.now.news.some(n => n.private));

  // Both ask for the last one.
  const years = d.now.households[3].years;
  keys.push(d.claim("Dai", "house-4"));
  e.send({ type: "claim", name: "Emi", household: "house-4" });
  assert.match(e.last("refused")!.message, /just taken over/);
  assert.deepEqual([d.now.own!.household, e.now.own, d.now.round, d.now.households[3].years], ["house-4", undefined, 1, years]);

  a.decide("give");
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
  for (const p of back.slice(1)) p.decide();
  assert.equal(back[0].now.round, 2);
});

test("the AI decides for the late and the absent, never for a world without players", async () => {
  const room = host("late", { turn: 150, answer: 150, grace: 60 }), a = enter(room), b = enter(room);
  a.claim("Aki", "house-1");
  const key = b.claim("Bun", "house-2");
  await pause(200);
  assert.deepEqual([a.now.round, a.now.remaining], [0, null], "nobody has decided, and nothing presses them");
  a.decide();
  assert.ok(a.now.remaining! > 0);
  a.decide(null);
  assert.equal(a.now.remaining, null, "he took it back");
  a.decide();
  await pause(200);
  assert.equal(a.now.round, 1);
  assert.ok(b.now.news.some(n => n.kind === "covered") && !a.now.news.some(n => n.kind === "covered"));

  b.leave();
  a.decide();
  assert.deepEqual([a.now.round, a.now.households[1].here, a.now.households[1].covered], [1, false, false], "waited for at first");
  await pause(90);
  assert.equal(a.now.round, 2);
  assert.ok(a.now.households[1].covered && a.now.households[1].player === "Bun", "his household stays his");
  a.decide();
  assert.equal(a.now.round, 3, "no longer waited for");

  const back = enter(room);
  back.send({ type: "return", credential: key });
  a.decide();
  assert.equal(a.now.round, 3, "waited for again");
  a.leave();
  back.leave();
  const watcher = enter(room);
  await pause(250);
  assert.equal(watcher.now.round, 3, "the world stands still");
});

test("one page for each player, and a household given up", () => {
  const room = host("pages"), a = enter(room), key = a.claim("Aki", "house-1"), other = enter(room);
  other.send({ type: "return", credential: key });
  assert.match(a.last("error")!.message, /another window/);
  a.decide();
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
    a.decide();
    b.send({ type: "claim", name: "Bun", household: "house-2" });
  } finally { console.error = error; }
  assert.match(a.last("refused")!.message, /could not save/);
  assert.equal(b.last("welcome"), undefined);
  broken = false;
  a.decide();
  assert.deepEqual([a.now.round, a.now.households[1].player], [1, undefined]);
});

test("what is not a message of the campaign's", () => {
  for (const bad of [null, {}, { type: "walk", round: 1, from: -1, to: 5 }, { type: "walk", round: 1, from: 3, to: 400 },
    { type: "walk", round: 1, from: 3, to: 3.5 }, { type: "walk", from: 2, to: 3 },
    { type: "claim", name: "", household: "house-1" }, { type: "claim", name: "<b>", household: "house-1" }, { type: "claim", name: "x".repeat(21), household: "a" },
    { type: "order", round: 0, order: { action: "win" } }, { type: "order", round: -0.5, order: { action: "rest" } }, { type: "order", round: 0 }, { type: "order", round: 0, order: { action: "rest", target: "a" } },
    { type: "order", round: 0, order: { action: "challenge" } }, { type: "answer", challenge: 1 }, { type: "return" }, { type: "return", credential: "x".repeat(65) }])
    assert.ok(!validCampaignMessage(bad), JSON.stringify(bad));
  for (const good of [{ type: "join" }, { type: "claim", name: "Élodie 2", household: "house-1" }, { type: "order", round: 3, order: null }, { type: "order", round: 3, order: { action: "visit", target: "house-2" } }, { type: "answer", challenge: 1, accept: false }]) assert.ok(validCampaignMessage(good));
});
