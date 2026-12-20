// The campaign's rules against the original's own code, called a function at a time (test/rp-oracle.c).
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { provinces } from "../scripts/campaign/provinces.ts";
import { assess, decide, favored, grow, msRandom, perform, reignLength, rollCharacter, score, type Rival, type Standing } from "../scripts/campaign/rules.ts";
import type { Action } from "../src/campaign/world.ts";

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

test("the AI chooses what RP's rivals choose", { skip }, () => {
  const rows = Array.from({ length: 24 }, (_, i) => i);
  // Only the actions played here: the others are made as unattractive as they can be.
  const table = ask(["r 0x308 24", "b 0x338 24", "b 0x350 24", "b 0x368 24"]), code = ask(["r 0x248 96"])[0].filter((_, i) => i % 4 === 0);
  const ours = (i: number) => Object.values(codes).includes(code[i] as 1);
  const bytes = (row: number[], other: number) => {
    const b = row.map((v, i) => (ours(i) ? v : other) & 255);
    return rows.filter(i => i % 2 === 0).map(i => b[i] | b[i + 1] << 8).join(" ");
  };
  const narrowed = ["w 0x308 " + table[0].map((v, i) => ours(i) ? v : 0).join(" "), "w 0x338 " + bytes(table[1], -128),
    "w 0x350 " + bytes(table[2], 0), "w 0x368 " + bytes(table[3], 0)];
  const cases = Array.from({ length: 600 }, () => ({ all: [person(), person(), person(), person()], who: between(1, 3), reign: between(0, reignLength - 1) }))
    // (RP's rivals go on raising rents when the land can give no more)
    .filter(({ all, who }) => all[who].land < 128);
  const answers = ask(cases.flatMap(({ all, who, reign }) => [...roster(all, reign), ...narrowed, `c 0x106a01a8 ${who}`,
    `r ${master + who * size + 0xe} 5`]));
  const chosen = new Map<Action, number>();
  cases.forEach(({ all, who, reign }, i) => {
    const action = decide(all, who, reign);
    chosen.set(action, (chosen.get(action) ?? 0) + 1);
    assert.deepEqual(numbers(perform(all[who], action)!), answers[2 * i + 1], action + " " + JSON.stringify(all[who]));
  });
  assert.equal(chosen.size, 5, "every action is chosen by someone");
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
