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
  watcher.claim("Dai", "house-1");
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
