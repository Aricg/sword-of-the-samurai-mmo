// The campaign's world without connections: how it begins, changes hands, passes its rounds and is saved.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { provinces, type Province } from "../scripts/campaign/provinces.ts";
import { perform, score } from "../scripts/campaign/rules.ts";
import { campaignFile, openStore } from "../scripts/campaign/save.ts";
import { claim, createWorld, householdOf, order, peers, playerWith, release, reignOf, resolve, view } from "../scripts/campaign/world.ts";
import type { World } from "../src/campaign/world.ts";

const houses = ["house-1", "house-2", "house-3", "house-4"];
const head = (w: World, h: string) => w.characters[w.households[h].character];
const join1 = (w: World, name: string, h: string) => {
  const c = claim(w, name, h);
  assert.ok(typeof c !== "string", c as string);
  return c;
};

test("four households under one lord, the same for the same seed", () => {
  const world = createWorld("one", 7, "Izu");
  assert.deepEqual(world, createWorld("one", 7, "Izu"));
  assert.notDeepEqual(world.characters, createWorld("one", 8, "Izu").characters);
  assert.deepEqual(peers(world), houses);
  assert.equal(new Set(houses.map(h => world.households[h].advantage)).size, 4);
  assert.equal(new Set(houses.map(h => head(world, h).at)).size, 4);
  assert.equal(new Set(Object.values(world.households).map(h => h.name)).size, 5);
  for (const office of Object.values(world.offices)) assert.equal(world.holdings[office.seat].household, world.characters[office.holder].household);
});

test("no place in the roster is better than another", () => {
  const totals = houses.map(() => 0), seeds = 4000, names = Object.keys(provinces) as Province[];
  for (let seed = 0; seed < seeds; seed++) {
    const world = createWorld("w", seed, names[seed % 48]);
    houses.forEach((h, i) => { totals[i] += score(head(world, h)); });
  }
  const means = totals.map(t => t / seeds);
  assert.ok(Math.max(...means) - Math.min(...means) < 8, "means " + means.map(m => m.toFixed(1)));
});

test("a household is taken over as it is, by one player only, and given back", () => {
  const world = createWorld("w", 1, "Aki");
  for (let i = 0; i < 5; i++) resolve(world);
  const before = structuredClone(world), aki = join1(world, "Aki", "house-2");
  assert.deepEqual(world.characters, before.characters, "nothing is rolled again");
  assert.equal(world.round, before.round, "nor does he have an extra turn");
  assert.match(claim(world, "Bun", "house-2") as string, /just taken over/);
  assert.match(claim(world, "AKI", "house-1") as string, /already a player/);
  assert.match(claim(world, "Bun", "lord") as string, /no such household/);
  assert.match(claim(world, "Bun", "constructor") as string, /no such household/);
  assert.equal(playerWith(world, aki.credential), aki.player);
  assert.equal(playerWith(world, "guess"), undefined);
  assert.ok(!JSON.stringify(world).includes(aki.credential), "the host keeps no credential, only its hash");
  order(world, "house-2", { action: "give" });
  release(world, aki.player);
  assert.deepEqual([householdOf(world, aki.player), playerWith(world, aki.credential), world.orders], [undefined, undefined, {}]);
  join1(world, "Bun", "house-2");
});

test("every seat has its historical house, and a player's house has his name until he leaves it", () => {
  const world = createWorld("w", 1, "Kai"), name = (h: string) => world.households[h].name;
  assert.deepEqual(["lord", ...houses].map(name), ["Takeda", "Baba", "Yamagata", "Kosaka", "Itagaki"]);
  assert.equal(world.clans.clan.name, "Takeda");
  assert.match(claim(world, "Uesugi", "house-1") as string, /already a house of Uesugi/, "no house of old elsewhere in Japan");
  assert.match(claim(world, "yamagata", "house-1") as string, /already a house of yamagata/, "nor another's here");
  const aki = join1(world, "Aki", "house-1");
  join1(world, "Kosaka", "house-3");
  const seen = view(world, aki.player, () => true, () => false, null);
  assert.deepEqual([name("house-1"), seen.households.find(h => h.id === "house-1")!.estate], ["Aki", "Aki Estate"]);
  assert.equal(name("house-3"), "Kosaka", "his own seat's name is his to keep");
  release(world, aki.player);
  assert.deepEqual([name("house-1"), world.households["house-1"].formerly], ["Baba", undefined]);
  join1(world, "Baba", "house-1");
});

test("a round: everyone acts once, the AI for whoever has not decided", () => {
  const world = createWorld("w", 3, "Satsuma"), { player } = join1(world, "Aki", "house-1");
  join1(world, "Bun", "house-2");
  order(world, "house-1", { action: "rest" });
  const before = structuredClone(world);
  resolve(world);
  const { age: _, ...rested } = head(world, "house-1"), { age, ...was } = head(before, "house-1");
  assert.deepEqual([rested, age, head(world, "house-1").age, world.round, world.orders], [was, 150, 152, 1, {}]);
  const acted = world.news.flatMap(n => n.kind === "acted" ? [n] : []);
  assert.deepEqual(acted.map(n => n.household), houses);
  for (const { household, action } of acted) {
    const { honor, troops, land } = perform(head(before, household), action)!, now = head(world, household);
    assert.deepEqual([now.honor, now.troops, now.land], [honor, troops, land]);
  }
  assert.deepEqual(world.news.filter(n => n.kind === "covered").map(n => n.household), ["house-2"]);
  resolve(world);
  assert.deepEqual(world.news.filter(n => n.kind === "acted" && n.round === 1).map(n => n.household), [...houses.slice(1), houses[0]], "another begins");
  release(world, player);
});

test("the others' AI decides alike whether a household is a player's or not", () => {
  let rounds = 0;
  for (let seed = 0; seed < 12; seed++) {
    const alone = createWorld("w", seed, "Kai"), joined = createWorld("w", seed, "Kai");
    join1(joined, "Aki", "house-3");
    for (;; rounds++) {
      const before = structuredClone(alone);
      resolve(alone);
      // (until somebody sets out against another, which waits for the player, or which his own household would not do for him)
      if (alone.over || alone.challenges || Object.values(alone.characters).some(c => c.after)) break;
      resolve(joined);
      assert.deepEqual(joined.characters, alone.characters, "seed " + seed + ", round " + before.round);
    }
  }
  assert.ok(rounds > 30, rounds + " rounds");
});

test("after the lord's reign the first of his samurai succeeds him, and his house serves from then on", () => {
  const world = createWorld("w", 5, "Mutsu");
  for (let i = 0; i < 180; i++) {
    assert.ok(!world.over, "round " + i);
    resolve(world);
    for (const h of houses) for (const v of Object.values(view(world, undefined, () => false, () => false, null).households)) assert.ok(v.rank >= 1 && v.rank <= 4 && head(world, h).troops >= 1);
  }
  // Nobody has a player, so that nobody rises with him.
  const heir = world.characters[world.offices.lord.holder].household;
  assert.deepEqual([world.over, world.tier, reignOf(world), world.characters["lord-1"].died, world.households.lord.character], [false, 1, 4, 180, "lord-2"]);
  assert.deepEqual([head(world, heir).at, head(world, heir).troops, peers(world).length, peers(world).includes("lord"), peers(world).includes(heir)], ["castle", 122, 4, true, false]);
  assert.ok(world.news.some(n => n.kind === "died") && world.news.some(n => n.kind === "inherited" && n.household === heir));
  join1(world, "Aki", "lord");
  for (let i = 0; i < 20; i++) resolve(world);
});

test("a player is shown his own affairs and only what is told of the others", () => {
  const world = createWorld("w", 9, "Hizen"), aki = join1(world, "Aki", "house-1");
  join1(world, "Bun", "house-2");
  order(world, "house-1", { action: "give" });
  order(world, "house-2", { action: "drill" });
  const seen = (player?: string) => view(world, player, p => p === aki.player, () => false, null);
  const mine = seen(aki.player), text = JSON.stringify(mine);
  assert.deepEqual([mine.own!.household, mine.own!.order, mine.own!.options.find(o => o.order.action === "give")!.change.land], ["house-1", { action: "give" }, -16]);
  assert.ok(!JSON.stringify({ ...mine, own: undefined }).includes("drill"));
  assert.deepEqual(mine.households.map(h => [h.decided, h.here, !!h.advantage]), [[true, true, false], [true, false, false], [false, false, true], [false, false, true]]);
  for (const h of mine.households) assert.deepEqual(Object.keys(h).filter(k => ["honor", "troops", "land", "temperament", "key"].includes(k)), []);
  for (const { key } of Object.values(world.players)) assert.ok(!text.includes(key) && !text.includes(aki.credential));
  assert.equal(seen().own, undefined);
  resolve(world);
  const bun = Object.keys(world.players).find(p => p !== aki.player)!;
  assert.ok(!seen(aki.player).news.some(n => n.kind === "acted" && n.action === "drill"));
  assert.ok(!seen().news.some(n => n.private));
  assert.ok(seen(bun).news.some(n => n.kind === "acted" && n.action === "drill"));
});

test("the save: whole or not at all, and never over a file it cannot read", () => {
  const dir = mkdtempSync(join(tmpdir(), "opensamurai-")), file = campaignFile("one", dir), store = openStore(file), world = createWorld("one", 2, "Ise");
  assert.equal(store.load(), undefined);
  join1(world, "Aki", "house-4");
  store.save(world);
  assert.deepEqual(store.load(), JSON.parse(JSON.stringify(world)));
  // (a host killed while writing leaves the next file, and the old one is still good)
  writeFileSync(file + ".new", "{\"version\":1,\"id");
  assert.equal(store.load()!.id, "one");
  store.save(world);
  assert.deepEqual(readdirSync(dir).sort(), ["one.json", "one.json.lock"]);
  for (const bad of ["{\"version\":2,", "{\"version\":10}", "null"]) {
    writeFileSync(file, bad);
    assert.throws(() => store.load(), /left as it is/);
    assert.equal(readFileSync(file, "utf8"), bad);
  }
  // A campaign begun before there were challenges goes on.
  const { challenges: _, settled: __, ...old } = world, names = world.news.map(({ who: ___, ...n }) => n);
  writeFileSync(file, JSON.stringify({ ...old, version: 1, orders: { "house-4": "give" }, news: names }));
  assert.deepEqual(store.load(), JSON.parse(JSON.stringify({ ...world, orders: { "house-4": { action: "give" } } })));
  // (process 1 always runs)
  writeFileSync(file + ".lock", "1");
  assert.throws(() => openStore(file), /already running/);
  writeFileSync(file + ".lock", "999999999");
  openStore(file).close();
  assert.deepEqual(readdirSync(dir), ["one.json"]);
  assert.throws(() => campaignFile("../one"), /name/);
});

test("a campaign's file has one host at a time, also in the same process", () => {
  const dir = mkdtempSync(join(tmpdir(), "opensamurai-")), file = campaignFile("one", dir), lock = file + ".lock", first = openStore(file), world = createWorld("one", 2, "Ise");
  assert.throws(() => openStore(file), /already running/);
  first.save(world);
  first.close();
  const second = openStore(file);
  // (closing again takes nothing from the next one)
  first.close();
  assert.throws(() => first.save({ ...world, round: 5 }), /closed/);
  assert.throws(() => openStore(file), /already running/);
  assert.deepEqual([second.load()!.round, readFileSync(lock, "utf8")], [0, String(process.pid)]);
  second.close();
  assert.deepEqual(readdirSync(dir), ["one.json"]);
  // A dead host's lock, also if it had this process's number.
  for (const stale of ["999999999", String(process.pid), ""]) {
    writeFileSync(lock, stale);
    const store = openStore(file);
    assert.throws(() => openStore(file), /already running/);
    store.close();
  }
  // Somebody else is just taking it over.
  writeFileSync(lock, "999999999");
  mkdirSync(lock + ".taking");
  assert.throws(() => openStore(file), /just opening/);
  assert.equal(readFileSync(lock, "utf8"), "999999999");
});

test("of several servers that find a dead host's lock at once, one gets the campaign", async () => {
  const file = campaignFile("one", mkdtempSync(join(tmpdir(), "opensamurai-")));
  writeFileSync(file + ".lock", "999999999");
  const script = `import { openStore } from ${JSON.stringify(new URL("../scripts/campaign/save.ts", import.meta.url).href)};
    process.stdout.write("ready ");
    process.stdin.once("data", () => {
      try { openStore(${JSON.stringify(file)}); process.stdout.write("won"); } catch { process.stdout.write("lost"); }
      process.stdin.once("data", () => process.exit());
    });`;
  const hosts = Array.from({ length: 6 }, () => {
    const child = spawn(process.execPath, ["--import", "tsx", "--input-type=module", "-e", script], { stdio: ["pipe", "pipe", "inherit"] });
    let said = "";
    child.stdout.on("data", text => { said += text; });
    const until = async (what: RegExp) => { while (!what.test(said)) await new Promise(r => setTimeout(r, 5)); };
    return { child, until, get said() { return said; } };
  });
  try {
    await Promise.all(hosts.map(h => h.until(/ready/)));
    for (const h of hosts) h.child.stdin.write("go");
    await Promise.all(hosts.map(h => h.until(/won|lost/)));
    assert.equal(hosts.filter(h => /won/.test(h.said)).length, 1);
  } finally { for (const h of hosts) h.child.kill(); }
});
