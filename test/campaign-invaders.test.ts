// Invaders who march on a samurai's estate, and those who bring their men to help him (RP's 23F7:0268, 119E:0FE6).
import assert from "node:assert/strict";
import { test } from "node:test";
import { plan } from "../scripts/campaign/encounter.ts";
import { besetLoss, flightCost, helpHonor } from "../scripts/campaign/rules.ts";
import { claim, createWorld, decideUnseen, nextFight, offered, order, resolve, settle, view } from "../scripts/campaign/world.ts";
import type { EncounterRequest, EncounterResult, Fate } from "../src/campaign/encounter.ts";
import type { World } from "../src/campaign/world.ts";

const a = "house-1", b = "house-2", d = "house-3", nobody = () => false, everybody = () => true;
const head = (w: World, h: string) => w.characters[w.households[h].character];
const homeOf = (w: World, h: string) => Object.keys(w.holdings).find(k => w.holdings[k].household === h)!;
const debt = (w: World, debtor: string, creditor: string) => w.ties.find(t => t.from === creditor && t.to === debtor)?.debt ?? 0;
/** Two players and the AI, all at home, of little honour, so that no AI helps unasked; invaders march on `on`. */
function beset(on: string, men = 40) {
  const world = createWorld("w", 21, "Omi"), p = claim(world, "Aki", a), q = claim(world, "Bun", b);
  assert.ok(typeof p !== "string" && typeof q !== "string");
  for (const h of Object.keys(world.households)) Object.assign(head(world, h), { honor: 30, troops: 60, swordsmanship: 60, generalship: 60, land: 60, at: homeOf(world, h) });
  world.requests = [];
  world.beset = { household: on, men, round: world.round, helpers: [] };
  return { world, ids: { [a]: p.player, [b]: q.player } };
}
const ended = (r: EncounterRequest, winner: string | null, fates: Record<string, Fate> = {}, lost = 10): EncounterResult =>
  ({ ...r, kind: r.setup.kind, winner, participants: r.participants.map(({ household, character }) => ({ household, character, fate: fates[household] ?? "survived", wounds: 0 })),
    forces: r.setup.kind === "battle" ? r.setup.forces.map(f => ({ ...f, lost: f.side === "enemy" ? f.troops : lost })) : undefined });
const defence = (world: World) => {
  const [affair] = world.affairs;
  assert.ok(affair?.kind === "encounter" && affair.beset !== undefined);
  return nextFight(world, nobody, affair.action);
};

test("invaders come now and then, at one estate at a time and never the same twice running, and are fought at the round's end", () => {
  const world = createWorld("w", 5, "Omi"), told = new Set<string>(), at: string[] = [];
  for (let i = 0; world.round < 200 && i < 5000; i++) {
    if (world.affairs.length) decideUnseen(world, world.affairs[0].action);
    else resolve(world);
    for (const n of world.news) told.add(n.kind);
    const now = world.beset && world.beset.household + "@" + world.beset.round;
    if (now && at.at(-1) !== now) at.push(now);
    if (world.beset) assert.equal(world.beset.round, world.round + +!!world.resolving);
  }
  assert.ok(at.length > 5, at.join());
  for (let i = 1; i < at.length; i++) assert.notEqual(at[i].split("@")[0], at[i - 1].split("@")[0]);
  assert.ok(told.has("beset") && told.has("defended") && told.has("aiding"), [...told].join());
});

test("a player who helps an AI's estate commands its defence beside its master's men, and has RP's thanks however it ends", () => {
  const { world, ids } = beset(d);
  const page = view(world, ids[a], everybody, nobody, null);
  assert.deepEqual(page.own!.aid, { household: d, men: 40, owed: 13, reward: helpHonor });
  assert.ok(offered(world, a, { action: "aid", target: d }) && !offered(world, d, { action: "aid", target: d }));
  head(world, b).at = homeOf(world, a);
  assert.ok(!offered(world, b, { action: "aid", target: d }), "only from home");
  head(world, b).at = homeOf(world, b);
  order(world, a, { action: "aid", target: d });
  order(world, b, { action: "rest" });
  resolve(world);
  assert.ok(world.news.some(n => n.kind === "aiding" && n.household === a));
  const request = defence(world);
  assert.ok(request.setup.kind === "battle" && request.setup.attacker === "enemy");
  assert.deepEqual(request.participants.filter(p => p.side === "travellers").map(p => [p.household, p.part, p.controller.by]), [[a, "commander", "human"], [d, "ally", "ai"]]);
  assert.deepEqual(request.setup.forces.map(f => [f.owner, f.troops]), [[d, 60], [a, 60], ["enemy", 40]]);
  assert.doesNotThrow(() => plan(request));
  const round = world.round;
  settle(world, ended(request, "enemy"));
  // (the round goes on once it is fought)
  assert.ok(world.round === round + 1 || world.resolving);
  assert.deepEqual([head(world, a).honor, head(world, a).troops, head(world, a).generalship], [30 + helpHonor, 50, 56]);
  assert.deepEqual([head(world, d).land, head(world, d).troops], [60 - besetLoss(40), 50]);
  assert.equal(debt(world, d, a), 13);
  assert.ok(world.news.some(n => n.kind === "defended" && n.household === d && n.won === false && n.land === 20));
});

test("a player defends his own estate himself, and whoever leads his army off the field is disgraced but keeps the land", () => {
  const { world } = beset(a);
  assert.ok(offered(world, b, { action: "aid", target: a }) && !offered(world, a, { action: "aid", target: a }));
  order(world, a, { action: "kenjutsu" });
  order(world, b, { action: "aid", target: a });
  resolve(world);
  const request = defence(world);
  assert.deepEqual(request.participants.filter(p => p.side === "travellers").map(p => [p.household, p.part]), [[a, "commander"], [b, "ally"]]);
  settle(world, ended(request, "enemy", { [a]: "withdrew" }));
  assert.deepEqual([head(world, a).land, head(world, a).honor], [60, Math.max(1, 30 - flightCost)]);
  assert.equal(head(world, b).honor, 30 + helpHonor);
});

test("the AI helps whom it owes, and a defence nobody plays is decided by RP's dice", () => {
  const { world } = beset(d), ai = "house-4";
  world.ties.push({ from: d, to: ai, debt: 6, favor: 0 });
  for (const h of [a, b]) order(world, h, { action: "rest" });
  resolve(world);
  assert.ok(world.news.some(n => n.kind === "aiding" && n.household === ai));
  assert.equal(world.affairs.length, 0);
  const told = world.news.find(n => n.kind === "defended" && n.household === d);
  assert.ok(told && told.kind === "defended" && told.won !== null);
  assert.equal(debt(world, ai, d), 0);
  assert.ok(debt(world, d, ai) > 0 && head(world, ai).honor === 30 + helpHonor);
  assert.equal(world.beset, undefined);
});
