// A raid on a neighbour's estate: who can help whom, who commands, and what one battle does to each career.
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { validCampaignMessage } from "../scripts/campaign/campaign-room.ts";
import { plan } from "../scripts/campaign/encounter.ts";
import { openStore } from "../scripts/campaign/save.ts";
import { callOff, challengeOf, claim, createWorld, nextFight, open, order, release, resolve, settle, stand, unasked, view, warOf } from "../scripts/campaign/world.ts";
import type { EncounterRequest, EncounterResult, Fate } from "../src/campaign/encounter.ts";
import type { Order, World } from "../src/campaign/world.ts";

const houses = ["house-1", "house-2", "house-3", "house-4"];
const head = (w: World, h: string) => w.characters[w.households[h].character];
const nobody = () => false;
/** One at another's gate with the raid ordered. Everybody has 60 of everything and an even temper. */
function raiding(raider: string, target: string, players = houses) {
  const world = createWorld("w", 21, "Omi"), ids: Record<string, string> = {};
  for (const h of players) {
    const c = claim(world, "P" + h.at(-1), h);
    assert.ok(typeof c !== "string");
    ids[h] = c.player;
  }
  for (const h of houses) Object.assign(head(world, h), { honor: 60, troops: 60, swordsmanship: 60, generalship: 60, land: 60, temperament: 0 });
  const all = (first: Order) => { for (const h of houses) order(world, h, h === raider ? first : { action: "rest" }); };
  assert.ok(!open(world, raider, { action: "raid", target }));
  all({ action: "visit", target });
  resolve(world);
  all({ action: "raid", target });
  return { world, ids };
}
function ended(r: EncounterRequest, winner: string | null, fates: Record<string, Fate> = {}, lost = 10): EncounterResult {
  assert.ok(r.setup.kind === "battle");
  return { ...r, kind: "battle", winner, participants: r.participants.map(({ household, character }) => ({ household, character, fate: fates[household] ?? "survived", wounds: 0 })),
    forces: r.setup.forces.map(f => ({ ...f, lost })) };
}
const parts = (r: EncounterRequest) => r.participants.map(p => [p.household, p.side, p.part, p.controller.by]);
const after = (w: World) => houses.map(h => [head(w, h).honor, head(w, h).troops, head(w, h).generalship]);
const debt = (w: World, debtor: string, creditor: string) => w.ties.find(t => t.from === creditor && t.to === debtor)?.debt ?? 0;

for (const [a, t] of [["house-1", "house-2"], ["house-2", "house-1"]]) test("a raid by " + a + " on " + t + ", with help on both sides", () => {
  const { world, ids } = raiding(a, t);
  world.ties.push({ from: t, to: a, debt: 3, favor: 0 });
  resolve(world);
  const seen = (h: string) => view(world, ids[h], () => true, nobody, 1);
  assert.deepEqual([warOf(world)!.target, unasked(world), seen(t).own!.asked], [t, ["house-3", "house-4"], undefined]);
  assert.deepEqual(seen("house-3").own!.asked, { men: 30, reward: 4, shame: 32, owed: 15 });
  for (const h of [a, t]) assert.match(release(structuredClone(world), ids[h]) as string, /fighting/);
  stand(world, "house-3", "assault");
  assert.deepEqual(seen("house-4").war!.stands, {});
  stand(world, "house-4", "defense");
  const copy: World = JSON.parse(JSON.stringify(world)), first = nextFight(copy, nobody), again = nextFight(copy, nobody);
  plan(again); // (throws if the program cannot play it)
  assert.deepEqual([first.encounter, first.attempt, again.attempt, again.seed], ["raid", 0, 1, first.seed]);
  assert.deepEqual(parts(first), [[a, "assault", "commander", "human"], ["house-3", "assault", "ally", "human"], [t, "defense", "commander", "human"], ["house-4", "defense", "ally", "human"]]);
  assert.ok(first.setup.kind === "battle" && first.setup.forces.map(f => f.owner + " " + f.troops).join() === [a + " 60", t + " 60", "house-3 30", "house-4 30"].join());
  assert.ok(!settle(copy, ended(first, "assault")), "a superseded attempt");

  const result = ended(nextFight(world, nobody), "assault");
  assert.ok(!settle(world, { ...result, encounter: "usurpation" }) && settle(world, result) && !settle(world, result), "once only");
  const expected: Record<string, number[]> = { [a]: [60 - 16 - 12, 50, 64], [t]: [60, 50, 56], "house-3": [60, 50, 60], "house-4": [64, 50, 60] };
  assert.deepEqual(after(world), houses.map(h => expected[h]));
  assert.deepEqual([debt(world, a, t), debt(world, a, "house-3"), debt(world, t, "house-4")], [0, 15, 15]);
  assert.ok(!warOf(world) && !world.over && head(world, a).at !== head(world, t).at, "he is sent home");
  resolve(world);
  assert.equal(world.round, 2);
  assert.deepEqual(world.news.filter(n => ["raided", "sided", "fought"].includes(n.kind)).map(n => [n.kind, n.household]), [["raided", a], ["sided", "house-3"], ["sided", "house-4"], ["fought", a]]);
});

test("whoever leads his army off the field is disgraced, and nobody else", () => {
  for (const [side, fate] of [["assault", "withdrew"], ["defense", "surrendered"]] as const) {
    const { world } = raiding("house-1", "house-2");
    resolve(world);
    stand(world, "house-3", side);
    stand(world, "house-4", "away");
    const lost = side === "assault" ? "house-1" : "house-2";
    // (the programs say it of everybody in that army)
    assert.ok(settle(world, ended(nextFight(world, nobody), side === "assault" ? "defense" : "assault", { [lost]: fate, "house-3": fate }, 0)));
    assert.deepEqual(after(world).map(([honor]) => honor), [60 - 16 - (side === "assault" ? 32 : 0), side === "defense" ? 28 : 60, side === "defense" ? 64 : 60, 60]);
  }
});

test("a player who helps an AI's household leads its army, on either side", () => {
  const { world } = raiding("house-1", "house-2", ["house-3", "house-4"]);
  resolve(world);
  stand(world, "house-3", "assault");
  stand(world, "house-4", "defense");
  const request = nextFight(world, nobody);
  plan(request);
  assert.deepEqual(parts(request), [["house-3", "assault", "commander", "human"], ["house-1", "assault", "ally", "ai"], ["house-4", "defense", "commander", "human"], ["house-2", "defense", "ally", "ai"]]);
  assert.ok(settle(world, ended(request, "defense")));
  assert.deepEqual(after(world), [[44, 50, 60], [60, 50, 60], [60, 50, 56], [64, 50, 64]]);

  // Nobody's help: RP's dice, with the same accounts.
  const alone = raiding("house-1", "house-2", ["house-3"]).world;
  resolve(alone);
  stand(alone, "house-3", "away");
  assert.ok(!warOf(alone) && alone.news.some(n => n.kind === "fought") && head(alone, "house-1").honor === 44);
});

test("any player may join a raid between the next lord's AI samurai, on either side, and leads its army", () => {
  const world = createWorld("w", 21, "Omi");
  for (const h of [...houses, "house-5"]) assert.ok(typeof claim(world, "P" + h.at(-1), h) !== "string");
  const all = Object.keys(world.households).filter(h => h.startsWith("house-"));
  for (const h of all) Object.assign(head(world, h), { honor: 60, troops: 60, swordsmanship: 60, generalship: 60, land: 60, temperament: 0 });
  const round = (first: Order) => { for (const h of all) order(world, h, h === "house-6" ? first : { action: "rest" }); resolve(world); };
  round({ action: "visit", target: "house-7" });
  assert.ok(open(world, "house-6", { action: "raid", target: "house-7" }));
  round({ action: "raid", target: "house-7" });
  assert.deepEqual([warOf(world)?.aggressor, warOf(world)?.target], ["house-6", "house-7"]);
  // (house-1 serves another lord, and nobody in the raid is a player)
  assert.ok(unasked(world).includes("house-1"));
  for (const h of unasked(world)) stand(world, h, h === "house-1" ? "defense" : "away");
  const request = nextFight(world, nobody);
  plan(request);
  assert.deepEqual(parts(request).filter(([, side]) => side === "defense"), [["house-1", "defense", "commander", "human"], ["house-7", "defense", "ally", "ai"]]);
});

test("nobody at home, nobody to fight, and bad orders", () => {
  const { world } = raiding("house-1", "house-2");
  order(world, "house-2", { action: "visit", target: "house-3" });
  // (he leaves before the raider's turn)
  resolve(world);
  assert.ok(!warOf(world) && world.round === 2 && world.news.some(n => n.kind === "missed" && n.raid && n.private));
  assert.ok(!open(world, "house-1", { action: "raid", target: "house-2" }) && !open(world, "house-3", { action: "raid", target: "house-2" }), "a guest is not raided");
  const other = raiding("house-1", "house-2").world;
  resolve(other);
  stand(other, "house-3", "away");
  stand(other, "house-4", "away");
  callOff(other);
  assert.ok(!warOf(other) && head(other, "house-1").at === "estate-1" && head(other, "house-1").honor === 60);
  assert.ok(!validCampaignMessage({ type: "order", round: 0, order: { action: "raid" } }) && validCampaignMessage({ type: "order", round: 0, order: { action: "raid", target: "house-2" } }));
});

test("the AI raids its neighbours, though not in a late player's name", () => {
  let raids = 0;
  for (let seed = 0; seed < 20; seed++) {
    const world = createWorld("w", seed, "Kai");
    while (world.round < 180) resolve(world);
    raids += world.challenges;
    const covered = createWorld("w", seed, "Kai");
    claim(covered, "Aki", "house-1");
    while (covered.round < 179) {
      resolve(covered);
      assert.notEqual(warOf(covered)?.aggressor, "house-1");
      // (invaders on his estate wait for him too: campaign-invaders.test.ts)
      for (const affair of covered.affairs.filter(a => a.kind !== "bargain")) callOff(covered, affair.action);
    }
  }
  assert.ok(raids > 100, raids + " fights");
});

test("a save from before raids is read, a war under way included", () => {
  const file = join(mkdtempSync(join(tmpdir(), "opensamurai-")), "old.json"), world = createWorld("w", 1, "Omi");
  const old = { ...world, version: 3, usurpation: { action: 1, usurper: "house-1", leader: "house-1", stage: "battle", attempts: 1, stands: { "house-2": "defense" }, lent: { "house-2": 9 }, wounded: [], commander: "house-2", cast: [] },
    news: [{ round: 0, household: "house-3", who: "X", kind: "covered", usurpation: true, private: true }] };
  (head(old as World, "house-4") as { after: unknown }).after = "house-1";
  writeFileSync(file, JSON.stringify(old));
  const store = openStore(file), now = store.load()!;
  store.close();
  assert.deepEqual([now.version, warOf(now)!.kind, warOf(now)!.aggressor, warOf(now)!.target, warOf(now)!.commanders, "usurpation" in now], [9, "usurpation", "house-1", "lord", ["house-1", "house-2"], false]);
  assert.deepEqual([head(now, "house-4").after, (now.news[0] as { war?: boolean }).war], [{ action: "challenge", target: "house-1" }, true]);
  assert.equal(nextFight(now, nobody).attempt, 1);
});
