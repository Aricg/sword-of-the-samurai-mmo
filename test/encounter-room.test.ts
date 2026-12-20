// The room of campaign encounters, with its players' connections faked: who may join, what each is sent and what counts.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { WebSocket } from "ws";
import { meleeResult, plan, type Colors } from "../scripts/campaign/encounter.ts";
import { encounterRoom, type EncounterRoom } from "../scripts/campaign/room.ts";
import { scenarios } from "../scripts/campaign/scenarios.ts";
import { meleeEnd } from "../scripts/fight-engine.mjs";
import type { EncounterInput, EncounterRequest, Participant } from "../src/campaign/encounter.ts";
import type { BattleMessage, EncounterState } from "../src/campaign/protocol.ts";
import { field } from "./battle-run.ts";
import { ai, human, request, someone } from "./encounter-run.ts";
import { down, game, gamblers, gap, melee, skip, strike, toward, type Player } from "./melee-run.ts";

const rooms: EncounterRoom[] = [];
after(() => { for (const room of rooms) room.close(); });
const newRoom = (load = () => game!) => {
  const room = encounterRoom(load);
  rooms.push(room);
  return room;
};
async function until(test: () => unknown, what: string) {
  const limit = Date.now() + 15000;
  while (!test()) {
    assert.ok(Date.now() < limit, "timed out: " + what);
    await new Promise(r => setTimeout(r, 10));
  }
}
function enter(room: EncounterRoom, player?: string) {
  const states: EncounterState[] = [], battles: BattleMessage[] = [], screens: Uint8Array[] = [], texts: string[] = [];
  const socket = { readyState: WebSocket.OPEN, bufferedAmount: 0, terminate() {}, send(data: string | Uint8Array, done?: () => void) {
    if (typeof data !== "string") screens.push(data);
    else {
      texts.push(data);
      const message = JSON.parse(data);
      (message.type === "battle" ? battles : states).push(message);
    }
    if (done) setTimeout(done, 0);
  } };
  const seat = room.join(socket as unknown as WebSocket, { type: "join", player });
  if (typeof seat === "string") return { refused: seat } as never;
  let seq = states.at(-1)!.seq;
  return {
    states, battles, screens, texts, seat, get now() { return states.at(-1)!; },
    send(action: object, more: Partial<EncounterInput> = {}) {
      const { id, character } = states.at(-1)!;
      seat.receive({ type: "input", ...id, character, seq: ++seq, ...action, ...more } as never);
    },
    leave() {
      socket.readyState = WebSocket.CLOSED as typeof socket.readyState;
      seat.leave();
    },
  };
}
const refusal = (room: EncounterRoom, player?: string) => (enter(room, player) as unknown as { refused: string }).refused;

const duel: EncounterRequest["setup"] = { kind: "duel", background: 1, fighters: { aki: { swordsmanship: 64 }, bun: { swordsmanship: 81 }, shogen: { swordsmanship: 90 } } };
const pair = [someone("aki", "a", human("p1")), someone("bun", "b", human("p2"))];

test("a duel between two clients: seats, readiness, stale controls, a lost connection and one result", { skip }, async () => {
  const room = newRoom();
  assert.match(refusal(room), /No encounter/);
  const played = room.play(request(pair, duel, { seed: 987654 }));
  assert.match(refusal(room, "p3"), /Nobody/);
  const one = enter(room);
  assert.deepEqual([one.now.player, one.now.character, one.now.phase], ["p1", "aki", "gathering"]);
  assert.match(refusal(room, "p1"), /already open/);
  one.send({ act: "ready" });
  assert.equal(one.now.phase, "gathering", "not without the other");
  const two = enter(room);
  assert.equal(two.now.character, "bun");
  assert.match(refusal(room), /already here/);
  two.send({ act: "ready" }, { attempt: 3 });
  two.send({ act: "ready" }, { character: "aki" });
  assert.ok(!two.now.people[1].ready);
  two.send({ act: "ready" });
  assert.equal(two.now.phase, "fight");
  await until(() => one.screens.length && two.screens.length, "screens");
  assert.deepEqual(two.now.people.map(p => [p.character, p.color, p.seat, p.wounds]), [["aki", "B", 0, 0], ["bun", "A", 1, 0]]);

  two.leave();
  assert.ok(one.now.paused && !one.now.people[1].here);
  one.send({ act: "pause" });
  assert.ok(one.now.paused, "not while he is away");
  const back = enter(room, "p2");
  assert.ok(back.now.paused && back.now.seq > 0);
  await until(() => back.screens.length, "the last screen again");
  back.send({ act: "pause" });
  assert.ok(!one.now.paused);
  back.send({ act: "surrender" });
  const result = await played;
  assert.deepEqual([result.winner, ...result.participants.map(p => p.fate)], ["a", "survived", "surrendered"]);
  assert.deepEqual([one.now.phase, one.now.result!.winner], ["over", "a"]);
  one.send({ act: "ready" });
  assert.equal(one.now.phase, "over", "no rematch");
  assert.ok(one.texts.every(t => !t.includes("987654") && !t.includes("swordsmanship") && !t.includes("81")), "the request's own");

  // bun has no part in the next step: he stays, and is told how it goes but not shown it
  const next = room.play(request([{ ...pair[0], wounded: true }, someone("shogen", "c", ai)], duel, { step: 1 }));
  assert.equal(back.now.character, undefined);
  assert.deepEqual(back.now.people.map(p => [p.color, p.wounds]), [["B", null], ["A", null]]);
  assert.equal(one.now.people[0].wounds, 1);
  const shown = back.screens.length;
  one.send({ act: "ready" });
  await until(() => one.now.phase === "fight" && one.screens.length, "the next fight");
  one.send({ act: "surrender" });
  assert.equal((await next).winner, "c");
  assert.equal(back.screens.length, shown);
  assert.equal(back.now.result!.winner, "c");
});

test("the guards' director alone is told of his guards, and takes another", { skip }, async () => {
  const room = newRoom();
  const played = room.play(request([pair[0], { ...pair[1], part: "guards" as const }], { kind: "melee", mission: gamblers, difficulty: 1 }));
  const one = enter(room, "p1"), two = enter(room, "p2");
  one.send({ act: "ready" });
  two.send({ act: "ready" });
  await until(() => two.now.guard && two.now.choices! > 1, "a guard");
  const { slot, } = two.now.guard!;
  one.send({ act: "cycle" });
  two.send({ act: "cycle" });
  await until(() => two.now.guard && two.now.guard.slot !== slot, "another one");
  two.send({ held: strike, tapped: 0, guard: two.now.assignment });
  assert.ok(one.states.every(s => !("guard" in s) && !("assignment" in s) && !("choices" in s)));
  assert.ok(one.states.every(s => s.people[1].wounds === null), "his wounds are not his guard's");
  assert.ok(two.states.every(s => s.people[1].wounds === 0));
  one.send({ act: "surrender" });
  assert.equal((await played).winner, "b");
});

test("two enemies in a castle see different screens and only their own wounds", { skip }, async () => {
  const room = newRoom();
  const people: Participant[] = [{ ...pair[0], part: "intruder", wounded: true }, { ...pair[1], part: "owner" }];
  void room.play(request(people, { kind: "melee", mission: 5, difficulty: 1, alone: true }));
  const one = enter(room, "p1"), two = enter(room, "p2");
  for (const p of [one, two]) p.send({ act: "ready" });
  await until(() => one.screens.length && two.screens.length, "screens");
  assert.notDeepEqual(one.screens.at(-1), two.screens.at(-1));
  for (const s of one.states) assert.deepEqual(s.people.map(p => p.wounds), [1, null]);
  for (const s of two.states) assert.deepEqual(s.people.map(p => p.wounds), [null, 0]);
});

test("a battle's commanders are not told the enemy's strength, and an ally watches his own side's", async () => {
  const room = newRoom();
  const people = [someone("aki", "a", human("p1"), { part: "commander" }), someone("bun", "d", human("p2"), { part: "commander" }),
    someone("chie", "d", human("p3"), { part: "ally" })];
  const setup = { ...field, commanders: { aki: { generalship: 71 }, bun: { generalship: 53 } } };
  const played = room.play(request(people, setup), { bun: "B" });
  const one = enter(room);
  assert.equal(one.now.phase, "gathering");
  const two = enter(room), ally = enter(room, "p3");
  await until(() => one.battles.length && two.battles.length && ally.battles.length, "deployment");
  const strength = (p: typeof one) => { const { generalship, enemyGeneralship, playerSize, enemySize } = p.battles.at(-1)!.frame.setup; return [generalship, enemyGeneralship, playerSize, enemySize]; };
  // (bun asked for red, which is the army at the bottom: the attacker is at the top)
  assert.deepEqual([one.now.people.map(p => p.color), strength(one), strength(two), strength(ally)],
    [["A", "B", "B"], [0, 71, 0, 90], [53, 0, 90, 0], [53, 0, 90, 0]]);
  assert.ok(one.battles[0].frame.terrain && one.battles.slice(1).every(b => !b.frame.terrain), "the terrain once");

  ally.send({ battle: { type: "ready" } });
  two.leave();
  one.send({ battle: { type: "ready" } });
  await until(() => one.battles.at(-1)!.ready, "aki is ready");
  const back = enter(room, "p2");
  assert.ok(!back.now.paused, "deployment goes on by itself");
  await until(() => back.battles.length, "his view again");
  assert.ok(back.battles[0].frame.terrain && back.battles[0].otherReady && !back.battles.at(-1)!.live);
  back.send({ battle: { type: "ready" } });
  await until(() => one.battles.at(-1)!.live && ally.battles.at(-1)!.live, "the battle");
  ally.leave();
  assert.ok(!one.now.paused, "nobody waits for an ally");
  one.send({ act: "surrender" });
  const result = await played;
  assert.deepEqual([result.winner, ...result.participants.map(p => p.fate)], ["d", "surrendered", "survived", "survived"]);
});

test("a step that breaks down is played again as its next attempt", { skip }, async () => {
  let broken = true;
  const room = newRoom(() => {
    if (broken) throw new Error("no files");
    return game!;
  });
  const alone = [pair[0], someone("bun", "b", ai)];
  const played = room.play(request(alone, duel));
  const one = enter(room);
  one.send({ act: "ready" });
  await assert.rejects(played, /no files/);
  assert.equal(one.now.phase, "stopped");
  broken = false;
  assert.throws(() => room.play(request(alone, duel)), "the same attempt");
  const again = room.play(request(alone, duel, { attempt: 1 }));
  assert.ok(!one.now.people[0].ready);
  one.send({ act: "ready" });
  await until(() => one.now.phase === "fight", "the second attempt");
  one.send({ act: "surrender" });
  assert.equal((await again).attempt, 1);
});

test("swapping colours changes nothing for the characters", { skip }, async () => {
  const fight: Player = m => {
    const [a, b] = [m.actors[m.slots[0]], m.actors[m.slots[1]]];
    return a && b ? toward(a, b) | (gap(a, b) < 40 ? strike : 0) : 0;
  };
  const cases: [Participant[], EncounterRequest["setup"], Player][] = [
    [pair, { kind: "melee", mission: 0x11, difficulty: 1, alone: true }, fight],
    [[pair[0], { ...pair[1], side: "a" }], { kind: "melee", mission: gamblers, difficulty: 1 }, fight],
    [[{ ...pair[0], part: "intruder" }, { ...pair[1], part: "owner" }], { kind: "melee", mission: 5, difficulty: 1 }, () => down],
  ];
  for (const [people, setup, first] of cases) {
    const asked = request(people, setup, { seed: 2 });
    const [red, blue] = await Promise.all((["B", "A"] as const).map(async color => {
      const colors: Colors = { aki: color, bun: color === "B" ? "A" : "B" }, planned = plan(asked, false, colors);
      assert.ok(planned.mode === "melee");
      assert.equal(planned.setup.blue, color === "A");
      const { states, end } = await melee(planned.setup, first, () => 0, 80);
      assert.ok(end, "never ended");
      return { states, seats: planned.seats, result: meleeResult(asked, planned, meleeEnd(end)) };
    }));
    assert.deepEqual(red, blue);
  }
});

test("every scenario's first step can be played, and a castle's duel takes the less wounded one", () => {
  for (const { next } of Object.values(scenarios)) plan(request([], duel, next([])!));
  const reached = { world: "w", action: "a", encounter: "e", step: 0, attempt: 0, objective: "", kind: "melee" as const, winner: "attack",
    participants: [["aki", 1], ["bun", 0]].map(([c, wounds]) => ({ household: "", character: c as string, fate: "survived" as const, wounds: wounds as number })),
    duel: { challengers: ["aki", "bun"], opponent: "shogen" } };
  assert.deepEqual(scenarios.castle.next([reached])!.participants.map(p => [p.character, !!p.wounded]), [["bun", false], ["shogen", false]]);
  assert.equal(scenarios.castle.next([{ ...reached, duel: undefined }]), undefined);
});
