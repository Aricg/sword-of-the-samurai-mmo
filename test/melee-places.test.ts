import assert from "node:assert/strict";
import test from "node:test";
import { gap, idle, melee, skip, type Melee } from "./melee-run.ts";
import type { MeleeMap } from "../scripts/melee-screens.ts";

const forest = { mission: 0x12, place: 1 };

/** The map and its crowns once the fight has begun. */
async function look(seed: number, place = forest.place) {
  let seen: { map: Uint8Array; melee: MeleeMap } | undefined;
  await melee({ ...forest, place, seed }, idle, idle, 0.3, idle, (frame, pixels) => { seen = { map: pixels.slice(), melee: frame }; });
  return seen!;
}

test("a seed lays its own forest, and always the same one", { skip }, async () => {
  const [a, again, other, village] = await Promise.all([look(1), look(1), look(2), look(1, 0)]);
  const [{ x, y, width, height, pixels, doors }] = a.melee.roofs!;
  assert.deepEqual([a.melee.roofs!.length, x, y, width, height, doors.length], [1, 0, 0, 308, 392, 0]);
  assert.deepEqual(pixels, again.melee.roofs![0].pixels);
  assert.notDeepEqual(pixels, other.melee.roofs![0].pixels);
  const covered = pixels.filter(p => p !== 0xff).length / pixels.length;
  assert.ok(covered > 0.15 && covered < 0.6, "crowns over " + covered);
  assert.ok(village.melee.roofs!.length > 1);
});

test("leaves cover a quarter of whoever is behind them", { skip }, async () => {
  let hidden = 0, shown = 0;
  await Promise.all([1, 2].map(seed => {
    let bare: Uint8Array | undefined;
    return melee({ ...forest, seed }, idle, idle, 6, idle, ({ roofs, actors }, map) => {
      const { pixels, width } = roofs![0];
      bare ??= pixels.slice();
      for (const actor of actors) {
        if (!actor || actor.y < 24 || actor.y > 370) continue;
        for (let y = actor.y - 2; y < actor.y + 6; y++)
          for (let x = Math.max(0, actor.x); x < Math.min(width, actor.x + 8); x++) {
            const k = y * width + x, leaf = bare[k];
            if (leaf === 0xff || map[y * 320 + x] === leaf) continue;
            if (pixels[k] === 0xff) shown++;
            else if (pixels[k] === leaf) hidden++;
          }
      }
    });
  }));
  assert.ok(shown > 200, "nobody went behind a tree: " + shown);
  assert.ok(hidden > 0 && hidden / (hidden + shown) < 0.3, hidden + " hidden, " + shown + " shown");
});

test("the bandits find their way round the trunks to a samurai who waits", { skip }, async () => {
  const runs = await Promise.all([1, 2, 3, 4, 5, 6].map(seed => melee({ ...forest, play: 2, nativeGuards: true, seed }, idle, idle, 40)));
  for (const [i, { states }] of runs.entries()) {
    const near = (m: Melee) => m.actors.some((a, e) => e && a.state && gap(a, m.actors[0]) < 34);
    assert.ok(states.some(near), "nobody came in the forest of seed " + (i + 1));
    assert.equal(states.at(-1)!.wounds[0], 2);
  }
});
