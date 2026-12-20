// The campaign's one world: how it begins, who has which household, and what a round does to everyone. Nothing here knows
// of connections, clocks or files (campaign-room.ts, save.ts), and all its chance comes from the world's seed.
import { createHash, randomBytes } from "node:crypto";
import { characterSeed, stepSeed, type EncounterRequest, type EncounterResult, type Fate, type StepId } from "../../src/campaign/encounter.ts";
import { actions, advantages, type CampaignView, type Challenge, type Character, type News, type Order, type Skills, type World } from "../../src/campaign/world.ts";
import { provinces, type Province } from "./provinces.ts";
import { assess, challengerWins, decide, duelLesson, favored, flightCost, grow, msRandom, perform, refusalCost, refuses, reignLength, rollCharacter, shamed, taught, type Ties } from "./rules.ts";

/**
 * RP's player acts every other turn and each rival every sixth, all of them ageing a tenth of a year a turn. Here a round
 * is two of those turns and everyone acts in it: a career keeps its pace, and nobody has more chances than his rivals.
 */
const turns = 2, reignStep = 15;
const roundsInYear = 10 / turns;
export const reignOf = (world: World) => Math.min(reignLength, Math.floor(world.round * turns / reignStep));

const families = ["Akechi", "Baba", "Chiba", "Doi", "Endo", "Fujita", "Goto", "Hatano", "Ishida", "Kuroda", "Maeda", "Niwa", "Okubo", "Sakai", "Uesugi", "Wada"];
const given = ["Hideo", "Jiro", "Katsumi", "Masato", "Nobu", "Osamu", "Ryota", "Saburo", "Takeo", "Yasuke", "Kenji", "Isamu"];
const estates = ["North", "East", "South", "West"];

function shuffled<T>(all: readonly T[], random: (n: number) => number): T[] {
  const rest = [...all];
  return all.map(() => rest.splice(random(rest.length), 1)[0]);
}

/** Four samurai under one lord. They are rolled alike, and no place in the roster is better than another. */
export function createWorld(id: string, seed: number, province: Province): World {
  const random = msRandom(stepSeed(seed, 0, 0));
  const houses = shuffled(families, random), names = shuffled(given, random), gifts = shuffled(advantages, random);
  const world: World = { version: 2, id, seed, province, round: 0, over: false, clans: { clan: { name: houses[4] } },
    households: { lord: { name: houses[4], character: "lord-1" } }, ties: [], orders: {}, challenges: 0, settled: [], players: {}, news: [],
    // (RP gives every lord 122 of everything)
    characters: { "lord-1": { name: names[4], household: "lord", age: 400, honor: 122, troops: 122, swordsmanship: 122, generalship: 122,
      land: 122, temperament: 0, at: "castle" } },
    holdings: { castle: { name: province + " Castle", kind: "castle", province, household: "lord" } },
    offices: { lord: { title: "lord", clan: "clan", holder: "lord-1", seat: "castle" } } };
  for (let i = 0; i < 4; i++) {
    const household = "house-" + (i + 1), character = household + "-1", at = "estate-" + (i + 1);
    // (a stream of his own: one character's rolls never move another's)
    const c = favored(rollCharacter(provinces[province], msRandom(characterSeed(seed, character)), true), gifts[i]);
    world.households[household] = { name: houses[i], character, advantage: gifts[i] };
    world.characters[character] = { name: names[i], household, age: 150, ...c, at };
    world.holdings[at] = { name: estates[i] + " Estate", kind: "estate", province, household };
    world.offices["samurai-" + (i + 1)] = { title: "samurai", clan: "clan", holder: character, seat: at, under: "lord" };
  }
  return world;
}

/** The lord's samurai, who compete with one another, in an order that never changes. */
export const peers = (world: World) => Object.values(world.offices).filter(o => o.title === "samurai").map(o => world.characters[o.holder].household);
const head = (world: World, household: string) => world.characters[world.households[household].character];
export const householdOf = (world: World, player: string) => Object.keys(world.households).find(h => world.households[h].player === player);

const hash = (credential: string) => createHash("sha256").update(credential).digest("hex");
/** The player with this credential, if he has one of this world's. */
export const playerWith = (world: World, credential: string) =>
  Object.keys(world.players).find(p => world.players[p].key === hash(credential));

/** Gives an AI's household to a new player as it is. Answers with the credential he comes back with, or why not. */
export function claim(world: World, name: string, household: string): { player: string; credential: string } | string {
  if (world.over) return "This campaign is over.";
  if (!peers(world).includes(household)) return "There is no such household to take over.";
  if (world.households[household].player) return "Someone has just taken over the house of " + world.households[household].name + ". Choose another.";
  if (Object.values(world.players).some(p => p.name.toLowerCase() === name.toLowerCase())) return "There is already a player called " + name + " here. Choose another name.";
  const credential = randomBytes(24).toString("base64url"), player = randomBytes(8).toString("hex");
  world.players[player] = { name, key: hash(credential) };
  world.households[household].player = player;
  tell(world, { kind: "claimed", household, player: name });
  return { player, credential };
}
/** The household is the AI's again, and open to the next player. */
export function release(world: World, player: string): string | void {
  const household = householdOf(world, player)!, { challenge } = world;
  if (challenge?.stage === "duel" && involved(challenge, household)) return "Finish your duel first.";
  tell(world, { kind: "released", household, player: world.players[player].name });
  delete world.households[household].player;
  delete world.orders[household];
  if (world.resolving) delete world.resolving.orders[household];
  delete world.players[player];
}

type Told = News extends infer N ? N extends News ? Omit<N, "round" | "who"> : never : never;
function tell(world: World, ...news: Told[]) {
  world.news.push(...news.map(n => ({ round: world.round, who: head(world, n.household).name, ...n }) as News));
  // (enough for a page that comes back after a while)
  world.news.splice(0, world.news.length - 120);
}

const person = (world: World, household: string) => ({ household, name: head(world, household).name });
const homeOf = (world: World, household: string) => Object.values(world.offices).find(o => o.holder === world.households[household].character)!.seat;
const involved = ({ challenger, target }: Challenge, household: string) => household === challenger || household === target;
/** What he could do if his turn came now. */
export function open(world: World, household: string, order: Order): boolean {
  if (world.over) return false;
  const c = head(world, household), home = c.at === homeOf(world, household);
  if (order.action === "visit" || order.action === "challenge") {
    if (order.target === household || !peers(world).includes(order.target)) return false;
    return order.action === "visit" ? homeOf(world, order.target) !== c.at : head(world, order.target).at === c.at;
  }
  if (order.action === "home") return !home;
  return (home || order.action === "rest") && !!perform(c, order.action);
}
/** The round that orders are for now. */
export const planning = (world: World) => world.round + +!!world.resolving;
/** His decision for the round being planned, which he can change or take back until it begins. */
export function order(world: World, household: string, order: Order | null) {
  if (order) world.orders[household] = order;
  else delete world.orders[household];
}

const tiesOf = (world: World, houses: string[]): Ties => {
  const matrix = (value: "debt" | "favor") => houses.map(from => houses.map(to => world.ties.find(t => t.from === from && t.to === to)?.[value] ?? 0));
  return { claims: matrix("debt"), favor: matrix("favor") };
};

/**
 * Everyone acts, one after the other, and time passes. Whoever has no decision is decided for by the AI. Stops in the middle
 * when somebody has to answer an insult or fight (world.challenge), and goes on from there when it is called again.
 */
export function resolve(world: World) {
  const houses = peers(world);
  if (!world.resolving) {
    const first = world.round % houses.length;
    world.resolving = { orders: world.orders, left: [...houses.slice(first), ...houses.slice(0, first)] };
    world.orders = {};
  }
  while (!world.challenge) {
    const household = world.resolving.left.shift();
    if (!household) return pass(world);
    act(world, household, world.resolving.orders[household]);
  }
}

const rivals = (world: World) => peers(world).map(h => head(world, h));
const born = (world: World) => provinces[world.province as Province];
function act(world: World, household: string, order?: Order) {
  const c = head(world, household), { player } = world.households[household];
  // (looked at again now that his turn has come: something before it may have changed what he can do)
  if (order && !open(world, household, order)) {
    // He waits where he is for somebody who left, rather than do what he never thought of.
    if (order.action === "challenge") tell(world, { kind: "missed", household, whom: person(world, order.target), private: true });
    order = c.at === homeOf(world, household) ? undefined : { action: "rest" };
  }
  if (!order) {
    order = steward(world, household);
    if (player) tell(world, { kind: "covered", household, private: true });
  }
  if (order.action === "visit") {
    c.at = homeOf(world, order.target);
    return tell(world, { kind: "visited", household, to: order.target });
  }
  delete c.after;
  if (order.action === "home") {
    c.at = homeOf(world, household);
    return tell(world, { kind: "returned", household });
  }
  if (order.action === "challenge") return insult(world, household, order.target);
  const { action } = order, after = perform(c, action)!, amount = action === "recruit" ? after.troops - c.troops : undefined;
  Object.assign(c, after);
  // RP announces a rival's recruits, gifts and rents to the player, and never his training.
  tell(world, { kind: "acted", household, action, amount, private: ["kenjutsu", "drill", "rest"].includes(action) });
}
/**
 * The usual AI's decision. Like RP's rivals it rides out in one turn and insults whom it came for in the next. For a player who
 * is late it goes home at most: whether he risks his life is his own affair.
 */
function steward(world: World, household: string): Order {
  const c = head(world, household), { player } = world.households[household], houses = peers(world);
  if (c.at !== homeOf(world, household)) {
    const insult: Order | undefined = !player && c.after ? { action: "challenge", target: c.after } : undefined;
    return insult && open(world, household, insult) ? insult : { action: "home" };
  }
  const decision = decide(rivals(world), houses.indexOf(household), reignOf(world), tiesOf(world, houses), player ? undefined : born(world));
  if (decision.action !== "challenge") return decision;
  const target = houses[decision.target], there = head(world, target).at;
  if (there === c.at) return { action: "challenge", target };
  // (he who is away from home is sought at home, and may be back by then)
  c.after = target;
  return { action: "visit", target };
}

/** Moves the lord's favour between two of his samurai (1568:06FC). Only one of them has any over the other. */
function favour(world: World, from: string, to: string, amount: number) {
  const tie = (a: string, b: string) => {
    let t = world.ties.find(t => t.from === a && t.to === b);
    if (!t) world.ties.push(t = { from: a, to: b, debt: 0, favor: 0 });
    return t;
  };
  const balance = tie(from, to).favor - tie(to, from).favor + amount;
  tie(from, to).favor = Math.max(0, balance);
  tie(to, from).favor = Math.max(0, -balance);
}
function insult(world: World, challenger: string, target: string) {
  // RP does this for its player only, whose place everyone has here.
  favour(world, challenger, target, 12);
  world.challenge = { action: ++world.challenges, challenger, target, stage: "answer", attempts: 0 };
  if (!world.households[target].player) answer(world);
}
/** Whether whoever was insulted demands a duel. Without an `accept` of his own the AI answers for him. */
export function answer(world: World, accept?: boolean) {
  const challenge = world.challenge!, { challenger, target } = challenge, houses = peers(world), { player } = world.households[target];
  if (accept === undefined) {
    accept = !refuses(rivals(world), houses.indexOf(challenger), houses.indexOf(target), reignOf(world), born(world));
    if (player) tell(world, { kind: "covered", household: target, insult: true, private: true });
  }
  if (!accept) {
    tell(world, { kind: "refused", household: target, whom: person(world, challenger) });
    const cost = refusalCost(head(world, challenger));
    alter(world, target, c => shamed(c, cost));
    return conclude(world);
  }
  challenge.stage = "duel";
  // RP never watches two of its rivals fight.
  if (!player && !world.households[challenger].player) decideUnseen(world);
}
/** A duel between two AIs. */
export function decideUnseen(world: World) {
  const { action, challenger, target } = world.challenge!, people = [challenger, target].map(h => head(world, h));
  const lost = challengerWins(people[0], people[1], msRandom(stepSeed(world.seed, action, 0))) ? 1 : 0;
  // (RP's loser dies, and nobody is told of wounds)
  concludeDuel(world, [0, 1].map(i => i === lost ? "fell" : "survived") as [Fate, Fate], 1 - lost, [0, 0], 0);
}

/** The duel to be played next, which counts as an attempt: save it before it is played. `ai`: the players somebody has to stand in for. */
export function nextDuel(world: World, ai: (player: string) => boolean): EncounterRequest {
  const challenge = world.challenge!, { action, challenger, target } = challenge;
  const participants = [challenger, target].map(household => {
    const { name, character, player } = world.households[household];
    return { household, character, name: name + " " + world.characters[character].name, side: household, part: "fighter" as const,
      controller: player && !ai(player) ? { by: "human" as const, player } : { by: "ai" as const } };
  });
  return { world: world.id, action: String(action), encounter: "duel", step: 0, attempt: challenge.attempts++, seed: stepSeed(world.seed, action, 0),
    objective: "avenge the insult", participants, setup: { kind: "duel", background: 2, fighters: Object.fromEntries(participants.map(({ character }) => {
      const { swordsmanship, temperament } = world.characters[character];
      return [character, { swordsmanship, temperament }];
    })) } };
}
/** Applies a duel's result, once: false for any but the attempt under way. */
export function settle(world: World, result: StepId & Pick<EncounterResult, "winner" | "participants">): boolean {
  const { challenge } = world;
  if (challenge?.stage !== "duel" || result.world !== world.id || result.action !== String(challenge.action) || result.encounter !== "duel" || result.step !== 0 ||
      result.attempt !== challenge.attempts - 1) return false;
  const houses = [challenge.challenger, challenge.target], people = houses.map(h => result.participants.find(p => p.character === world.households[h].character));
  if (people.some(p => !p)) return false;
  const winner = houses.indexOf(result.winner ?? "");
  concludeDuel(world, people.map(p => p!.fate) as [Fate, Fate], winner, people.map(p => p!.wounds), result.attempt);
  return true;
}
function concludeDuel(world: World, fates: [Fate, Fate], winner: number, wounds: number[], attempt: number) {
  const { action, challenger, target } = world.challenge!, houses = [challenger, target];
  world.settled.push({ action, round: world.round, attempt, winner: houses[winner] ?? null,
    people: houses.map((h, i) => ({ character: world.households[h].character, fate: fates[i], wounds: wounds[i] })) });
  tell(world, { kind: "duelled", household: challenger, whom: person(world, target), won: winner < 0 ? null : winner === 0, fates });
  houses.forEach((household, i) => {
    if (fates[i] === "fell") return succeed(world, household);
    const fled = fates[i] !== "survived";
    alter(world, household, c => taught(fled ? shamed(c, flightCost) : c, i === winner ? duelLesson : winner >= 0 ? -duelLesson : 0));
  });
  conclude(world);
}
/** The duel could not be held: both go their ways. */
export function callOff(world: World) {
  const { challenger, target } = world.challenge!;
  tell(world, { kind: "parted", household: challenger, whom: person(world, target) });
  conclude(world);
}
/** What every challenge ends in (177D:1B15). */
function conclude(world: World) {
  const { challenger, target } = world.challenge!, tie = (from: string, to: string) => world.ties.find(t => t.from === from && t.to === to);
  const owed = tie(target, challenger)?.debt ?? 0;
  if (owed > 0) alter(world, challenger, c => shamed(c, 2 * owed));
  for (const t of [tie(target, challenger), tie(challenger, target)]) if (t) t.debt = 0;
  head(world, challenger).at = homeOf(world, challenger);
  delete world.challenge;
}
/** What it did to him is for him alone to know. */
function alter(world: World, household: string, how: (c: Character) => Character) {
  const c = head(world, household), before = skillsOf(c);
  Object.assign(c, how(c));
  const changed = change(before, skillsOf(c));
  if (Object.keys(changed).length) tell(world, { kind: "changed", household, change: changed, private: true });
}
/**
 * A kinsman takes the place of whoever fell. RP gives it to a stranger, rolled like this, unless there is an heir. Nothing
 * between the dead man and the others outlives him.
 */
function succeed(world: World, household: string) {
  const old = head(world, household), { character, advantage } = world.households[household];
  const id = household + "-" + (Object.values(world.characters).filter(c => c.household === household).length + 1);
  const random = msRandom(characterSeed(world.seed, id)), at = homeOf(world, household);
  const c = favored(rollCharacter(born(world), random, false), advantage!), taken = Object.values(world.characters).map(c => c.name);
  const names = given.filter(n => !taken.includes(n)), free = names.length ? names : given.filter(n => n !== old.name);
  old.died = world.round;
  world.characters[id] = { name: free[random(free.length)], household, age: 150, ...c, at };
  Object.values(world.offices).find(o => o.holder === character)!.holder = id;
  tell(world, { kind: "succeeded", household, by: world.characters[id].name });
  world.households[household].character = id;
  world.ties = world.ties.filter(t => t.from !== household && t.to !== household);
}

/** The round is over. */
function pass(world: World) {
  const reign = reignOf(world);
  delete world.resolving;
  for (let i = 0; i < turns; i++) for (const c of Object.values(world.characters)) {
    if (c.died !== undefined) continue;
    c.age++;
    if (c.household !== "lord") Object.assign(c, grow(c, c.age));
  }
  world.round++;
  const now = reignOf(world);
  if (now === reign) return;
  if (now === reignLength - 6) tell(world, { kind: "ill", household: "lord" });
  if (now === reignLength - 3) tell(world, { kind: "worse", household: "lord" });
  // Who succeeds him is played from milestone 5 on. Until then his samurai's ranks are final.
  if (now < reignLength) return;
  tell(world, { kind: "died", household: "lord" });
  world.over = true;
}

const skills = ["honor", "troops", "swordsmanship", "generalship", "land"] as const;
const skillsOf = (c: Character) => Object.fromEntries(skills.map(s => [s, c[s]])) as Skills;
function change(before: Skills, after: Skills): Partial<Skills> {
  return Object.fromEntries(skills.filter(s => after[s] !== before[s]).map(s => [s, after[s] - before[s]]));
}

/** What this player may know, or somebody who has no household yet. */
export function view(world: World, player: string | undefined, here: (player: string) => boolean, covered: (player: string) => boolean,
  remaining: number | null): CampaignView {
  const houses = peers(world), own = player && householdOf(world, player), lord = world.offices.lord;
  const ranks = assess(houses.map(h => head(world, h)), reignOf(world), tiesOf(world, houses));
  const c = own ? head(world, own) : undefined, { challenge } = world;
  /** Everything he can do, with what it would change. */
  const orders: Order[] = [...actions.map(action => ({ action })), { action: "home" },
    ...(["visit", "challenge"] as const).flatMap(action => houses.map(target => ({ action, target })))];
  const options = (own: string, c: Character) => orders.flatMap((order): NonNullable<CampaignView["own"]>["options"] => {
    if (!open(world, own, order)) return [];
    if (order.action === "visit" || order.action === "home") return [{ order, change: {} }];
    if (order.action !== "challenge") return [{ order, change: change(c, perform(c, order.action)!) }];
    const debt = world.ties.find(t => t.from === order.target && t.to === own)?.debt ?? 0;
    return [{ order, change: change(c, debt ? shamed(c, 2 * debt) : c), refusal: refusalCost(c) }];
  });
  return {
    type: "state", world: world.id, province: world.province, round: world.round, over: world.over, remaining, planning: planning(world),
    challenge: challenge && { action: challenge.action, challenger: challenge.challenger, target: challenge.target, stage: challenge.stage },
    year: Math.floor(world.round / roundsInYear) + 1, turn: world.round % roundsInYear + 1, turns: roundsInYear,
    lord: { name: world.households.lord.name + " " + world.characters[lord.holder].name, seat: world.holdings[lord.seat].name },
    households: houses.map((id, i) => {
      const h = world.households[id], his = head(world, id), p = h.player;
      return { id, name: h.name, character: his.name, years: Math.floor(his.age / 10), estate: world.holdings[homeOf(world, id)].name,
        at: world.holdings[his.at].name, host: world.holdings[his.at].household, rank: ranks[i].rank,
        player: p && world.players[p].name, here: !!p && here(p), covered: !!p && covered(p), decided: !!world.orders[id],
        advantage: p ? undefined : h.advantage };
    }),
    own: own && c ? { household: own, skills: skillsOf(c), order: world.orders[own],
      options: options(own, c), stakes: { flight: flightCost, lesson: duelLesson },
      insulted: challenge?.stage === "answer" && challenge.target === own
        ? { by: challenge.challenger, refusal: change(c, shamed(c, refusalCost(head(world, challenge.challenger)))) } : undefined,
      duel: challenge?.stage === "duel" && involved(challenge, own) } : undefined,
    news: world.news.filter(n => !n.private || n.household === own).slice(-30),
  };
}
