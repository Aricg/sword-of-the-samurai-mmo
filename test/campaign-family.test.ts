// Brides, children and heirs in the campaign's world: who marries, who is born and who takes over a house.
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { campaignFile, openStore } from "../scripts/campaign/save.ts";
import { claim, createWorld, nextDuel, open, order, resolve, settle, view } from "../scripts/campaign/world.ts";
import type { News, Relative, World } from "../src/campaign/world.ts";

const head = (w: World, h: string) => w.characters[w.households[h].character];
const join1 = (w: World, name: string, h: string) => {
  const c = claim(w, name, h);
  assert.ok(typeof c !== "string", c as string);
  return c.player;
};
const wife = (): Relative => ({ name: "Hana", kind: "wife", age: 200 }), son = (age: number): Relative => ({ name: "Taro", kind: "son", age, heir: true });
const news = <K extends News["kind"]>(w: World, kind: K) => w.news.filter((n): n is Extract<News, { kind: K }> => n.kind === kind);
/** Two players in the lord's castle, and a bride there. */
function castle(seed = 1) {
  const world = createWorld("w", seed, "Kai"), players = [join1(world, "Aki", "house-1"), join1(world, "Bun", "house-2")];
  for (const h of ["house-1", "house-2"]) Object.assign(head(world, h), { at: "castle", land: 100, troops: 100 });
  world.brides = [{ court: "lord", honor: 100, dowry: 25, until: 5, suitors: [] }];
  return { world, players };
}
const rest = (w: World, ...houses: string[]) => { for (const h of houses) order(w, h, { action: "rest" }); };

test("of those who ask for a bride the first in rank gets her, and nobody twice", () => {
  const { world, players } = castle();
  Object.assign(head(world, "house-1"), { honor: 40 });
  Object.assign(head(world, "house-2"), { honor: 90 });
  // (the AI's samurai would come too, if they could)
  for (const h of ["house-3", "house-4"]) head(world, h).family = [wife()];
  const own = view(world, players[0], () => true, () => false, null).own!;
  assert.deepEqual([own.bride, own.options.find(o => o.order.action === "court")!.change], [{ honor: 100, dowry: 25, rounds: 5 }, { honor: 34, troops: -25, land: -25 }]);
  order(world, "house-1", { action: "court" });
  order(world, "house-2", { action: "court" });
  resolve(world);
  assert.deepEqual([head(world, "house-1").family, head(world, "house-2").family.map(r => r.kind), head(world, "house-2").honor, head(world, "house-2").land], [[], ["wife"], 99, 75]);
  assert.deepEqual([news(world, "wed").map(n => n.household), news(world, "jilted").map(n => [n.household, n.by.household, n.private])], [["house-2"], [["house-1", "house-2", true]]]);
  assert.deepEqual(world.brides, []);
  world.brides = [{ court: "lord", honor: 100, dowry: 25, until: 9, suitors: [] }];
  assert.deepEqual(["house-1", "house-2"].map(h => open(world, h, { action: "court" })), [true, false], "he who is married has a wife");
  head(world, "house-1").land = 25;
  assert.ok(!open(world, "house-1", { action: "court" }), "he could not pay for her");
  Object.assign(head(world, "house-1"), { land: 100, at: "estate-1" });
  assert.ok(!open(world, "house-1", { action: "court" }), "she is in the castle");
});

test("nobody marries a player who did not ask, and a bride does not wait for ever", () => {
  let wed = 0;
  for (let seed = 0; seed < 40; seed++) {
    const { world } = castle(seed);
    for (let i = 0; i < 5; i++) {
      assert.equal(world.brides.length, 1, "round " + i);
      assert.equal(news(world, "wed").length, 0, "the AI gives the players time");
      rest(world, "house-1", "house-2");
      resolve(world);
      if (world.affairs.length) break;
    }
    if (world.affairs.length) continue;
    assert.ok(!world.brides.some(b => b.honor === 100 && b.until === 5));
    assert.ok(!["house-1", "house-2"].some(h => head(world, h).family.length));
    wed += news(world, "wed").length;
  }
  assert.ok(wed > 5, wed + " weddings of the AI's");
});

test("an heir takes over with part of his father's skills at least, and the house's debts; without one the player's game is over and the house is rolled anew", () => {
  const skills = ["honor", "troops", "swordsmanship", "generalship", "land"] as const, after: number[][] = [];
  for (const heir of [son(260), undefined]) {
    const world = createWorld("w", 4, "Kai"), old = { honor: 100, troops: 100, swordsmanship: 100, generalship: 100, land: 100 };
    join1(world, "Aki", "house-1");
    join1(world, "Bun", "house-2");
    Object.assign(head(world, "house-2"), old, { family: heir ? [wife(), heir] : [] });
    head(world, "house-1").at = "estate-2";
    world.ties = [{ from: "house-2", to: "house-3", debt: 9, favor: 0 }];
    order(world, "house-1", { action: "challenge", target: "house-2" });
    rest(world, "house-2");
    resolve(world);
    world.affairs[0] = { ...world.affairs[0], stage: "duel" } as never;
    const request = nextDuel(world, () => false), [a, b] = request.participants;
    settle(world, { ...request, winner: a.household, participants: [{ household: a.household, character: a.character, fate: "survived", wounds: 0 }, { household: b.household, character: b.character, fate: "fell", wounds: 4 }] });
    // (the season has passed under the duel)
    const now = head(world, "house-2"), [told] = news(world, "succeeded");
    assert.deepEqual([now.family, world.households["house-2"].player !== undefined, !!told.heir, told.by], [[], !!heir, !!heir, now.name]);
    assert.equal(Object.values(world.players).some(p => p.name === "Bun"), !!heir);
    const [over] = news(world, "ended") as { player: string; house: string }[];
    assert.deepEqual(over && [over.player, over.house !== world.households["house-2"].name], heir ? undefined : ["Bun", true]);
    assert.equal(world.ties.some(t => t.from === "house-2" && t.to === "house-3" && t.debt === 9), !!heir);
    assert.equal(now.age, heir ? 262 : 150);
    if (heir) assert.equal(now.name, "Taro");
    after.push(skills.map(s => now[s]));
  }
  // (90 of 128 of his father, whose family's honour counts twice, or what the kinsman has)
  assert.deepEqual(after[0], [78, 70, 70, 70, 70].map((v, i) => Math.max(v, after[1][i])));
});

test("a grown heir can have the house while his father lives, and a boy who has to take it counts as fifteen", () => {
  const world = createWorld("w", 4, "Kai"), player = join1(world, "Aki", "house-1");
  head(world, "house-1").family = [wife(), son(149)];
  assert.ok(!open(world, "house-1", { action: "retire" }));
  head(world, "house-1").family[1].age = 150;
  const option = view(world, player, () => true, () => false, null).own!.options.find(o => o.order.action === "retire")!, before = head(world, "house-1").swordsmanship;
  order(world, "house-1", { action: "retire" });
  resolve(world);
  assert.deepEqual([head(world, "house-1").name, head(world, "house-1").swordsmanship - before, news(world, "retired")[0].by], ["Taro", option.change.swordsmanship ?? 0, "Taro"]);
  assert.equal(world.households["house-1"].player, player);
});

test("families grow by themselves over a reign, and never beyond a wife and three children", () => {
  let children = 0, heirs = 0;
  for (let seed = 0; seed < 8; seed++) {
    const world = createWorld("w", seed, "Kai");
    for (let i = 0; i < 180; i++) {
      resolve(world);
      for (const h of ["house-1", "house-2", "house-3", "house-4"]) {
        const { family, honor } = head(world, h);
        assert.ok(family.length <= 4 && family.filter(r => r.heir).length <= 1 && honor <= 128);
        assert.ok(!family.length || (family[0].kind === "wife" && family.slice(1).every(r => r.kind !== "wife" && r.age >= 100)));
        if (family.length === 4) assert.ok(family.some(r => r.heir), "the last child is a son if there is none");
        assert.equal(new Set(family.map(r => r.name)).size, family.length);
      }
    }
    children += ["house-1", "house-2", "house-3", "house-4"].reduce((sum, h) => sum + Math.max(0, head(world, h).family.length - 1), 0);
    heirs += news(world, "succeeded").filter(n => n.heir).length;
    // (the same world again)
    if (!seed) {
      const again = createWorld("w", seed, "Kai");
      for (let i = 0; i < 180; i++) resolve(again);
      assert.deepEqual(again, world);
    }
  }
  assert.ok(children > 10, children + " children, " + heirs + " heirs");
});

test("a save from before there were families goes on", () => {
  const file = campaignFile("old", mkdtempSync(join(tmpdir(), "opensamurai-"))), store = openStore(file), world = createWorld("old", 3, "Kai");
  const { brides: _, ...rest } = world, characters = Object.fromEntries(Object.entries(world.characters).map(([id, { family: __, ...c }]) => [id, c]));
  writeFileSync(file, JSON.stringify({ ...rest, version: 8, characters }));
  assert.deepEqual(store.load(), JSON.parse(JSON.stringify(world)));
  store.close();
});
