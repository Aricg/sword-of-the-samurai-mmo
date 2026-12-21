// What the lord asks of his samurai: when he asks, who takes it up at his castle, the fight it is, and what it brings.
import assert from "node:assert/strict";
import { test } from "node:test";
import { plan } from "../scripts/campaign/encounter.ts";
import { castleLand, questMissions } from "../scripts/campaign/rules.ts";
import { callOff, claim, createWorld, decideUnseen, nextFight, offered, order, resolve, settle, unseen, view } from "../scripts/campaign/world.ts";
import type { EncounterRequest, EncounterResult, Fate } from "../src/campaign/encounter.ts";
import type { Quest, World } from "../src/campaign/world.ts";

const a = "house-1", b = "house-2", nobody = () => false, everybody = () => true;
const head = (w: World, h: string) => w.characters[w.households[h].character];
/** Two players at the lord's castle, and a request of his. */
function asked(quest: Quest) {
  const world = createWorld("w", 21, "Omi"), p = claim(world, "Aki", a), q = claim(world, "Bun", b);
  assert.ok(typeof p !== "string" && typeof q !== "string");
  for (const h of [a, b]) Object.assign(head(world, h), { honor: 60, troops: 60, swordsmanship: 60, generalship: 60, land: 60, at: "castle" });
  world.requests = [{ court: "lord", quest, until: world.round + 4 }];
  return { world, ids: { [a]: p.player, [b]: q.player } };
}
const ended = (r: EncounterRequest, winner: string | null, fates: Record<string, Fate> = {}, more: Partial<EncounterResult> = {}): EncounterResult =>
  ({ ...r, kind: r.setup.kind, winner, participants: r.participants.map(({ household, character }) => ({ household, character, fate: fates[household] ?? "survived", wounds: 0 })), ...more });
const favor = (w: World, from: string, to: string) => w.ties.find(t => t.from === from && t.to === to)?.favor ?? 0;

test("the lord asks now and then, at most a deed and a campaign at a time, the AI takes them up, and he forgets what nobody does", () => {
  const world = createWorld("w", 5, "Omi");
  const seen = new Set<string>(), asks = new Set<string>(), told = new Set<string>();
  for (let i = 0; world.round < 200 && i < 5000; i++) {
    if (world.affairs.length) decideUnseen(world, world.affairs[0].action);
    else resolve(world);
    for (const n of world.news) told.add(n.kind);
    const mine = (world.requests ?? []).filter(r => r.court === "lord");
    assert.ok(mine.filter(r => ["castle", "pass", "invasion", "monks"].includes(r.quest)).length <= 1 && mine.length <= 2);
    for (const r of mine) {
      seen.add(r.quest);
      asks.add(r.quest + " " + r.until);
      assert.ok(r.until - world.round <= 9 && r.until > world.round);
    }
  }
  // (the news keeps the last few only)
  assert.ok(seen.size >= 6 && asks.size > 15 && asks.size < 60, [...seen].join() + " " + asks.size);
  // (the AI takes up what the players leave)
  assert.ok(told.has("asked") && told.has("served"), [...told].join());
  const { world: late } = asked("bandits");
  late.requests![0].until = late.round + 1;
  resolve(late);
  assert.ok(late.news.some(n => n.kind === "forgotten") && !late.requests!.length);
});

test("a bold deed is taken up at the castle by one only, and only there", () => {
  const { world, ids } = asked("bandits");
  const page = view(world, ids[a], everybody, nobody, null);
  assert.equal(page.lord.clan.length > 0 && page.lord.look >= 0, true);
  assert.deepEqual(page.own!.requests, [{ quest: "bandits", rounds: 4, by: undefined, gain: { honor: 9 } }]);
  assert.ok(offered(world, a, { action: "deed" }) && !offered(world, a, { action: "campaign" }));
  head(world, b).at = Object.keys(world.holdings).find(k => world.holdings[k].household === b)!;
  assert.ok(!offered(world, b, { action: "deed" }), "away from the castle");
  head(world, b).at = "castle";
  order(world, a, { action: "deed" });
  order(world, b, { action: "deed" });
  resolve(world);
  const [encounter] = world.affairs;
  assert.ok(encounter.kind === "encounter" && encounter.quest === "bandits" && encounter.stage === "melee");
  assert.deepEqual(encounter.people.length, 1);
  const first = encounter.people[0], other = first === a ? b : a;
  assert.equal(view(world, ids[other], everybody, nobody, null).own!.requests[0].by, first);
  assert.ok(!offered(world, other, { action: "deed" }), "taken");
  const request = nextFight(world, nobody, encounter.action), planned = plan(request);
  assert.ok(planned.mode === "melee" && planned.setup.mission === questMissions.bandits && request.encounter === "request");
  assert.ok(settle(world, ended(request, "travellers")) && !settle(world, ended(request, "travellers")), "once only");
  assert.deepEqual([head(world, first).honor, head(world, first).swordsmanship, favor(world, first, other)], [69, 64, 8]);
  assert.deepEqual([world.requests, world.affairs], [[], []]);
  assert.ok(world.news.some(n => n.kind === "served" && n.end === "won" && n.household === first));
});

test("the swordsman is a duel against RP's of Katana, and whoever flees from it is disgraced and the request stays", () => {
  const { world } = asked("swordsman");
  order(world, a, { action: "deed" });
  resolve(world);
  const request = nextFight(world, nobody, world.affairs[0].action);
  assert.ok(request.setup.kind === "duel" && request.setup.fighters.stranger.swordsmanship === 102);
  settle(world, ended(request, "strangers", { [a]: "withdrew" }));
  head(world, b).at = "castle";
  assert.deepEqual([head(world, a).honor, head(world, a).swordsmanship, world.requests!.length, world.affairs.length], [28, 56, 1, 0]);
  assert.ok(offered(world, b, { action: "deed" }));
});

test("a campaign is a battle of his own army, which takes the enemy castle for land as well", () => {
  const { world } = asked("castle");
  head(world, b).troops = 0;
  assert.ok(!offered(world, b, { action: "campaign" }), "no men");
  order(world, a, { action: "campaign" });
  resolve(world);
  const request = nextFight(world, nobody, world.affairs[0].action), planned = plan(request);
  assert.ok(request.setup.kind === "battle" && request.setup.castle && request.setup.attacker === "travellers" && planned.mode === "battle");
  const enemy = request.setup.forces.find(f => f.side === "enemy")!.troops;
  assert.ok(enemy >= 45 && enemy <= 75, String(enemy));
  settle(world, ended(request, "travellers", {}, { forces: request.setup.forces.map(f => ({ ...f, lost: f.side === "enemy" ? f.troops : 10 })) }));
  assert.deepEqual([head(world, a).honor, head(world, a).land, head(world, a).troops, head(world, a).generalship], [78, 60 + castleLand, 50, 64]);
});

test("an invasion attacks him, and a lost campaign costs the men and nothing else", () => {
  const { world } = asked("invasion");
  order(world, a, { action: "campaign" });
  resolve(world);
  const request = nextFight(world, nobody, world.affairs[0].action);
  assert.ok(request.setup.kind === "battle" && request.setup.attacker === "enemy" && !request.setup.castle);
  settle(world, ended(request, "enemy", {}, { forces: request.setup.forces.map(f => ({ ...f, lost: f.side === "enemy" ? 0 : 30 })) }));
  assert.deepEqual([head(world, a).honor, head(world, a).troops, head(world, a).generalship, world.requests!.length], [60, 30, 56, 1]);
  assert.ok(world.news.some(n => n.kind === "served" && n.end === "lost"));
});

test("nobody fights for a player who is gone, and the request stays", () => {
  const { world } = asked("monks");
  order(world, a, { action: "campaign" });
  resolve(world);
  const { action } = world.affairs[0];
  assert.ok(unseen(world, () => true, action));
  decideUnseen(world, action);
  assert.deepEqual([world.affairs, world.requests!.length], [[], 1]);
  const again = asked("hostage").world;
  order(again, a, { action: "deed" });
  resolve(again);
  callOff(again, again.affairs[0].action);
  assert.ok(again.news.some(n => n.kind === "served" && n.end === null));
});

test("each of RP's requests seats a fight the native programs know", () => {
  for (const quest of ["bandits", "swordsman", "hostage", "ronin", "assassin", "castle", "pass", "invasion", "monks"] as const) {
    const { world } = asked(quest);
    order(world, a, { action: quest === "bandits" || quest === "swordsman" || quest === "hostage" || quest === "ronin" || quest === "assassin" ? "deed" : "campaign" });
    resolve(world);
    const request = nextFight(world, nobody, world.affairs[0].action);
    assert.doesNotThrow(() => plan(request), quest);
    assert.doesNotThrow(() => plan(request, true), quest);
  }
});

test("whoever brings his men to the same campaign fights in one battle, led by the one the lord favours, and shares in the victory", () => {
  const { world } = asked("castle");
  world.ties.push({ from: b, to: a, debt: 0, favor: 8 });
  order(world, a, { action: "campaign" });
  order(world, b, { action: "campaign" });
  resolve(world);
  const campaigns = world.affairs.filter(x => x.kind === "encounter");
  assert.equal(campaigns.length, 1);
  const request = nextFight(world, nobody, campaigns[0].action);
  assert.ok(request.setup.kind === "battle");
  assert.deepEqual(request.participants.filter(p => p.side === "travellers").map(p => [p.household, p.part, p.controller.by]), [[b, "commander", "human"], [a, "ally", "human"]]);
  assert.deepEqual(request.setup.forces.filter(f => f.side === "travellers").map(f => [f.owner, f.troops]), [[b, 60], [a, 60]]);
  assert.doesNotThrow(() => plan(request));
  settle(world, ended(request, "travellers", {}, { forces: request.setup.forces.map(f => ({ ...f, lost: f.side === "enemy" ? f.troops : 10 })) }));
  assert.deepEqual([head(world, b).honor, head(world, b).land, head(world, b).troops, head(world, b).generalship], [78, 60 + castleLand, 50, 64]);
  assert.deepEqual([head(world, a).honor, head(world, a).land, head(world, a).troops, head(world, a).generalship], [69, 60 + (castleLand >> 2), 50, 60]);
  assert.ok(world.news.some(n => n.kind === "served" && n.household === a && n.end === "won" && n.lent));
  assert.deepEqual(world.requests, []);
});

test("a player who brings his men to an AI's campaign commands it, and one the AI fights alone is decided by dice", () => {
  const { world } = asked("pass"), ai = "house-3";
  Object.assign(head(world, ai), { troops: 60, generalship: 60, at: "castle" });
  world.ties.push({ from: ai, to: a, debt: 0, favor: 20 });
  order(world, ai, { action: "campaign" });
  order(world, a, { action: "campaign" });
  resolve(world);
  const [campaign] = world.affairs.filter(x => x.kind === "encounter");
  assert.ok(campaign.kind === "encounter" && campaign.people.length === 2);
  assert.deepEqual(nextFight(structuredClone(world), nobody, campaign.action).participants.filter(p => p.part === "commander").map(p => p.household)[0], a);
  // (with the player gone the AI leads, and his men go on with it)
  assert.ok(unseen(world, everybody, campaign.action));
  decideUnseen(world, campaign.action);
  assert.equal(world.affairs.filter(x => x.kind === "encounter").length, 0);
  assert.ok(world.news.some(n => n.kind === "served" && n.household === ai && n.end !== null));
  assert.ok(world.news.some(n => n.kind === "served" && n.household === a && n.lent));
});

test("the AI rides to the lord for what he asks, when it dares, and takes it up", () => {
  const world = createWorld("w", 9, "Omi");
  for (const h of Object.keys(world.households)) Object.assign(head(world, h), { swordsmanship: 110, generalship: 100, troops: 60 });
  const served = new Set<string>();
  for (let i = 0; world.round < 60 && i < 5000; i++) {
    if (world.affairs.length) decideUnseen(world, world.affairs[0].action);
    else resolve(world);
    for (const n of world.news) if (n.kind === "served" && n.end !== null) served.add(n.quest + " " + n.end + " " + n.round);
  }
  const quests = [...served].map(s => s.split(" ")[0]);
  assert.ok(quests.some(q => ["bandits", "swordsman", "hostage", "ronin", "assassin"].includes(q)) && quests.some(q => ["castle", "pass", "invasion", "monks"].includes(q)), [...served].join());
});
