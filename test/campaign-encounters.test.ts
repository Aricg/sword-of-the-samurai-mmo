// Whom a traveller meets on the way: the roll, who fights, and what it does to him. One of them is played on the native program.
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { WebSocket } from "ws";
import { campaignRoom, validCampaignMessage } from "../scripts/campaign/campaign-room.ts";
import { plan } from "../scripts/campaign/encounter.ts";
import { gangs, strangerSkill } from "../scripts/campaign/rules.ts";
import { openStore } from "../scripts/campaign/save.ts";
import { awaited, callOff, canWalk, claim, createWorld, decideUnseen, encounterOf, face, help, nextFight, offered, order, peers, release, resolve, settle, unseen, view, walk } from "../scripts/campaign/world.ts";
import type { EncounterRequest, EncounterResult, Fate } from "../src/campaign/encounter.ts";
import type { ProvinceMap, Roads } from "../src/campaign/travel.ts";
import { foes, type CampaignReply, type CampaignView, type Foe, type World } from "../src/campaign/world.ts";

const a = "house-1", b = "house-2", nobody = () => false, everybody = () => true;
const head = (w: World, h: string) => w.characters[w.households[h].character];
/** Two players side by side on the road. The first has met somebody. */
function meeting(foe: Foe) {
  const world = createWorld("w", 21, "Omi"), p = claim(world, "Aki", a), q = claim(world, "Bun", b);
  assert.ok(typeof p !== "string" && typeof q !== "string");
  for (const h of [a, b]) Object.assign(head(world, h), { honor: 60, troops: 60, swordsmanship: 60, generalship: 60, land: 60 });
  head(world, a).walk = { cell: 100, foe };
  head(world, b).walk = { cell: 101 };
  return { world, ids: { [a]: p.player, [b]: q.player } };
}
const ended = (r: EncounterRequest, winner: string | null, fates: Record<string, Fate> = {}, more: Partial<EncounterResult> = {}, wounds = 0): EncounterResult =>
  ({ ...r, kind: r.setup.kind, winner, participants: r.participants.map(({ household, character }) => ({ household, character, fate: fates[household] ?? "survived", wounds })), ...more });
const numbers = (w: World, h: string) => [head(w, h).honor, head(w, h).swordsmanship];
const won = "travellers";

test("walking brings encounters now and then, standing and the AI's walks none, and each step leaves one behind", () => {
  const { world } = meeting("thieves"), roads: Roads = { tiles: Array<number>(400).fill(0x34), gates: peers(world).map((household, i) => ({ x: 0, y: 0, cell: 390 + i, household })) };
  delete head(world, a).walk!.foe;
  const met: Foe[] = [];
  for (let i = 0; i < 2000; i++) {
    const { cell } = head(world, a).walk!;
    assert.ok(walk(world, roads, a, cell, cell === 100 ? 120 : 100));
    const { foe } = head(world, a).walk!;
    if (foe) met.push(foe);
  }
  // (a roll for eight of these steps, and somebody at every fourth)
  assert.ok(met.length > 35 && met.length < 95, String(met.length));
  assert.deepEqual([...new Set(met)].sort(), ["bullies", "ronin", "swordsman"]);
  head(world, "house-3").walk = { cell: 100 };
  for (let i = 0; i < 400; i++) assert.ok(walk(world, roads, "house-3", i % 2 ? 120 : 100, i % 2 ? 100 : 120, { automatic: true }) && !head(world, "house-3").walk!.foe);
});

test("passing by costs nothing, and the end of the season takes whoever is there along", () => {
  const { world, ids } = meeting("bullies");
  const page = view(world, ids[a], everybody, nobody, null), before = numbers(world, a);
  assert.deepEqual(page.own!.met, { foe: "bullies", gain: 9, flight: 32, helper: b });
  assert.equal(view(world, ids[b], everybody, nobody, null).own!.met, undefined, "only he sees them");
  const left = structuredClone(world);
  assert.ok(face(left, a, false, everybody) && !face(left, a, true, everybody));
  assert.deepEqual([numbers(left, a), left.affairs, head(left, a).road], [before, [], undefined]);
  order(world, a, { action: "rest" });
  assert.ok(!face(world, a, true, everybody));
  resolve(world);
  assert.equal(head(world, a).walk!.foe, undefined);
});

test("each traveller's mode scales his own roadside honor, including a helper's, but never his lesson", () => {
  const { world, ids } = meeting("thieves");
  head(world, a).travelMode = "troops";
  head(world, b).travelMode = "disguised";
  const preview = (h: keyof typeof ids) => {
    const { gain, flight } = view(world, ids[h], everybody, nobody, null).own!.met!;
    return [gain, flight];
  };
  assert.deepEqual(preview(a), [4, 16]);
  assert.ok(face(world, a, true, everybody));
  assert.deepEqual(preview(b), [0, 0]);
  help(world, true, 1);
  const request = nextFight(world, nobody, 1), fled = structuredClone(world);
  assert.ok(settle(world, ended(request, won)));
  assert.deepEqual([numbers(world, a), numbers(world, b)], [[64, 64], [60, 64]]);
  assert.ok(settle(fled, ended(request, null, { [a]: "withdrew", [b]: "withdrew" })));
  assert.deepEqual([numbers(fled, a), numbers(fled, b)], [[44, 56], [60, 56]]);
});

test("two against a gang: both win honor, and the season is gone for everything but the road", () => {
  const { world, ids } = meeting("thieves");
  assert.ok(face(world, a, true, everybody));
  const e = encounterOf(world, 1)!;
  assert.deepEqual([e.stage, awaited(world, e), canWalk(world, a), canWalk(world, b)], ["choose", [b], false, false]);
  assert.match(release(structuredClone(world), ids[b]) as string, /fight/);
  const asked = view(world, ids[b], everybody, nobody, 1).own!.met!;
  assert.deepEqual([asked.by, asked.action], [a, 1]);
  // It stops nobody else, who reads about it beside his own business.
  const other = view(world, undefined, everybody, nobody, null);
  assert.deepEqual([other.encounter, other.elsewhere.map(x => x.encounter!.foe)], [undefined, ["thieves"]]);
  help(world, true, 1);
  const request = nextFight(world, nobody, 1), planned = plan(request);
  assert.ok(planned.mode === "melee" && planned.seats.length === 2 && planned.setup.mission === 0x11 && planned.setup.play === 0);
  assert.ok(settle(world, ended(request, won)) && !settle(world, ended(request, won)), "once only");
  for (const h of [a, b]) assert.deepEqual(numbers(world, h), [69, 64]);
  assert.deepEqual([world.affairs, world.news.filter(n => n.kind === "met").length], [[], 2]);
  assert.ok(canWalk(world, a));
  // Home again, there is no time left for anything there, until the next season.
  delete head(world, a).walk;
  assert.ok(!offered(world, a, { action: "kenjutsu" }) && !offered(world, a, { action: "recruit" }) && offered(world, a, { action: "rest" }));
  assert.deepEqual(view(world, ids[a], everybody, nobody, null).own!.travelled, { fights: 2 });
  for (const h of peers(world)) if (h !== a) order(world, h, { action: "rest" });
  resolve(world);
  // (nor does the steward find any)
  assert.deepEqual([world.round, head(world, a).swordsmanship, offered(world, a, { action: "kenjutsu" })], [1, 64, true]);
});

test("whoever flees or falls is out of it, and the other one goes on alone", () => {
  for (const fate of ["surrendered", "fell"] as const) {
    const { world } = meeting("kidnappers");
    face(world, a, true, everybody);
    help(world, true, 1);
    const old = world.households[a].character;
    assert.ok(settle(world, ended(nextFight(world, nobody, 1), fate === "fell" ? won : null, { [a]: fate })));
    assert.equal(world.households[a].character !== old, fate === "fell");
    if (fate === "fell") {
      assert.deepEqual([world.affairs, numbers(world, b), head(world, a).road!.fights], [[], [69, 64], 1]);
      continue;
    }
    assert.deepEqual(numbers(world, a), [28, 56]);
    const again = nextFight(world, nobody, 1);
    assert.deepEqual([again.step, again.participants.map(p => p.household)], [0, [b]]);
    assert.ok(again.attempt > 1 && settle(world, ended(again, null, { [b]: "withdrew" })));
    assert.deepEqual([world.affairs, numbers(world, b)], [[], [28, 56]]);
  }
});

test("the pirates' leader fights whoever is not wounded, then the other one", () => {
  const { world } = meeting("pirates");
  face(world, a, true, everybody);
  help(world, true, 1);
  const melee = nextFight(world, nobody, 1), result = ended(melee, won, {}, { duel: { challengers: melee.participants.map(p => p.character) } });
  result.participants[0].wounds = 1;
  assert.ok(settle(world, result));
  const duel = nextFight(world, nobody, 1);
  assert.deepEqual([duel.step, duel.participants.map(p => p.household)], [1, [b, "stranger"]]);
  assert.ok(duel.setup.kind === "duel" && duel.setup.background === 2 && duel.setup.fighters.stranger.swordsmanship === 64);
  plan(duel);
  settle(world, ended(duel, "strangers", { [b]: "fell" }));
  const last = nextFight(world, nobody, 1);
  assert.deepEqual([last.step, last.participants[0].household, last.participants[0].wounded], [1, a, true]);
  assert.ok(settle(world, ended(last, won, { stranger: "fell" })));
  assert.deepEqual([numbers(world, a), world.affairs], [[69, 68], []]);
});

test("three brothers one after the other, better each time, for twice the honor", () => {
  const { world, ids } = meeting("brothers");
  assert.equal(view(world, ids[a], everybody, nobody, null).own!.met!.helper, undefined, "nobody helps in a duel");
  assert.ok(face(world, a, true, everybody));
  for (const [step, skill] of [64, 80, 96].entries()) {
    const r = nextFight(world, nobody, 1);
    assert.ok(r.setup.kind === "duel");
    assert.deepEqual([r.step, r.setup.fighters.stranger.swordsmanship, r.participants[0].wounded], [step, skill, step > 0]);
    plan(r);
    assert.ok(settle(world, ended(r, won, { stranger: "fell" }, {}, 1)));
  }
  assert.deepEqual([numbers(world, a), world.affairs], [[78, 72], []]);
  assert.equal(strangerSkill(true, 2), 112);
});

test("three fights a season, none for somebody who is gone, and one that breaks down changes nothing", () => {
  const { world } = meeting("monk");
  for (let i = 0; i < 3; i++) {
    head(world, a).walk!.foe = "monk";
    assert.ok(face(world, a, true, everybody));
    const { action } = world.affairs[0], before = numbers(world, a);
    assert.ok(unseen(world, everybody, action) && !unseen(world, nobody, action));
    if (i) decideUnseen(world, action);
    else callOff(world, action);
    assert.deepEqual([world.affairs, numbers(world, a)], [[], before]);
  }
  const roads: Roads = { tiles: Array<number>(400).fill(0x14), gates: peers(world).map((household, i) => ({ x: 0, y: 0, cell: 390 + i, household })) };
  for (let i = 0; i < 300; i++) assert.ok(walk(world, roads, a, i % 2 ? 120 : 100, i % 2 ? 100 : 120) && !head(world, a).walk!.foe);
  for (const foe of foes) assert.equal(gangs[foe] === undefined, ["swordsman", "brothers", "monk"].includes(foe));
});

test("the season pauses for a fight on the road and resumes afterwards", async () => {
  const { world } = meeting("thieves"), file = join(mkdtempSync(join(tmpdir(), "opensamurai-")), "road.json");
  const keys = ["house-3", "house-4"].map(h => claim(world, h, h)).map(c => typeof c === "string" ? "" : c.credential);
  const own = [a, b].map(h => { const c = claim(world, "x", h); assert.equal(typeof c, "string"); return c; });
  assert.equal(own.length, 2);
  // (the two on the road come in with keys of their own)
  release(world, world.households[a].player!);
  const c = claim(world, "Aki", a);
  assert.ok(typeof c !== "string");
  head(world, a).walk = { cell: 100, foe: "thieves" };
  const room = campaignRoom(openStore(file), () => world, () => { throw new Error("no game"); }, { turn: 60_000, answer: 60_000, grace: 60_000 });
  const enter = (credential: string) => {
    const replies: CampaignReply[] = [], socket = { readyState: WebSocket.OPEN, send(data: string) { replies.push(JSON.parse(data)); }, close() {} };
    const seat = room.join(socket as unknown as WebSocket, { type: "join" });
    assert.ok(typeof seat !== "string");
    seat.receive({ type: "return", credential });
    return { seat, get now() { return replies.filter(r => r.type === "state").at(-1) as CampaignView; } };
  };
  const errors = console.error;
  console.error = () => {};
  try {
    const [aki] = [c.credential, ...keys].map(enter);
    assert.ok(aki.now.remaining !== null);
    aki.seat.receive({ type: "face", round: 0, fight: true });
    // (there is no game here: the fight breaks down three times, and nothing comes of it)
    await new Promise(r => setTimeout(r, 50));
    assert.deepEqual([aki.now.encounter, aki.now.own!.travelled, aki.now.round], [undefined, { fights: 2 }, 0]);
    assert.ok(aki.now.news.some(n => n.kind === "met" && n.end === null) && aki.now.remaining! > 59_000);
  } finally {
    console.error = errors;
    room.close();
  }
  assert.ok(validCampaignMessage({ type: "face", round: 0, fight: true, encounter: 1 }) && !validCampaignMessage({ type: "face", round: 0 }));
});

test("a helper who says nothing is waited for no longer than his time, on a map where nobody moves", async () => {
  const { world } = meeting("thieves"), file = join(mkdtempSync(join(tmpdir(), "opensamurai-")), "idle.json");
  const keys = [a, b].map(h => {
    release(world, world.households[h].player!);
    const c = claim(world, h, h);
    assert.ok(typeof c !== "string");
    return c.credential;
  });
  head(world, a).walk = { cell: 100, foe: "thieves" };
  head(world, b).walk = { cell: 101 };
  const map = { type: "province", tiles: Array<number>(400).fill(0x34), gates: peers(world).map((household, i) => ({ x: 0, y: 0, cell: 390 + i, household })), exits: [] } as unknown as ProvinceMap;
  const room = campaignRoom(openStore(file), () => world, () => { throw new Error("no game"); }, { turn: 60_000, answer: 40, grace: 60_000 }, undefined, [map]);
  const errors = console.error;
  console.error = () => {};
  try {
    const [aki] = keys.map(credential => {
      const replies: CampaignReply[] = [], socket = { readyState: WebSocket.OPEN, send(data: string) { replies.push(JSON.parse(data)); }, close() {} };
      const seat = room.join(socket as unknown as WebSocket, { type: "join" });
      assert.ok(typeof seat !== "string");
      seat.receive({ type: "return", credential });
      return { seat, get now() { return replies.filter(r => r.type === "state").at(-1) as CampaignView; } };
    });
    aki.seat.receive({ type: "face", round: 0, fight: true });
    assert.equal(aki.now.encounter?.stage, "choose");
    await new Promise(r => setTimeout(r, 250));
    // (he went in alone, and without a game here the fight was called off)
    assert.deepEqual([aki.now.encounter, aki.now.own!.travelled], [undefined, { fights: 2 }]);
  } finally {
    console.error = errors;
    room.close();
  }
});

test("helping counts for the season's three fights, whichever he agrees to first", () => {
  const ready = () => {
    const { world, ids } = meeting("thieves");
    Object.assign(head(world, b), { road: { round: 0, rolls: 0, fights: 2, walked: 0 } });
    head(world, b).walk!.foe = "monk";
    return { world, ids };
  };
  const helping = ready();
  assert.ok(face(helping.world, a, true, everybody));
  help(helping.world, true, 1);
  settle(helping.world, ended(nextFight(helping.world, nobody, 1), won));
  assert.deepEqual([head(helping.world, b).road!.fights, head(helping.world, b).walk!.foe, face(helping.world, b, true, everybody)], [3, undefined, false]);
  assert.equal(view(helping.world, helping.ids[b], everybody, nobody, null).own!.met, undefined);

  const own = ready().world;
  assert.ok(face(own, b, true, everybody) && face(own, a, true, everybody));
  assert.deepEqual([head(own, b).road!.fights, own.affairs.map(x => x.kind === "encounter" && x.asked)], [3, [undefined, undefined]], "nobody asks him any more");

  // Saved before this was looked at: one he has no time for leaves him alone, and he cannot be made to help.
  const old = ready().world;
  assert.ok(face(old, a, true, everybody));
  head(old, b).road!.fights = 3;
  help(old, true, 1);
  assert.deepEqual([encounterOf(old, 1)!.people, head(old, b).road!.fights], [[a], 3]);
  assert.ok(face(old, b, true, everybody));
  assert.deepEqual([old.affairs.length, head(old, b).walk!.foe], [1, undefined]);
});
