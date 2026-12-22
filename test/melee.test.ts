// The native melee of two samurai, allied or enemies.
import assert from "node:assert/strict";
import { test } from "node:test";
import { mapPixels, MeleeScreens, type MeleeMap } from "../scripts/melee-screens.ts";
import { pixels, placeOf, places } from "../src/fight/protocol.ts";
import { down, gamblers, gap, idle, left, melee, right, skip, strike, toward, up, wanderer, type Melee, type Player }
  from "./melee-run.ts";

const castle = 0x05, home = 0x0c, fields = 0x11, village = 0x12;
const samurai = (m: Melee, role: number) => m.actors[m.slots[role]];
/** Goes for whoever is near, his ally excepted. */
const swordsman = (role: number, enemies = false): Player => m => {
  const me = samurai(m, role);
  if (!me) return 0;
  const near = m.actors.filter((a, e) => a !== me && a.state && a.wounds < 2 && (enemies || e !== m.slots[1 - role]))
    .sort((a, b) => gap(a, me) - gap(b, me))[0];
  return near && gap(near, me) < 70 ? (gap(near, me) > 22 ? toward(me, near) : 0) | strike : 0;
};

test("each player moves his own samurai, and only him", { skip }, async () => {
  const { states } = await melee({ mission: village }, m => m.t > 1 && m.t < 1.6 ? left : 0, m => m.t > 2 && m.t < 2.6 ? up : 0, 3);
  const at = (t: number) => states.find(m => m.t >= t)!;
  const [start, first, second] = [at(0.5), at(1.9), at(2.9)].map(m => [samurai(m, 0), samurai(m, 1)]);
  assert.ok(gap(start[0], start[1]) <= 32, "they start side by side: " + gap(start[0], start[1]));
  assert.ok(first[0].x < start[0].x - 8 && gap(first[1], start[1]) === 0);
  assert.ok(second[1].y < start[1].y - 8 && gap(second[0], first[0]) === 0);
});

test("everywhere two allies start together and two enemies apart", { skip }, async () => {
  for (const at of places) {
    const { mission, ground } = at, place = placeOf(at);
    const [allies, enemies] = await Promise.all([0, 1].map(play => melee({ mission, place, play }, idle, idle, 0.5)));
    const [together, apart] = [allies, enemies].map(({ states }) => gap(samurai(states[0], 0), samurai(states[0], 1)));
    assert.ok(together >= 12 && together <= 40, mission + " together: " + together);
    assert.ok(apart > 90, mission + " apart: " + apart);
    assert.equal(enemies.states[0].seated, ground === "castle");
  }
});

test("the bandits go for both allies, and whoever is left fights on", { skip }, async () => {
  const runs = await Promise.all([1, 2, 3].map(seed => melee({ mission: fields, seed }, idle, idle, 40)));
  const order = runs.map(({ states, end }) => {
    assert.deepEqual(end!.slice(0, 2), [0, 1], "both fell");
    assert.deepEqual(states.at(-1)!.wounds.filter(n => n >= 2).length >= 1, true);
    const one = states.findIndex(m => m.slots.includes(-1));
    assert.ok(one > 0 && states.length - one > 60, "the other one went on for " + (states.length - one));
    return states[one].slots.indexOf(-1);
  });
  assert.equal(new Set(order).size, 2, "now the one, now the other falls first: " + order);
});

test("allies can cut each other", { skip }, async () => {
  const at: Player = m => samurai(m, 0) && samurai(m, 1) ? toward(samurai(m, 0), samurai(m, 1)) | strike : 0;
  const { states } = await melee({ mission: village }, at, idle, 12);
  const hit = states.find(m => m.wounds[1]);
  assert.ok(hit && hit.felled === 0, "never hit");
});

test("two allies clear the gamblers", { skip }, async () => {
  const runs = await Promise.all([1, 2].map(seed =>
    melee({ mission: gamblers, level: 0, seed }, swordsman(0), swordsman(1), 110)));
  const ended = runs.filter(r => r.end && !r.end[1]);
  assert.ok(ended.length, JSON.stringify(runs.map(r => r.end)));
  for (const { end } of ended) assert.equal(end![10], 1, JSON.stringify(end));
});

test("two enemies without bandits fight it out", { skip }, async () => {
  const hunt = (role: number): Player => m => toward(samurai(m, role), samurai(m, 1 - role)) |
    (gap(samurai(m, 0), samurai(m, 1)) < 40 ? strike : 0);
  const { states, end } = await melee({ mission: fields, play: 1, alone: true, seed: 2 }, hunt(0), idle, 80);
  assert.deepEqual(end?.slice(8, 10), [1, 1]);
  assert.ok(states.every(m => m.actors.filter(a => a.state).length <= 2));
});

test("the owner sits until he moves; his guards are after the intruder only", { skip }, async () => {
  const { states, end } = await melee({ mission: castle, play: 1 }, idle, m => m.t > 2 && m.t < 3 ? right : 0, 60);
  assert.ok(states.filter(m => m.t < 2).every(m => m.seated) && !states.find(m => m.t > 3)!.seated);
  assert.deepEqual(end!.slice(8, 10), [0, 1]);
  assert.ok(states.every(m => !m.wounds[1]));
});

test("at home the attackers are after the owner only", { skip }, async () => {
  const { states, end } = await melee({ mission: home, play: 1 }, idle, idle, 60);
  assert.deepEqual(end!.slice(8, 10), [0, 1]);
  assert.ok(states.every(m => !m.wounds[1]));
});

test("an intruder is shown only where he has been, each player around his own samurai", { skip }, async () => {
  const maps: MeleeMap[] = [], slots: Melee[] = [];
  await melee({ mission: castle, play: 1 }, m => (slots.push(m), m.t > 1 ? wanderer(1)(m) : 0), idle, 3, idle, map => { maps.push(map); });
  for (const map of maps) {
    const [intruder, owner] = map.seen!;
    assert.ok(owner.every(Boolean) && intruder.some(Boolean) && !intruder.every(Boolean));
  }
  const last = maps.at(-1)!, m = slots.at(-1)!;
  for (const role of [0, 1]) {
    const y = samurai(m, role).y - last.views[role];
    assert.ok(y >= 0 && y < 200, "role " + role + " off his screen: " + y);
  }
  const drawn = new Uint8Array(mapPixels + 768).fill(7, 0, mapPixels);
  const [intruder, owner] = new MeleeScreens().compose(drawn, last).map(s => s.subarray(0, pixels).filter(c => !c).length);
  assert.ok(intruder > 20000 && owner < 8000, JSON.stringify([intruder, owner]));
});

test("walking out of the castle gives up", { skip }, async () => {
  const { end } = await melee({ mission: castle, play: 1, alone: true }, () => down, idle, 10);
  assert.deepEqual(end!.slice(8, 10), [0, 0]);
});
