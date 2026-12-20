// The AI goes on in the middle of a melee or battle for a player who is gone.
import assert from "node:assert/strict";
import { test } from "node:test";
import { WebSocket } from "ws";
import { battleResult, meleeResult, plan } from "../scripts/campaign/encounter.ts";
import { encounterRoom } from "../scripts/campaign/room.ts";
import { meleeEnd } from "../scripts/fight-engine.mjs";
import type { MeleeStep, Participant } from "../src/campaign/encounter.ts";
import type { EncounterState } from "../src/campaign/protocol.ts";
import { charge, field, open } from "./battle-run.ts";
import { ai, human, request, someone } from "./encounter-run.ts";
import { gamblers, game, hunter, idle, melee, skip, type Player } from "./melee-run.ts";

const p1 = human("p1"), p2 = human("p2");
const castle: MeleeStep = { kind: "melee", mission: 5, difficulty: 0, lord: "shogen" };
/** `gone`: the roles the AI has from `after` seconds on. */
async function leave(people: Participant[], setup: MeleeStep, gone: number, after: number, seconds: number, players: [Player, Player] = [idle, idle], seed = 1) {
  const asked = request(people, setup, { seed }), planned = plan(asked);
  assert.ok(planned.mode === "melee");
  const { states, end } = await melee(planned.setup, ...players, seconds, idle, undefined, m => m.t >= after ? gone : 0);
  return { states, result: end && meleeResult(asked, planned, meleeEnd(end)) };
}

test("a samurai whose player leaves goes on from where he stands", { skip }, async () => {
  const { states, result } = await leave([someone("aki", "a", p1)], { kind: "melee", mission: gamblers, difficulty: 0 }, 1, 5, 150);
  const at = (t: number) => { const { x, y } = states.find(s => s.t >= t)!.actors[0]; return [x, y]; };
  assert.deepEqual(at(1), at(4.9), "he stood there");
  assert.ok(result, "never ended");
  assert.ok(states.some(s => s.t > 5 && (s.actors[0].x !== at(1)[0] || s.actors[0].y !== at(1)[1])));
});

test("in the lord's castle either of them can be taken over, and the mission stays the same", { skip }, async () => {
  const people = [someone("aki", "attack", p1, { part: "intruder" }), someone("bun", "defense", p2, { part: "defender" })];
  const both = await leave(people, castle, 3, 2, 400, undefined, 3);
  assert.ok(both.result?.winner, "never ended");
  // (the other one's player does nothing. Nor did the intruder's, whom the guards would kill within seconds)
  const intruder = await leave(people, castle, 1, 2, 400, undefined, 3);
  assert.equal(intruder.result?.winner, "attack");
  assert.deepEqual(intruder.result?.duel, { challengers: ["aki"], opponent: "shogen" });
});

test("an intruder taken over late has as much patience as one from the start", { skip }, async () => {
  // (without guards, who would have found him: after six minutes an AI who began the fight walks out)
  const people = [someone("aki", "attack", p1, { part: "intruder" }), someone("bun", "defense", p2, { part: "owner" })];
  const { states, result } = await leave(people, { kind: "melee", mission: 5, difficulty: 0, alone: true }, 1, 400, 800);
  assert.ok(states.at(-1)!.t > 400);
  assert.deepEqual([result?.winner, result?.participants.map(p => p.fate)], ["attack", ["survived", "fell"]]);
});

test("guards whose director leaves are the program's again", { skip }, async () => {
  const people = [someone("aki", "a", p1), someone("bun", "b", p2, { part: "guards" })];
  const { states } = await leave(people, { kind: "melee", mission: gamblers, difficulty: 1 }, 2, 20, 40, [idle, hunter]);
  assert.ok(states.some(s => s.t < 20 && s.guard), "he had one");
  assert.ok(states.filter(s => s.t > 20.2).every(s => !s.guard));
});

for (const swap of [false, true]) test("an army whose commander leaves has the AI's orders from then on" + (swap ? ", from the other end" : ""), async () => {
  const people = [someone("aki", "a", p1, { part: "commander" }), someone("bun", "d", p2, { part: "commander" })];
  const asked = request(people, field, { seed: 3 }), { planned, battle } = await open(asked, swap);
  const gone = planned.setup.attacker, stays = 1 - gone;
  battle.control(0, { type: "ready" });
  battle.control(1, { type: "ready" });
  for (let n = 0; n < 100; n++) {
    assert.ok(!battle.step());
    const order = charge(battle.models[gone]);
    if (order) battle.control(gone, order);
  }
  battle.standIn(gone);
  battle.control(gone, { type: "withdraw" });
  let n = 0;
  while (!battle.step()) assert.ok(++n < 6000, "it never ended");
  assert.ok(battle.models[gone].general!.log.every(o => o.tick >= 100) && battle.models[gone].general!.log.length);
  assert.equal(battle.models[stays].general, undefined);
  assert.deepEqual(battle.end().withdrew, [false, false], "his controls are void");
  battleResult(asked, planned, battle.end());
});

test("a commander who leaves while he deploys fights in the formation he has", async () => {
  const people = [someone("aki", "a", p1, { part: "commander" }), someone("bun", "d", ai, { part: "commander" })];
  const { planned, battle } = await open(request(people, field)), role = planned.seats.indexOf("aki");
  battle.control(role, { type: "next" });
  const { formation, enemyFormation } = battle.models[role].setup;
  assert.ok(!battle.step() && !battle.live);
  battle.standIn(role);
  battle.step();
  assert.ok(battle.live);
  const { setup } = battle.models[role];
  assert.deepEqual([setup.formation, setup.enemyFormation], [formation, enemyFormation]);
});

test("a melee goes on without a player who stays away, and faster without anybody", { skip, timeout: 60000 }, async () => {
  const room = encounterRoom(() => game!, undefined, { identify: c => c, ready: 60_000, grace: 300, waiting: () => true });
  const enter = (credential: string) => {
    const states: EncounterState[] = [], socket = { readyState: WebSocket.OPEN as number, bufferedAmount: 0, close() {}, terminate() {},
      send(data: string | Uint8Array, done?: () => void) {
        if (typeof data === "string") states.push(JSON.parse(data));
        if (done) setTimeout(done, 0);
      } };
    const seat = room.join(socket as unknown as WebSocket, { type: "join", credential });
    assert.ok(typeof seat !== "string");
    return { get now() { return states.at(-1)!; }, leave() { socket.readyState = WebSocket.CLOSED; seat.leave(); },
      ready() { const { id, character, seq } = states.at(-1)!; seat.receive({ type: "input", ...id, character, seq: seq + 1, act: "ready" } as never); } };
  };
  const until = async (met: () => unknown) => { while (!met()) await new Promise(r => setTimeout(r, 10)); };
  try {
    let over = false;
    const people = [someone("aki", "attack", p1, { part: "intruder" }), someone("bun", "defense", p2, { part: "owner" })];
    const played = room.play(request(people, { kind: "melee", mission: 5, difficulty: 0, alone: true })).finally(() => { over = true; });
    const one = enter("p1"), two = enter("p2");
    one.ready();
    two.ready();
    await until(() => one.now.phase === "fight");
    two.leave();
    assert.ok(one.now.paused);
    await until(() => !one.now.paused);
    assert.deepEqual([one.now.phase, one.now.people.map(p => !!p.player), over], ["fight", [true, false], false]);
    const back = enter("p2");
    assert.deepEqual([back.now.relieved, back.now.character], [true, undefined], "the AI keeps his part");
    one.leave();
    const result = await played;
    assert.ok(result.participants.every(p => p.fate !== "surrendered"));
    assert.equal(back.now.phase, "over");
  } finally { room.close(); }
});
