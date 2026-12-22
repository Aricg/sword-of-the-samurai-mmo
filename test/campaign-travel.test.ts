// The host's travel data, movement and the boundary between walking and the rest of a campaign.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { provinceMaps } from "../scripts/campaign/map.ts";
import { provinces } from "../scripts/campaign/provinces.ts";
import { answer, claim, createWorld, nextDuel, offered, order, peers, position, release, resolve, travel, view, walk, whereabouts } from "../scripts/campaign/world.ts";
import { canStep, duration, exitAt, ferry, gateAt, landAt, near, route, type Roads } from "../src/campaign/travel.ts";
import type { World } from "../src/campaign/world.ts";

const skip = !existsSync("OpenSamurai-data/RP.CAT") && "needs the game's files";
test("all 48 maps have four reachable estates and up to four castles, including Izumi's island", { skip }, async () => {
  const pictures = new Set<string>(), ways = new Set<string>();
  for (const province of Object.keys(provinces)) {
    const maps = await provinceMaps("OpenSamurai-data", province, 42), map = maps[3];
    maps.forEach((m, i) => {
      assert.deepEqual(m.gates, map.gates.slice(0, 5 + i), province);
      assert.ok(!m.tiles.some(t => t > 0x6a + i && t <= 0x6d), province);
      // Each castle is painted where its gate is, and nothing else has changed.
      if (!i) return;
      const before = Buffer.from(maps[i - 1].picture, "base64"), { x, y } = m.gates[4 + i];
      const painted = [...Buffer.from(m.picture, "base64").entries()].filter(([p, c]) => c !== before[p]).map(([p]) => p);
      assert.ok(painted.length > 30 && painted.every(p => Math.abs(p % 320 - x) <= 12 && Math.abs(Math.floor(p / 320) - y) <= 12), province + " " + i + " " + painted.length);
    });
    assert.equal(Buffer.from(map.picture, "base64").length, 320*200);
    assert.equal(Buffer.from(map.walkers, "base64").length, 32*18*14);
    assert.equal(Buffer.from(map.portraits, "base64").length, 16*64*100);
    assert.equal(map.tiles.length, 400);
    pictures.add(map.picture);
    // Every province has both kinds of wood, and they are never on a road, at a gate or under an arrow.
    const woods = Object.entries(map.woods!);
    assert.deepEqual([...new Set(woods.map(([, wood]) => wood))].sort(), ["Bamboo", "Forest"], province);
    for (const [cell, wood] of woods) {
      assert.equal(landAt(map, +cell), wood);
      assert.ok(map.tiles[+cell] !== 0x34 && !gateAt(map, +cell) && !exitAt(map, +cell), province + " " + cell);
    }
    assert.equal(new Set(map.exits!.map(e => JSON.stringify(e.sign))).size, map.exits!.length, province);
    for (const exit of map.exits!) {
      ways.add(province + " " + exit.province);
      for (const cell of exit.cells) {
        assert.equal(exitAt(map, cell), exit);
        assert.ok(route(map, map.gates[0].cell, cell).length, province + " to " + exit.province);
      }
      // The name that is found belongs to the arrow.
      const { x, y, w, h } = exit.sign!, cell = exit.cells[0], dx = cell%20*16 + 8, dy = Math.floor(cell/20)*10 + 5;
      assert.ok(Math.hypot(Math.max(x-dx, 0, dx-x-w), Math.max(y-dy, 0, dy-y-h)) < 30, province + " " + exit.province);
    }
    const crosses = (from: number, to: number) => route(map, from, to).some((cell, i, path) => !near(i ? path[i - 1] : from, cell));
    const island = new Set(map.gates.filter(g => crosses(map.gates[0].cell, g.cell)).map(g => g.household));
    assert.equal(island.has("lord"), province === "Izumi");
    for (const gate of map.gates) {
      const center = Math.floor(gate.x/16) + 20*Math.floor(gate.y/10);
      assert.equal(gateAt(map, center), gate, province);
      for (const start of map.gates) if (start !== gate) {
        const path = route(map, start.cell, gate.cell);
        assert.equal(path.at(-1), gate.cell, province);
        let from = start.cell, crossed = false;
        for (const to of path) {
          assert.ok(canStep(map, from, to));
          if (!near(from, to)) {
            assert.equal(ferry(map, from), to);
            crossed = true;
          }
          from = to;
        }
        assert.equal(crossed, island.has(gate.household) !== island.has(start.household));
      }
    }
  }
  assert.equal(pictures.size, 48);
  assert.equal(ways.size, 202);
  for (const way of ways) assert.ok(ways.has(way.split(" ").reverse().join(" ")), way);
});

const head = (w: World, h: string) => w.characters[w.households[h].character];
const a = "house-1", b = "house-2", rest = { action: "rest" } as const;
function crossroads(): Roads {
  const tiles = Array<number>(400).fill(0x35);
  const gates = [a, b, "house-3", "house-4", "lord"].map((household, i) => {
    const cell = [21, 24, 51, 78, 213][i];
    tiles[cell] = 0x66+i;
    return { household, cell, x: cell%20 * 16 + 8, y: Math.floor(cell/20)*10 + 5 };
  });
  tiles[20] = 0xff;
  tiles[44] = 0x67;
  return { tiles, gates };
}
test("no edge wrap, impassable sea, faster roads and slower hills", () => {
  const map = crossroads();
  assert.ok(!canStep(map, 39, 40) && !canStep(map, 21, 20) && !canStep(map, 21, 24));
  map.tiles[1] = 0xff;
  assert.ok(!canStep(map, 21, 0));
  map.tiles[22] = 0x34;
  map.tiles[23] = 8;
  assert.ok(duration(map, 22, 23) < duration(map, 21, 22) && duration(map, 23, 24) > duration(map, 21, 22));
});
test("a wood names its cell, and RP's terrain still sets the pace", () => {
  const w = createWorld("w", 2, "Omi"), map = crossroads(), p = claim(w, "Aki", a);
  assert.ok(typeof p !== "string");
  const pace = duration(map, 22, 23);
  map.woods = { 22: "Forest", 23: "Bamboo" };
  assert.deepEqual([22, 23, 25].map(cell => landAt(map, cell)), ["Forest", "Bamboo", "Open country"]);
  assert.equal(duration(map, 22, 23), pace);
  assert.ok(walk(w, map, a, 21, 22, { mode: "alone" }));
  assert.equal(view(w, p.player, () => true, () => false, null, undefined, map).households[0].at, "Forest");
});
test("enter only at the right gate, on either of its cells, and only then act there", () => {
  for (const end of [24, 44]) {
    const w = createWorld("w", 2, "Omi"), map = crossroads(), visit = { action: "visit", target: b } as const;
    head(w, a).travelMode = "troops";
    const available = () => offered(w, a, visit, map);
    assert.ok(!available());
    assert.equal(walk(w, map, a, 21, end), false);
    for (const to of [22, 23, end]) {
      assert.ok(walk(w, map, a, position(w, map, a), to));
      assert.equal(available(), to === end);
      assert.ok(!offered(w, a, { action: "raid", target: b }, map));
      assert.ok(!offered(w, a, { action: "give" }, map));
    }
    for (const h of peers(w)) order(w, h, h === a ? visit : rest);
    assert.ok(!walk(w, map, a, end, 23));
    resolve(w, map);
    assert.equal(w.round, 1);
    assert.equal(position(w, map, a), 24);
    assert.ok(offered(w, a, { action: "raid", target: b }, map));
    assert.ok(walk(w, map, a, 24, 23));
    assert.ok(!offered(w, b, { action: "challenge", target: a }, map));
  }
});
test("rivals meet on adjacent cells, can refuse or duel outdoors, and can pass without a fight", () => {
  const w = createWorld("w", 2, "Omi"), map = crossroads(), challenge = { action: "challenge", target: b } as const;
  const p = claim(w, "Aki", a);
  assert.notEqual(typeof claim(w, "Bun", b), "string");
  assert.ok(typeof p !== "string");
  assert.ok(walk(w, map, a, 21, 22, { mode: "troops" }) && !offered(w, a, challenge, map));
  assert.ok(walk(w, map, b, 24, 23, { mode: "alone" }) && offered(w, a, challenge, map));
  const page = view(w, p.player, () => true, () => false, null, undefined, map);
  assert.deepEqual(page.own?.options.map(o => o.order.action), ["rest", "challenge"]);
  assert.equal(page.households[1].cell, 23);
  for (const h of peers(w)) order(w, h, h === a ? challenge : rest);
  const left = structuredClone(w);
  order(left, b, null);
  assert.ok(walk(left, map, b, 23, 24));
  resolve(left, map);
  assert.equal(left.challenges, 0);
  resolve(w, map);
  assert.equal(w.affairs[0].stage, "answer");
  assert.ok(!walk(w, map, b, 23, 24));
  const accepted = structuredClone(w);
  answer(accepted, true);
  const { setup } = nextDuel(accepted, () => false);
  assert.ok(setup.kind === "duel" && setup.background === 1);
  answer(w, false);
  resolve(w, map);
  assert.equal(position(w, map, a), 21);
  assert.equal(head(w, a).travelMode, undefined);
  assert.equal(position(w, map, b), 23);
});
test("over the border and back: who is there sees and meets whom, and nobody reaches a gate from there", () => {
  const w = createWorld("w", 2, "Omi"), home = crossroads(), abroad: Roads = { tiles: Array<number>(400).fill(0x35), gates: [] };
  home.exits = [{ province: "Mino", cells: [23] }];
  abroad.exits = [{ province: "Omi", cells: [100, 120] }];
  abroad.tiles[101] = 0x66;
  const p = claim(w, "Aki", a), q = claim(w, "Bun", b), challenge = { action: "challenge", target: b } as const;
  assert.ok(typeof p !== "string" && typeof q !== "string");
  const page = (player?: string) => view(w, player, () => true, () => false, null, undefined, home);
  assert.ok(!travel(w, home, abroad, a, 21), "not from home");
  assert.ok(!walk(w, home, a, 21, 22), "a departure needs a choice");
  assert.ok(!walk(w, home, a, 21, 20, { mode: "alone" }), "a blocked step cannot start a trip");
  assert.equal(head(w, a).travelMode, undefined);
  assert.ok(walk(w, home, a, 21, 22, { mode: "troops" }));
  assert.ok(!walk(w, home, a, 22, 23, { mode: "disguised" }), "no changing on the road");
  assert.ok(walk(w, home, a, 22, 23) && !travel(w, home, abroad, a, 22));
  assert.ok(travel(w, home, abroad, a, 23));
  assert.deepEqual([whereabouts(w, a), position(w, abroad, a)], ["Mino", 100]);
  assert.deepEqual([page(p.player).here, page(p.player).households[0].cell, page(q.player).here], ["Mino", 100, "Omi"]);
  for (const { households } of [page(q.player), page()]) {
    assert.equal(households[0].travelMode, undefined);
    assert.deepEqual([households[0].cell, households[0].host], [undefined, ""]);
    assert.ok(!JSON.stringify(households).includes("Mino"));
  }
  // An estate there is nobody's, though its terrain has the number of one at home.
  assert.ok(walk(w, abroad, a, 100, 101));
  assert.deepEqual(page(p.player).own!.options.map(o => o.order.action), ["rest"]);
  // The same cell in two provinces is no meeting.
  head(w, b).walk = { cell: 101 };
  assert.ok(!offered(w, a, challenge, home) && page(p.player).households[1].cell === undefined);
  head(w, b).walk = { cell: 101, province: "Mino" };
  assert.ok(offered(w, a, challenge, home) && page(p.player).households[1].cell === 101);
  for (const h of peers(w)) order(w, h, rest);
  assert.ok(!travel(w, abroad, home, a, 101));
  resolve(w, home);
  assert.deepEqual([w.round, whereabouts(w, a)], [1, "Mino"]);
  assert.ok(walk(w, abroad, a, 101, 100) && travel(w, abroad, home, a, 100));
  assert.deepEqual(head(w, a).walk, { cell: 23 });
  assert.equal(page().households[0].travelMode, "troops");
  assert.ok(walk(w, home, a, 23, 22) && walk(w, home, a, 22, 21));
  assert.equal(head(w, a).travelMode, undefined);
  assert.ok(!walk(w, home, a, 21, 22) && walk(w, home, a, 21, 22, { mode: "disguised" }));
  release(w, q.player);
  assert.equal(position(w, home, b), 24, "the AI goes on from his estate");
});
