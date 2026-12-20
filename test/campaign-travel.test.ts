// The host's travel data, movement and the boundary between walking and the rest of a campaign.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { provinceMap } from "../scripts/campaign/map.ts";
import { provinces } from "../scripts/campaign/provinces.ts";
import { answer, claim, createWorld, nextDuel, offered, order, peers, position, resolve, view, walk } from "../scripts/campaign/world.ts";
import { canStep, duration, ferry, gateAt, near, route, type Roads } from "../src/campaign/travel.ts";

const skip = !existsSync("OpenSamurai-data/RP.CAT") && "needs the game's files";
test("all 48 rank-one maps have four reachable estates and a castle, including Izumi's island", { skip }, async () => {
  const pictures = new Set<string>();
  for (const province of Object.keys(provinces)) {
    const map = await provinceMap("OpenSamurai-data", province, 42);
    assert.equal(Buffer.from(map.picture, "base64").length, 320*200);
    assert.equal(Buffer.from(map.walkers, "base64").length, 32*18*14);
    assert.equal(Buffer.from(map.portraits, "base64").length, 4*64*100);
    assert.equal(map.tiles.length, 400);
    pictures.add(map.picture);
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
        assert.equal(crossed, province === "Izumi" && [gate, start].some(g => g.household === "lord"));
      }
    }
  }
  assert.equal(pictures.size, 48);
});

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
test("enter only at the right gate, on either of its cells, and only then act there", () => {
  for (const end of [24, 44]) {
    const w = createWorld("w", 2, "Omi"), map = crossroads(), visit = { action: "visit", target: b } as const;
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
  assert.ok(walk(w, map, a, 21, 22) && !offered(w, a, challenge, map));
  assert.ok(walk(w, map, b, 24, 23) && offered(w, a, challenge, map));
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
  assert.equal(position(w, map, b), 23);
});
