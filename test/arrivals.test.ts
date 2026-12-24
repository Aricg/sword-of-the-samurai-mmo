// Whoever comes into a fight under way: men onto a battlefield, a samurai into a melee.
import assert from "node:assert/strict";
import { test } from "node:test";
import { battleResult } from "../scripts/campaign/encounter.ts";
import { charge, field, open } from "./battle-run.ts";
import { ai, human, request, someone } from "./encounter-run.ts";
import { hunter, idle, melee, skip, up } from "./melee-run.ts";

const aki = someone("aki", "a", human("p1"), { part: "commander" });

test("men who march onto a battlefield under way fight in it, and count among its losses", async () => {
  const asked = request([aki, someone("bun", "d", ai, { part: "commander" })], field);
  const { planned, battle } = await open(asked);
  battle.control(0, { type: "ready" });
  for (let i = 0; i < 100; i++) battle.step();
  const men = () => battle.models[0].forces.filter(f => f.side === "B").reduce((n, f) => n + f.men, 0), before = men();
  const { started } = battle.end(), [a, b] = started;
  battle.reinforce(0, 64);
  battle.step();
  const came = battle.end().started[0] - a;
  battle.step();  // (who is on the field is told before the step)
  assert.ok(came > 0);
  assert.equal(battle.end().started[1], b);
  assert.equal(men() - before, came);
  const mine = battle.models[0].troops.filter(f => f.side === "B");
  assert.equal(new Set(mine.map(f => f.number)).size, mine.length, "each unit has a number of its own");
  let n = 0;
  while (!battle.step() && ++n < 6000) {
    const order = charge(battle.models[0]);
    if (order) battle.control(0, order);
  }
  assert.ok(n < 6000);
  assert.ok(battleResult(asked, planned, battle.end()));
});

test("a commander who arrives takes the army over from the AI", async () => {
  const { battle } = await open(request([someone("aki", "a", ai, { part: "commander" }), someone("bun", "d", ai, { part: "commander" })], field));
  for (let i = 0; i < 200; i++) battle.step();
  battle.lead(1);
  const [red, blue] = battle.models;
  assert.ok(red.general);
  assert.equal(blue.general, undefined);
  for (let i = 0; i < 50; i++) battle.step();
  const units = blue.troops.filter(u => u.side === blue.side).map(u => u.index);
  battle.control(1, { type: "command", order: { kind: "move", units, point: { x: 300, y: 300 } } });
  assert.ok(blue.orders.size, "his orders stand");
  const before = blue.troops.filter(u => units.includes(u.index)).map(u => u.y);
  for (let i = 0; i < 30; i++) battle.step();
  assert.notDeepEqual(blue.troops.filter(u => units.includes(u.index)).map(u => u.y), before);
});


const alone = { level: 1, play: 2, nativeGuards: true } as const;
/** Somebody comes in after two seconds, in which the samurai has walked up: the melee before and after, and what each of them saw of the castle at the end. */
async function joined(setup: Parameters<typeof melee>[0], how: number) {
  let told = false, seen: [Uint8Array, Uint8Array] | null = null;
  const { states } = await melee(setup, m => m.t < 1.5 ? up : 0, m => m.t > 3 ? up : 0, 4, idle, map => { seen = map.seen; }, idle, m => told || m.t < 2 ? 0 : (told = true, how));
  const after = states.findIndex(s => s.t > 2.3);
  return { before: states[after - 40], first: states[after], last: states.at(-1)!, seen: (seen as [Uint8Array, Uint8Array] | null)?.map(s => s.reduce((a, b) => a + b, 0)) };
}
test("a second samurai comes into a melee at the bottom of the screen, wounded if he was, and at the door of a castle", { skip }, async () => {
  for (const [mission, wounded] of [[0x12, 0], [0x12, 4], [5, 0]] as const) {
    const { before, first, last } = await joined({ ...alone, mission, seed: 3 }, 1 | wounded);
    assert.deepEqual([before.slots, first.slots, first.wounds], [[0, -1], [0, 1], [0, wounded ? 1 : 0]]);
    const [his, other] = [first.actors[1], first.actors[0]];
    assert.ok(his.state && his.y > other.y + 40 && his.y - other.y < 110, "below the first one, on his screen: " + his.y + " and " + other.y);
    assert.ok(last.actors[1].y < his.y, "he walks where his player says");
  }
});

test("the defender of the lord comes in by the door, knows the whole castle, and does not show it to the intruder", { skip }, async () => {
  const { first, last, seen } = await joined({ ...alone, mission: 5, seed: 3 }, 2);
  assert.deepEqual([first.slots, first.seated], [[0, 1], false]);
  assert.ok(first.actors[1].y > first.actors[0].y + 40 && last.actors[1].y < first.actors[1].y);
  assert.ok(seen && seen[1] === 154 && seen[0] < 60, String(seen));
});

test("somebody can take the guards over from the program", { skip }, async () => {
  // (a director has no guard until the samurai meets one)
  const { states } = await melee({ ...alone, mission: 5, seed: 3 }, () => up, hunter, 12, idle, undefined, idle, m => m.t < 2 ? 0 : 3);
  assert.ok(states.every(s => s.slots[1] === -1 && (s.t > 2 || !s.guard)));
  assert.ok(states.some(s => s.guard && s.choices), "a guard to direct");
});
