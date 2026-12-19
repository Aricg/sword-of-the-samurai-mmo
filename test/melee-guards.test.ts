// The native melee of a samurai against the guards' defender.
import assert from "node:assert/strict";
import { test } from "node:test";
import { mapPixels, MeleeScreens } from "../scripts/melee-screens.ts";
import { pixels } from "../src/fight/protocol.ts";
import { down, gamblers, gap, hunter, idle, ishiyama, left, melee, skip, up, wanderer,
  type Actor, type Melee } from "./melee-run.ts";

const play = 2;
test("the defender moves his guard while the others go on by themselves", { skip }, async () => {
  const [held, native] = await Promise.all([
    melee({ play, mission: gamblers }, idle, m => m.guard ? up | left : 0, 9),
    melee({ play, mission: gamblers, nativeGuards: true }, idle, idle, 9)]);
  const first = held.states.findIndex(m => m.guard), { guard } = held.states[first];
  const last = held.states.filter(m => m.guard === guard).at(-1)!;
  assert.ok(held.states[0].fast, "the slow machine's melee");
  assert.ok(native.states.every(m => !m.guard));
  // He goes up and to the left as told. The others close in, as the original's all do.
  const from = held.states[first].actors, closer = (a: Actor[], e: number) => gap(from[e], from[0]) - gap(a[e], a[0]);
  const [was, is] = [from[guard], last.actors[guard]];
  assert.ok(is.x <= was.x && is.y <= was.y && gap(is, was) > 8, JSON.stringify([was, is]));
  assert.ok([1, 2, 3, 4, 5, 6].filter(e => e !== guard && closer(last.actors, e) > 20).length >= 2);
});

test("until he directs somebody the defender changes nothing", { skip }, async () => {
  const [with_, without] = await Promise.all([false, true].map(nativeGuards =>
    melee({ play, mission: ishiyama, seed: 3, nativeGuards }, wanderer(3), hunter, 14)));
  const first = with_.states.findIndex(m => m.guard);
  assert.ok(first > 300, "directed from step " + first);
  const actors = (states: Melee[]) => JSON.stringify(states.slice(0, first).map(m => m.actors));
  assert.equal(actors(with_.states), actors(without.states));
});

test("a guard is only directed while he hunts, and each assignment has its own number", { skip }, async () => {
  const runs = await Promise.all([2, 4].map(seed => melee({ play, mission: ishiyama, seed }, wanderer(seed), hunter, 60)));
  let lost = 0, ran = 0, strikes = 0;
  for (const { states } of runs)
    for (const [i, m] of states.entries()) {
      const before = states[i - 1], actor = m.actors[m.guard];
      if (m.guard) assert.ok(actor.state === 2 && actor.wounds < 2, "directed " + JSON.stringify(actor));
      if (!before) continue;
      if (m.guard !== before.guard) assert.ok(m.assignment > before.assignment);
      else assert.equal(m.assignment, before.assignment);
      if (before.guard && !m.guard) lost++, ran += +(m.actors[before.guard].state === 3);
      if (m.guard && m.guard === before.guard && actor.striking && !before.actors[m.guard].striking) {
        strikes++;
        assert.ok(before.actors[m.guard].recovery <= 1, "struck again before his recovery was over");
        assert.ok(actor.recovery > 12);
      }
    }
  assert.ok(lost > 1 && strikes > 3, JSON.stringify({ lost, ran, strikes }));
});

test("the defender can take another guard", { skip }, async () => {
  const { states } = await melee({ play, mission: gamblers }, idle, idle, 3, m => m.t > 1 && m.assignment === 1 ? 1 : 0);
  const taken = states.filter(m => m.guard).map(m => m.guard);
  assert.equal(new Set(taken).size, 2);
  assert.equal(states.at(-1)!.assignment, 2);
});

test("directed guards fell the samurai", { skip }, async () => {
  const { end } = await melee({ play, mission: gamblers }, idle, hunter, 60);
  assert.deepEqual(end!.slice(0, 4), [0, 1, 1, 0]);
});

test("the samurai can leave with nothing done", { skip }, async () => {
  const { end } = await melee({ play, mission: ishiyama }, () => down, idle, 20);
  assert.deepEqual(end!.slice(0, 7), [0, 0, 0, 0, 0, 0, 0]);
});

test("the mark is the defender's alone and hidden guards leave no sign", () => {
  const screen = new Uint8Array(mapPixels + 768), actor = (x: number, visible: boolean) => ({ x, y: 300, wounds: 1, visible });
  const frame = (a: ReturnType<typeof actor>) => ({ floor: 0, scroll: 0, views: [192, 192] as [number, number], seen: null, paused: false, actors: [null, a, null, null, null, null, null] });
  const drawn = (s: Uint8Array) => new Set(s.subarray(0, pixels));
  const [samurai, defender] = new MeleeScreens().compose(screen, frame(actor(100, true)), 1);
  assert.ok(!drawn(samurai).has(253) && drawn(defender).has(253));
  const [hidden, hiddenToo] = new MeleeScreens().compose(screen, frame(actor(100, false)), 1);
  assert.deepEqual([...drawn(hidden), ...drawn(hiddenToo)], [0, 0]);
});
