// The campaign's rules against the original's own code, called a function at a time (test/rp-oracle.c).
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { foes, type Relative } from "../src/campaign/world.ts";
import { provinces } from "../scripts/campaign/provinces.ts";
import { encountered, battleUnseen, blessed, commanded, assess, fertile, inherit, wedded, decide, favored, challengerWins, foreseeChallenge, foreseeMurder, foreseeNight, foreseeRaid, firstOfKin, guarded, hostageWorth, kidnapDebt, kidnapShame, enriched, moved, paid, praise, ransom, ransomFor, takesBack, worthRisk, murderShame, raided, refusalCost, refuses, reputation, shamed, distinction, grow, msRandom, perform, reignLength, rollCharacter, score, type Rival, type Standing, type Ties } from "../scripts/campaign/rules.ts";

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

const challenge = 0x87, raid = 0x86, murder = 0x91, kidnap = 0x89, rescue = 0x8a, deeds = { challenge, raid, assassinate: murder, kidnap, rescue };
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

/** Somebody's wife, children and heir, as RP keeps them: two words each, for his name, whose house he is in, what he is and his age. */
const kinsfolk = (): Relative[] => {
  const family: Relative[] = [];
  if (random(4)) family.push({ name: "", kind: "wife", age: between(150, 600) });
  for (let n = family.length ? random(4) : 0; n--;) family.push({ name: "", kind: random(2) ? "son" : "daughter", age: between(100, 700) });
  const son = family.find(r => r.kind === "son");
  if (son) son.heir = true;
  return family;
};
const withFamily = (): Rival => {
  const c = person(), family = kinsfolk(), bonus = family.reduce((sum, r) => sum + (r.heir ? 8 : r.kind === "wife" ? 4 : 2), 0);
  return { ...c, honor: c.honor + bonus, family };
};
const home = (all: Rival[]) => all.flatMap((c, i) => [working, master].map(block => `w ${block + i * size + 0x18} ` + Array.from({ length: 4 }, (_, k) => {
  const r = c.family?.[k], word = r ? (r.age * 0x2000 + (r.heir ? 0x400 : r.kind === "wife" ? 0x1800 : r.kind === "daughter" ? 0x800 : 0) + (r.held ? +r.held : i) * 0x80 + k + 1) : 0;
  return (word & 0xffff) + " " + (word >>> 16);
}).join(" ")));

/** Some of the families in each other's hands. (As RP counts them, but for children, whom it takes for heirs when they go home.) */
const scattered = (all: Rival[], spared = -1) => {
  const houses = all.map((_, i) => String(i)), hostages = Array.from({ length: 4 }, () => Array(6).fill(0) as number[]);
  const held = all.map((c, i) => [...c.family ?? []].reduce((now, r) => {
    const by = random(4);
    if (by === i || i === spared || random(2)) return now;
    hostages[by][i] += hostageWorth(r);
    return moved(now, r, houses[by]);
  }, c));
  // (only one of two owes the other)
  const claims = matrix(24);
  for (let a = 0; a < 4; a++) for (let b = 0; b < a; b++) if (random(2)) claims[a][b] = 0; else claims[b][a] = 0;
  return { all: held, ties: { claims, favor: matrix(24), hostages, houses } as Ties };
};
const taken = ({ hostages }: Ties) => [working, master].flatMap(block => hostages!.map((row, i) => `w ${block + i * size + 0x40} ${row.join(" ")}`));
/** Whether the honour RP gives him for his relative's return, which it looks up in the captor's family, is the right one. */
const honest = (c: Rival, captor: Rival | undefined, held: string) => {
  const r = firstOfKin(c, held), slot = r && captor?.family?.[c.family!.indexOf(r)], of = (r?: Relative) => r?.heir ? 8 : r?.kind === "wife" ? 4 : 2;
  return !r || of(r) === of(slot);
};
const only = (c: Rival, held?: string) => c.family!.filter(r => r.held === held).length;

test("kidnappings and rescues are foreseen as RP's rivals foresee them, and raids on captors", { skip }, () => {
  const seen = { kidnap: 0, rescue: 0, raid: 0 };
  for (const what of ["kidnap", "rescue", "raid"] as const) {
    // (character 0 is their player, whom they overrate)
    const cases = Array.from({ length: 900 }, (_, i) => ({ ...scattered([withFamily(), withFamily(), withFamily(), withFamily()]), c: i % 4, t: 1 + i % 3, away: i % 5 === 0 }))
      .filter(({ all, c, t }) => c !== t && (what !== "rescue" || honest(all[c], all[t], String(t))));
    const answers = ask(cases.flatMap(({ all, c, t, ties, away }) => [...roster(all, 3, ties), ...home(all), ...taken(ties), ...away ? [working, master].map(b => `w ${b + t * size + 0x28} 5 1 0`) : [],
      "w 0x380 0", `c 0x1b280000 ${c} ${deeds[what]} ${t}`, ...[c, t].flatMap(i => [`r ${working + i * size + 0xe} 5`, `r ${working + i * size + 0x34} 4`, `r ${working + i * size + 0x40} 4`])]));
    cases.forEach(({ all, c, t, ties, away }, n) => {
      const foreseen = what === "raid" ? foreseeRaid(all, c, t, ties) : foreseeNight(what, all, c, t, ties, away), theirs = answers.slice(7 * n + 1, 7 * n + 7);
      if (!foreseen) return assert.deepEqual(theirs[0], [1, 1, 1, 1, 1], "nothing to be had there");
      seen[what]++;
      const [after, owed] = foreseen, mine = [c, t].flatMap(i => [numbers(after[i]), owed!.claims[i].slice(0, 4), owed!.hostages![i].slice(0, 4)]);
      // (RP takes a hostage who goes home off the wrong side's count)
      if (what === "rescue") {
        assert.equal(owed!.hostages![t][c], ties.hostages![t][c] - hostageWorth(firstOfKin(all[c], String(t))!));
        for (const row of [2, 5]) theirs[row] = mine[row];
      }
      assert.deepEqual(mine, theirs, what + JSON.stringify([all[c], all[t]]));
    });
  }
  assert.ok(seen.kidnap > 300 && seen.rescue > 50 && seen.raid > 300, JSON.stringify(seen));
});

// (whoever decides has his own family at home: rescues are thought of differently here, see hostageWorth())
test("the AI kidnaps whom RP's rivals do", { skip }, () => {
  const heirless = (c: Rival): Rival => c.family!.some(r => r.heir) ? heirless(withFamily()) : c;
  const cases = Array.from({ length: 1200 }, (_, i) => ({ ...((who: number) => ({ who, ...scattered([{ ...person(), family: [] }, ...[0, 1, 2].map(() => heirless(withFamily()))], who) }))(between(1, 3)), reign: between(0, reignLength - 1), province: i % 48 }))
    .filter(({ all, who }) => all[who].land < 128);
  const tables = [...narrowed(), "w 0x604 " + Array(6).fill(murder).join(" ")];
  const answers = ask(cases.flatMap(({ all, who, reign, province, ties }) => [...roster(all, reign, ties), ...home(all), ...taken(ties), ...born(province), ...tables, `c 0x106a01a8 ${who}`,
    `r ${master + who * size + 0xe} 5`, `r ${master + who * size + 0x2e} 1`, `r ${master + who * size + 4} 1`]));
  const chosen = new Map<string, number>();
  let hopeless = 0;
  cases.forEach(({ all, who, reign, province, ties }, i) => {
    const decision = decide(all, who, reign, ties, values(province), [0]), [left, [code], [target]] = answers.slice(4 * i + 1);
    if (code === 18 && left.join() === numbers(all[who]).join() && ++hopeless) return;
    chosen.set(decision.action, (chosen.get(decision.action) ?? 0) + 1);
    if ("target" in decision) assert.deepEqual([deeds[decision.action], decision.target], [code, target], JSON.stringify(all));
    else assert.deepEqual(numbers(perform(all[who], decision.action)!), left, decision.action + " " + JSON.stringify(all[who]));
  });
  assert.ok(hopeless < 10 && chosen.get("kidnap")! > 5, hopeless + " hopeless, " + JSON.stringify([...chosen]));
});

test("a kidnapping or rescue among rivals ends as RP's dice have it", { skip }, () => {
  for (const what of ["kidnap", "rescue"] as const) {
    const cases = Array.from({ length: 900 }, (_, i) => ({ ...scattered([withFamily(), withFamily(), withFamily(), withFamily()]), c: 1 + i % 3, t: 1 + (i + 1) % 3, seed: between(0, 32767), away: i % 4 === 0 }))
      .filter(({ all, c, t }) => what === "kidnap" ? only(all[t]) : only(all[c], String(t)) && honest(all[c], all[t], String(t)));
    const answers = ask(cases.flatMap(({ all, c, t, ties, seed, away }) => [...roster(all, 3, ties), ...home(all), ...taken(ties), ...away ? [`w ${working + t * size + 0x28} 5 1 0`] : [], "w 0x380 1", `w 0x34fc ${seed} 0`,
      `c ${what === "kidnap" ? "0x177d1b68" : "0x177d24e8"} ${c} ${t}`, `r ${working + c * size + 0xe} 5`, `r ${working + t * size + 0xe} 5`, `r ${working + t * size + 0x34} 4`]));
    let won = 0;
    cases.forEach(({ all, c, t, ties, seed, away }, i) => {
      const [, ...theirs] = answers.slice(4 * i, 4 * i + 4), roll = msRandom(seed), owed = ties.claims[t][c];
      let [own, other] = [all[c], all[t]], debt = owed;
      if (challengerWins(own, away ? { ...other, swordsmanship: guarded } : other, roll)) {
        won++;
        if (what === "kidnap") other = moved(other, firstOfKin(other)!, String(c));
        else own = moved(own, firstOfKin(own, String(t))!);
      } else {
        const land = ransom(own, what === "rescue", roll);
        [own, other] = [paid(own, land), enriched(other, land)];
        // (what the family owed him is forgotten, and then RP has it owe him: here he is the one who owes)
        if (what === "kidnap") [own, debt] = [shamed(own, kidnapShame(own, true)), Math.max(0, owed - kidnapDebt)];
      }
      assert.deepEqual([numbers(own), numbers(other)], theirs.slice(0, 2), JSON.stringify([all[c], all[t]]));
      assert.equal(debt, theirs[2][c]);
    });
    assert.ok(won > cases.length / 5 && won < cases.length * 4 / 5, won + " of " + cases.length);
  }
});

test("what a kidnapper wants for leaving a family alone", { skip }, () => {
  const cases = Array.from({ length: 300 }, (_, i) => ({ ...scattered([withFamily(), person(), person(), person()]), c: 1 + i % 3, seed: between(0, 32767) }))
    // (RP takes half of the kidnapper's land, if he has too little, and not of the family's)
    .filter(({ all, c }) => only(all[0]) && all[0].land > 20 && all[c].land > 20);
  const answers = ask(cases.flatMap(({ all, c, ties, seed }) => [...roster(all, 3, ties), ...home(all), ...taken(ties), "w 0x380 1", `w 0x34fc ${seed} 0`, `c 0x177d1b68 ${c} 0`, ...[0, c].map(i => `r ${working + i * size + 0xe} 5`)]));
  assert.ok(cases.length > 50);
  cases.forEach(({ all, c, seed }, i) => {
    const land = ransom(all[0], false, msRandom(seed)), [[, ...windows], payer, kidnapper] = answers.slice(3 * i);
    assert.ok(windows.includes(0x60));
    assert.deepEqual([payer, kidnapper], [numbers(paid(all[0], land)), numbers(enriched(all[c], land))]);
  });
});

test("a captor brings a hostage home, and whether his family wants that", { skip }, () => {
  const cases = Array.from({ length: 1200 }, (_, i) => ({ ...scattered([person(), withFamily(), withFamily(), withFamily()]), t: 1 + i % 3, seed: between(0, 32767), thanks: i % 2 }))
    .filter(({ all, t }) => only(all[t], "0") && honest(all[t], all[0], "0"));
  const answers = ask(cases.flatMap(({ all, t, ties, seed, thanks }) => [...roster(all, 3, ties), ...home(all), ...taken(ties), `w ${working + 0x28} ${t}`, "a 0x2b 3", `a 0x99 ${thanks}`, `w 0x34fc ${seed} 0`,
    "c 0x119e0206", ...[0, t].map(i => `r ${working + i * size + 0xe} 5`)]));
  let agreed = 0;
  cases.forEach(({ all, t, ties, seed, thanks }, i) => {
    const [[, ...windows], captor, family] = answers.slice(3 * i), agrees = takesBack(all[t], ties.hostages![0][t], msRandom(seed));
    agreed += +agrees;
    assert.equal(windows.at(-1), agrees ? thanks ? 0x10b : 0x10c : 0x73, JSON.stringify(all[t]));
    if (!agrees) return;
    const price = ransomFor(all[t]), home = moved(all[t], firstOfKin(all[t], "0")!);
    // (nobody deserts there for the land the family pays)
    assert.deepEqual([captor, family], thanks ? [numbers(shamed(all[0], -praise)), numbers(shamed(home, praise))]
      : [numbers(enriched(all[0], price)), numbers({ ...home, land: Math.max(1, all[t].land - price) })]);
  });
  assert.ok(agreed > 20 && agreed < cases.length - 20, agreed + " of " + cases.length);
});

test("honour with a family, and what an heir has of his father", { skip }, () => {
  const cases = Array.from({ length: 400 }, () => ({ all: [withFamily(), person(), person(), person()], loss: between(-40, 40) }));
  // (as character 0, its player: RP rolls a family for a rival's heir at once)
  const answers = ask(cases.flatMap(({ all, loss }) => [...roster(all), ...home(all), `c 0x15680434 0 ${-loss}`, `r ${working + 0xe} 1`,
    ...roster(all), ...home(all), "w 0x380 0", "c 0x133f1456 0 128 1", `r ${working + 0xe} 5`]));
  let heirs = 0;
  cases.forEach(({ all: [c], loss }, i) => {
    const [, [honor], , left] = answers.slice(4 * i);
    assert.equal(shamed(c, loss).honor, honor, JSON.stringify([c, loss]));
    if (!c.family!.some(r => r.heir)) return;
    heirs++;
    assert.deepEqual(numbers(inherit(c)), left, JSON.stringify(c));
  });
  assert.ok(heirs > 50, heirs + " heirs");
});

test("a wedding costs and brings what it does in RP, and children come as there", { skip }, () => {
  const weddings = Array.from({ length: 200 }, () => ({ c: { ...person(), land: between(30, 128) }, honor: 16 * random(6) + 20 }));
  const married = ask(weddings.flatMap(({ c, honor }) => [...roster([c, c, c, c]), "w 0x380 1", `w 0x7b32 ${honor}`, `w 0x792c ${honor >> 2}`, "w 0x7c70 256", "c 0x23f70c88 1", `r ${working + size + 0xe} 5`]));
  weddings.forEach(({ c, honor }, i) => assert.deepEqual(numbers(wedded(c, { honor, dowry: honor >> 2 }, { name: "", kind: "wife", age: 150 })), married[2 * i + 1], JSON.stringify(c)));
  // (a draw for what happens, six of 64 for children, then one for each child)
  const births = Array.from({ length: 3000 }, () => ({ c: withFamily(), seed: between(0, 32767) })).filter(({ seed }) => [6, 7, 9, 37, 38, 39].includes(msRandom(seed)(64)));
  const answers = ask(births.flatMap(({ c, seed }) => [...roster([person(), c, person(), person()]), ...home([person(), c]), `w 0x34fc ${seed} 0`, "c 0x23f70000", `r ${master + size + 0xe} 1`, `r ${master + size + 0x18} 8`]));
  let born = 0;
  births.forEach(({ c, seed }, i) => {
    const [, [honor], words] = answers.slice(3 * i), n = c.family!.length, came = n < 4 && words[2 * n] !== 0;
    assert.equal(fertile(c), came, JSON.stringify(c));
    if (!came) return;
    born++;
    const draw = msRandom(seed), heirless = !c.family!.some(r => r.heir), son = (draw(64), n === 3 && heirless) || draw(2) === 0;
    const child: Relative = { name: "", kind: son ? "son" : "daughter", age: 100, ...son && heirless && { heir: true } }, word = (words[2 * n] & 0xffff) + (words[2 * n + 1] & 0xffff) * 0x10000;
    assert.deepEqual([blessed(c, child).honor, child.age, son, !!child.heir], [honor, word >>> 13, !(word & 0x800), !!(word & 0x400)]);
  });
  assert.ok(born > 50, born + " of " + births.length);
});

test("the AI counts on heirs as RP's rivals do", { skip }, () => {
  // What they expect of an heir depends on the family RP rolls for him, so whole decisions are compared without heirs, and then what is foreseen but for his honour.
  const heirless = (): Rival => { for (;;) { const c = withFamily(); if (!c.family!.some(r => r.heir)) return c; } };
  const none = Array.from({ length: 4 }, () => [0, 0, 0, 0]), nothing: Ties = { claims: none, favor: none, houses: ["0", "1", "2", "3"] };
  const cases = Array.from({ length: 800 }, (_, i) => ({ all: [{ ...person(), family: [] }, heirless(), heirless(), heirless()], who: between(1, 3), reign: between(0, reignLength - 1), province: i % 48 })).filter(({ all, who }) => all[who].land < 128);
  const tables = [...narrowed(), "w 0x604 " + Array(6).fill(murder).join(" ")];
  const answers = ask(cases.flatMap(({ all, who, reign, province }) => [...roster(all, reign), ...home(all), ...born(province), ...tables, `c 0x106a01a8 ${who}`,
    `r ${master + who * size + 0xe} 5`, `r ${master + who * size + 0x2e} 1`, `r ${master + who * size + 4} 1`]));
  let hopeless = 0;
  cases.forEach(({ all, who, reign, province }, i) => {
    const decision = decide(all, who, reign, nothing, values(province), [0]), [left, [code], [target]] = answers.slice(4 * i + 1);
    // (narrowed() makes resting worth nothing, which is still more than anything a hopeless man can do)
    if (code === 18 && left.join() === numbers(all[who]).join() && ++hopeless) return;
    if ("target" in decision) assert.deepEqual([deeds[decision.action], decision.target], [code, target], JSON.stringify(all));
    else assert.deepEqual(numbers(perform(all[who], decision.action)!), left, decision.action + " " + JSON.stringify(all[who]));
  });
  assert.ok(hopeless < 5, hopeless + " hopeless");
  const duels = Array.from({ length: 300 }, (_, i) => ({ all: [withFamily(), withFamily(), withFamily(), withFamily()], c: i % 4, t: (i + 1 + i % 3) % 4, province: i % 48 }));
  const foreseen = ask(duels.flatMap(({ all, c, t, province }) => [...roster(all, 3), ...home(all), ...born(province), "w 0x380 0", `c 0x1b280000 ${c} ${challenge} ${t}`, ...[c, t].map(i => `r ${working + i * size + 0xe} 5`)]));
  duels.forEach(({ all, c, t, province }, n) => {
    const [after] = foreseeChallenge(all, c, t, values(province)), skills = (row: number[]) => row.slice(1);
    [c, t].forEach((i, k) => assert.deepEqual(skills(numbers(after[i])), skills(foreseen[3 * n + 1 + k]), JSON.stringify(all[i])));
  });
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

test("a traveller meets whom RP's would, on every terrain", { skip }, () => {
  const cases = Array.from({ length: 1500 }, (_, i) => ({ tile: [0x35, 0x34, 0x32, 0x33, 8, 0x16, 0x17, 0x14, 0x18, 0x19, 0x13, 0x66, 0x6a, 0x28, 0x40][i % 15], seed: between(0, 32767) }));
  // (he walks on: its window, 0xf1 to 0xfa, tells who it was)
  const answers = ask(cases.flatMap(({ tile, seed }) => ["z", "w 0x8128 1", `w 0x34fc ${seed} 0`, `c 0x27060c0a ${tile}`]));
  const met = cases.map(({ tile, seed }) => foes.indexOf(encountered(tile, msRandom(seed))!));
  assert.deepEqual(met, answers.map(([, ...windows]) => (windows.find(w => w >= 0xf1 && w <= 0xfa) ?? 0xf0) - 0xf1));
  assert.equal(new Set(met).size, 11);
});

test("an AI risks his life for a bold deed only while his chances beat the share of honour he has", () => {
  const at = (swordsmanship: number, honor: number) => worthRisk({ swordsmanship, honor, troops: 0, generalship: 0, land: 0 });
  for (const [swordsmanship, most] of [[128, 77], [104, 65], [72, 45]]) {
    assert.ok(at(swordsmanship, most), `${swordsmanship}: ${most}`);
    assert.ok(!at(swordsmanship, most + 1), `${swordsmanship}: ${most + 1}`);
  }
});

test("rivals are introduced in RP's order and words", { skip }, () => {
  const cases = Array.from({ length: 200 }, () => [person(), person(), person(), person()]);
  const land = 24, amount = 17, temper = 37, at = 0x80aa;
  const answers = ask(cases.flatMap(all => [...roster(all), "c 0x15681172", "w 0x6318 1", `w 0x7b34 ${all[1].land}`,
    ...[land, amount, temper].flatMap(word => [`c 0x1eaa0d9c ${word}`, `b ${at} 24`])]));
  const said = (row: number[]) => String.fromCharCode(...row.slice(0, row.indexOf(0)));
  cases.forEach((all, n) => {
    const [[, lord, ...windows], , fief, , honor, , manner] = answers.slice(7 * n);
    const order = assess(all, 0).map(({ rank }, i) => ({ rank, i })).sort((a, b) => a.rank - b.rank).map(r => r.i);
    assert.deepEqual([lord, ...windows], [0x119, ...order.map((i, place) => i ? 0x11a + distinction(place, 4) : 0x133)]);
    assert.deepEqual(reputation(all[1]), { fief: said(fief), honor: said(honor), manner: said(manner) });
  });
});
