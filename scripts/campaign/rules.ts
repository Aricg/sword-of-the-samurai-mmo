// The campaign's arithmetic as RP.EXE has it (OpenSamurai/source/rp_core.c, whose addresses are given), for any number of
// rivals with none of them singled out as the player. test/campaign-rules.test.ts compares it with the original's code.
import type { Action, Advantage } from "../../src/campaign/world.ts";

/** What the rules count of a character, each from 1 to 128. Honour stops at 112 without a family. */
export type Standing = { honor: number; troops: number; swordsmanship: number; generalship: number; land: number };
export type Rival = Standing & {
  /** -1 cautious, 0, 1 aggressive. */
  temperament: number;
};
/** Between two rivals by index: `claims[a][b]` what b owes a, his hostages included, `favor[a][b]` how a is favoured over b. */
export type Ties = { claims: number[][]; favor: number[][] };

/** Microsoft C's rand(), as every program of the game draws it. */
export function msRandom(seed: number): (n: number) => number {
  let state = seed | 0;
  return n => {
    state = Math.imul(state, 214013) + 2531011 | 0;
    return (state >>> 16 & 0x7fff) * n >> 15;
  };
}
const clamp = (v: number, low = 1, high = 128) => Math.max(low, Math.min(high, v));
const div = (a: number, b: number) => Math.trunc(a / b);

export type ProvinceValues = readonly [swordsmanship: number, generalship: number, honor: number, land: number];
const rolls = [-48, -32, -32, -16, -16, -16, 0, 0, 0, 0, 0, 0, 0, 0, 16, 16, 16, 32, 32, 48];
/** Temperaments for 31 to 50 years, the middle of RP's five age groups: its attributes have no hidden shift. */
const temperaments = [-1, -1, -1, -1, -1, -1, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1];
/** A new character (133F:063A). `gifted`: as RP rolls its player, never below the province's values. */
export function rollCharacter(values: ProvinceValues, random: (n: number) => number, gifted: boolean): Rival {
  const temperament = temperaments[random(20)];
  const roll = (value: number, high = 128) => {
    const r = rolls[random(20)];
    return clamp(value + (gifted ? Math.max(0, r) : r), 1, high);
  };
  const swordsmanship = roll(values[0]), generalship = roll(values[1]), honor = roll(values[2], 96), land = roll(values[3]);
  return { temperament, swordsmanship, generalship, honor, land, troops: clamp(honor * land >> 7) };
}
/** A family's (133F:1CD7), which comes after the first men were counted. */
export function favored<T extends Standing>(c: T, advantage: Advantage): T {
  return { ...c, [advantage]: clamp(c[advantage] + 32, 1, advantage === "honor" ? 112 : 128) };
}

/** What an action at home leaves a samurai with (1B28:0000), or nothing if it is not open to him. */
export function perform<T extends Standing>(c: T, action: Action): T | undefined {
  switch (action) {
    case "recruit": {
      const men = clamp(div(div((c.land - c.troops) * c.honor, 2), 128), 0, 128 - c.troops);
      return men ? { ...c, troops: c.troops + men } : undefined;
    }
    case "kenjutsu": return c.swordsmanship < 96 ? { ...c, swordsmanship: c.swordsmanship + 4 } : undefined;
    case "drill": return c.generalship < 96 ? { ...c, generalship: c.generalship + 4 } : undefined;
    case "give": {
      if (c.land <= 16) return undefined;
      const land = c.land - 16;
      // (whoever the land no longer feeds deserts: 1568:0788)
      return { ...c, land, honor: clamp(c.honor + div(128 - c.honor, 10), 1, 112), troops: Math.min(c.troops, land) };
    }
    // RP offers the player none at 128, where it would only cost him honour.
    case "rents": return c.honor > 8 && c.land < 128 ? { ...c, honor: c.honor - 8, land: clamp(c.land + div(128 - c.land, 6)) } : undefined;
    case "rest": return c;
  }
}

/** 133F:0D3C, below daimyo. */
export function score(c: Standing): number {
  const worth = div(c.land, 4) + div(clamp(c.land, 0, c.troops + 16), 3) + c.honor + c.troops;
  return div(worth * 24, 16) + div(c.generalship, 4) + div(c.swordsmanship, 4) - 2 * Math.max(0, 16 - c.honor);
}
/** 133F:0AF2: each one's rank, 1 the first, and how far his lead over the others goes, which the AI is after. */
export function assess(all: readonly Standing[], reign: number, ties?: Ties): { rank: number; lead: number }[] {
  const scores = all.map(score), claims = (a: number, b: number) => ties?.claims[a][b] ?? 0;
  const worth = scores.map((own, i) => {
    let owed = 0, owes = 0;
    scores.forEach((other, j) => {
      if (i === j) return;
      owed += div(claims(i, j) * other, 128);
      owes += claims(j, i);
    });
    return div((128 - owes) * own, 128) + owed;
  });
  return worth.map((own, i) => {
    let rank = 1, lead = 0;
    worth.forEach((other, j) => {
      const gap = own - other;
      lead += div(gap * (2 * (ties?.favor[i][j] ?? 0) + 128), 128);
      if (gap > 0 || (gap === 0 && i <= j)) return;
      rank++;
      lead += div(gap * reign, 8);
    });
    return { rank, lead };
  });
}

/** A lord's reign in RP's steps of fifteen turns: he falls ill six before its end (1568:013E). */
export const reignLength = 24;
/**
 * In RP's order: how much a temperament adds (DS:0308), the liking for the action (DS:0338) and what honour adds (DS:0350).
 * Its fourth table (DS:0368) is for the first action it looks at only, the bold deed, which is not played here yet.
 */
const likings: [Action, temperament: number, base: number, honor: number][] = [
  ["recruit", 0, 24, 1], ["kenjutsu", -15, 24, 1], ["give", -15, 8, 0], ["rents", 0, 16, 1], ["drill", -15, 24, 1],
];
/** What the usual AI does at home (106A:01A8): whatever would put him furthest ahead, coloured by who he is. */
export function decide(all: readonly Rival[], who: number, reign: number, ties?: Ties): Action {
  let best = -30000, choice: Action = "rest";
  for (const [action, temperament, base, honor] of likings) {
    const { temperament: temper } = all[who];
    const after = foresee(all[who], action);
    if (!after) continue;
    const { lead } = assess(all.map((c, i) => i === who ? after : c), reign, ties)[who];
    const liking = div(temperament * temper * (reignLength - reign), reignLength) + (div(after.honor, 8) - 11) * honor + base + 128;
    const value = div(liking * (lead + 3000), 128);
    if (value > best) [best, choice] = [value, action];
  }
  return choice;
}
/** The AI thinks more of training than it brings while its skill is low. */
function foresee(c: Rival, action: Action): Rival | undefined {
  const after = perform(c, action), skill = action === "kenjutsu" ? "swordsmanship" : action === "drill" ? "generalship" : undefined;
  if (after && skill) for (const [below, more] of [[64, 4], [32, 8], [16, 16]]) if (after[skill] < below) after[skill] += more;
  return after;
}

/** A birthday's toll (1568:013E), `age` in tenths of a year. */
export function grow<T extends Standing>(c: T, age: number): T {
  if (age % 10) return c;
  const loss = (from: number) => age >= from * 10 ? 4 : 0;
  return { ...c, swordsmanship: clamp(c.swordsmanship - loss(60)), generalship: clamp(c.generalship - loss(75)) };
}
