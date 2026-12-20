// The campaign's rules against the original's own code, called a function at a time (test/rp-oracle.c).
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { provinces } from "../scripts/campaign/provinces.ts";
import { battleUnseen, commanded, assess, decide, favored, challengerWins, foreseeChallenge, foreseeMurder, foreseeRaid, murderShame, raided, refusalCost, refuses, shamed, grow, msRandom, perform, reignLength, rollCharacter, score, type Rival, type Standing } from "../scripts/campaign/rules.ts";

const game = process.env.OPENSAMURAI_GAME || "OpenSamurai-data", missing = [game + "/RP.EXE", "OpenSamurai/source/rp_core.c"].find(f => !existsSync(f));
const skip = missing && "needs " + missing;
const working = 0x7ce8, master = 0x653e, size = 0x60;
const codes = { recruit: 1, kenjutsu: 8, give: 13, rents: 14, drill: 20 } as const;
const actions = Object.keys(codes) as (keyof typeof codes)[];

const random = msRandom(19_12_26);
const between = (low: number, high: number) => low + random(high - low + 1);
const person = (): Rival => ({ honor: between(1, 112), troops: between(1, 128), swordsmanship: between(1, 128),
  generalship: between(1, 128), land: between(1, 128), temperament: between(-1, 1) });
const numbers = (c: Standing) => [c.honor, c.troops, c.swordsmanship, c.generalship, c.land];

/** The program's memory with these rivals at home, each ready for an action of his own. */
function roster(all: Rival[], reign = 0, ties?: { claims: number[][]; favor: number[][] }) {
  const lines = ["z", "w 0x8128 1", "w 0x8126 4", "w 0x812e " + reignLength, "w 0x7f34 " + reign, "w 0x678a " + reign, "w 0x7c94 " + Array(28).fill(0x1212).join(" ")];
  all.forEach((c, i) => {
    lines.push(`w ${0x80e6 + 2 * i} 1`, `w ${0x6532 + 2 * i} 5`);
    for (const block of [working, master]) {
      const at = block + i * size;
      lines.push(`w ${at + 2} 200`, `w ${at + 0xe} ${numbers(c).join(" ")}`, `w ${at + 0x28} ${i} 1 1 18 0 ${c.temperament}`);
      if (ties) lines.push(`w ${at + 0x34} ${ties.claims[i].join(" ")}`, `w ${at + 0x4c} ${ties.favor[i].join(" ")}`);
    }
  });
  return lines;
}
let built = false;
/** What it answers, a row of numbers for each `r` and `c`. */
function ask(lines: string[]): number[][] {
  if (!built) execFileSync("make", ["-f", "native/Makefile", "build/rp/oracle"], { stdio: ["ignore", "ignore", "inherit"] });
  built = true;
  const { stdout, stderr, status } = spawnSync("build/rp/oracle", [game], { input: lines.join("\n") + "\n", encoding: "utf8", maxBuffer: 1 << 28 });
  assert.equal(status, 0, stderr);
  return stdout.trimEnd().split("\n").map(l => l.trim().split(" ").map(Number));
}

test("new characters are rolled as RP rolls them", { skip }, () => {
  const names = Object.keys(provinces) as (keyof typeof provinces)[];
  const cases = Array.from({ length: 400 }, (_, i) => ({ province: i % 48, seed: between(0, 32767), gifted: i % 2 }));
  const answers = ask(cases.flatMap(({ province, seed, gifted }) => ["z", "w 0x8128 1", "w 0x853a 2", `w 0x34fc ${seed} 0`,
    // (age group 3, the one without a shift; its last argument allows bad rolls)
    `c 0x133f063a 1 3 ${province + 1} 1 ${1 - gifted}`, `r ${working + size + 0xe} 5`, `r ${working + size + 0x32} 1`]));
  cases.forEach(({ province, seed, gifted }, i) => {
    const c = rollCharacter(provinces[names[province]], msRandom(seed), !!gifted);
    assert.deepEqual([numbers(c), c.temperament], [answers[3 * i + 1], answers[3 * i + 2][0]], JSON.stringify(cases[i]));
  });
});

test("actions at home have RP's effects", { skip }, () => {
  const cases = Array.from({ length: 500 }, (_, i) => ({ c: person(), action: actions[i % actions.length] })).filter(({ c, action }) => perform(c, action));
  assert.ok(cases.length > 300);
  const answers = ask(cases.flatMap(({ c, action }) => [...roster([c, c, c, c]), "w 0x380 1", `c 0x1b280000 1 ${codes[action]} -1`, `r ${working + size + 0xe} 5`]));
  cases.forEach(({ c, action }, i) => assert.deepEqual(numbers(perform(c, action)!), answers[2 * i + 1], action + " " + JSON.stringify(c)));
});

test("scores, ranks and leads are RP's, debts and favour included", { skip }, () => {
  const cases = Array.from({ length: 300 }, (_, i) => {
    const matrix = (most: number) => Array.from({ length: 4 }, (_, a) => Array.from({ length: 6 }, (_, b) => i % 2 && a !== b && b < 4 ? between(0, most) : 0));
    // (some alike, for the ties)
    const all = [person(), person(), person(), person()];
    if (i % 5 === 0) all[3] = all[1];
    return { all, reign: between(0, reignLength - 1), ties: { claims: matrix(32), favor: matrix(30) } };
  });
  const answers = ask(cases.flatMap(({ all, reign, ties }) => [...roster(all, reign, ties), "c 0x133f0af2",
    ...all.flatMap((_, i) => [`r ${working + i * size + 6} 1`, `r ${working + i * size + 0x5a} 3`])]));
  cases.forEach(({ all, reign, ties }, n) => assess(all, reign, ties).forEach(({ rank, lead }, i) => {
    const [[theirs], [points, , gap]] = answers.slice(9 * n + 1 + 2 * i);
    assert.deepEqual([rank, score(all[i]), lead], [theirs, points, gap]);
  }));
});

const challenge = 0x87, raid = 0x86, murder = 0x91, deeds = { challenge, raid, assassinate: murder };
/** Only the actions played here: the others are made as unattractive as they can be. */
function narrowed() {
  const rows = Array.from({ length: 24 }, (_, i) => i);
  const table = ask(["r 0x308 24", "b 0x338 24", "b 0x350 24", "b 0x368 24"]), code = ask(["r 0x248 96"])[0].filter((_, i) => i % 4 === 0);
  const ours = (i: number) => Object.values(deeds).includes(code[i]) || Object.values(codes).includes(code[i] as 1);
  const bytes = (row: number[], other: number) => {
    const b = row.map((v, i) => (ours(i) ? v : other) & 255);
    return rows.filter(i => i % 2 === 0).map(i => b[i] | b[i + 1] << 8).join(" ");
  };
  return ["w 0x308 " + table[0].map((v, i) => ours(i) ? v : 0).join(" "), "w 0x338 " + bytes(table[1], -128),
    "w 0x350 " + bytes(table[2], 0), "w 0x368 " + bytes(table[3], 0)];
}
/** The rivals' province, whose values a successor is thought to have. */
const born = (province: number) => [working, master].flatMap(block => [0, 1, 2, 3].map(i => `w ${block + i * size + 0xa} ${province + 1}`));
const values = (province: number) => Object.values(provinces)[province];
const matrix = (most: number) => Array.from({ length: 4 }, (_, a) => Array.from({ length: 6 }, (_, b) => a !== b && b < 4 ? between(0, most) : 0));

test("the AI chooses what RP's rivals choose, raids, challenges, murders and their targets included", { skip }, () => {
  const cases = Array.from({ length: 1500 }, (_, i) => ({ all: [person(), person(), person(), person()], who: between(1, 3), reign: between(0, reignLength - 1),
    province: i % 48, ties: { claims: matrix(i % 3 ? 0 : 24), favor: matrix(i % 3 ? 0 : 24) } }))
    // (RP's rivals go on raising rents when the land can give no more)
    .filter(({ all, who }) => all[who].land < 128);
  // (they think character 0, their player, a better swordsman than he is. Once they have plotted against him they leave him alone)
  const tables = [...narrowed(), "w 0x604 " + Array(6).fill(murder).join(" ")];
  const answers = ask(cases.flatMap(({ all, who, reign, province, ties }) => [...roster(all, reign, ties), ...born(province), ...tables, `c 0x106a01a8 ${who}`,
    `r ${master + who * size + 0xe} 5`, `r ${master + who * size + 0x2e} 1`, `r ${master + who * size + 4} 1`]));
  const chosen = new Map<string, number>();
  cases.forEach(({ all, who, reign, province, ties }, i) => {
    const decision = decide(all, who, reign, ties, values(province), [0]), [left, [code], [target]] = answers.slice(4 * i + 1);
    chosen.set(decision.action, (chosen.get(decision.action) ?? 0) + 1);
    // (a challenger sets out first, and insults him when he has arrived)
    if ("target" in decision) assert.deepEqual([deeds[decision.action], decision.target], [code, target], JSON.stringify(all[who]));
    else assert.deepEqual(numbers(perform(all[who], decision.action)!), left, decision.action + " " + JSON.stringify(all[who]));
  });
  assert.equal(chosen.size, 8, "every action is chosen by someone: " + JSON.stringify([...chosen]));
});

for (const [what, code] of [["challenge", challenge], ["raid", raid], ["murder", murder]] as const) test("a " + what + " is foreseen as RP's rivals foresee it", { skip }, () => {
  const cases = Array.from({ length: 300 }, (_, i) => ({ all: [person(), person(), person(), person()], c: i % 4, t: (i + 1 + i % 3) % 4, province: i % 48,
    ties: { claims: matrix(24), favor: matrix(0) } }))
    // (a murder of character 0 is foreseen as that of a better swordsman, as their player)
    .map(k => what === "murder" && !k.t ? { ...k, c: k.t, t: k.c } : k);
  const answers = ask(cases.flatMap(({ all, c, t, province, ties }) => [...roster(all, 3, ties), ...born(province), "w 0x380 0", `c 0x1b280000 ${c} ${code} ${t}`,
    ...all.flatMap((_, i) => [`r ${working + i * size + 0xe} 5`, `r ${working + i * size + 0x34} 4`])]));
  cases.forEach(({ all, c, t, province, ties }, n) => {
    const [after, owed] = what === "raid" ? foreseeRaid(all, c, t, ties) : what === "murder" ? foreseeMurder(all, c, t, values(province), ties) : foreseeChallenge(all, c, t, values(province), ties), theirs = answers.slice(9 * n + 1, 9 * n + 9);
    assert.deepEqual(after.flatMap((r, i) => [numbers(r), owed!.claims[i].slice(0, 4)]), theirs);
  });
});

test("the AI ignores the insults RP's rivals ignore, at their price", { skip }, () => {
  const cases = Array.from({ length: 800 }, (_, i) => ({ all: [person(), person(), person(), person()], c: 1 + i % 3, t: 1 + (i + 1) % 3, reign: between(0, reignLength - 1), province: i % 48 }));
  const answers = ask(cases.flatMap(({ all, c, t, reign, province }) => [...roster(all, reign), ...born(province), "w 0x853a 2", "w 0x380 1", `c 0x177d16d0 ${c} ${t}`,
    `r ${working + t * size + 0xe} 5`]));
  let refused = 0;
  cases.forEach(({ all, c, t, reign, province }, i) => {
    const [[, window], left] = answers.slice(2 * i), no = refuses(all, c, t, reign, values(province));
    assert.equal(no, window === 0x58, JSON.stringify(cases[i]));
    if (!no) return;
    refused++;
    assert.deepEqual(numbers(shamed(all[t], refusalCost(all[c]))), left);
  });
  assert.ok(refused > 100 && refused < 700, refused + " of 800 refused");
});

test("a battle between two rivals ends as RP's dice have it", { skip }, () => {
  const cases = Array.from({ length: 400 }, (_, i) => ({ all: [person(), person(), person(), person()], a: 1 + i % 3, d: 1 + (i + 1) % 3, seed: between(0, 32767), ties: { claims: matrix(i % 2 ? 24 : 0), favor: matrix(0) } }));
  // (a rival at home, who holds none of the raider's family: 177D:39F6 would free them)
  const answers = ask(cases.flatMap(({ all, a, d, seed, ties }) => [...roster(all, 3, ties), "w 0x380 1", "w 0x246 0", `w ${working + d * size + 0x28} ${d}`, `w ${working + d * size + 0x2c} 0`,
    `w 0x34fc ${seed} 0`, `c 0x177d3132 ${a} ${d}`, ...[a, d].map(i => `r ${working + i * size + 0xe} 5`)]));
  let won = 0;
  cases.forEach(({ all, a, d, seed, ties }, i) => {
    const [[, window], ...left] = answers.slice(3 * i), battle = battleUnseen([all[a], all[d]], msRandom(seed));
    assert.equal(battle.won, window === 0x85, JSON.stringify(cases[i]));
    won += +battle.won;
    const men = (c: Rival, k: number, w: boolean) => [Math.max(1, battle.kept[k]), commanded(c, w).generalship];
    assert.deepEqual([[left[0][1], left[0][3]], [left[1][1], left[1][3]]], [men(all[a], 0, battle.won), men(all[d], 1, !battle.won)]);
    assert.deepEqual([left[0][0], left[1][0]], [raided(all[a], ties.claims[d][a]).honor, all[d].honor]);
  });
  assert.ok(won > 100 && won < 300);
});

test("a murder among rivals ends as RP's dice have it", { skip }, () => {
  const cases = Array.from({ length: 400 }, (_, i) => ({ all: [person(), person(), person(), person()], a: 1 + i % 3, v: 1 + (i + 1) % 3, seed: between(0, 32767) }));
  // (who is after him is kept with the victim. Without 0380 the dead man is not replaced, only bereft of everything)
  const answers = ask(cases.flatMap(({ all, a, v, seed }) => [...roster(all), `w ${0x7c96 + 14 * v} ${a}`, `w 0x34fc ${seed} 0`, `c 0x119e148e ${v}`, `r ${working + a * size + 0xe} 5`]));
  let killed = 0;
  cases.forEach(({ all, a, v, seed }, i) => {
    const [[, window], left] = answers.slice(2 * i), won = challengerWins(all[a], all[v], msRandom(seed));
    assert.equal(won, window === 0x77, JSON.stringify(cases[i]));
    if (!won) return;
    killed++;
    assert.deepEqual(left, numbers(shamed(all[a], murderShame)));
  });
  assert.ok(killed > 100 && killed < 300);
});

test("families, age and what is not open to everyone", () => {
  const c: Rival = { honor: 100, troops: 40, swordsmanship: 100, generalship: 90, land: 40, temperament: 0 };
  assert.equal(favored(c, "honor").honor, 112);
  assert.equal(favored(c, "swordsmanship").swordsmanship, 128);
  assert.deepEqual([perform(c, "kenjutsu"), perform(c, "recruit"), perform({ ...c, land: 16 }, "give")], [undefined, undefined, undefined]);
  assert.equal(perform({ ...c, honor: 8 }, "rents"), undefined);
  assert.equal(perform(c, "give")!.troops, 24, "the land no longer feeds them");
  assert.deepEqual([grow(c, 599), grow(c, 600).swordsmanship, grow(c, 750).generalship], [c, 96, 86]);
});
