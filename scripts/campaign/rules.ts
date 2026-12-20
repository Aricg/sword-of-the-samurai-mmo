// The campaign's arithmetic as RP.EXE has it (OpenSamurai/source/rp_core.c, whose addresses are given), for any number of
// rivals with none of them singled out as the player. test/campaign-rules.test.ts compares it with the original's code.
import type { Action, Advantage, Relative } from "../../src/campaign/world.ts";

/** What the rules count of a character, each from 1 to 128. Honour stops at 112 without a family. */
export type Standing = { honor: number; troops: number; swordsmanship: number; generalship: number; land: number; family?: readonly Relative[] };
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

/** The honour of having a family (DS:0502), which is not lost with his own. */
const kinHonor = (c: Standing) => (c.family ?? []).reduce((sum, r) => sum + (r.heir ? 8 : r.kind === "wife" ? 4 : 2), 0);
/** Changes his own honour (1568:0434). */
function withHonor<T extends Standing>(c: T, change: number): T {
  const kin = kinHonor(c);
  return { ...c, honor: clamp(c.honor - kin + change, 1, 112) + kin };
}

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
      return { ...withHonor(c, div(128 - c.honor, 10)), land, troops: Math.min(c.troops, land) };
    }
    // RP offers the player none at 128, where it would only cost him honour.
    case "rents": return c.honor - kinHonor(c) > 8 && c.land < 128 ? { ...withHonor(c, -8), land: clamp(c.land + div(128 - c.land, 6)) } : undefined;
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
const likings: [Action | Deed, temperament: number, base: number, honor: number][] = [
  ["recruit", 0, 24, 1], ["raid", 15, -16, -3], ["challenge", 15, -16, -3], ["kenjutsu", -15, 24, 1], ["give", -15, 8, 0], ["rents", 0, 16, 1], ["assassinate", 15, -10, -3], ["drill", -15, 24, 1],
];
type Deed = "raid" | "challenge" | "assassinate";
export type Decision = { action: Action } | { action: Deed; target: number };
/**
 * What the usual AI does (106A:01A8): whatever would put him furthest ahead, coloured by who he is. `born`: the province's
 * values, which whoever succeeds a dead man is thought to have. Without them he does nothing to anybody. `spared`: whom he does not think of murdering.
 */
export function decide(all: readonly Rival[], who: number, reign: number, ties?: Ties, born?: ProvinceValues, spared: readonly number[] = []): Decision {
  let best = -30000, choice: Decision = { action: "rest" };
  const weigh = (decision: Decision, after: readonly Rival[], owed: Ties | undefined, [, temperament, base, honor]: typeof likings[number]) => {
    const { lead } = assess(after, reign, owed)[who];
    const liking = div(temperament * all[who].temperament * (reignLength - reign), reignLength) + (div(after[who].honor, 8) - 11) * honor + base + 128;
    const value = div(liking * (lead + 3000), 128);
    if (value > best) [best, choice] = [value, decision];
  };
  for (const row of likings) {
    const [action] = row;
    if (action === "raid" || action === "challenge" || action === "assassinate") {
      if (born) all.forEach((_, target) => {
        if (target !== who && !(action === "assassinate" && spared.includes(target))) weigh({ action, target }, ...action === "raid" ? foreseeRaid(all, who, target, ties) : action === "challenge" ? foreseeChallenge(all, who, target, born, ties)
          : foreseeMurder(all, who, target, born, ties), row);
      });
      continue;
    }
    const after = foresee(all[who], action);
    if (after) weigh({ action }, all.map((c, i) => i === who ? after : c), ties, row);
  }
  return choice;
}
export const heirOf = (c: Standing) => c.family?.find(r => r.heir);
/** What somebody's heir has of his skills, honour, land and men, more the older he is (133F:1456). A family of his own is still to come. RP counts
 * the honour of his father's family twice (177D:2C28, meant for hostages who come home). Kept. */
export function inherit<T extends Standing>(c: T): T {
  const years = div(heirOf(c)!.age, 10), part = years < 15 ? 64 : years < 21 ? 77 : years < 31 ? 90 : years < 51 ? 102 : years < 71 ? 115 : 128;
  const of = (v: number) => clamp(v * part >> 7);
  return { ...c, honor: of(c.honor + kinHonor(c)), troops: of(c.troops), swordsmanship: of(c.swordsmanship), generalship: of(c.generalship), land: of(c.land), family: [] };
}
/**
 * What is left of somebody who may die, `risk` of 128 (133F:1456). `born`: what his successor is thought to bring. RP's rivals
 * count somebody with an heir for dead, however small the risk.
 */
function atRisk<T extends Rival>(c: T, risk: number, born?: ProvinceValues): T {
  if (heirOf(c)) return inherit(c);
  const left = (v: number) => div(v * (128 - risk), 128), [swordsmanship, generalship, honor, land] = (born ?? [0, 0, 0, 0]).map(v => div(v * risk, 128));
  return { ...c, honor: left(c.honor) + honor, troops: left(c.troops) + (born ? div((born[2] * born[2] >> 7) * risk, 128) : 0),
    swordsmanship: left(c.swordsmanship) + swordsmanship, generalship: left(c.generalship) + generalship, land: left(c.land) + land };
}
/** A challenge as its challenger imagines it (177D:1AB4): a duel, each one's chances as his swordsmanship, and what he owes settled. */
export function foreseeChallenge(all: readonly Rival[], challenger: number, target: number, born: ProvinceValues, ties?: Ties): [Rival[], Ties | undefined] {
  const c = all[challenger], t = all[target], sum = c.swordsmanship + t.swordsmanship + 1, after = [...all];
  after[target] = atRisk(t, div(c.swordsmanship * 128, sum), born);
  after[challenger] = atRisk(c, div(t.swordsmanship * 128, sum));
  if (!ties) return [after, ties];
  const debt = ties.claims[target][challenger], claims = ties.claims.map(row => [...row]);
  if (debt > 0) after[challenger] = shamed(after[challenger], 2 * debt);
  claims[target][challenger] = claims[challenger][target] = 0;
  return [after, { ...ties, claims }];
}
/** A raid as its raider imagines it (177D:3132): each costs the other half as many men as he has himself. */
export function foreseeRaid(all: readonly Rival[], raider: number, target: number, ties?: Ties): [Rival[], Ties | undefined] {
  const after = [...all], debt = ties?.claims[target][raider] ?? 0;
  after[target] = bereft(all[target], all[raider].troops >> 1);
  after[raider] = shamed(bereft(shamed(all[raider], 2 * debt), after[target].troops >> 1), raidShame);
  if (!ties) return [after, ties];
  const claims = ties.claims.map(row => [...row]);
  claims[target][raider] = claims[raider][target] = 0;
  return [after, { ...ties, claims }];
}
/**
 * A murder as the murderer imagines it (1B28:0DC2): it may kill the other, and cost half of his own honour. He gives no thought to his
 * own death. (RP has its rivals think the player a better swordsman than he is, by 32. Here nobody is.)
 */
export function foreseeMurder(all: readonly Rival[], murderer: number, target: number, born: ProvinceValues, ties?: Ties): [Rival[], Ties | undefined] {
  const c = all[murderer], t = all[target], after = [...all];
  after[target] = atRisk(t, div(c.swordsmanship * 128, c.swordsmanship + t.swordsmanship), born);
  after[murderer] = shamed(c, c.honor - kinHonor(c) >> 1);
  return [after, ties];
}
/** What a murder costs whoever gets away with it: RP's rivals pay this (119E:148E), its player nothing. */
export const murderShame = 16;
/** What attacking a neighbour costs, and what it does to whoever owes him `debt`: RP counts that twice, unlike in a challenge. */
const raidShame = 16;
export const raided = <T extends Standing>(c: T, debt: number): T => shamed(shamed(c, 4 * debt), raidShame);
export const shamed = <T extends Standing>(c: T, loss: number): T => withHonor(c, -loss);
/** What ignoring an insult costs: more from an honourable man. */
export const refusalCost = (challenger: Standing) => clamp(challenger.honor, 32);
/** Leaving a duel alive without having won it. */
export const flightCost = 32;
/** What a duel teaches whoever wins it, and costs whoever lives through his defeat. */
export const duelLesson = 4;
export const taught = <T extends Standing>(c: T, lesson: number): T => ({ ...c, swordsmanship: clamp(c.swordsmanship + lesson) });

/** What a battle teaches whoever commands the winner, and costs the loser (23BB:00BA). */
export const commandLesson = 4;
export const commanded = <T extends Standing>(c: T, won: boolean): T => ({ ...c, generalship: clamp(c.generalship + (won ? commandLesson : -commandLesson)) });
export const bereft = <T extends Standing>(c: T, men: number): T => ({ ...c, troops: clamp(c.troops - men) });
/** The men a household lends to a war that is not its own: RP's rivals send any number, here it is half. */
export const lends = (c: Standing) => c.troops >> 1;
/** What whoever is helped owes for the men (177D:08D5), and the honour of having helped (177D:0979). */
export const debtFor = (men: number) => men >> 1;
export const helpHonor = 4;
export const honored = <T extends Standing>(c: T, gain: number): T => ({ ...c, honor: Math.max(c.honor, withHonor(c, gain).honor) });
/**
 * Whom the AI helps when somebody marches on the lord or on one of his samurai. Not RP's, where nobody else has a say: whoever
 * owes one of them more than the other (`debt`: to the attacker, below 0 to the defender) follows him, the bold take the side their honour leaves them, and of the rest only the most honourable stir.
 */
export function takesSide({ honor, temperament }: Rival, debt: number): "assault" | "defense" | "away" {
  if (debt) return debt > 0 ? "assault" : "defense";
  if (temperament > 0) return honor >= 64 ? "defense" : "assault";
  return honor >= 96 ? "defense" : "away";
}

/**
 * What a samurai's numbers become when he is a lord (133F:1B40), whose land and men are counted in larger measures. `first`: he who took
 * the place himself is cut less. That is not RP's, which promotes nobody but its player.
 */
export function promoted<T extends Standing>(c: T, first = false): T {
  const part = (v: number, of: number, better: number) => clamp(div(v * (first ? better : of), 100));
  return { ...c, honor: part(c.honor, 75, 85), troops: part(c.troops, 20, 30), swordsmanship: part(c.swordsmanship, 60, 70), generalship: part(c.generalship, 50, 60), land: part(c.land, 20, 30) };
}
/** Men for each one a lord counts, as samurai count them. */
export const lordsMen = 5;
/** What every lord of RP's has of everything, in the eyes of his samurai. */
export const lordly = 122;
/** A lord's numbers as his samurai count them: the other way round, and no more than RP's lords have. */
export function fromBelow<T extends Standing>(c: T): T {
  const up = (v: number, to: number, from: number) => clamp(div(v * to, from), 1, lordly);
  return { ...c, troops: up(c.troops, lordsMen, 1), land: up(c.land, 5, 1), honor: up(c.honor, 4, 3), swordsmanship: up(c.swordsmanship, 10, 6), generalship: up(c.generalship, 2, 1) };
}
/** What a lord's kinsman is thought to bring, as for a samurai's. */
export const lordsValues = ([swordsmanship, generalship, honor, land]: ProvinceValues): ProvinceValues => {
  const c = promoted({ swordsmanship, generalship, honor, land, troops: 1 });
  return [c.swordsmanship, c.generalship, c.honor, c.land];
};

/** A wedding (23F7:0C88): the land her father asks for goes, with the men it fed, and his honour rubs off. */
export function wedded<T extends Standing>(c: T, father: { honor: number; dowry: number }, wife: Relative): T & { family: Relative[] } {
  const own = c.honor - kinHonor(c), raised = withHonor(c, div(father.honor - own, 2)), land = clamp(c.land - father.dowry);
  return { ...raised, honor: raised.honor + 4, land, troops: Math.min(c.troops, land), family: [...c.family ?? [], wife] };
}
/** Whether a child can come (23F7:050A): the last one has to be out of its first year. */
export const fertile = ({ family = [] }: Standing) => family.length < 4 && family.some(r => r.kind === "wife" && r.age < 510) && !family.some(r => div(r.age, 10) === 10);
export const blessed = <T extends Standing>(c: T, child: Relative): T & { family: Relative[] } =>
  ({ ...c, honor: c.honor + (child.heir ? 8 : 2), family: [...c.family ?? [], child] });
/** Of 128, how likely one of the AI's asks for a bride when somebody else does (119E:16FE), and how likely he gets her when nobody has (23F7:0C24). */
export const tempted = (c: Standing, father: number) => father - c.honor + 96;
export const matched = (c: Standing, years: number, father: number) => father - c.honor + 64 + 2 * years - 60;

/** RP computes in sixteen bits, and its rivals decide by what is left. */
const word = (v: number) => v << 16 >> 16;
/** How far he is behind everyone ahead of him (133F:09CA), more as the reign goes on. Never above 0. */
function deficit(all: readonly Standing[], who: number, reign: number): number {
  const scores = all.map(score);
  return scores.reduce((sum, other, j) => {
    const gap = scores[who] - other;
    return gap < 0 || (gap === 0 && who > j) ? sum + div(word(gap * reign), 8) : sum;
  }, 0);
}
/** Whether the AI ignores the insult (177D:16D0), which depends on no chance. An honourable man minds the loss of face less than the duel. */
export function refuses(all: readonly Rival[], challenger: number, target: number, reign: number, born: ProvinceValues): boolean {
  const c = all[challenger], t = all[target];
  const ashamed = shamed(t, clamp(c.honor, 32 + 6 * difficulty));
  const refusal = div(word((128 - ashamed.honor) * deficit(all.map((r, i) => i === target ? ashamed : r), target, reign)), 128);
  const after = [...all];
  after[target] = atRisk(t, div(c.swordsmanship * 128, c.swordsmanship + t.swordsmanship + 1), born);
  // (by now the target's swordsmanship is the imagined one)
  const skill = after[target].swordsmanship;
  after[challenger] = atRisk(c, div(skill * 128, c.swordsmanship + skill + 1));
  return refusal > div(word(deficit(after, target, reign) * after[target].honor), 128);
}
/** RP's Katana, the third of four. */
const difficulty = 2;
/** A duel nobody watches (177D:19F6), or a murder (119E:148E): whether the challenger wins, or the murderer. The loser dies. */
export const challengerWins = (c: Standing, t: Standing, random: (n: number) => number) => {
  const other = random(t.swordsmanship);
  return random(c.swordsmanship) > other;
};
/**
 * A battle nobody watches (177D:3550): each army does as well as its men times its general allow, and keeps that share of its
 * men. The attacker has to do better.
 */
export function battleUnseen(armies: readonly [Army, Army], random: (n: number) => number): { won: boolean; kept: [number, number] } {
  const strengths = armies.map(a => a.troops * a.generalship), did = strengths.map(random);
  return { won: did[0] > did[1], kept: did.map((roll, i) => div(roll * armies[i].troops, strengths[i])) as [number, number] };
}
type Army = Pick<Standing, "troops" | "generalship">;
/** A bold deed nobody watches: whoever fails dies. RP's odds for its rivals, against the swordsman of Katana (DS:05FC). */
export const daredUnseen = (c: Standing, random: (n: number) => number) => {
  const other = random(102);
  return other < random(c.swordsmanship);
};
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
