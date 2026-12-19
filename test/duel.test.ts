// The native duel between two humans, on a clock that never waits.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { loadFights, runDuel } from "../scripts/fight-engine.mjs";

const skip = !existsSync("OpenSamurai-data/DUEL.EXE") && "needs the game's files";
const game = skip ? undefined : loadFights("OpenSamurai-data");
const left = 1, right = 2, up = 4, down = 8, sword = 16, parry = 32;
type Fight = { x: number[]; y: number[]; state: number[]; wounds: number[]; fell: number; withdrew: number };
type Input = (n: number, fight: Fight) => [bottom: number, top: number];

async function duel(input: Input, options: { background?: number; wounded?: number; seed?: number } = {}, steps = 1500) {
  let now = 0;
  let leaving = 0;
  const fights: Fight[] = [], screens = new Set<string>();
  // Past `steps` the bottom fighter leaves, so that the program always runs to its own end.
  await runDuel(game!, options, {
    clock: { now: () => now, wait(until: number) { now = Math.max(now, until); return 0; } },
    step(v: Int16Array) {
      const pair = (k: number) => [v[k], v[k + 1]];
      if (fights.length < steps)
        fights.push({ x: pair(0), y: pair(2), state: pair(4), wounds: pair(6), fell: v[10], withdrew: v[11] });
      else leaving ||= 1;
    },
    controls() {
      if (leaving) return leaving++ % 8 ? down : 0;  // (some swings end only when the direction is let go)
      const [b, t] = input(fights.length - 1, fights.at(-1)!);
      return b | t << 8;
    },
    frame(pixels: Uint8Array) {
      if (screens.size < 4) screens.add(Buffer.from(pixels).toString("latin1"));
    },
  });
  return { fights, end: fights.at(-1)!, screens: screens.size };
}
// The screen's controls after half a turn of the arena, and the fight seen that way.
const turn = (c: number) => c & ~15 | (c & 1) << 1 | (c & 2) >> 1 | (c & 4) << 1 | (c & 8) >> 1;
const turned = (f: Fight) => ({ x: f.x.map(v => 0x144 - v).reverse(), y: f.y.map(v => 0xdc - v).reverse(),
  state: [...f.state].reverse(), wounds: [...f.wounds].reverse(),
  fell: f.fell >> 1 | (f.fell & 1) << 1, withdrew: f.withdrew >> 1 | (f.withdrew & 1) << 1 });
// Walk into reach, then cut: the sword with a direction swings, without one it only raises the blade.
const attack = (n: number, f: Fight, forward: number) =>
  f.y[0] - f.y[1] >= 0x18 ? forward : n % 12 < 4 ? sword | forward : 0;

test("every arena draws, and a fighter attacked without a guard falls after four wounds", { skip }, async () => {
  for (const background of [0, 1, 2]) {
    const { end, screens } = await duel((n, f) => [attack(n, f, up), 0], { background });
    assert.deepEqual([end.fell, end.withdrew, end.wounds], [2, 0, [0, 4]]);
    assert.ok(screens > 1);
  }
});

test("either seat plays the same duel", { skip }, async () => {
  for (const seed of [1, 2, 3]) {
    // A repeatable stream of held controls, changed every few steps.
    const stream = (salt: number) => (n: number) => {
      let h = Math.imul(Math.floor(n / 3) + 1, 0x9e3779b1) ^ Math.imul(seed * 77 + salt, 0x85ebca6b);
      h = Math.imul(h ^ h >>> 15, 0x2c1b3c6d); h ^= h >>> 13;
      return h >>> 4 & 15 & (h >>> 9 & 15) | (h & 3 ? sword : h & 4 ? parry : 0);
    };
    const a = stream(1), b = stream(2);
    const one = await duel(n => [a(n), b(n)], { seed }, 600);
    const two = await duel(n => [turn(b(n)), turn(a(n))], { seed }, 600);
    // Chance decides simultaneous blows by seat, so compare up to the first of those.
    const impact = (s: number) => [0x47, 0x53, 0x5e, 0x6f, 0x74].includes(s);
    let n = one.fights.findIndex((f, i) => i > 0 && f.wounds.some((w, k) => w > one.fights[i - 1].wounds[k]) && f.state.some(impact));
    if (n < 0) n = Math.min(one.fights.length, two.fights.length);
    assert.ok(n > 20, "only " + n + " steps to compare");
    const differs = one.fights.slice(0, n).findIndex((f, i) => JSON.stringify(turned(two.fights[i])) !== JSON.stringify(f));
    assert.equal(differs, -1, "seed " + seed + " of " + n + " steps: " +
      JSON.stringify([one.fights[differs - 1], one.fights[differs], turned(two.fights[differs] ?? one.fights[0])]));
  }
});

test("both can withdraw over their own edge", { skip }, async () => {
  const bottom = await duel(() => [down, 0]), top = await duel(() => [0, up]);
  assert.deepEqual([bottom.end.withdrew, bottom.end.fell], [1, 0]);
  assert.deepEqual([top.end.withdrew, top.end.fell], [2, 0]);
  assert.equal(top.fights.length, bottom.fights.length);
});

test("a fighter can bring a wound to the duel", { skip }, async () => {
  for (const wounded of [1, 2, 3])
    assert.deepEqual((await duel(() => [0, 0], { wounded }, 2)).fights[0].wounds, [wounded & 1, wounded >> 1]);
});

test("simultaneous blows wound one fighter, by chance", { skip }, async () => {
  const winners = await Promise.all([1, 2, 3, 4, 5, 6, 7, 8].map(async seed => {
    const { fights } = await duel((n, f) => [attack(n, f, up), attack(n, f, down)], { seed }, 200);
    const first = fights.find(f => f.wounds[0] || f.wounds[1])!;
    assert.ok(!first.wounds[0] !== !first.wounds[1]);
    return first.wounds[0] ? "top" : "bottom";
  }));
  assert.deepEqual([...new Set(winners)].sort(), ["bottom", "top"]);
});

test("a guard stops the cut on its own side only", { skip }, async () => {
  // The top fighter's cuts by the screen's directions, and the recoil of one that is parried.
  const cuts = [[0, 0x48], [left, 0x54], [right, 0x5f]] as const;
  for (const [side, recoil] of cuts)
    for (const [guard] of cuts) {
      const { fights } = await duel((n, f) => {
        const walk = f.y[0] - f.y[1] >= 0x18;
        return [walk && n < 60 ? up : parry | guard, walk && n < 60 ? down : n % 12 < 4 ? sword | down | side : 0];
      }, {}, 60);
      const parried = fights.some((f, i) => f.state[1] === recoil && fights[i - 1].state[1] < recoil - 1), hurt = fights.some(f => f.wounds[0]);
      assert.deepEqual([parried, hurt], side === guard ? [true, false] : [false, true], "cut " + side + ", guard " + guard);
    }
});
