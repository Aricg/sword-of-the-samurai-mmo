// The campaign's one world: how it begins, who has which household, and what a round does to everyone. Nothing here knows
// of connections, clocks or files (campaign-room.ts, save.ts), and all its chance comes from the world's seed.
import { createHash, randomBytes } from "node:crypto";
import { characterSeed, ninjaCost, stepSeed, type EncounterRequest, type EncounterResult, type Fate, type Part, type Participant, type StepId, type Force } from "../../src/campaign/encounter.ts";
import { actions, advantages, balanced, campaigns, deeds, errandOf, sameOrder, tasks, terms, warSteps, type Abduction, type Errand, type Quest, type Request, type Advantage, type Affair, type AffairView, type Bargain, type Bride, type CampaignView, type Challenge, type Character, type Effort, type Encounter, type Foe, type Introduction, type Kin, type News, type Order, type Profile, type Relative, type Skills, type Spot, type Stand, type Task, type Terms, type War, type World } from "../../src/campaign/world.ts";
import { provinces, type Province } from "./provinces.ts";
import { given, historical, houses as seats, moreGiven, women } from "./houses.ts";
import { canStep, duration, exitAt, gateAt, landAt, near, seatOf, type Roads, type TravelMode } from "../../src/campaign/travel.ts";
import { aidDebt, besetChance, besetLoss, heldOff, invaders, castleLand, deedSwordsman, enemyGeneralship, enemyTroops, questChance, questFavor, questHonor, questDuel, questMissions, questShare, takesUp, assess, avenged, battleUnseen, bereft, blessed, challengerWins, commanded, daredUnseen, debtFor, decide, dishonored, duelGrounds, duelLesson, encountered, enriched, favored, fertile, firstOfKin, flightCost, foeHonor, fromBelow, gangs, grow, guarded, heirOf, helpHonor, honored, hostageWorth, inherit, kidnapDebt, kidnapShame, lends, lordly, lordsMen, lordsValues, matched, mostFights, moved, msRandom, murderShame, paid, perform, praise, promoted, raided, ransom, ransomFor, refusalCost, refuses,
  reignLength, reputation, roadHonor, rollCharacter, rollEvery, score, shamed, distinction, strangerSkill, takesBack, takesSide, taught, teaChance, teaRegard, tempted, wedded, woodAt, woodPlaces, worth, type Ties } from "./rules.ts";

/**
 * RP's player acts every other turn and each rival every sixth, all of them ageing a tenth of a year a turn. Here a round
 * is two of those turns and everyone acts in it: a career keeps its pace, and nobody has more chances than his rivals.
 */
const turns = 2, reignStep = 15;
const roundsInYear = 10 / turns;
const reignSince = (world: World, began = 0) => Math.min(reignLength, Math.floor((world.round - began) * turns / reignStep));
/** How far the reign of a household's lord has come. Once there are lords among the players, it is the daimyo's, the same for all. */
export const reignOf = (world: World, household?: string) =>
  reignSince(world, (household === undefined ? castles(world)[0] : officeOf(world, lordOf(world, household))).began);
/** RP counts the reign of a rival who succeeds his lord from its fourth step (24E2:0004). */
const shortened = 4 * reignStep / turns;

/**
 * The family that holds a seat when no player does, the same in every campaign: the first lord's is the province's first, and the
 * samurai of house-n the province's nth.
 */
const seatName = (world: World, household: string) => {
  const { lords, samurai } = seats[world.province as Province], n = Number(household.split("-")[1] ?? 1);
  return (household.startsWith("lord") ? lords : samurai)[n - 1];
};
/** One for each of a province's castles. Their offices have the names of the castles' gates. */
const mostLords = 4, mostHouses = 16;
const castleGates = ["lord", "lord-2", "lord-3", "lord-4"], castleSeats = ["castle", "castle-2", "castle-3", "castle-4"];
const everything = { honor: lordly, troops: lordly, swordsmanship: lordly, generalship: lordly, land: lordly };

function shuffled<T>(all: readonly T[], random: (n: number) => number): T[] {
  const rest = [...all];
  return all.map(() => rest.splice(random(rest.length), 1)[0]);
}

/** Four samurai under one lord. They are rolled alike, and no place in the roster is better than another. */
export function createWorld(id: string, seed: number, province: Province): World {
  const random = msRandom(stepSeed(seed, 0, 0));
  // (the houses were once shuffled here: the draw stays, so that a seed's first men are rolled as they were)
  shuffled(Array.from({ length: 16 }), random);
  const names = shuffled(given, random), gifts = shuffled(advantages, random), first = seats[province].lords[0];
  const world: World = { version: 9, id, seed, province, round: 0, over: false, tier: 1, clans: { clan: { name: first } },
    households: { lord: { name: first, character: "lord-1" } }, ties: [], brides: [], orders: {}, affairs: [], challenges: 0, settled: [], players: {}, news: [],
    // (RP gives every lord 122 of everything)
    characters: { "lord-1": { name: names[4], household: "lord", age: 400, ...everything, family: [], temperament: 0, at: "castle" } },
    holdings: { castle: { name: province + " Castle", kind: "castle", province, household: "lord", gate: "lord" } },
    offices: { lord: { title: "lord", clan: "clan", holder: "lord-1", seat: "castle" } } };
  settleVassals(world, "lord", names, gifts);
  return world;
}
/** A lord's four samurai, `lord` being his office. */
function settleVassals(world: World, lord: string, names: string[], gifts: Advantage[]) {
  const first = Object.keys(world.households).filter(h => h.startsWith("house-")).length, { province } = world;
  for (let i = 0; i < 4; i++) {
    const n = first + i + 1, household = "house-" + n, character = household + "-1", at = "estate-" + n;
    // (a stream of his own: one character's rolls never move another's)
    const c = favored(rollCharacter(born(world), msRandom(characterSeed(world.seed, character)), true), gifts[i]);
    world.households[household] = { name: seatName(world, household), character, advantage: gifts[i] };
    world.characters[character] = { name: names[i], household, age: 150, ...c, family: [], at };
    world.holdings[at] = { name: world.households[household].name + " Estate", kind: "estate", province, household, gate: lord === "lord" && world.tier === 1 ? household : lord };
    world.offices["samurai-" + n] = { title: "samurai", clan: "clan", holder: character, seat: at, under: lord };
  }
}
/**
 * A neighbouring lord and his four samurai, at the next of the province's castles, whose samurai live below it: RP's map has no
 * estates for them. They begin like the first four did, at 15, whenever they come.
 */
function extend(world: World) {
  // (once the players have castles, the next samurai serve a lord who has none)
  const n = world.tier === 2 ? Object.keys(world.households).length : lords(world).length, id = "lord-" + (n + 1), character = id + "-1", at = "castle-" + (n + 1), random = msRandom(stepSeed(world.seed, 0, n));
  const free = (all: string[], taken: string[]) => shuffled(all.filter(name => !taken.includes(name)), random);
  const names = free([...given, ...moreGiven], Object.values(world.characters).filter(c => c.died === undefined).map(c => c.name)), gifts = shuffled(advantages, random);
  if (world.tier === 2) return settleVassals(world, unserved(world)!, names, gifts);
  world.households[id] = { name: seatName(world, id), character };
  world.characters[character] = { name: names[4], household: id, age: 400, ...everything, family: [], temperament: 0, at };
  world.holdings[at] = { name: world.households[id].name + " Castle", kind: "castle", province: world.province, household: id, gate: id };
  world.offices[id] = { title: "lord", clan: "clan", holder: character, seat: at, began: castles(world)[0].began };
  settleVassals(world, id, names, gifts);
}
/** The world as somebody who arrives now can choose from it: with the next lord's samurai, if all the others have players. */
function openTo(world: World): World {
  const full = world.tier === 2 ? peers(world).length >= mostHouses || !unserved(world) : lords(world).length >= mostLords;
  if (world.over || full || peers(world).some(h => !world.households[h].player)) return world;
  const wider = structuredClone(world);
  extend(wider);
  return wider;
}

const castles = (world: World) => Object.values(world.offices).filter(o => o.title === "lord");
const lords = (world: World) => castles(world).map(o => world.characters[o.holder].household);
const isLord = (world: World, household: string) => officeOf(world, household)?.title === "lord";
/** The office of a lord without samurai. */
const unserved = (world: World) => castleGates.find(id => world.offices[id] && !Object.values(world.offices).some(o => o.under === id));
const officeOf = (world: World, household: string) => Object.values(world.offices).find(o => o.holder === world.households[household].character)!;
/** Whom he serves, or himself if he is a lord. */
const lordOf = (world: World, household: string) => {
  const under = officeOf(world, household)?.under;
  return under ? world.characters[world.offices[under].holder].household : household;
};
/**
 * All who play: the samurai, and the lords once they have risen from among them. Or those who compete with one of them: the
 * samurai of the same lord, or the other lords.
 */
export const peers = (world: World, as?: string) => {
  const office = as ? officeOf(world, as) : undefined;
  return Object.values(world.offices).filter(o => office ? o.title === office.title && o.under === office.under : o.title === "samurai" || world.tier === 2)
    .map(o => world.characters[o.holder].household);
};
/** Whether one can do anything to the other: samurai to samurai, whoever they serve, and lord to lord. */
const rivals = (world: World, a: string, b: string) => a !== b && peers(world).includes(b) && isLord(world, a) === isLord(world, b);
const head = (world: World, household: string) => world.characters[world.households[household].character];
export const householdOf = (world: World, player: string) => Object.keys(world.households).find(h => world.households[h].player === player);

const hash = (credential: string) => createHash("sha256").update(credential).digest("hex");
/** The player with this credential, if he has one of this world's. */
export const playerWith = (world: World, credential: string) =>
  Object.keys(world.players).find(p => world.players[p].key === hash(credential));

/**
 * Gives an AI's household to a new player as it is, but for its name: the house takes his, so that everyone knows it for a player's
 * wherever it is named. Answers with the credential he comes back with, or why not.
 */
export function claim(world: World, name: string, household: string): { player: string; credential: string } | string {
  if (world.over) return "This campaign is over.";
  const known = peers(world).includes(household);
  if (!known && !peers(openTo(world)).includes(household)) return "There is no such household to take over.";
  if (known && world.households[household].player) return "Someone has just taken over the house of " + world.households[household].name + ". Choose another.";
  if (Object.values(world.players).some(p => p.name.toLowerCase() === name.toLowerCase())) return "There is already a player called " + name + " here. Choose another name.";
  if (!known) extend(world);
  const same = (other: string) => other.toLowerCase() === name.toLowerCase(), own = world.households[household];
  // (one's own seat's name is his to keep)
  if (!same(own.name) && (historical(name) || Object.values(world.households).some(h => same(h.name))))
    return "There is already a house of " + name + " in Japan. Choose another name.";
  const credential = randomBytes(24).toString("base64url"), player = randomBytes(8).toString("hex");
  world.players[player] = { name, key: hash(credential) };
  tell(world, { kind: "claimed", household, player: name, house: own.name });
  Object.assign(own, { player, formerly: own.name, name });
  if (world.clock) prepareEstate(world, household);
  const c = head(world, household);
  if (c.walk) delete c.walk.to;
  return { player, credential };
}
/** The household is the AI's again, and open to the next player. */
export function release(world: World, player: string, kicked = false): string | void {
  const household = householdOf(world, player)!;
  for (const affair of world.affairs) {
    if (affair.kind === "encounter") { if (reserved(world, affair).includes(household)) return "Finish your fight first."; }
    else if (affair.kind === "bargain") { if (affair.aggressor === household || affair.target === household) return "Give your answer first."; }
    else if (affair.kind !== "challenge") { if (partisan(affair, household)) return "Wait until the fighting is over."; }
    else if (affair.stage === "duel" && involved(affair, household)) return "Finish your duel first.";
  }
  tell(world, { kind: kicked ? "kicked" : "released", household, player: world.players[player].name });
  delete world.households[household].player;
  delete world.households[household].estate;
  restore(world, household);
  const c = head(world, household);
  delete c.walk?.foe;
  if (c.walk) {
    // (the AI knows its way in its own province only)
    if (c.walk.province || c.walk.gate === gateOf(world, household)) arrive(world, household, household);
    else c.walk.to = household;
  }
  delete world.orders[household];
  if (world.resolving) delete world.resolving.orders[household];
  delete world.players[player];
}

/** The house is the AI's again, under the name it had before a player took it over. */
function restore(world: World, household: string) {
  const h = world.households[household];
  if (h.formerly) h.name = h.formerly;
  delete h.formerly;
}

type Told = News extends infer N ? N extends News ? Omit<N, "round" | "who"> : never : never;
function tell(world: World, ...news: Told[]) {
  world.news.push(...news.map(n => {
    const lord = officeOf(world, n.household) && lordOf(world, n.household);
    return { round: world.round, who: head(world, n.household).name, ...lord && { lord: world.households[lord].name + " " + head(world, lord).name, castle: placeName(world, homeOf(world, lord)) }, ...n } as News;
  }));
  // (enough for a page that comes back after a while)
  world.news.splice(0, world.news.length - 30 * peers(world).length);
}

const person = (world: World, household: string) => ({ household, name: head(world, household).name });
const kin = ({ name, kind, heir }: Relative): Kin => ({ name, kind, ...heir && { heir } });
/** Whether it happens in a house by night, where only those staying in it know of it. */
const byNight = (kind: Affair["kind"]): kind is "murder" | Abduction => kind === "murder" || abducts(kind);
const abducts = (kind: Affair["kind"]): kind is Abduction => kind === "kidnap" || kind === "rescue";
/** Whom he could take from another's house, or bring home from there. */
const prey = (world: World, household: string, target: string, what: Abduction) =>
  what === "kidnap" ? firstOfKin(head(world, target)) : firstOfKin(head(world, household), target);
const inHouse = (world: World, household: string) => !head(world, household).walk && head(world, household).at === homeOf(world, household);
const homeOf = (world: World, household: string) => officeOf(world, household).seat;
/**
 * What a castle or an estate is called now: after whoever holds it, unless it is the castle that bears the province's name. A
 * holding keeps the name it was given, which goes stale once its house is renamed or it changes hands.
 */
const placeName = (world: World, id: string) => {
  const h = world.holdings[id];
  return h.kind === "castle" && h.name === h.province + " Castle" ? h.name : world.households[h.household].name + (h.kind === "castle" ? " Castle" : " Estate");
};

const isTask = (action: Order["action"]): action is Task => tasks.some(t => t === action);
const zeroProgress = (): Effort => ({ recruit: 0, kenjutsu: 0, drill: 0 });
const skillFor = { recruit: "troops", kenjutsu: "swordsmanship", drill: "generalship" } as const;
function yields(c: Character): Partial<Effort> {
  const gains: Partial<Effort> = {};
  for (const task of tasks) {
    const after = perform(c, task), skill = skillFor[task];
    if (after) gains[task] = after[skill] - c[skill];
  }
  return gains;
}
function prepareEstate(world: World, household: string) {
  const house = world.households[household];
  if (house.estate) return;
  const pending = world.orders[household]?.action;
  // An old training order becomes the initial allocation. Already frozen orders finish as issued.
  const effort = pending && isTask(pending) ? { ...zeroProgress(), [pending]: 100 } : balanced(yields(head(world, household)));
  if (pending && (isTask(pending) || pending === "rest")) delete world.orders[household];
  house.estate = { effort, progress: zeroProgress() };
}
/** Start or resume without counting time spent offline. A different season length rescales what has been done of the current one. */
export function startClock(world: World, season: number) {
  world.clock ??= { season, elapsed: 0, speed: 1 };
  const scale = season / world.clock.season;
  world.clock.season = season;
  world.clock.elapsed *= scale;
  for (const [h, house] of Object.entries(world.households)) {
    if (!house.player) continue;
    prepareEstate(world, h);
    for (const task of tasks) house.estate!.progress[task] *= scale;
  }
}

/** Only count work actually done at home, at the share of effort given to each task. */
function* working(world: World) {
  for (const [household, { estate }] of Object.entries(world.households)) {
    if (!estate || !inHouse(world, household) || busy(world, household)) continue;
    const c = head(world, household);
    for (const task of tasks) {
      const share = estate.effort[task];
      if (share && perform(c, task)) yield { task, share, progress: estate.progress };
    }
  }
}
/** Simulated milliseconds to the season boundary, where the work is paid out. */
export function nextChange(world: World) {
  const { season, elapsed } = world.clock!;
  return season - elapsed;
}
/**
 * A whole season at 100% earns a task's full gain, at 50% half of it, and so on. What falls short of one more
 * man or point is carried into the next season.
 */
export function earned(gain: number, progress: number, season: number) {
  return Math.min(gain, Math.floor(gain * progress / (season * 100) + 1e-9));
}
function payOut(world: World, season: number) {
  for (const [household, { estate }] of Object.entries(world.households)) {
    if (!estate) continue;
    const c = head(world, household);
    for (const task of tasks) {
      const after = perform(c, task);
      if (!after) { estate.progress[task] = 0; continue; }
      const skill = skillFor[task], gain = after[skill] - c[skill], amount = earned(gain, estate.progress[task], season);
      if (!amount) continue;
      estate.progress[task] = Math.max(0, estate.progress[task] - amount * season * 100 / gain);
      work(world, household, task, amount);
      if (!perform(c, task)) estate.progress[task] = 0;
    }
  }
}
/** How fast the clock goes: as the players chose, but no faster than normal while anybody has a fight or an answer to give. */
export const pace = (world: World) => world.affairs.length ? Math.min(1, world.clock!.speed) : world.clock!.speed;
/** Charge the old allocation and location before changing either. Never cross a season in one step. */
export function elapse(world: World, milliseconds: number) {
  const clock = world.clock!;
  if (world.over || world.resolving || !clock.speed) return;
  const delta = Math.min(milliseconds * pace(world), clock.season - clock.elapsed);
  if (delta <= 0) return;
  clock.elapsed += delta;
  for (const { task, share, progress } of working(world)) progress[task] += delta * share;
  if (clock.elapsed >= clock.season) payOut(world, clock.season);
}
const gateTo = ({ gate }: World["holdings"][string]) => gate;
/** The gate on the map by which a household's home is entered. */
export const gateOf = (world: World, household: string) => gateTo(world.holdings[homeOf(world, household)]);
/** An affair under way by its number, or else the oldest of its sort. */
export const affairOf = (world: World, action?: number) => world.affairs.find(a => action === undefined || a.action === action);
export const challengeOf = (world: World, action?: number) => world.affairs.find((a): a is Challenge => a.kind === "challenge" && (action === undefined || a.action === action));
export const bargainOf = (world: World, action?: number) => world.affairs.find((a): a is Bargain => a.kind === "bargain" && (action === undefined || a.action === action));
export const encounterOf = (world: World, action: number) => world.affairs.find((a): a is Encounter => a.kind === "encounter" && a.action === action);
const isWar = (a: Affair): a is War => a.kind !== "challenge" && a.kind !== "bargain" && a.kind !== "encounter";
export const warOf = (world: World, action?: number) => world.affairs.find((a): a is War => isWar(a) && (action === undefined || a.action === action));
const close = (world: World, { action }: Affair) => { world.affairs = world.affairs.filter(a => a.action !== action); };
const involved = ({ challenger, target }: Challenge, household: string) => household === challenger || household === target;
export function position(world: World, roads: Roads, household: string) {
  const c = head(world, household);
  return c.walk?.cell ?? seatOf(roads, gateTo(world.holdings[c.at]));
}
/** The province he is in. */
export const whereabouts = (world: World, household: string) => head(world, household).walk?.province ?? world.province;
/** Whether two are close enough on the road to speak to each other. */
export function meet(world: World, a: string, b: string) {
  const one = head(world, a).walk, other = head(world, b).walk;
  return !!one && !!other && one.province === other.province && near(one.cell, other.cell);
}
/** Free to go somewhere, the clock aside: entering at a gate takes no time, so a pause does not stop it. */
export function free(world: World, household: string) {
  return !world.over && !world.orders[household] && !world.resolving?.left.includes(household) &&
    !busy(world, household);
}
export const canWalk = (world: World, household: string) => world.clock?.speed !== 0 && free(world, household);
/** Accept one adjacent step, never a client-supplied position or holding. `roads`: of the province he is in. */
export function walk(world: World, roads: Roads, household: string, from: number, cell: number,
  { automatic, mode }: { automatic?: boolean; mode?: TravelMode } = {}) {
  if (!canWalk(world, household) || from !== position(world, roads, household) || !canStep(roads, from, cell)) return false;
  const c = head(world, household), to = automatic ? c.walk?.to : undefined, gate = gateAt(roads, cell)?.household;
  const player = !automatic && world.households[household].player;
  if (player && !c.walk && !c.travelMode) {
    if (!mode || (mode === "troops" && !c.troops)) return false;
    c.travelMode = mode;
  } else if (mode !== undefined) return false;
  if (c.walk?.province) c.walk = { cell, province: c.walk.province };
  else if (to && cell === seatOf(roads, gateOf(world, to))) arrive(world, household, to);
  else if (!to && cell === seatOf(roads, gateTo(world.holdings[c.at]))) enterHolding(world, household, world.holdings[c.at].household);
  else c.walk = { cell, gate, to };
  // (RP's rivals only hear of bandits, and the AI is not stopped by any here)
  if (player && c.walk) roam(world, c, duration(roads, from, cell), roads, cell);
  return true;
}
const travels = (c: Character, round: number) => c.road?.round === round ? c.road : { round, rolls: 0, fights: 0, walked: c.road?.walked ?? 0 };
/** Now and then he meets somebody on his way. */
function roam(world: World, c: Character, walked: number, roads: Roads, cell: number) {
  const road = c.road = travels(c, planning(world));
  road.walked += walked;
  if (road.walked < rollEvery) return;
  road.walked -= rollEvery;
  // (nothing begins beside an attempt on his lord)
  if (world.affairs.some(a => reserved(world, a).includes(c.household))) return;
  const random = msRandom(characterSeed(world.seed, [world.households[c.household].character, "road", road.round, road.rolls++].join(" "))), foe = encountered(roads.tiles[cell], random);
  if (!foe || road.fights >= mostFights) return;
  const wood = woodAt(landAt(roads, cell), random);
  Object.assign(c.walk!, { foe, ...wood && { wood } });
}
/** RP's trips take a turn, and so does one with a fight here: nothing is left of the season but to wait, or to enter somewhere. */
const spent = (c: Character, round: number) => travels(c, round).fights > 0;
/** The player beside him who could help him against a gang. `here`: who is connected. */
function helperOf(world: World, household: string, foe: Foe, here: (player: string) => boolean) {
  const busy = world.affairs.flatMap(a => reserved(world, a));
  return gangs[foe] === undefined ? undefined : peers(world).find(h => {
    const { player } = world.households[h];
    return h !== household && player && here(player) && meet(world, h, household) && !busy.includes(h) && !world.resolving?.left.includes(h) && travels(head(world, h), planning(world)).fights < mostFights;
  });
}
/** Whether he fights whom he met, or lets them be, which costs nothing. */
export function face(world: World, household: string, fight: boolean, here: (player: string) => boolean): boolean {
  const c = head(world, household), foe = c.walk?.foe;
  if (!foe || !canWalk(world, household)) return false;
  const { wood } = c.walk!;
  delete c.walk!.foe;
  delete c.walk!.wood;
  if (!fight || travels(c, planning(world)).fights >= mostFights) return true;
  const asked = helperOf(world, household, foe, here), encounter: Encounter = { kind: "encounter", action: ++world.challenges, foe, people: [], stage: "choose", step: 0, attempts: 0, wounded: [], cast: [], gains: {},
    spot: { cell: c.walk!.cell, ...c.walk!.province && { province: c.walk!.province } }, ...wood && { wood } };
  world.affairs.push(encounter);
  enlist(world, encounter, household);
  if (asked) encounter.asked = asked;
  else engage(encounter);
  return true;
}
function enlist(world: World, encounter: Encounter, household: string) {
  const c = head(world, household);
  encounter.people.push(household);
  encounter.gains[household] = roadHonor(c.travelMode, foeHonor(c, encounter.foe));
  c.road = travels(c, planning(world));
  // (whoever he met on his own way does not wait for a fight he has no time left for)
  if (++c.road.fights >= mostFights) delete c.walk?.foe;
}
const engage = (encounter: Encounter) => { encounter.stage = gangs[encounter.foe] === undefined ? "duel" : "melee"; };
/** Whether the one who was asked helps. Whoever does not say it in time does not. */
export function help(world: World, accept: boolean, action: number) {
  const encounter = encounterOf(world, action)!, { asked } = encounter;
  if (!asked) return;
  delete encounter.asked;
  if (accept && travels(head(world, asked), planning(world)).fights < mostFights) enlist(world, encounter, asked);
  engage(encounter);
}
/** From the arrow he stands on to the one that points back, as in RP (2706:0338). `beyond`: the roads of the province it leads to. */
export function travel(world: World, roads: Roads, beyond: Roads, household: string, from: number) {
  const here = whereabouts(world, household), province = exitAt(roads, from)?.province, cell = beyond.exits?.find(e => e.province === here)?.cells[0];
  if (!canWalk(world, household) || from !== head(world, household).walk?.cell || !province || cell === undefined) return false;
  head(world, household).walk = { cell, ...province !== world.province && { province } };
  return true;
}
/** Returning home ends the trip, including when a challenge or war sends him back. */
function enterHolding(world: World, household: string, to = household) {
  const c = head(world, household);
  delete c.walk;
  if (to === household) delete c.travelMode;
  c.at = homeOf(world, to);
}
function arrive(world: World, household: string, to: string) {
  enterHolding(world, household, to);
  tell(world, to === household ? { kind: "returned", household } : { kind: "visited", household, to });
}
/** The old order format remains useful for saves and hosts without game data. On a map, enter only at a gate. */
export function offered(world: World, household: string, order: Order, roads?: Roads) {
  const c = head(world, household);
  if (world.clock) {
    if (isTask(order.action) || order.action === "rest") return false;
    if (order.action === "give" || order.action === "rents") {
      if (world.households[household].decree === world.round || world.resolving || busy(world, household) || world.orders[household]) return false;
    }
    if (roads && (order.action === "home" || order.action === "visit") && !free(world, household)) return false;
  }
  if (roads && (order.action === "visit" || order.action === "home") && !c.walk) {
    // (from one house below a castle to another there is no way to walk)
    const to = "target" in order ? order.target : household;
    if (!world.households[to] || gateOf(world, to) !== gateTo(world.holdings[c.at])) return false;
  }
  return open(world, household, order, planning(world));
}
/** Whether he set out at the head of his men, without whom he takes no castle and raids no estate. */
const leads = (c: Character) => c.travelMode === "troops" && c.troops > 0;
/** What he could do if his turn came now. `round`: the one the order is for. */
export function open(world: World, household: string, order: Order, round = world.round): boolean {
  if (world.over) return false;
  const c = head(world, household), home = c.at === homeOf(world, household), lord = lordOf(world, household), castle = homeOf(world, lord);
  if (c.walk) {
    if (order.action === "home") return c.walk.gate === gateOf(world, household);
    if (order.action === "visit") return order.target !== household && (order.target === lord || rivals(world, household, order.target)) && c.walk.gate === gateOf(world, order.target);
    if (order.action !== "challenge" || !rivals(world, household, order.target)) return order.action === "rest";
    return meet(world, household, order.target);
  }
  if (spent(c, round) && !["rest", "visit", "home"].includes(order.action)) return false;
  // (a lord who is a player rides out like the others, and is safe while he does)
  // (and his place is taken by force only by one who came with his men)
  if (order.action === "usurp") return lord !== household && leads(c) && c.at === castle && head(world, lord).at === castle && !head(world, lord).walk;
  if (order.action === "visit" && order.target === lord) return lord !== household && c.at !== castle;
  // (RP offers the lord's murder only to one who came to the castle in disguise)
  if (order.action === "assassinate" && order.target === lord)
    return lord !== household && c.travelMode === "disguised" && c.at === castle && inHouse(world, lord);
  // (a campaign takes his men)
  if (order.action === "deed" || order.action === "campaign")
    return c.at === (isLord(world, household) ? homeOf(world, household) : castle) && !!requestFor(world, household, order.action) && (order.action === "deed" || c.troops > 0);
  // (from home, with his men, to the estate invaders march on this round)
  if (order.action === "aid") {
    const { beset } = world;
    return rivals(world, household, order.target) && beset?.household === order.target && beset.round === round && !beset.helpers.includes(household) && home && c.troops > 0;
  }
  if ("target" in order) {
    if (!rivals(world, household, order.target)) return false;
    // (his family is there whether he is or not)
    if (order.action === "kidnap" || order.action === "rescue") return c.at === homeOf(world, order.target) && !!prey(world, household, order.target, order.action);
    const estate = homeOf(world, order.target), other = head(world, order.target), there = !other.walk && other.at === c.at;
    // (RP allows one offer in a visit, and here each takes a round)
    if (order.action === "ransom" || order.action === "restore") return there && estate === c.at && !!firstOfKin(other, household);
    // (what a player thinks of him is that player's own affair)
    if (order.action === "tea") return there && !world.households[order.target].player && peers(world, household).includes(order.target);
    // (RP lets an estate be raided in its master's absence, for half the raider's honour. Whoever is held there is not freed by it but killed.)
    return order.action === "visit" ? estate !== c.at : there && (order.action === "challenge" || (estate === c.at && (order.action !== "raid" || leads(c))));
  }
  if (order.action === "home") return !home;
  if (order.action === "court") return c.at === (isLord(world, household) ? homeOf(world, household) : castle) && world.brides.some(b => b.court === courtOf(world, household) && canWed(world, household, b));
  if (order.action === "retire") return home && (heirOf(c)?.age ?? 0) >= 150 && !heirOf(c)!.held;
  return (home || order.action === "rest") && !!perform(c, order.action);
}
/** The round that orders are for now. */
export const planning = (world: World) => world.round + +!!world.resolving;
/** Gate entry and decrees are immediate. Other orders may be withdrawn until the season ends. */
export function order(world: World, household: string, order: Order | null, roads?: Roads) {
  if (world.clock && order && !offered(world, household, order, roads)) return false;
  const c = head(world, household);
  if (c.walk && world.households[household].player) delete c.walk.to;
  if (world.clock && order) {
    if (order.action === "give" || order.action === "rents") {
      world.households[household].decree = world.round;
      return work(world, household, order.action);
    }
    if (roads && (order.action === "home" || order.action === "visit"))
      return arrive(world, household, "target" in order ? order.target : household);
  }
  world.delayed = world.delayed?.filter(h => h !== household);
  if (order) world.orders[household] = order;
  else delete world.orders[household];
}

const tiesOf = (world: World, houses: string[]): Ties => {
  const matrix = (value: "debt" | "favor") => houses.map(from => houses.map(to => world.ties.find(t => t.from === from && t.to === to)?.[value] ?? 0));
  const hostages = houses.map(by => houses.map(of => head(world, of).family.reduce((sum, r) => sum + (r.held === by ? hostageWorth(r) : 0), 0)));
  return { claims: matrix("debt"), favor: matrix("favor"), hostages, houses };
};

/**
 * Everyone acts, one after the other, and time passes. Whoever has no decision is decided for by the AI. Somebody who has to
 * answer or fight (world.affairs) does so while the seasons go on for the others. He has no turn himself, and nobody has one that touches him:
 * a player's order waits for the next season's end, and the AI thinks of something else. Only for what heldBy() tells does the round wait, until this
 * is called again (due()).
 */
export function resolve(world: World, roads?: Roads) {
  const houses = peers(world);
  if (!world.resolving) {
    const first = world.round % houses.length;
    const turn = [...houses.slice(first), ...houses.slice(0, first)], delayed = turn.filter(h => world.delayed?.includes(h));
    world.resolving = { orders: world.orders, left: [...delayed, ...turn.filter(h => !delayed.includes(h))] };
    world.orders = {};
    delete world.delayed;
    for (const h of houses) delete head(world, h).walk?.foe;
  }
  const { round, tier } = world;
  while (world.resolving) {
    const { left, orders } = world.resolving, household = next(world);
    if (!household) {
      if (heldBy(world)) return;
      const delayed = left.filter(h => orders[h] && world.households[h].player);
      left.length = 0;
      // (the invaders come at the round's end, when all who help have brought their men)
      if (world.beset?.round === world.round) {
        // (they do not fall upon somebody who is in another fight, nor beside an attempt on the lord)
        const { household } = world.beset;
        if (world.affairs.some(a => reserved(world, a).includes(household))) world.beset.round++;
        else defend(world);
      }
      pass(world);
      // (unless a new lord came, and everybody begins anew)
      if (world.over || !delayed.length || world.round !== round + 1 || world.tier !== tier) return;
      for (const h of delayed) if (world.households[h].player) world.orders[h] = orders[h];
      world.delayed = delayed.filter(h => world.orders[h]);
      return;
    }
    left.splice(left.indexOf(household), 1);
    act(world, household, orders[household], roads);
  }
}
/** Whether a round under way can go on. */
export const due = (world: World) => !!world.resolving && (next(structuredClone(world)) !== undefined || !heldBy(world));
/** What is done to somebody at his own house, which he has to be able to meet. */
const attacks = ["raid", "assassinate", "kidnap", "rescue", "usurp"];
/**
 * Why the round cannot end yet: a player attacks the house of another one who is in a fight, and waits for him (`by`, `target`). Or, which is rare, the season
 * brings a new lord or the end of the campaign, and changes everybody's place under those who still fight.
 */
export function heldBy(world: World): { by?: string; target?: string } | undefined {
  if (!world.resolving) return undefined;
  const { left, orders } = world.resolving, busy = occupied(world);
  for (const by of left) {
    const order = orders[by];
    if (!order || !world.households[by].player || !attacks.includes(order.action) || !open(world, by, order)) continue;
    const target = "target" in order ? order.target : lordOf(world, by);
    if (world.households[target].player && busy.has(target)) return { by, target };
  }
  return world.affairs.length && closing(world) ? {} : undefined;
}
/** Whether a reign ends with this round. */
const closing = (world: World) => castles(world).some(o => {
  const now = Math.min(reignLength, Math.floor((world.round + 1 - (o.began ?? 0)) * turns / reignStep));
  return now >= reignLength && now !== reignSince(world, o.began);
});
/** All who have a part in something. */
const occupied = (world: World) => new Set(world.affairs.flatMap(a => engaged(world, a)));
export const busy = (world: World, household: string) => world.affairs.some(a => engaged(world, a).includes(household));
/** Whose turn it is: the first one who neither has a part in an affair, nor goes to somebody who has, nor gets ahead of anybody who waits and has to do with him. */
function next(world: World): string | undefined {
  const taken = new Set(world.affairs.flatMap(a => reserved(world, a)));
  for (const household of world.resolving!.left) {
    const touched = touches(world, household, world.resolving!.orders[household]);
    if (!touched.some(h => taken.has(h))) return household;
    for (const h of touched) taken.add(h);
  }
}
/** Whether it is against a lord by one of his own samurai, by force or by night, and not by another lord. */
const endsReign = (world: World, { kind, aggressor, target }: War) => kind === "usurpation" || (kind === "murder" && isLord(world, target) && !isLord(world, aggressor));
/** The households that begin nothing else while it lasts. The lord's death ends the reign: nothing else goes on beside an attempt on him. */
function reserved(world: World, affair: Affair): string[] {
  return isWar(affair) && endsReign(world, affair) ? [affair.target, ...peers(world)] : engaged(world, affair);
}
/** Those who have a part in it, and can neither work nor go anywhere. Whoever is only asked about it can still walk away. */
function engaged(world: World, affair: Affair): string[] {
  if (affair.kind === "challenge") return [affair.challenger, affair.target];
  if (affair.kind === "bargain") return [affair.aggressor, affair.target];
  if (affair.kind === "encounter") return [...affair.people, ...affair.asked ? [affair.asked] : []];
  return [...new Set([affair.aggressor, affair.target, ...peers(world).filter(h => partisan(affair, h) || (affair.stage === "choose" && !world.households[h].player && mayHelp(world, affair, h)))])];
}
/** Where it goes on. */
export function spotOf(world: World, affair: Affair): Spot | undefined {
  const by = (household: string): Spot => {
    const c = head(world, household);
    return c.walk ? { cell: c.walk.cell, ...c.walk.province && { province: c.walk.province } } : { gate: gateTo(world.holdings[c.at]) };
  };
  if (affair.kind === "bargain") return undefined;
  if (affair.kind === "challenge") return by(affair.challenger);
  if (affair.kind !== "encounter") return { gate: gateOf(world, affair.target) };
  return affair.spot ?? (affair.beset !== undefined ? { gate: gateOf(world, affair.people[0]) } : by(affair.people[0]));
}
/** Whether he stands there, at the gate or behind it. */
function present(world: World, spot: Spot, household: string) {
  const { walk, at } = head(world, household);
  return "gate" in spot ? walk ? !walk.province && walk.gate === spot.gate : gateTo(world.holdings[at]) === spot.gate
    : !!walk && walk.province === spot.province && near(walk.cell, spot.cell);
}
/** The men he has with him: on his way only if he set out at the head of them. */
const brings = (world: World, household: string) => {
  const c = head(world, household);
  return leads(c) || inHouse(world, household) ? c.troops : 0;
};
/** The households his turn has to do with. */
function touches(world: World, household: string, order?: Order): string[] {
  const touched = [household];
  const aim = (order: Order) => {
    if (order.action === "usurp" || (order.action === "assassinate" && order.target === lordOf(world, household))) touched.push(...peers(world));
    if ("target" in order) touched.push(order.target);
  };
  if (order) aim(order);
  // (as in act())
  if (!world.households[household].estate && (!order || (!open(world, household, order) && head(world, household).at === homeOf(world, household)))) aim(steward(world, household));
  return touched;
}

const heads = (world: World, houses: string[]) => houses.map(h => head(world, h));
const born = (world: World) => provinces[world.province as Province];
const bornTo = (world: World, household: string) => isLord(world, household) ? lordsValues(born(world)) : born(world);
/** Whether he counts in a lord's measure, five men for a samurai's one. RP's lords, whom nobody plays, do not. */
const great = (world: World, household: string) => world.tier === 2 && isLord(world, household);
/** The measure a war is fought in (RP's ranks): 2, the lords', if it is between them. */
const scaleOf = (world: World, war: War) => !endsReign(world, war) && great(world, war.target) ? 2 : 1;
/** Him in that measure, and his men, and how many of his own are gone if so many of those are. */
const measured = (world: World, household: string, scale: 1 | 2) => {
  const c = head(world, household), big = great(world, household);
  return big && scale === 1 ? fromBelow(c) : !big && scale === 2 ? promoted(c) : c;
};
const menIn = (world: World, household: string, men: number, scale: 1 | 2) => {
  const big = great(world, household);
  return big && scale === 1 ? Math.min(lordly, men * lordsMen) : !big && scale === 2 ? Math.ceil(men / lordsMen) : men;
};
const menLost = (world: World, household: string, men: number, scale: 1 | 2) => {
  const big = great(world, household);
  return big && scale === 1 ? Math.round(men / lordsMen) : !big && scale === 2 ? men * lordsMen : men;
};
/** How an AI sets out for what he means to do: with his men to fight a battle, disguised for what is done by night, and otherwise alone. */
function marches({ troops }: Character, errand?: Order): TravelMode {
  if (troops && ["raid", "campaign", "usurp"].includes(errand?.action!)) return "troops";
  return ["assassinate", "kidnap", "rescue"].includes(errand?.action!) ? "disguised" : "alone";
}
function act(world: World, household: string, order?: Order, roads?: Roads) {
  const c = head(world, household), { player } = world.households[household];
  // (looked at again now that his turn has come: something before it may have changed what he can do)
  if (order && !open(world, household, order)) {
    // He waits where he is for somebody who left, rather than do what he never thought of.
    if ("target" in order && order.action !== "visit" && order.action !== "aid")
      tell(world, { kind: "missed", household, whom: person(world, order.target), ...abducts(order.action as Affair["kind"]) && { night: order.action as Abduction }, raid: order.action === "raid" || undefined, murder: order.action === "assassinate" || undefined, tea: order.action === "tea" || undefined, terms: order.action === "ransom" || order.action === "restore" ? order.action : undefined, private: true });
    order = !c.walk && c.at === homeOf(world, household) ? undefined : { action: "rest" };
  }
  if (!order) {
    // Standing work has already accrued. Never send an idle player home or choose an extra action.
    if (world.households[household].estate) return;
    order = steward(world, household);
    if (player) tell(world, { kind: "covered", household, private: true });
  }
  if (order.action !== "visit" && !c.walk?.to) delete c.after;
  if (order.action === "visit" || order.action === "home") {
    const to = "target" in order ? order.target : household;
    // (a player chooses it himself, on his first step)
    if (!player && !c.walk && order.action === "visit" && c.at === homeOf(world, household)) c.travelMode = marches(c, c.after);
    if (roads && !c.walk && gateOf(world, to) !== gateTo(world.holdings[c.at])) {
      const cell = position(world, roads, household);
      c.walk = { cell, to, gate: gateAt(roads, cell)?.household };
    } else arrive(world, household, to);
    return;
  }
  if (order.action === "challenge") return insult(world, household, order.target);
  if (order.action === "tea") return invite(world, household, order.target);
  if (order.action === "raid") return march(world, household, order.target, "raid");
  if (order.action === "assassinate") return march(world, household, order.target, "murder");
  if (order.action === "ransom" || order.action === "restore") return offer(world, household, order.target, order.action);
  if (order.action === "kidnap" && !player && world.households[order.target].player) return threaten(world, household, order.target);
  if (order.action === "kidnap" || order.action === "rescue") return march(world, household, order.target, order.action);
  if (order.action === "usurp") return march(world, household, lordOf(world, household), "usurpation");
  if (order.action === "court") {
    world.brides.find(b => b.court === courtOf(world, household))!.suitors.push(household);
    return tell(world, { kind: "courted", household, private: true });
  }
  if (order.action === "retire") return succeed(world, household, true);
  if (order.action === "deed" || order.action === "campaign") return serve(world, household, order.action, roads);
  if (order.action === "aid") {
    world.beset!.helpers.push(household);
    return tell(world, { kind: "aiding", household, whom: person(world, order.target) });
  }
  work(world, household, order.action);
}
/** `share`: how much of a task's gain the estate earned, when it was not all of it. */
function work(world: World, household: string, action: typeof actions[number], share?: number) {
  const c = head(world, household), full = perform(c, action)!;
  const after = share !== undefined && isTask(action) ? { ...c, [skillFor[action]]: c[skillFor[action]] + share } : full;
  const amount = action === "recruit" ? after.troops - c.troops : undefined;
  Object.assign(c, after);
  // RP announces a rival's recruits, gifts and rents to the player, and never his training.
  tell(world, { kind: "acted", household, action, amount, private: ["kenjutsu", "drill", "rest"].includes(action) });
}
/**
 * The usual AI's decision. Like RP's rivals it rides out in one turn and insults, raids or murders whom it came for in the next. For a player who
 * is late it goes home at most: whether he risks his life is his own affair.
 */
function steward(world: World, household: string): Order {
  const c = head(world, household), { player } = world.households[household], houses = peers(world, household);
  if (c.walk || spent(c, world.round)) return { action: "rest" };
  if (c.at !== homeOf(world, household)) {
    return !player && c.after && open(world, household, c.after) ? c.after : { action: "home" };
  }
  // He rides to the lord for what the lord asks, if it falls to him and he dares, and takes it up when he is there, as for his other deeds.
  if (!player) for (const errand of ["deed", "campaign"] as const) {
    const request = requestFor(world, household, errand);
    if (!request || candidate(world, request) !== household || !takesUp(c, errand === "campaign", msRandom(characterSeed(world.seed, [household, request.quest, request.until].join(" "))))) continue;
    const order: Order = { action: errand };
    if (open(world, household, order)) return order;
    c.after = order;
    return { action: "visit", target: lordOf(world, household) };
  }
  // He brings his men to an estate invaders march on if he owes its master, or his honour asks it, as for a war (`takesSide`).
  const { beset } = world, aid: Order | undefined = beset && { action: "aid", target: beset.household };
  if (!player && aid && open(world, household, aid) && takesSide(c, -debtOf(world, household, beset!.household)) === "defense") return aid;
  const decision = decide(heads(world, houses), houses.indexOf(household), reignOf(world, household), tiesOf(world, houses), player ? undefined : bornTo(world, household),
    world.households[household].plotted?.map(h => houses.indexOf(h)),
    { kept: world.households[household].schemed?.map(h => houses.indexOf(h)), away: houses.map(h => !inHouse(world, h)) });
  if (!("target" in decision)) return decision;
  const target = houses[decision.target], order: Order = { action: decision.action, target };
  if (open(world, household, order)) return order;
  // (he who is away from home is sought at home, and may be back by then)
  c.after = order;
  return { action: "visit", target };
}

/**
 * Moves the lord's favour between two of his samurai (1568:06FC), or a debt from `to` to `from` (1568:0670). Only one of them
 * has any over the other.
 */
function shift(world: World, what: "favor" | "debt", from: string, to: string, amount: number) {
  const tie = (a: string, b: string) => {
    let t = world.ties.find(t => t.from === a && t.to === b);
    if (!t) world.ties.push(t = { from: a, to: b, debt: 0, favor: 0 });
    return t;
  };
  const balance = tie(from, to)[what] - tie(to, from)[what] + amount;
  tie(from, to)[what] = Math.max(0, balance);
  tie(to, from)[what] = Math.max(0, -balance);
}
function insult(world: World, challenger: string, target: string) {
  // RP does this for its player only, whose place everyone has here. (Two lords favour nobody over each other's men.)
  if (peers(world, challenger).includes(target)) shift(world, "favor", challenger, target, 12);
  const action = ++world.challenges;
  world.affairs.push({ kind: "challenge", action, challenger, target, stage: "answer", attempts: 0 });
  if (!world.households[target].player) answer(world, undefined, action);
}
const favorOf = (world: World, from: string, to: string) => world.ties.find(t => t.from === from && t.to === to)?.favor ?? 0;
/** A tea ceremony (1B28:0272), which only RP's player offers. Either way he goes home then, unless they met at their lord's castle. */
function invite(world: World, household: string, target: string) {
  const random = msRandom(characterSeed(world.seed, [household, "tea", target, world.round].join(" ")));
  const accepted = random(128) < teaChance(favorOf(world, household, target));
  if (accepted) shift(world, "favor", household, target, -teaRegard);
  tell(world, { kind: "tea", household, whom: person(world, target), accepted, private: true });
  if (head(world, household).at !== homeOf(world, lordOf(world, household))) enterHolding(world, household);
}
/** Whether whoever was insulted demands a duel. Without an `accept` of his own the AI answers for him. */
export function answer(world: World, accept?: boolean, action?: number) {
  const challenge = challengeOf(world, action)!, { challenger, target } = challenge, houses = [...new Set([...peers(world, target), challenger])], { player } = world.households[target];
  if (accept === undefined) {
    accept = !refuses(heads(world, houses), houses.indexOf(challenger), houses.indexOf(target), reignOf(world, target), bornTo(world, target));
    if (player) tell(world, { kind: "covered", household: target, insult: true, private: true });
  }
  if (!accept) {
    tell(world, { kind: "refused", household: target, whom: person(world, challenger) });
    const cost = refusalCost(head(world, challenger));
    alter(world, target, c => shamed(c, cost));
    return conclude(world, challenge);
  }
  challenge.stage = "duel";
  // RP never watches two of its rivals fight.
  if (!player && !world.households[challenger].player) decideUnseen(world, challenge.action);
}
/**
 * The AI names its price before it carries off one of a player's family (177D:1F79), wherever he is, and whoever pays is left in peace for good. RP's rival
 * comes some turns after a refusal. Here he comes at once, as he does for everyone else. (A murderer does not announce himself in RP either.)
 */
function threaten(world: World, aggressor: string, target: string) {
  const action = ++world.challenges, land = Math.max(1, ransom(head(world, target), false, msRandom(stepSeed(world.seed, action, 0))));
  scheme(world, aggressor, target);
  world.affairs.push({ kind: "bargain", action, aggressor, target, what: "threat", land, stage: "answer" });
}
/** A captor brings the first of somebody's family home, if they want him on his terms (119E:0206). RP's player does this to its rivals only. */
function offer(world: World, aggressor: string, target: string, what: Terms) {
  const action = ++world.challenges, family = head(world, target);
  world.affairs.push({ kind: "bargain", action, aggressor, target, what, land: what === "ransom" ? ransomFor(family) : 0, stage: "answer" });
  if (!world.households[target].player) agree(world, undefined, action);
}
/** What it makes of the one who proposed it and of the other, apart from the hostage. */
function struck(world: World, { aggressor, target, what, land }: Pick<Bargain, "aggressor" | "target" | "what" | "land">): [Character, Character] {
  const by = head(world, aggressor), other = head(world, target);
  return what === "restore" ? [honored(by, praise), shamed(other, praise)] : [enriched(by, land), paid(other, land)];
}
/** Whether he agrees. Without an `accept` of his own the AI answers for its household, and never gives anything away for a player. */
export function agree(world: World, accept?: boolean, action?: number) {
  const bargain = bargainOf(world, action)!, { aggressor, target, what, land } = bargain, { player } = world.households[target];
  if (accept === undefined) {
    accept = !player && takesBack(head(world, target), tiesOf(world, [aggressor, target]).hostages![0][1], msRandom(stepSeed(world.seed, bargain.action, 0)));
    if (player) tell(world, { kind: "covered", household: target, bargain: true, private: true });
  }
  close(world, bargain);
  const by = person(world, aggressor), whom = person(world, target), relative = firstOfKin(head(world, target), aggressor);
  if (what === "threat") {
    if (!accept) return march(world, aggressor, target, "kidnap");
    tell(world, { kind: "bribed", household: target, whom: by, land, private: true }, { kind: "bribed", household: aggressor, whom, land, victim: true, private: true });
  } else if (!accept) {
    const news = { kind: "declined" as const, relative: kin(relative!), terms: what, private: true };
    return tell(world, { ...news, household: target, whom: by }, { ...news, household: aggressor, whom, captor: true });
  } else bringHome(world, target, relative!, what);
  const after = struck(world, bargain);
  alter(world, aggressor, () => after[0]);
  alter(world, target, () => after[1]);
  if (what === "threat") enterHolding(world, aggressor);
}
/** The AI tries each household once. */
function scheme(world: World, household: string, target: string) {
  const { schemed = [] } = world.households[household];
  if (!schemed.includes(target)) world.households[household].schemed = [...schemed, target];
}
/** Whether no player has a hand in the fight to come, so that it is decided without being played. `ai`: as in nextFight(). */
export const unseen = (world: World, ai: (player: string) => boolean, action?: number) =>
  nextFight(structuredClone(world), ai, action).participants.every(p => p.controller.by === "ai" || p.part === "ally");
/** A fight between AIs, by RP's dice for its rivals'. */
export function decideUnseen(world: World, which?: number) {
  const affair = affairOf(world, which)!;
  if (affair.kind === "bargain") return;
  // (nobody risks his life for a player who is gone, but an AI takes up the lord's requests, and whoever went with him goes on)
  if (affair.kind === "encounter") return affair.beset !== undefined ? decideDefence(world, affair)
    : affair.quest && affair.people.some(h => !world.households[h].player) ? decideQuest(world, affair) : callOff(world, affair.action);
  if (affair.kind !== "challenge") return decideStep(world, affair);
  const { action, challenger, target } = affair, people = [challenger, target].map(h => head(world, h));
  const lost = challengerWins(people[0], people[1], msRandom(stepSeed(world.seed, action, 0))) ? 1 : 0;
  // (RP's loser dies, and nobody is told of wounds)
  concludeDuel(world, affair, [0, 1].map(i => i === lost ? "fell" : "survived") as [Fate, Fate], 1 - lost, [0, 0], 0);
}

/** The fight to be played next, which counts as an attempt: save it before it is played. `ai`: the players somebody has to stand in for. */
export function nextFight(world: World, ai: (player: string) => boolean, action?: number): EncounterRequest {
  const affair = affairOf(world, action)!;
  if (affair.kind === "bargain") throw new Error("Nobody fights over a bargain.");
  const request = affair.kind === "encounter" ? nextMeeting(world, affair, ai) : affair.kind === "challenge" ? nextDuel(world, ai, affair.action) : nextStep(world, affair, ai);
  // (what he can spend on ninja)
  if (request.setup.kind === "melee") for (const p of request.participants) if (p.controller.by === "human") p.honor = head(world, p.household).honor;
  return request;
}
export function nextDuel(world: World, ai: (player: string) => boolean, which?: number): EncounterRequest {
  const challenge = challengeOf(world, which)!, { action, challenger, target } = challenge;
  const participants = [challenger, target].map(household => {
    const { name, character, player } = world.households[household];
    return { household, character, name: name + " " + world.characters[character].name, side: household, part: "fighter" as const,
      controller: player && !ai(player) ? { by: "human" as const, player } : { by: "ai" as const } };
  });
  return { world: world.id, action: String(action), encounter: "duel", step: 0, attempt: challenge.attempts++, seed: stepSeed(world.seed, action, 0),
    objective: "avenge the insult", participants, setup: { kind: "duel", background: head(world, challenger).walk ? 1 : 2, fighters: Object.fromEntries(participants.map(({ character }) => {
      const { swordsmanship, temperament } = world.characters[character];
      return [character, { swordsmanship, temperament }];
    })) } };
}
/** Applies a fight's result, once: false for any but the attempt under way. */
export function settle(world: World, result: StepId & Pick<EncounterResult, "winner" | "participants" | "forces" | "duel" | "ninjas">): boolean {
  // Ninja are paid whatever comes of it, by whoever hired them and not by his heir. (A result that does not count leaves no trace: the caller drops this world.)
  for (const { household, character } of result.participants) {
    const hired = result.ninjas?.[character];
    if (hired && world.households[household]?.character === character) alter(world, household, c => shamed(c, hired * ninjaCost));
  }
  const challenge = affairOf(world, Number(result.action));
  if (!challenge || challenge.kind === "bargain") return false;
  if (challenge.kind === "encounter") return settleMeeting(world, challenge, result);
  if (challenge.kind !== "challenge") return settleStep(world, challenge, result);
  if (challenge.stage !== "duel" || result.world !== world.id || result.action !== String(challenge.action) || result.encounter !== "duel" || result.step !== 0 ||
      result.attempt !== challenge.attempts - 1) return false;
  const houses = [challenge.challenger, challenge.target], people = houses.map(h => result.participants.find(p => p.character === world.households[h].character));
  if (people.some(p => !p)) return false;
  const winner = houses.indexOf(result.winner ?? "");
  concludeDuel(world, challenge, people.map(p => p!.fate) as [Fate, Fate], winner, people.map(p => p!.wounds), result.attempt);
  return true;
}
function concludeDuel(world: World, challenge: Challenge, fates: [Fate, Fate], winner: number, wounds: number[], attempt: number) {
  const { action, challenger, target } = challenge, houses = [challenger, target];
  world.settled.push({ action, step: 0, round: world.round, attempt, winner: houses[winner] ?? null,
    people: houses.map((h, i) => ({ character: world.households[h].character, fate: fates[i], wounds: wounds[i] })) });
  tell(world, { kind: "duelled", household: challenger, whom: person(world, target), won: winner < 0 ? null : winner === 0, fates });
  houses.forEach((household, i) => {
    if (fates[i] === "fell") return succeed(world, household);
    const fled = fates[i] !== "survived";
    alter(world, household, c => taught(fled ? shamed(c, flightCost) : c, i === winner ? duelLesson : winner >= 0 ? -duelLesson : 0));
  });
  conclude(world, challenge);
}
/** The fight could not be held: everybody goes his way. */
export function callOff(world: World, action?: number) {
  const affair = affairOf(world, action)!;
  if (affair.kind === "bargain") return close(world, affair);
  if (affair.kind === "encounter") {
    for (const household of affair.people) tell(world, affair.beset !== undefined ? { kind: "defended", household, won: null, private: true } : affair.quest ? { kind: "served", household, quest: affair.quest, end: null, private: true } : { kind: "met", household, foe: affair.foe, end: null, private: true });
    return close(world, affair);
  }
  if (affair.kind !== "challenge") {
    const { kind, aggressor, leader, target } = affair;
    tell(world, { kind: "dispersed", household: leader, ...kind !== "usurpation" && { whom: person(world, target) }, ...byNight(kind) && { private: true } });
    enterHolding(world, aggressor);
    return close(world, affair);
  }
  const { challenger, target } = affair;
  tell(world, { kind: "parted", household: challenger, whom: person(world, target) });
  conclude(world, affair);
}
const bouts = ["first", "second", "third"];
/** Who speaks for them in a duel. */
function strangerName(world: World, { action, foe, step, quest }: Encounter) {
  const name = given[msRandom(stepSeed(world.seed, action, foe === "brothers" ? step : 0))(given.length)];
  return name + (quest === "assassin" ? ", the assassin" : foe === "brothers" ? ", the " + bouts[step] + " brother" : foe === "monk" ? ", a monk" : foe === "pirates" ? ", the pirates’ leader" : ", a travelling samurai");
}
/** Who fights in it: the players, and how many in all. */
function castIn(affair: War | Encounter, participants: Participant[]) {
  affair.cast = participants.filter(p => p.controller.by === "human").map(p => p.household);
  affair.parts = participants.length;
}
/** Against a gang both go in, and one of them fights their leader. */
function nextMeeting(world: World, encounter: Encounter, ai: (player: string) => boolean): EncounterRequest {
  if (encounter.beset !== undefined) return nextDefence(world, encounter, ai);
  if (encounter.quest) return nextQuest(world, encounter, ai);
  const { action, foe, people, stage, step, wounded } = encounter, [first] = people;
  const participants = (stage === "melee" ? people : [first]).map((household): Participant => {
    const { name, character, player } = world.households[household];
    return { household, character, name: name + " " + world.characters[character].name, side: "travellers", part: "fighter",
      controller: player && !ai(player) ? { by: "human", player } : { by: "ai" }, wounded: wounded.includes(household) };
  });
  // (the bandits' and the pirates' own missions are in their strongholds: in a wood the bandits fight as the ronin do, but the pirates' leader waits in his)
  const wood = foe === "pirates" ? undefined : encounter.wood;
  let setup: EncounterRequest["setup"] = { kind: "melee", mission: gangs[wood && foe === "bandits" ? "ronin" : foe]!, difficulty: 1, ...wood && { place: woodPlaces[wood] } };
  if (stage !== "melee") {
    const { character, swordsmanship, temperament } = { ...head(world, first), character: world.households[first].character };
    participants.push({ household: "stranger", character: "stranger", name: strangerName(world, encounter), side: "strangers", part: "fighter", controller: { by: "ai" } });
    setup = { kind: "duel", background: duelGrounds[foe]!, fighters: { [character]: { swordsmanship, temperament }, stranger: { swordsmanship: strangerSkill(isLord(world, first), foe === "brothers" ? step : 0) } } };
  }
  castIn(encounter, participants);
  return { world: world.id, action: String(action), encounter: "road", step, attempt: encounter.attempts++, seed: stepSeed(world.seed, action, step), objective: "clear the road", participants, setup };
}
/**
 * Whoever falls is dead, and whoever flees loses honour unless disguised (2706:0C0A). If one of two is out of it the other goes on alone. Each fight
 * teaches as a duel does (23BB:0008, 23BB:019E).
 */
function settleMeeting(world: World, encounter: Encounter, result: Parameters<typeof settle>[1]): boolean {
  if (encounter.beset !== undefined) return settleDefence(world, encounter, result);
  if (encounter.quest) return settleQuest(world, encounter, result);
  const { action, foe, people, stage, step, attempts, gains } = encounter, own = result.participants.filter(p => p.household !== "stranger"), won = result.winner === "travellers";
  if (stage === "choose" || result.world !== world.id || result.action !== String(action) || result.encounter !== "road" || result.step !== step || result.attempt !== attempts - 1 ||
      !own.length || own.some(p => !people.includes(p.household) || world.households[p.household].character !== p.character)) return false;
  world.settled.push({ action, step, round: world.round, attempt: result.attempt, winner: result.winner, people: result.participants.map(({ character, fate, wounds }) => ({ character, fate, wounds })) });
  const out = own.filter(p => p.fate !== "survived");
  for (const { household, fate } of own) {
    if (fate === "survived") {
      if (won) alter(world, household, c => taught(c, duelLesson));
      continue;
    }
    tell(world, { kind: "met", household, foe, end: fate === "fell" ? "fell" : "fled" });
    if (fate !== "fell") alter(world, household, c => {
      const loss = roadHonor(c.travelMode, flightCost);
      return taught(loss ? shamed(c, loss) : c, -duelLesson);
    });
    else {
      // (his heir does not get another season out of it)
      const { road } = head(world, household);
      succeed(world, household);
      head(world, household).road = road;
    }
  }
  encounter.people = people.filter(h => !out.some(p => p.household === h));
  encounter.cast = [];
  encounter.wounded = [...encounter.wounded.filter(h => !own.some(p => p.household === h)), ...own.filter(p => p.wounds > 0 && p.fate === "survived").map(p => p.household)];
  if (!encounter.people.length) close(world, encounter);
  else if (!won) {
    // (this attempt is over, though its step is not)
    if (out.length) encounter.attempts++;
    else callOff(world, action);
  } else if (stage === "melee" ? foe === "pirates" && result.duel : foe === "brothers" && step < bouts.length - 1) {
    // (whoever has no wounds goes first)
    encounter.people.sort((a, b) => +encounter.wounded.includes(a) - +encounter.wounded.includes(b));
    Object.assign(encounter, { stage: "duel", step: step + 1, attempts: 0 });
  } else {
    for (const household of encounter.people) {
      tell(world, { kind: "met", household, foe, end: "won" });
      alter(world, household, c => honored(c, gains[household]));
    }
    close(world, encounter);
  }
  return true;
}
/** What the lord asks of him and his peers now, and who is at each. */
const requestsFor = (world: World, household: string) => (world.requests ?? []).filter(r => r.court === courtOf(world, household));
const takenBy = (world: World, { court, quest }: Request) =>
  world.affairs.find((a): a is Encounter => a.kind === "encounter" && a.quest === quest && courtOf(world, a.people[0]) === court)?.people[0];
/** The request of that kind that nobody is at. */
const requestFor = (world: World, household: string, errand: Errand) => requestsFor(world, household).find(r => errandOf(r.quest) === errand && !takenBy(world, r));
/** What doing it brings him, his lord's favour aside. */
const rewarded = (c: Character, quest: Quest) => {
  const after = honored(c, questHonor(c, errandOf(quest) === "campaign"));
  return quest === "castle" ? enriched(after, castleLand) : after;
};
/** For whom the news is, when the lord or the daimyo asks. */
const courtier = (world: World, court: string) => court === "daimyo" ? lords(world)[0] : world.characters[world.offices[court].holder].household;
/** How far the lord favours him over the others. */
const standing = (world: World, household: string, others: string[]) =>
  others.reduce((sum, o) => sum + (world.ties.find(t => t.from === household && t.to === o)?.favor ?? 0) - (world.ties.find(t => t.from === o && t.to === household)?.favor ?? 0), 0);
/** Whom the request falls to, as RP offers each of its deeds to one character (23F7:01A0). An AI takes it or leaves it to the players; a player's AI never does. */
const candidate = (world: World, { court, quest, until }: Request) => {
  const asked = peers(world).filter(h => courtOf(world, h) === court);
  return asked[msRandom(characterSeed(world.seed, [court, quest, until].join(" ")))(asked.length)];
};
/** What he means to do on his turn, as act() will have it. */
const meant = (world: World, household: string): Order | undefined => {
  const order = world.resolving?.orders[household];
  if (order) return open(world, household, order) ? order : undefined;
  return world.households[household].estate ? undefined : steward(world, household);
};
/**
 * He takes it up: nobody else can while he is at it. A bold deed is fought alone. To a campaign everyone brings his army who is at the castle for it
 * this season and has not had his turn yet, which is his turn then; the one the lord favours most leads them, a player before an AI (`nextQuest`).
 */
function serve(world: World, household: string, errand: Errand, roads?: Roads) {
  const request = requestFor(world, household, errand)!, { quest } = request, people = [household];
  if (errand === "campaign" && world.resolving) for (const h of [...world.resolving.left])
    if (courtOf(world, h) === request.court && sameOrder(meant(world, h), { action: "campaign" })) {
      people.push(h);
      world.resolving.left.splice(world.resolving.left.indexOf(h), 1);
    }
  people.sort((x, y) => standing(world, y, people) - standing(world, x, people));
  const foe = ({ bandits: "bandits", swordsman: "swordsman", hostage: "kidnappers", ronin: "ronin", assassin: "ninja" } as Record<Quest, Foe>)[quest] ?? "bandits";
  world.affairs.push({ kind: "encounter", action: ++world.challenges, foe, quest, people, step: 0, attempts: 0, wounded: [], cast: [],
    stage: errand === "campaign" ? "battle" : questDuel(quest) ? "duel" : "melee", gains: Object.fromEntries(people.map(h => [h, questHonor(head(world, h), errand === "campaign")])) });
  const quested = encounterOf(world, world.challenges)!;
  // (a duel is where the lord can watch it)
  if (roads && quested.stage !== "duel") quested.spot = field(world, quested, roads);
  // As with duels, nobody watches the AI's households fight.
  if (unseen(world, () => false, world.challenges)) decideUnseen(world, world.challenges);
}
/** Where the lord's enemies are: some way from his castle, on ground that suits them if there is any. */
const questGround: Partial<Record<Quest, string[]>> = { bandits: ["Village"], hostage: ["Village"], ronin: ["High road", "Bridge"], pass: ["Wooded hills", "Forest"], monks: ["Shrine", "Wooded hills"], invasion: ["Coast"] };
function field(world: World, { action, quest, people }: Encounter, roads: Roads): Spot | undefined {
  const castle = seatOf(roads, gateOf(world, lordOf(world, people[0]))), reached = new Map([[castle, 0]]), found: number[] = [];
  for (const [cell, steps] of reached) {
    if (steps >= 3 && !gateAt(roads, cell) && !exitAt(roads, cell)) found.push(cell);
    if (steps < 7) for (const to of [-21, -20, -19, -1, 1, 19, 20, 21]) if (!reached.has(cell + to) && canStep(roads, cell, cell + to)) reached.set(cell + to, steps + 1);
  }
  const fit = found.filter(cell => questGround[quest!]?.includes(landAt(roads, cell))), all = fit.length ? fit : found;
  return all.length ? { cell: all[msRandom(stepSeed(world.seed, action, 1))(all.length)] } : undefined;
}
const questObjectives: Record<Quest, string> = { bandits: "drive the bandits from the villages", swordsman: "meet the swordsman", hostage: "free the peasants’ hostage", ronin: "drive off the ronin",
  assassin: "kill the cornered assassin", castle: "take the enemy castle", pass: "clear the pass", invasion: "destroy the invasion force", monks: "defeat the warrior-monks" };
const enemyNames: Partial<Record<Quest, string>> = { castle: "The enemy castle’s garrison", pass: "The enemy in the pass", invasion: "The invasion force", monks: "The warrior-monks" };
/** The measure a battle with strangers is fought in: that of whom they came for. */
const encounterScale = (world: World, { people }: Encounter) => great(world, people[0]) ? 2 : 1;
const force = (world: World, encounter: Encounter, household: string) =>
  ({ owner: household, side: "travellers", troops: menIn(world, household, head(world, household).troops, encounterScale(world, encounter)) });
/** How many men of his own he lost in it. */
const lostIn = (world: World, encounter: Encounter, household: string, result: Parameters<typeof settle>[1]) =>
  menLost(world, household, result.forces?.find(f => f.owner === household)?.lost ?? 0, encounterScale(world, encounter));
function nextQuest(world: World, encounter: Encounter, ai: (player: string) => boolean): EncounterRequest {
  const { action, quest, people, stage, step } = encounter, seed = stepSeed(world.seed, action, step);
  const human = (h: string) => !!world.households[h].player && !ai(world.households[h].player!);
  const leader = encounter.leader = people.find(human) ?? people[0], c = head(world, leader);
  const taking = (household: string, part: Part): Participant => {
    const { name, character, player } = world.households[household];
    return { household, character, name: name + " " + head(world, household).name, side: "travellers", part, controller: human(household) ? { by: "human", player: player! } : { by: "ai" } };
  };
  const participants = [taking(leader, stage === "battle" ? "commander" : "fighter"), ...(stage === "duel" ? [] : people.filter(h => h !== leader)).map(h => taking(h, stage === "battle" ? "ally" : "fighter"))];
  if (stage === "melee") for (const p of participants) p.wounded = encounter.wounded.includes(p.household);
  const { character } = world.households[leader], scale = encounterScale(world, encounter);
  let setup: EncounterRequest["setup"];
  if (stage === "battle") {
    const forces = people.map(h => force(world, encounter, h)).filter(f => f.troops), troops = forces.reduce((sum, f) => sum + f.troops, 0);
    participants.push({ household: "enemy", character: "enemy", name: enemyNames[quest!]!, side: "enemy", part: "commander", controller: { by: "ai" } });
    setup = { kind: "battle", attacker: quest === "invasion" ? "enemy" : "travellers", castle: quest === "castle", rank: scale,
      commanders: { [character]: { generalship: measured(world, leader, scale).generalship }, enemy: { generalship: enemyGeneralship } },
      forces: [...forces, { owner: "enemy", side: "enemy", troops: enemyTroops(troops, msRandom(seed)) }],
      ...quest === "monks" && { irregulars: ["enemy"] } };
  } else if (questDuel(quest!)) {
    // (by the quest, as a save from when the assassin was hunted through the castle still says melee)
    participants.push({ household: "stranger", character: "stranger", name: strangerName(world, encounter), side: "strangers", part: "fighter", controller: { by: "ai" } });
    setup = { kind: "duel", background: 2, fighters: { [character]: { swordsmanship: c.swordsmanship, temperament: c.temperament }, stranger: { swordsmanship: deedSwordsman } } };
  } else setup = { kind: "melee", mission: questMissions[quest as keyof typeof questMissions], difficulty: 1 };
  castIn(encounter, participants);
  return { world: world.id, action: String(action), encounter: "request", step, attempt: encounter.attempts++, seed, objective: questObjectives[quest!], participants, setup };
}
/** A request nobody plays: RP's rivals' roll for a bold deed (177D:0002), and for a campaign an unwatched battle. */
function decideQuest(world: World, encounter: Encounter) {
  const request = nextQuest(world, encounter, () => true), { setup, participants } = request, random = msRandom(request.seed), leader = encounter.leader!;
  let won: boolean, forces: EncounterResult["forces"];
  if (setup.kind === "battle") {
    const men = (side: string) => setup.forces.reduce((sum, f) => sum + (f.side === side ? f.troops : 0), 0), troops = [men("travellers"), men("enemy")];
    const battle = battleUnseen([{ generalship: head(world, leader).generalship, troops: troops[0] }, { generalship: enemyGeneralship, troops: troops[1] }], random);
    won = battle.won;
    forces = setup.forces.map(f => {
      const i = +(f.side === "enemy");
      return { ...f, lost: f.troops - Math.trunc(f.troops * battle.kept[i] / troops[i]) };
    });
  } else won = daredUnseen(head(world, leader), random);
  settleQuest(world, encounter, { ...request, winner: won ? "travellers" : "enemy", forces,
    participants: participants.map(({ household, character }) => ({ household, character, fate: !won && setup.kind !== "battle" && household === leader ? "fell" : "survived", wounds: 0 })) }, true);
}
/** The part one takes in a fight for the lord or for another's estate. */
function taking(world: World, household: string, part: Part, human: (household: string) => boolean): Participant {
  const { name, character, player } = world.households[household];
  return { household, character, name: name + " " + head(world, household).name, side: "travellers", part, controller: human(household) ? { by: "human", player: player! } : { by: "ai" } };
}
/** Now and then invaders march on somebody's estate (23F7:0268), to be fought at the end of the next round: never the same twice running. */
function invade(world: World) {
  if (world.beset || world.over) return;
  const random = msRandom(characterSeed(world.seed, "invaders " + world.round));
  for (let i = 0; i < turns; i++) {
    if (random(64) >= besetChance) continue;
    const all = peers(world).filter(h => h !== world.besetLast && !head(world, h).walk && head(world, h).at === homeOf(world, h) && head(world, h).troops > 0);
    if (!all.length) return;
    const household = all[random(all.length)], men = invaders(head(world, household), random);
    world.beset = { household, men, round: world.round + 1, helpers: [] };
    return tell(world, { kind: "beset", household, men });
  }
}
/** They come (119E:0FE6): the estate's master and all who brought their men fight them. A player among them commands (`nextDefence`). */
function defend(world: World) {
  const { household, men, helpers } = world.beset!, people = [household, ...helpers];
  world.besetLast = household;
  delete world.beset;
  const action = ++world.challenges;
  world.affairs.push({ kind: "encounter", action, foe: "bandits", beset: men, people, stage: "battle", step: 0, attempts: 0, wounded: [], cast: [], gains: {} });
  // (nobody watches the AI's households fight, and with no men there is no battle)
  if (!people.some(h => head(world, h).troops) || unseen(world, () => false, action)) decideUnseen(world, action);
}
/** RP's player commands whichever army he is in: here the estate's master if he plays, else the first player who came, each other player his own men. */
function nextDefence(world: World, encounter: Encounter, ai: (player: string) => boolean): EncounterRequest {
  const { action, people, step } = encounter, men = encounter.beset!, seed = stepSeed(world.seed, action, step);
  const human = (h: string) => !!world.households[h].player && !ai(world.households[h].player!);
  const leader = encounter.leader = people.find(human) ?? people[0], { character } = world.households[leader];
  const participants = [taking(world, leader, "commander", human), ...people.filter(h => h !== leader).map(h => taking(world, h, "ally", human)),
    { household: "enemy", character: "enemy", name: "The invaders", side: "enemy", part: "commander", controller: { by: "ai" } } satisfies Participant];
  const scale = encounterScale(world, encounter), forces = people.map(h => force(world, encounter, h)).filter(f => f.troops);
  castIn(encounter, participants);
  return { world: world.id, action: String(action), encounter: "defence", step, attempt: encounter.attempts++, seed, objective: "hold off the invaders", participants,
    setup: { kind: "battle", attacker: "enemy", castle: false, rank: scale, commanders: { [character]: { generalship: measured(world, leader, scale).generalship }, enemy: { generalship: enemyGeneralship } },
      forces: [...forces, { owner: "enemy", side: "enemy", troops: men }] } };
}
/** A defence nobody plays: RP's dice (119E:1147), for the estate's master's generalship. */
function decideDefence(world: World, encounter: Encounter) {
  const request = nextDefence(world, encounter, () => true), { setup, participants } = request, men = encounter.beset!;
  if (setup.kind !== "battle") return;
  const troops = setup.forces.reduce((sum, f) => sum + (f.side === "enemy" ? 0 : f.troops), 0);
  const battle = troops ? heldOff({ generalship: head(world, encounter.people[0]).generalship, troops }, men, msRandom(request.seed)) : { won: false, kept: [0, men] };
  const forces = setup.forces.map(f => {
    const i = +(f.side === "enemy");
    return { ...f, lost: f.troops - Math.trunc(f.troops * battle.kept[i] / (i ? men : troops)) };
  });
  settleDefence(world, encounter, { ...request, winner: battle.won ? "travellers" : "enemy", forces,
    participants: participants.map(({ household, character }) => ({ household, character, fate: "survived", wounds: 0 })) }, true);
}
/**
 * Everybody loses the men he lost. A lost defence costs the estate land (119E:11D3), unless whoever commands leads his army off the field, which
 * disgraces him instead (119E:1304). Whoever commands learns from it, or by the dice its master. Each who helped has RP's thanks, won or lost (119E:13EA):
 * the honour of it, and the master owes him a third of the men he brought. (RP also moves a player's standing with the master by 10, 1568:06FC(0, master, −10),
 * whose sense is not settled yet: left out.)
 */
function settleDefence(world: World, encounter: Encounter, result: Parameters<typeof settle>[1], unseen = false): boolean {
  const { action, people, step, attempts } = encounter, men = encounter.beset!, [master] = people, leader = encounter.leader ?? master;
  const own = result.participants.find(p => p.household === leader);
  if (result.world !== world.id || result.action !== String(action) || result.encounter !== "defence" || result.step !== step || result.attempt !== attempts - 1 ||
      !own || world.households[leader].character !== own.character) return false;
  world.settled.push({ action, step, round: world.round, attempt: result.attempt, winner: result.winner, people: result.participants.map(({ character, fate, wounds }) => ({ character, fate, wounds })) });
  close(world, encounter);
  const won = result.winner === "travellers", fled = own.fate !== "survived" && own.fate !== "fell", brought = (h: string) => result.forces?.find(f => f.owner === h);
  for (const h of people) alter(world, h, c => bereft(c, lostIn(world, encounter, h, result)));
  if (fled) alter(world, leader, c => shamed(c, flightCost));
  else if (own.fate === "survived" && result.winner !== null) alter(world, unseen ? master : leader, c => commanded(c, won));
  const before = head(world, master).land;
  if (result.winner === "enemy" && !fled) alter(world, master, c => enriched(c, -besetLoss(men)));
  const land = before - head(world, master).land;
  tell(world, { kind: "defended", household: master, won: result.winner === null ? null : won, ...land && { land } });
  for (const h of people.slice(1)) {
    const honor = head(world, h).honor;
    shift(world, "debt", h, master, aidDebt({ ...measured(world, h, encounterScale(world, encounter)), troops: brought(h)?.troops ?? 0 }, men));
    alter(world, h, c => honored(c, helpHonor));
    tell(world, { kind: "defended", household: h, won: result.winner === null ? null : won, whom: person(world, master), honor: head(world, h).honor - honor, private: true });
  }
  if (own.fate === "fell") succeed(world, leader);
  return true;
}
/**
 * Whoever falls is dead, and whoever leaves is disgraced, as on the road. A commander who leads his army off the field is too, as in a raid. If they do
 * not win the request stays open, for them or another. If they do, the lord favours whoever led over his other samurai, and the others share in it (`questShare`).
 * `unseen`: decided by dice, which teach nobody anything.
 */
function settleQuest(world: World, encounter: Encounter, result: Parameters<typeof settle>[1], unseen = false): boolean {
  const { action, quest, people, stage, step, attempts } = encounter, leader = encounter.leader ?? people[0];
  // (if he who took it up is out of a melee, whoever came to help him has the honour of it)
  const fit = (h: string) => result.participants.find(p => p.household === h)?.fate === "survived";
  const household = stage === "melee" && !fit(leader) && result.winner === "travellers" ? people.find(fit) ?? leader : leader, own = result.participants.find(p => p.household === household);
  if (result.world !== world.id || result.action !== String(action) || result.encounter !== "request" || result.step !== step || result.attempt !== attempts - 1 ||
      !own || world.households[household].character !== own.character) return false;
  world.settled.push({ action, step, round: world.round, attempt: result.attempt, winner: result.winner, people: result.participants.map(({ character, fate, wounds }) => ({ character, fate, wounds })) });
  const won = result.winner === "travellers", { court } = world.requests!.find(r => r.quest === quest && takenBy(world, r) === people[0])!, others = people.filter(h => h !== household);
  const request = world.requests!.find(r => r.quest === quest && r.court === court)!;
  close(world, encounter);
  // (those who brought their men lose what they lost, and the honour of it is the commander's)
  if (stage === "battle") for (const h of others) {
    alter(world, h, c => bereft(c, lostIn(world, encounter, h, result)));
    if (won && own.fate === "survived") {
      const before = head(world, h);
      alter(world, h, c => questShare(c, quest === "castle"));
      const after = head(world, h);
      tell(world, { kind: "served", household: h, quest: quest!, end: "won", lent: true, honor: after.honor - before.honor, ...after.land !== before.land && { land: after.land - before.land } });
    } else tell(world, { kind: "served", household: h, quest: quest!, end: won ? null : result.winner ? "lost" : null, lent: true, private: !result.winner });
  }
  // (two swords in a melee: the other one fell, fled, or helped)
  else for (const h of others) {
    const { fate } = result.participants.find(p => p.household === h) ?? {};
    if (!fate) continue;
    if (fate === "survived") {
      const before = head(world, h).honor;
      if (won) alter(world, h, c => questShare(taught(c, duelLesson), false));
      tell(world, { kind: "served", household: h, quest: quest!, end: won ? "won" : null, lent: true, private: !won, ...won && { honor: head(world, h).honor - before } });
      continue;
    }
    tell(world, { kind: "served", household: h, quest: quest!, end: fate === "fell" ? "fell" : "fled" });
    if (fate === "fell") succeed(world, h);
    else alter(world, h, c => shamed(taught(c, -duelLesson), flightCost));
  }
  if (own.fate === "fell") {
    tell(world, { kind: "served", household, quest: quest!, end: "fell" });
    return succeed(world, household), true;
  }
  if (stage === "battle") alter(world, household, c => bereft(unseen ? c : commanded(c, won), lostIn(world, encounter, household, result)));
  else if (won && !unseen) alter(world, household, c => taught(c, duelLesson));
  if (own.fate !== "survived") {
    if (stage !== "battle") alter(world, household, c => taught(c, -duelLesson));
    alter(world, household, c => shamed(c, flightCost));
    return tell(world, { kind: "served", household, quest: quest!, end: "fled" }), true;
  }
  if (!won) return tell(world, { kind: "served", household, quest: quest!, end: stage === "battle" && result.winner ? "lost" : null, private: stage !== "battle" || !result.winner }), true;
  const before = head(world, household);
  alter(world, household, c => rewarded(c, quest!));
  const after = head(world, household);
  if (courtOf(world, household) === court) for (const peer of peers(world, household)) if (peer !== household) shift(world, "favor", household, peer, questFavor);
  world.requests = world.requests!.filter(r => r !== request);
  tell(world, { kind: "served", household, quest: quest!, end: "won", honor: after.honor - before.honor, ...after.land !== before.land && { land: after.land - before.land } });
  return true;
}
/**
 * Now and then the lord, or the daimyo, asks for a bold deed or a campaign, as long as he has none of that kind to be done. What nobody did in time is
 * forgotten. RP's chances are not known yet (see `questChance`).
 */
function petition(world: World) {
  const requests = world.requests ??= [], courts = [...new Set(peers(world).map(h => courtOf(world, h)))];
  for (const r of [...requests]) {
    if (world.round + 1 < r.until || takenBy(world, r)) continue;
    requests.splice(requests.indexOf(r), 1);
    if (courts.includes(r.court)) tell(world, { kind: "forgotten", household: courtier(world, r.court), quest: r.quest, ...r.court === "daimyo" && { daimyo: true } });
  }
  for (const court of courts) {
    const random = msRandom(characterSeed(world.seed, court + " request " + world.round));
    for (const errand of ["deed", "campaign"] as const) {
      if (requests.some(r => r.court === court && errandOf(r.quest) === errand)) continue;
      for (let i = 0; i < turns; i++) {
        if (random(64) >= questChance[errand]) continue;
        const all = errand === "deed" ? deeds : campaigns, quest = all[random(all.length)];
        requests.push({ court, quest, until: world.round + 1 + questRounds });
        tell(world, { kind: "asked", household: courtier(world, court), quest, ...court === "daimyo" && { daimyo: true } });
        break;
      }
    }
  }
}
const questRounds = 8;
const debtOf = (world: World, debtor: string, creditor: string) => world.ties.find(t => t.from === creditor && t.to === debtor)?.debt ?? 0;
/** Whoever attacks the other, neither owes him anything any more. */
function quits(world: World, a: string, b: string) {
  for (const t of world.ties) if ((t.from === a && t.to === b) || (t.from === b && t.to === a)) t.debt = 0;
}
/** What every challenge ends in (177D:1B15). */
function conclude(world: World, challenge: Challenge) {
  const { challenger, target } = challenge, owed = debtOf(world, challenger, target);
  if (owed > 0) alter(world, challenger, c => shamed(c, 2 * owed));
  quits(world, challenger, target);
  enterHolding(world, challenger);
  close(world, challenge);
}
/** What it did to him is for him alone to know. */
function alter(world: World, household: string, how: (c: Character) => Character) {
  const c = head(world, household), before = skillsOf(c);
  Object.assign(c, how(c));
  const changed = change(before, skillsOf(c));
  if (Object.keys(changed).length) tell(world, { kind: "changed", household, change: changed, private: true });
}
/**
 * Who would take over the house now: the heir, or else a kinsman. RP gives the place of a man without an heir to a stranger, rolled like this. Its player
 * waits until an heir is fifteen, and a rival's dies if he is younger. Here he begins at fifteen, with as little as RP gives a boy.
 * RP's share of the father's skills is nearly always less than what a kinsman has, whom RP's player never gets. So here an heir has the better
 * of both in everything, or a son would be a misfortune.
 */
function successor(world: World, household: string, anew = false): { id: string; character: Character } {
  const old = head(world, household), { advantage } = world.households[household], heir = heirOf(old);
  const id = household + "-" + (Object.values(world.characters).filter(c => c.household === household).length + 1);
  const random = msRandom(characterSeed(world.seed, id)), at = homeOf(world, household);
  // (a house begun anew is rolled as the first ones were)
  const rolled = favored(rollCharacter(born(world), random, anew), advantage!), c = great(world, household) ? promoted(rolled) : rolled;
  if (heir) {
    const his = inherit({ ...skillsOf(old), family: old.family }), best = Object.fromEntries(skills.map(s => [s, Math.max(his[s], c[s])])) as Skills;
    return { id, character: { ...best, name: heir.name, household, age: Math.max(150, heir.age), family: [], temperament: old.temperament, at } };
  }
  const taken = Object.values(world.characters).map(c => c.name), names = given.filter(n => !taken.includes(n)), free = names.length ? names : given.filter(n => n !== old.name);
  return { id, character: { name: free[random(free.length)], household, age: 150, ...c, family: [], at } };
}
/**
 * He takes the place of whoever fell, or left it to him alive. An heir has his father's debts and favour with the lord, as in RP, but his brothers and
 * sisters go their own ways. Nothing between a man without an heir and the others outlives him.
 */
function succeed(world: World, household: string, retires = false) {
  const old = head(world, household), { character, player } = world.households[household], heir = heirOf(old);
  // A player's man who dies without an heir ends his game: his house is dissolved, and the AI's takes its place under the name it had before him.
  const ends = !heir && !retires && player !== undefined, next = successor(world, household, ends), { id } = next;
  old.died = world.round;
  world.characters[id] = next.character;
  Object.values(world.offices).find(o => o.holder === character)!.holder = id;
  if (ends) {
    tell(world, { kind: "ended", household, player: world.players[player].name, house: world.households[household].name });
    restore(world, household);
    delete world.households[household].player;
    delete world.households[household].estate;
    delete world.households[household].plotted;
    delete world.households[household].schemed;
    delete world.players[player];
  }
  tell(world, { kind: retires ? "retired" : "succeeded", household, by: world.characters[id].name, ...heir && !retires && { heir: true } });
  world.households[household].character = id;
  const estate = world.households[household].estate;
  if (estate) estate.progress = zeroProgress();
  for (const b of world.brides) b.suitors = b.suitors.filter(h => h !== household);
  if (heir) return;
  world.ties = world.ties.filter(t => t.from !== household && t.to !== household);
}

/**
 * Against the lord, which RP's rivals never dare, or against another's estate (177D:3132), or by night into his house (1B28:0952, 177D:1B68, 177D:24E8).
 * Nobody there can take a side.
 */
function march(world: World, household: string, target: string, kind: War["kind"]) {
  const busy = [...new Set(world.affairs.flatMap(a => reserved(world, a)))], action = ++world.challenges;
  world.affairs.push({ kind, action, aggressor: household, target, leader: household, stage: "choose", attempts: 0, stands: {}, lent: {}, wounded: [], cast: [], ...busy.length && { busy } });
  // (nobody who walks in while a murder is under way learns anything)
  const war = warOf(world, action)!;
  const strangers = peers(world).filter(h => h !== household && h !== target && !mayHelp(world, war, h));
  if (byNight(kind) || strangers.length) war.busy = [...new Set([...busy, ...strangers])];
  // (RP's rivals try it on its player once each (DS:0604), and on one another again and again. Everyone has the player's place here.)
  const { plotted = [], player } = world.households[household];
  if (kind === "murder" && !player) world.households[household].plotted = [...plotted, target];
  if (kind === "kidnap" && !player) scheme(world, household, target);
  if (byNight(kind) && !inHouse(world, target)) war.absent = true;
  if (kind === "kidnap" && peers(world, household).includes(target)) shift(world, "favor", household, target, 18);
  if (kind === "usurpation") tell(world, { kind: "rose", household });
  if (kind === "raid") {
    // (as for an insult, RP does it for its player only)
    if (peers(world, household).includes(target)) shift(world, "favor", household, target, 30);
    tell(world, { kind: "raided", household, whom: person(world, target) });
    const lost = head(world, household).family.filter(r => r.held === target);
    if (lost.length) war.wronged = true;
    // (RP's rivals do this, and its player does not)
    if (lost.length && !world.households[target].player) {
      tell(world, { kind: "avenged", household, relatives: lost.map(kin), by: person(world, target) });
      alter(world, household, c => shamed(avenged(c, target), 0));
    }
  }
  muster(world, false, action);
}
/** Whether he has a part in the war. */
function partisan(war: War, household: string) {
  const { aggressor, target, leader, stands } = war;
  return household === aggressor || household === target || household === leader || (stands[household] ?? "away") !== "away";
}
/**
 * The AI's households stir for their rivals, and for their own lord, only.
 */
const concerns = (world: World, household: string, ...between: string[]) => between.some(h => peers(world, household).includes(h) || h === lordOf(world, household));
/**
 * Whether he could help one of them. The AI's households send men from wherever they are, unless they had a fight of their own when it began, and know nothing of
 * what is done by night. A player has to be there, at the gate or in the house, and with his men if it is a battle and no more. He may take either side, whoever
 * fights. Against a player the night attack (melee 0C) has one role for each side, which are taken.
 */
const mayHelp = (world: World, war: War, household: string): boolean => {
  const { kind, aggressor, target } = war;
  if (household === aggressor || household === target) return false;
  if (!world.households[household].player) return !war.busy?.includes(household) && !byNight(kind) && concerns(world, household, aggressor, target);
  return present(world, { gate: gateOf(world, target) }, household) && !world.affairs.some(a => a !== war && a.action !== war.action && engaged(world, a).includes(household)) &&
    (kind === "raid" ? brings(world, household) > 0 : kind === "usurpation" || !world.households[target].player);
};
/** The players who are there and have not said yet whom they help. */
export const unasked = (world: World, war = warOf(world)) => war?.stage !== "choose" ? []
  : peers(world).filter(h => mayHelp(world, war, h) && world.households[h].player && !war.stands[h]);
export function stand(world: World, household: string, stand: Stand, inPerson = false, action?: number) {
  const war = warOf(world, action)!;
  war.stands[household] = stand;
  if (inPerson && stand === "defense" && war.kind === "usurpation") war.inPerson = [...war.inPerson ?? [], household];
  muster(world, false, war.action);
}
function lend(world: World, war: War, household: string, stand: Exclude<Stand, "away">, men: number) {
  war.lent[household] = men;
  tell(world, { kind: "sided", household, stand, men, ...war.kind !== "usurpation" && { whom: person(world, war.target) } });
}
/** Begins the fight once every player has chosen. `late`: whoever has not stays out of it. The AI chooses for its households. */
export function muster(world: World, late = false, action?: number) {
  const war = warOf(world, action)!, { aggressor, target, stands } = war, missing = unasked(world, war);
  if (missing.length && !late) return;
  for (const household of missing) {
    stands[household] = "away";
    tell(world, { kind: "covered", household, war: true, private: true });
  }
  for (const household of peers(world)) {
    if (stands[household] ? stands[household] === "away" : !mayHelp(world, war, household)) continue;
    const c = head(world, household), debt = debtOf(world, household, aggressor) - debtOf(world, household, target);
    const side = stands[household] ??= takesSide(c, debt);
    if (side === "away" || byNight(war.kind)) continue;
    lend(world, war, household, side, world.households[household].player ? brings(world, household) : lends(c));
  }
  war.stage = byNight(war.kind) ? "melee" : "battle";
  // As with duels, nobody watches the AI's households fight among themselves.
  if (unseen(world, () => false, war.action)) decideUnseen(world, war.action);
}

/**
 * The next step of the war, with everybody who can have a part in it. Each army is led by its master, or if that is the lord or
 * an AI's household, by a player who helps him. The castle's program has two roles only: the usurper's, and an
 * ally's beside him or a defender's, who directs the guards or meets him with his own sword. A player always goes before an AI, and an ally before a defender, who
 * has had the army. The duel is the leader's and the lord's alone. A murder is the same without the army, in the house of
 * whoever is to die: an AI sleeps there among his guards, and a player wakes and meets the murderer himself. So are a kidnapping and a rescue, but that a player
 * who is not at home directs the guards he left there.
 */
function nextStep(world: World, war: War, ai: (player: string) => boolean): EncounterRequest {
  const { kind, action, aggressor, target, leader, stands, lent, wounded } = war, stage = war.stage as typeof warSteps[number];
  const human = (h: string) => !!world.households[h].player && !ai(world.households[h].player!);
  const taking = (household: string, side: string, part: Part): Participant => {
    const { name, character, player } = world.households[household];
    return { household, character, name: name + " " + world.characters[character].name, side, part,
      controller: human(household) ? { by: "human", player: player! } : { by: "ai" }, wounded: wounded.includes(household) };
  };
  const best = (skill: "generalship" | "swordsmanship") => (a: string, b: string) =>
    +human(b) - +human(a) || head(world, b)[skill] - head(world, a)[skill];
  // (an ally who leads now, since the one before him fell, is not his own helper)
  const side = (stand: Stand) => peers(world).filter(h => h !== leader && stands[h] === stand);
  const scale = scaleOf(world, war), step = warSteps.indexOf(stage), seed = stepSeed(world.seed, action, step);
  let participants: Participant[], setup: EncounterRequest["setup"];
  if (stage === "battle") {
    const armies = ([["assault", aggressor], ["defense", target]] as const).map(([stand, master]) => {
      // (who came without his men waits for the way into the castle)
      const helpers = side(stand).filter(h => lent[h]).sort(best("generalship")), [first] = helpers;
      // (a player whom the AI stands in for gives the army to a player who is there)
      const commander = first && human(first) && !human(master) ? first : master;
      // (the lord himself stays in his castle)
      const others = [master, ...helpers].filter(h => h !== commander && (kind !== "usurpation" || h !== target));
      return { commander, people: [taking(commander, stand, "commander"), ...others.map(h => taking(h, stand, "ally"))] };
    });
    war.commanders = [armies[0].commander, armies[1].commander];
    participants = armies.flatMap(a => a.people);
    setup = { kind: "battle", attacker: "assault", castle: true, rank: scale,
      commanders: Object.fromEntries(war.commanders.map(h => [world.households[h].character, { generalship: measured(world, h, scale).generalship }])),
      forces: [{ owner: aggressor, side: "assault", troops: menIn(world, aggressor, head(world, aggressor).troops, scale) }, { owner: target, side: "defense", troops: menIn(world, target, head(world, target).troops, scale) },
        ...(["assault", "defense"] as const).flatMap(s => side(s).map(h => ({ owner: h, side: s, troops: menIn(world, h, lent[h], scale) })))].filter(f => f.troops) };
  } else if (stage === "melee" && byNight(kind) && world.households[target].player && !war.absent) {
    participants = [taking(leader, "assault", "intruder"), taking(target, "defense", "owner")];
    setup = { kind: "melee", mission: kind === "murder" ? 0x0c : 0x0d, difficulty: 1 };
  } else if (stage === "melee") {
    const [ally] = side("assault").sort(best("swordsmanship")), defenders = side("defense").filter(human);
    // (a lord who is a player directs his guards himself, unless somebody stands in the way for him)
    if (human(target)) defenders.unshift(target);
    const [champion] = defenders.filter(h => war.inPerson?.includes(h)).sort(best("swordsmanship")), [director] = human(target) ? [target] : defenders.sort(best("generalship"));
    participants = [taking(leader, "assault", "intruder"), ...ally && (human(ally) || !director) ? [taking(ally, "assault", "intruder")]
      : champion ? [taking(champion, "defense", "defender")] : director ? [taking(director, "defense", "guards")] : []];
    setup = { kind: "melee", mission: { murder: 1, kidnap: 8, rescue: 7, usurpation: 5, raid: 5 }[kind], difficulty: 1, ...!war.absent && { lord: world.households[target].character } };
  } else {
    participants = [taking(leader, "assault", "fighter"), taking(target, "defense", "fighter")];
    setup = { kind: "duel", background: 2, fighters: Object.fromEntries(participants.map(({ character }) => {
      const { swordsmanship, temperament } = measured(world, world.characters[character].household, scale);
      return [character, { swordsmanship, temperament }];
    })) };
  }
  castIn(war, participants);
  return { world: world.id, action: String(action), encounter: kind, step, attempt: war.attempts++, seed, participants, setup,
    objective: { usurpation: "take the lord's place", raid: "cut down his men", murder: "kill him in his house", kidnap: "carry off one of his family", rescue: "bring home one of his own family" }[kind], ...byNight(kind) && { secret: true } };
}

/** What somebody who came to a fight that is under way can do there, or why he cannot do anything. */
export function joinable(world: World, household: string): { affair: War | Encounter; sides: Entry[] } | { affair: War | Encounter; why: "men" | "full" | "spent" } | undefined {
  if (world.over || !world.households[household].player || busy(world, household)) return undefined;
  let barred: ReturnType<typeof joinable>;
  for (const affair of world.affairs) {
    if (affair.kind === "challenge" || affair.kind === "bargain" || affair.stage === "choose") continue;
    const spot = spotOf(world, affair);
    if (!spot || !present(world, spot, household) || (isWar(affair) ? affair.stands[household] === "away" : affair.declined?.includes(household))) continue;
    const { stage } = affair, road = !isWar(affair) && !affair.quest && affair.beset === undefined;
    const why = stage === "duel" ? "full" : stage === "battle" ? brings(world, household) ? undefined : "men" : (affair.parts ?? 2) > 1 ? "full"
      : road && travels(head(world, household), planning(world)).fights >= mostFights ? "spent" : undefined;
    // (a duel is for the two of them, and nothing to be told about)
    if (why) { if (stage !== "duel") barred ??= { affair, why }; }
    else return { affair, sides: !isWar(affair) ? ["assault"] : stage === "battle" ? ["assault", "defense"]
      : ["assault", "defense", ...affair.kind === "usurpation" ? ["person" as const] : []] };
  }
  return barred;
}
/** The side somebody comes in on. `person`: the defenders', with his own sword. In a fight with strangers there is only one, the first. */
export type Entry = "assault" | "defense" | "person";
/**
 * He joins it as it is: with his men in a battle, or as the second samurai of a melee, or in charge of the castle's guards. `leaderless`: the side whose army the AI
 * leads has none but him to lead it. What he brings and does is for the fight's room to put into it, and counts if it has to begin anew.
 */
export function join(world: World, household: string, action: number, side: Entry, leaderless = false): { participant: Participant; force?: Force } | false {
  const open = joinable(world, household);
  if (!open || open.affair.action !== action || !("sides" in open) || !open.sides.includes(side)) return false;
  const { affair } = open, { stage } = affair, { name, character, player } = world.households[household], men = brings(world, household);
  const participant: Participant = { household, character, name: name + " " + head(world, household).name, side: "travellers", part: stage === "battle" ? leaderless ? "commander" : "ally" : "fighter", controller: { by: "human", player: player! } };
  affair.cast.push(household);
  affair.parts = (affair.parts ?? 1) + 1;
  if (!isWar(affair)) {
    if (!affair.quest && affair.beset === undefined) enlist(world, affair, household);
    else {
      affair.people.push(household);
      affair.gains[household] = 0;
      if (affair.beset !== undefined) tell(world, { kind: "aiding", household, whom: person(world, affair.people[0]) });
    }
    if (stage !== "battle") return { participant };
    if (leaderless) affair.leader = household;
    return { participant, force: force(world, affair, household) };
  }
  const stand = side === "assault" ? "assault" : "defense";
  affair.stands[household] = participant.side = stand;
  if (stage === "battle") {
    lend(world, affair, household, stand, men);
    if (leaderless) affair.commanders![+(stand === "defense")] = household;
    return { participant, force: { owner: household, side: stand, troops: menIn(world, household, men, scaleOf(world, affair)) } };
  }
  if (side === "person") affair.inPerson = [...affair.inPerson ?? [], household];
  participant.part = side === "assault" ? "intruder" : side === "person" ? "defender" : "guards";
  return { participant };
}
/** He has come to it, and only looks on. */
export function decline(world: World, household: string, action: number) {
  const affair = affairOf(world, action);
  if (!affair || affair.kind === "challenge" || affair.kind === "bargain" || busy(world, household)) return false;
  if (isWar(affair)) affair.stands[household] = "away";
  else affair.declined = [...affair.declined ?? [], household];
}

function decideStep(world: World, war: War) {
  const request = nextStep(world, war, () => true), { setup, participants } = request, { kind, leader, target, stage } = war, random = msRandom(request.seed);
  const [first, second] = participants.filter(p => p.part !== "ally").map(p => measured(world, p.household, scaleOf(world, war))), fell: string[] = [], caught: string[] = [];
  let won: boolean, forces: EncounterResult["forces"];
  if (setup.kind === "battle") {
    const men = (side: string) => setup.forces.reduce((sum, f) => sum + (f.side === side ? f.troops : 0), 0), troops = [men("assault"), men("defense")];
    const battle = battleUnseen([{ ...first, troops: troops[0] }, { ...second, troops: troops[1] }], random);
    won = battle.won;
    forces = setup.forces.map(f => {
      const i = +(f.side === "defense");
      return { ...f, lost: f.troops - Math.trunc(f.troops * battle.kept[i] / troops[i]) };
    });
  } else if (abducts(kind) && stage === "melee") {
    // (RP's rivals are never killed at it, and those who live there do not come to harm)
    const thief = world.characters[world.households[leader].character];
    won = challengerWins(thief, war.absent ? { ...thief, swordsmanship: guarded } : world.characters[world.households[target].character], random);
    if (!won) caught.push(...participants.filter(p => p.side === "assault").map(p => p.character));
  } else if (kind === "murder") {
    // (one roll for all of it, the duel included)
    const killer = world.households[leader].character, victim = world.households[target].character;
    won = challengerWins(measured(world, leader, scaleOf(world, war)), measured(world, target, scaleOf(world, war)), random);
    fell.push(won ? victim : killer);
    if (!participants.some(p => p.character === victim)) participants.push({ household: target, character: victim, side: "defense", part: "owner", controller: { by: "ai" } });
  } else if (setup.kind === "melee") {
    for (const { character } of participants) if (!daredUnseen(world.characters[character], random)) fell.push(character);
    won = fell.length < participants.length;
  } else {
    won = challengerWins(first, second, random);
    fell.push(participants[+won].character);
  }
  settleStep(world, war, { ...request, winner: won ? "assault" : "defense", forces,
    participants: participants.map(({ household, character }) => ({ household, character, fate: fell.includes(character) ? "fell" : caught.includes(character) ? "surrendered" : "survived", wounds: 0 })) }, true);
}

/** `unseen`: decided by dice, which teach nobody anything where RP's do not. */
function settleStep(world: World, war: War, result: Parameters<typeof settle>[1], unseen = false): boolean {
  const { action, stands, lent, stage, attempts, leader } = war;
  if (stage === "choose" || result.world !== world.id || result.action !== String(action) || result.encounter !== war.kind ||
      result.step !== warSteps.indexOf(stage) || result.attempt !== attempts - 1) return false;
  let people = result.participants;
  const won = result.winner === "assault";
  if (people.some(p => world.households[p.household]?.character !== p.character) || !people.some(p => p.household === leader)) return false;
  world.settled.push({ action, step: result.step, round: world.round, attempt: result.attempt, winner: result.winner,
    people: people.map(({ character, fate, wounds }) => ({ character, fate, wounds })) });
  const fell = people.filter(p => p.fate === "fell").map(p => p.household), dead = fell.includes(leader);
  const lives = (household: string) => people.some(p => p.household === household && p.fate === "survived");
  const advance = (stage: typeof warSteps[number]) => Object.assign(war, { stage, attempts: 0, cast: [] });

  // An ally who gives himself up is out of it, and the others try again without him, as they are by now. So is a defender who fights
  // himself. If nobody is left to try, it ends as if he had not been there.
  const gaveUp = stage === "melee" && people.find(p => p.household !== leader && p.fate === "surrendered" &&
    (stands[p.household] === "assault" || war.inPerson?.includes(p.household)));
  if (gaveUp) {
    stands[gaveUp.household] = "away";
    alter(world, gaveUp.household, c => shamed(c, flightCost));
    people = people.filter(p => p !== gaveUp);
    const next = dead ? peers(world).find(h => h !== leader && stands[h] === "assault") : leader;
    if (next) {
      if (dead) {
        if (byNight(war.kind)) tell(world, { kind: "foiled", household: war.target, by: [person(world, leader)], ...abducts(war.kind) && { night: war.kind } });
        else tell(world, { kind: "stormed", household: leader, stage, won: false, fell: [person(world, leader)] });
        succeed(world, leader);
        stands[leader] = "away";
        war.leader = next;
      }
      war.wounded = people.filter(p => p.wounds > 0 && p.fate === "survived").map(p => p.household);
      war.cast = [];
      // (this attempt is over, though its step is not)
      war.attempts++;
      return true;
    }
    result = { ...result, participants: people };
  }
  if (byNight(war.kind)) {
    if (war.kind === "murder") settleMurder(world, war, result, unseen);
    else settleAbduction(world, war, war.kind, result);
    return true;
  }
  if (war.kind === "usurpation") tell(world, { kind: "stormed", household: leader, stage, won, fell: fell.filter(h => h !== war.target).map(h => person(world, h)) });
  if (stage === "battle") {
    // (the losses of RP's lords change nothing, as there. Nobody loses more than he lent, though his men were rounded up to a lord's measure,
    // not even whoever leads the army for an AI)
    const scale = scaleOf(world, war);
    for (const household of peers(world)) {
      const lost = result.forces?.find(f => f.owner === household)?.lost ?? 0, led = war.commanders!.indexOf(household);
      alter(world, household, c => bereft(led >= 0 ? commanded(c, result.winner === ["assault", "defense"][led]) : c, Math.min(menLost(world, household, lost, scale), household !== war.aggressor && household !== war.target ? lent[household] ?? 0 : Infinity)));
    }
    if (war.kind !== "usurpation") {
      endRaid(world, war, result);
      return true;
    }
    if (won) advance("melee");
    else fail(world, war, false);
    return true;
  }
  for (const household of fell) if (household !== war.target) {
    succeed(world, household);
    if (household !== leader) stands[household] = "away";
  }
  if (stage === "melee") {
    war.wounded = people.filter(p => p.wounds > 0 && p.fate === "survived").map(p => p.household);
    const next = [leader, ...peers(world).filter(h => stands[h] === "assault")].find(lives);
    if (!won || !next) fail(world, war, dead);
    else {
      war.leader = next;
      advance("duel");
    }
    return true;
  }
  if (won || fell.includes(war.target)) reignEnds(world, war, dead ? undefined : leader);
  else fail(world, war, dead);
  return true;
}
/** Nothing but the men is won or lost. Whoever was helped owes for it, and whoever led an army off the field is disgraced. */
function endRaid(world: World, war: War, { winner, participants }: Parameters<typeof settle>[1]) {
  const { aggressor, target, stands, lent, commanders } = war;
  tell(world, { kind: "fought", household: aggressor, whom: person(world, target), won: winner === null ? null : winner === "assault" });
  for (const { household, fate } of participants) if (commanders!.includes(household) && fate !== "survived") alter(world, household, c => shamed(c, flightCost));
  const owed = debtOf(world, aggressor, target);
  // (the lord finds it just, if the other is without honour and kept somebody of his family)
  const justified = !!war.wronged && head(world, target).honor <= dishonored;
  alter(world, aggressor, c => raided(c, owed, justified));
  quits(world, aggressor, target);
  // Whoever wins gets those of his family back whom the other holds (177D:2A8E): the raider only from a player, who does not kill them.
  if (winner) for (const r of head(world, winner === "assault" ? aggressor : target).family.filter(r => r.held === (winner === "assault" ? target : aggressor)))
    bringHome(world, winner === "assault" ? aggressor : target, r, "won");
  for (const household of peers(world)) {
    const side = stands[household] ?? "away";
    if (side === "away") continue;
    shift(world, "debt", household, side === "assault" ? aggressor : target, debtFor(lent[household]));
    if (side === "defense") alter(world, household, c => honored(c, helpHonor));
  }
  enterHolding(world, aggressor);
  close(world, war);
}
/**
 * A step of a murder (1B28:0952, and 119E:148E for whoever wakes to one). The dead man's house goes on without knowing who did it.
 * A murderer who falls is known to all. One who leaves in time goes free, but not if he gives himself up, nor from the lord's castle, where
 * RP ends the game for whoever runs away. The lord's death brings the ordinary succession, whoever killed him.
 */
function settleMurder(world: World, war: War, result: Parameters<typeof settle>[1], unseen: boolean) {
  const { aggressor, leader, target, stands, stage } = war, people = result.participants, won = result.winner === "assault";
  const fate = (household: string) => people.find(p => p.household === household)?.fate;
  const gang = [leader, ...peers(world).filter(h => h !== leader && stands[h] === "assault")], regicide = endsReign(world, war);
  const caught = (h: string) => fate(h) === "fell" || fate(h) === "surrendered" || (regicide && fate(h) === "withdrew");
  const guards = people.find(p => p.household !== target && stands[p.household] === "defense");
  // (whom the program kills in his sleep is none of the participants)
  const killed = fate(target) === "fell" || (stage === "melee" && won && !fate(target) && !result.duel && guards?.fate !== "surrendered");
  // As in RP, each fight teaches whoever lives through it.
  if (!unseen) for (const p of people) if (p !== guards && p.fate !== "fell" && !(gang.includes(p.household) && caught(p.household)) && peers(world).includes(p.household))
    alter(world, p.household, c => taught(c, result.winner === (gang.includes(p.household) ? "assault" : "defense") ? duelLesson : -duelLesson));
  const left = gang.filter(h => !caught(h));
  if (stage === "melee" && won && !killed && !fate(target) && left.length) {
    const lost = gang.filter(caught);
    if (lost.length) tell(world, { kind: "foiled", household: target, by: lost.map(h => person(world, h)) });
    for (const household of lost) {
      succeed(world, household);
      stands[household] = "away";
    }
    war.wounded = people.filter(p => p.wounds > 0 && p.fate === "survived").map(p => p.household);
    Object.assign(war, { leader: left[0], stage: "duel", attempts: 0, cast: [] });
    return;
  }
  const by = gang.map(h => person(world, h)), dead = gang.filter(caught), victim = person(world, target), met = !!fate(target) && !!world.households[target].player;
  if (killed) {
    tell(world, { kind: "murdered", household: target });
    if (met) tell(world, { kind: "murdered", household: target, by: by[0], private: true });
    for (const household of left) alter(world, household, c => shamed(c, murderShame));
  }
  if (dead.length) tell(world, { kind: "foiled", household: target, by: by.filter(p => dead.includes(p.household)) });
  if (!killed) {
    for (const household of left) tell(world, { kind: "crept", household, whom: victim, private: true });
    if (met && !dead.length) tell(world, { kind: "crept", household: target, whom: by[0], victim: true, private: true });
    if (fate(target) === "withdrew" || fate(target) === "surrendered") alter(world, target, c => shamed(c, flightCost));
    if (dead.length) for (const household of peers(world)) if (stands[household] === "defense") alter(world, household, c => honored(c, helpHonor));
  }
  enterHolding(world, aggressor);
  for (const household of dead) succeed(world, household);
  if (killed && regicide) return reignEnds(world, war);
  if (killed) succeed(world, target);
  close(world, war);
}
/**
 * A step of a kidnapping (177D:1B68) or a rescue (177D:24E8). Whoever falls in there is dead, as everywhere here. One who gives himself up is let go
 * for land, and one who leaves without a hostage is ashamed. If the master of the house dies in his duel his family is left in peace, as in RP, but a
 * hostage he kept goes home.
 */
function settleAbduction(world: World, war: War, kind: Abduction, result: Parameters<typeof settle>[1]) {
  const { aggressor, leader, target, stands, stage } = war, people = result.participants, won = result.winner === "assault";
  const fate = (household: string) => people.find(p => p.household === household)?.fate;
  const gang = [leader, ...peers(world).filter(h => h !== leader && stands[h] === "assault")], caught = (h: string) => fate(h) === "fell" || fate(h) === "surrendered";
  // (the guards' director who gives up, gives up for the guards only)
  const met = !war.absent && !!fate(target), killed = met && fate(target) === "fell", left = gang.filter(h => !caught(h));
  const fallen = gang.filter(h => fate(h) === "fell"), names = fallen.map(h => person(world, h));
  if (fallen.length) tell(world, { kind: "foiled", household: target, by: names, night: kind });
  for (const household of gang.filter(h => fate(h) === "surrendered")) ransomed(world, household, target, kind, stepSeed(world.seed, war.action, result.step));
  for (const household of fallen) succeed(world, household);
  for (const household of gang.filter(caught)) stands[household] = "away";
  if (stage === "melee" && won && result.duel && left.length) {
    war.wounded = people.filter(p => p.wounds > 0 && p.fate === "survived").map(p => p.household);
    Object.assign(war, { leader: left[0], stage: "duel", attempts: 0, cast: [] });
    return;
  }
  const success = won && left.length > 0 && !(kind === "kidnap" && killed), relative = success ? prey(world, aggressor, target, kind) : undefined;
  if (relative && kind === "rescue") bringHome(world, aggressor, relative, "rescued");
  else if (relative) {
    const news = { kind: "kidnapped" as const, relative: kin(relative), by: person(world, aggressor), private: true };
    tell(world, { ...news, household: target }, { ...news, household: aggressor, whose: person(world, target) });
    alter(world, target, c => moved(c, relative, aggressor));
  }
  if (!success) {
    // (nobody is ashamed of a duel he won, or that nobody won)
    if (!killed) for (const household of left) if (stage === "melee" || fate(household) === "withdrew") {
      tell(world, { kind: "crept", household, whom: person(world, target), night: kind, private: true });
      alter(world, household, c => shamed(c, kind === "kidnap" ? kidnapShame(c, false) : flightCost));
    }
    if (met && !killed && !fallen.length) tell(world, { kind: "crept", household: target, whom: person(world, leader), victim: true, night: kind, private: true });
    for (const household of peers(world)) if (stands[household] === "defense") alter(world, household, c => honored(c, helpHonor));
  }
  if (met && !killed) {
    if (fate(target) === "withdrew" || fate(target) === "surrendered") alter(world, target, c => shamed(c, flightCost));
    else if (stage === "duel" && result.winner === "defense") alter(world, target, c => taught(c, duelLesson));
  }
  if (killed) {
    tell(world, { kind: "murdered", household: target });
    tell(world, { kind: "murdered", household: target, by: person(world, leader), private: true });
    succeed(world, target);
  }
  enterHolding(world, aggressor);
  close(world, war);
}
/** He is caught in the house by night, and let go for some of his land. A kidnapper loses the family's debts too, and owes it for what he meant to do. */
function ransomed(world: World, household: string, target: string, kind: Abduction, seed: number) {
  const random = msRandom(characterSeed(seed, household)), land = ransom(head(world, household), kind === "rescue", random);
  for (const [h, whose] of [[household, target], [target, household]]) tell(world, { kind: "ransomed", household: h, whom: person(world, whose), land, night: kind, ...h === target && { victim: true }, private: true });
  alter(world, household, c => {
    const poorer = paid(c, land);
    return kind === "kidnap" ? shamed(poorer, kidnapShame(poorer, true)) : poorer;
  });
  alter(world, target, c => enriched(c, land));
  if (kind === "rescue") return;
  const owed = world.ties.find(t => t.from === household && t.to === target);
  if (owed) owed.debt = 0;
  shift(world, "debt", target, household, kidnapDebt);
}
/** A hostage is back with his family. */
function bringHome(world: World, household: string, relative: Relative, how: (News & { kind: "freed" })["how"]) {
  const from = relative.held!, news = { kind: "freed" as const, relative: kin(relative), from: person(world, from), how, private: true };
  tell(world, { ...news, household }, { ...news, household: from, whose: person(world, household) });
  alter(world, household, c => moved(c, relative));
}
/** The castle stands. Whoever led the assault dies, and whoever followed him is disgraced. `dead`: he already is. */
function fail(world: World, war: War, dead: boolean) {
  const { leader, stands } = war;
  if (!dead) {
    tell(world, { kind: "executed", household: leader });
    succeed(world, leader);
  }
  for (const household of peers(world)) if (household !== leader) {
    if (stands[household] === "assault") alter(world, household, c => shamed(c, flightCost));
    if (stands[household] === "defense") alter(world, household, c => honored(c, helpHonor));
  }
  close(world, war);
}
/** The lord is dead, and so is whoever of his house defended him badly. Without a `victor` the first of his samurai succeeds him. */
function reignEnds(world: World, war: War, victor?: string) {
  const { stands, lent, target } = war;
  head(world, target).died = world.round;
  if (victor) {
    for (const household of peers(world)) if (household !== victor && stands[household] === "assault") shift(world, "debt", household, victor, debtFor(lent[household]));
    tell(world, { kind: "usurped", household: victor });
  } else if (war.kind !== "murder") tell(world, { kind: "died", household: target });
  close(world, war);
  const heir = victor ?? firstOf(world, target);
  if (!victor) tell(world, { kind: "inherited", household: heir });
  if (world.tier === 1 && world.households[heir].player) ascend(world, heir, target);
  else replace(world, heir, target);
}
/** The first in rank of a lord's samurai. */
function firstOf(world: World, lord: string) {
  const his = peers(world).filter(h => h !== lord && lordOf(world, h) === lord);
  return his[assess(heads(world, his), reignOf(world, lord), tiesOf(world, his)).findIndex(r => r.rank === 1)];
}
/** No lord favours one man over another whom he does not have, and nobody keeps a hostage from somebody he no longer competes with. */
function forget(world: World) {
  for (const household of Object.keys(world.households)) for (const r of [...head(world, household).family])
    if (r.held && !rivals(world, household, r.held)) bringHome(world, household, r, "sent");
  for (const t of world.ties) if (t.favor && !(officeOf(world, t.from) && peers(world, t.from).includes(t.to))) t.favor = 0;
}
/** Whatever they had in mind, they begin anew from their homes. */
function settleIn(world: World, household: string) {
  const c = head(world, household);
  enterHolding(world, household);
  delete c.after;
  delete world.orders[household];
  if (world.resolving) world.resolving.left = world.resolving.left.filter(h => h !== household);
}
/**
 * One of a lord's samurai takes his place, and a kinsman of the lord gets the estate that is free now. (RP brings in a stranger.)
 * While nobody plays the lords, he has what all of them have.
 */
function replace(world: World, riser: string, lord: string) {
  const up = officeOf(world, riser), down = officeOf(world, lord), c = head(world, riser);
  // (his heir will be a samurai. A riser whom nobody plays is as grand as RP's lords, and his family is heard of no more.)
  if (world.tier === 2) Object.assign(head(world, lord), fromBelow(head(world, lord)));
  else c.family = [];
  [up.holder, down.holder] = [down.holder, up.holder];
  world.holdings[down.seat].household = riser;
  world.holdings[up.seat].household = lord;
  Object.assign(c, world.tier === 2 ? promoted(c, true) : everything);
  if (world.tier === 1) down.began = world.round - shortened;
  // (the lords of the beginning are known for nothing in particular)
  world.households[lord].advantage ??= advantages[msRandom(characterSeed(world.seed, lord))(advantages.length)];
  succeed(world, lord);
  tell(world, { kind: "reduced", household: lord });
  for (const h of [riser, lord]) settleIn(world, h);
  forget(world);
}
/**
 * A player has become lord, and all the players rise with him: the best four households get the province's castles, the players' before the
 * AI's, and the others serve them. `lord`: whose castle the first one has. The old lords leave the province. Names, ages, debts
 * and the order of their strength stay. The daimyo, whom the first of them will succeed, reigns from now on as long as a lord did.
 */
function ascend(world: World, first: string, lord: string) {
  const { households, holdings } = world, samurai = peers(world), worth = (h: string) => score(head(world, h));
  const order = [first, ...samurai.filter(h => h !== first).sort((a, b) => +!!households[b].player - +!!households[a].player || worth(b) - worth(a))];
  const won = Object.keys(world.offices).find(id => world.offices[id] === officeOf(world, lord))!, ids = [won, ...castleGates.filter(id => id !== won)];
  const seats = samurai.map(h => [h, homeOf(world, h)] as const), homes = Object.fromEntries(seats), { name } = holdings[world.offices[won].seat];
  const offices: World["offices"] = {}, lands: World["holdings"] = {}, { province } = world;
  order.forEach((household, i) => {
    const holder = households[household].character;
    if (i < mostLords) {
      const seat = castleSeats[castleGates.indexOf(ids[i])];
      offices[ids[i]] = { title: "lord", clan: "clan", holder, seat, began: world.round };
      lands[seat] = { name: i ? households[household].name + " Castle" : name, kind: "castle", province, household, gate: ids[i] };
      Object.assign(world.characters[holder], promoted(world.characters[holder], !i));
    } else {
      const under = ids[Math.floor(i / 4) - 1], seat = homes[household];
      offices["samurai-" + household] = { title: "samurai", clan: "clan", holder, seat, under };
      lands[seat] = { name: households[household].name + " Estate", kind: "estate", province, household, gate: under };
    }
  });
  Object.assign(world, { tier: 2, offices, holdings: lands, orders: {}, affairs: [], brides: [] });
  for (const household of order) settleIn(world, household);
  if (world.resolving) world.resolving = { orders: {}, left: [] };
  forget(world);
  order.forEach((household, i) => tell(world, i < mostLords ? { kind: "ascended", household, seat: lands[homeOf(world, household)].name }
    : { kind: "serves", household, whom: person(world, lordOf(world, household)) }));
}

/** The office whose samurai compete for a bride, or the daimyo's for the lords. */
const courtOf = (world: World, household: string) => officeOf(world, household).under ?? "daimyo";
const canWed = (world: World, household: string, { dowry }: Pick<Bride, "dowry">) => {
  const c = head(world, household);
  return c.land > dowry && !c.family.some(r => r.kind === "wife");
};
/** How long a bride is to be had: RP's fifteen turns. */
const courting = Math.ceil(15 / turns);
/**
 * Weddings, brides and births at the end of a round (23F7:0000, 119E:16FE). The first in rank of those who asked for a bride in it gets her. The AI's
 * samurai come forward when a player does, and otherwise only in her last round. In RP half of all brides have to be rescued on the way: not yet here.
 */
function homeLife(world: World) {
  const courts = [...new Set(peers(world).map(h => courtOf(world, h)))];
  for (const court of courts) {
    const all = peers(world).filter(h => courtOf(world, h) === court), random = msRandom(characterSeed(world.seed, court + " bride " + world.round));
    const bride = world.brides.find(b => b.court === court), ai = (h: string) => !world.households[h].player;
    if (bride) {
      const free = all.filter(h => canWed(world, h, bride)), asked = free.filter(h => bride.suitors.includes(h)), last = world.round + 1 >= bride.until;
      const rolls = all.map(() => random(128)), roll = (h: string) => rolls[all.indexOf(h)];
      const ranks = assess(heads(world, all), reignOf(world, all[0]), tiesOf(world, all)).map(r => r.rank), rank = (h: string) => ranks[all.indexOf(h)];
      const come = asked.length ? free.filter(h => asked.includes(h) || (ai(h) && roll(h) <= tempted(head(world, h), bride.honor)))
        : last ? free.filter(h => ai(h) && roll(h) <= matched(head(world, h), Math.floor(head(world, h).age / 10), bride.honor)) : [];
      const [groom] = come.sort((a, b) => rank(a) - rank(b));
      if (groom) {
        const c = head(world, groom), wife: Relative = { name: women[random(women.length)], kind: "wife", age: 10 * Math.min(15 + random(26), Math.floor(c.age / 10)) };
        Object.assign(c, wedded(c, bride, wife));
        tell(world, { kind: "wed", household: groom, dowry: bride.dowry });
        for (const h of asked) if (h !== groom) tell(world, { kind: "jilted", household: h, by: person(world, groom), private: true });
      }
      bride.suitors = [];
      if (groom || last) world.brides = world.brides.filter(b => b !== bride);
      continue;
    }
    for (let i = 0; i < turns && !world.brides.some(b => b.court === court); i++) {
      if (random(64) >= 4) continue;
      const honor = 16 * random(6) + 20, dowry = honor >> 2;
      if (!all.some(h => canWed(world, h, { dowry }))) continue;
      world.brides.push({ court, honor, dowry, until: world.round + 1 + courting, suitors: [] });
      tell(world, { kind: "bride", household: court === "daimyo" ? all[0] : lordOf(world, all[0]), ...court === "daimyo" && { daimyo: true } });
    }
  }
  for (const household of peers(world)) {
    // (a stream of his own: RP has children come to all houses at once)
    const random = msRandom(characterSeed(world.seed, household + " child " + world.round));
    for (let i = 0; i < turns; i++) {
      const c = head(world, household);
      if (random(64) >= 6 || !fertile(c)) continue;
      const son = (c.family.length === 3 && !heirOf(c)) || random(2) === 0, all = son ? [...given, ...moreGiven] : women;
      const names = all.filter(n => n !== c.name && !c.family.some(r => r.name === n)), heir = son && !heirOf(c);
      const child: Relative = { name: names[random(names.length)], kind: son ? "son" : "daughter", age: 100, ...heir && { heir: true } };
      Object.assign(c, blessed(c, child));
      tell(world, { kind: "born", household, child: child.name, son, ...heir && { heir: true } });
    }
  }
}

/** The round is over. */
function pass(world: World) {
  homeLife(world);
  petition(world);
  invade(world);
  const lasted = castles(world).map(o => reignSince(world, o.began)), playing = new Set(peers(world));
  delete world.resolving;
  for (let i = 0; i < turns; i++) for (const c of Object.values(world.characters)) {
    if (c.died !== undefined) continue;
    c.age++;
    for (const r of c.family) r.age++;
    if (playing.has(c.household)) Object.assign(c, grow(c, c.age));
  }
  world.round++;
  if (world.clock) world.clock.elapsed = 0;
  if (world.tier === 2) {
    const now = reignOf(world), [household] = lords(world);
    if (now === lasted[0]) return;
    if (now === reignLength - 6) tell(world, { kind: "ill", household, daimyo: true });
    if (now === reignLength - 3) tell(world, { kind: "worse", household, daimyo: true });
    if (now < reignLength) return;
    // Until there are provinces to rule (milestone 5) this is the end.
    const all = lords(world), first = all[assess(heads(world, all), now, tiesOf(world, all)).findIndex(r => r.rank === 1)];
    tell(world, { kind: "died", household, daimyo: true }, { kind: "daimyo", household: first });
    world.victor = first;
    world.over = true;
    return;
  }
  const dying: string[] = [];
  castles(world).forEach((office, i) => {
    const now = reignSince(world, office.began), { household } = world.characters[office.holder];
    if (now === lasted[i]) return;
    if (now === reignLength - 6) tell(world, { kind: "ill", household });
    if (now === reignLength - 3) tell(world, { kind: "worse", household });
    if (now < reignLength) return;
    tell(world, { kind: "died", household });
    dying.push(household);
  });
  const heirs = dying.map(lord => ({ lord, heir: firstOf(world, lord) }));
  // (if players succeed several lords at once, the best of them comes first)
  const [best] = heirs.filter(({ heir }) => world.households[heir].player).sort((a, b) => score(head(world, b.heir)) - score(head(world, a.heir)));
  for (const { lord, heir } of heirs) {
    head(world, lord).died = world.round;
    tell(world, { kind: "inherited", household: heir });
    if (!best) replace(world, heir, lord);
  }
  if (best) ascend(world, best.heir, best.lord);
}

const skills = ["honor", "troops", "swordsmanship", "generalship", "land"] as const;
const skillsOf = (c: Character) => Object.fromEntries(skills.map(s => [s, c[s]])) as Skills;
function change(before: Skills, after: Skills): Partial<Skills> {
  return Object.fromEntries(skills.filter(s => after[s] !== before[s]).map(s => [s, after[s] - before[s]]));
}

/** Which fight of it is under way, if any: its action and step. */
export const fightId = (affair: Affair) => affair.kind === "challenge" ? affair.stage === "duel" ? affair.action + ".0" : undefined
  : affair.kind === "bargain" ? undefined : affair.kind === "encounter" ? affair.stage === "choose" ? undefined : affair.action + "." + affair.step : affair.stage !== "choose" ? affair.action + "." + warSteps.indexOf(affair.stage) : undefined;
/** The households whose players have to say something first, or nothing if it is a fight. */
export const awaited = (world: World, affair: Affair) => affair.kind === "challenge" ? affair.stage === "answer" ? [affair.target] : undefined
  : affair.kind === "bargain" ? [affair.target] : affair.kind === "encounter" ? affair.stage === "choose" ? [affair.asked!] : undefined : affair.stage === "choose" ? unasked(world, affair) : undefined;
/** Whether a household's player has a part in the fight under way. */
export const fights = (affair: Affair, household: string) => affair.kind === "challenge" ? affair.stage === "duel" && involved(affair, household) : affair.kind !== "bargain" && affair.cast.includes(household);
/** The affair a household has a part in, is asked about, knows of or has come to. For somebody without one: the oldest. */
export function concerning(world: World, household?: string): Affair | undefined {
  const { affairs } = world;
  if (!household) return affairs.find(a => a.kind !== "encounter");
  return affairs.find(a => a.kind === "challenge" ? involved(a, household) : a.kind === "bargain" || a.kind === "encounter" ? engaged(world, a).includes(household) : partisan(a, household)) ??
    affairs.find(a => isWar(a) && unasked(world, a).includes(household)) ?? joinable(world, household)?.affair ??
    affairs.find(a => isWar(a) && byNight(a.kind) && mayHelp(world, a, household));
}

/** Of sixteen: the samurai's houses are numbered, and those of the first lords, who may become samurai, count from the end. */
const lookOf = (household: string) => {
  const [kind, n = "1"] = household.split("-");
  return kind === "lord" ? mostHouses - Number(n) : (Number(n) - 1) % mostHouses;
};
/** RP's introduction to his lord's samurai, or to the other lords: everyone in the order of rank, himself in his place (1568:1172). */
export function introductions(world: World, household: string): Introduction[] {
  const all = peers(world, household), ranks = assess(heads(world, all), reignOf(world, household), tiesOf(world, all)).map(r => r.rank);
  const title = isLord(world, household) ? "lord" : "samurai", warriors = title === "lord" ? "samurai" : "warriors", domain = title === "lord" ? "domain" : "fief";
  return all.map((id, i) => ({ id, rank: ranks[i] })).sort((a, b) => a.rank - b.rank).map(({ id }, place) => {
    const c = head(world, id), name = world.households[id].name + " " + c.name, { fief, honor, manner } = reputation(c);
    const men = measured(world, id, 1).troops, force = men + " " + (men === 1 && warriors === "warriors" ? "warrior" : warriors), known = manner + " " + title;
    const text = id === household ? `You have a ${fief} ${domain}, and command ${men} samurai. You are known as a ${title === "lord" ? "lord" : "warrior"} of ${honor} honor.` : [
      `${name} is a ${title} of great renown. He controls a ${fief} ${domain}, and commands ${force}; he is known throughout the province as ${known} of ${honor} honor.`,
      `${name} is a promising ${title} who has a ${fief} ${domain} and ${force}. He is ${known} of ${honor} honor.`,
      `${name} is ${known} of no great distinction and ${honor} honor who controls a ${fief} ${domain} and ${force}.`,
      `${name} is a disappointing ${title} of ${honor} honor. He is known as ${known} who rules a ${fief} ${domain} and commands ${force}.`,
    ][distinction(place, all.length)];
    return { look: lookOf(id), text };
  });
}
/** What this player may know, or somebody who has no household yet. */
export function view(world: World, player: string | undefined, here: (player: string) => boolean, covered: (player: string) => boolean,
  remaining: number | null, queued: (action: number) => boolean = () => false, roads?: Roads, answer: number | null = null): CampaignView {
  const own = player && householdOf(world, player);
  if (!own) world = openTo(world);
  const houses = peers(world), ranks: Record<string, number> = {};
  for (const his of [...lords(world).map(lord => houses.filter(h => h !== lord && lordOf(world, h) === lord)), houses.filter(h => great(world, h))]) {
    if (!his.length) continue;
    const first = world.victor ? his.indexOf(world.victor) : -1;
    const standing = assess(heads(world, his), reignOf(world, his[0]), tiesOf(world, his)).map(r => r.rank);
    // (whoever took the lord's place is above all the others)
    his.forEach((h, i) => { ranks[h] = i === first ? 1 : standing[i] + +(first >= 0 && standing[i] < standing[first]); });
  }
  const served = own ? lordOf(world, own) : lords(world)[0], realm = lords(world).map(id => ({ id, name: world.households[id].name + " " + head(world, id).name,
    seat: placeName(world, homeOf(world, id)), gate: gateOf(world, id), men: measured(world, id, 1).troops,
    clan: world.clans[officeOf(world, id).clan]?.name ?? "", look: lookOf(id) }));
  /** What goes on from day to day among another lord's samurai is no news here. */
  const heard = (n: News) => !["acted", "visited", "returned", "met", "ill", "worse", "bride", "wed", "born", "asked", "forgotten", "served"].includes(n.kind) || n.household === own ||
    ("daimyo" in n && n.daimyo && (!["bride", "asked", "forgotten"].includes(n.kind) || !own || isLord(world, own))) ||
    (officeOf(world, n.household) && (lordOf(world, n.household) === served || (own && peers(world, own).includes(n.household)))) || (n.kind === "visited" && n.to === own);
  const where = own ? whereabouts(world, own) : world.province;
  const c = own ? head(world, own) : undefined, affair = concerning(world, own || undefined);
  const challenge = affair?.kind === "challenge" ? affair : undefined, war = affair && isWar(affair) ? affair : undefined, bargain = affair?.kind === "bargain" && affair.target === own ? affair : undefined;
  const fighting = own && affair && fights(affair, own) && !queued(affair.action);
  const bride = own ? world.brides.find(b => b.court === courtOf(world, own) && !c!.family.some(r => r.kind === "wife")) : undefined;
  /** Everything he can do, with what it would change. */
  const orders: Order[] = [...actions.map(action => ({ action })), { action: "home" }, { action: "usurp" }, { action: "court" }, { action: "retire" }, { action: "deed" }, { action: "campaign" }, ...world.beset ? [{ action: "aid" as const, target: world.beset.household }] : [], ...houses.includes(served) ? [] : (["visit", "assassinate"] as const).map(action => ({ action, target: served })),
    ...(["visit", "challenge", "tea", "raid", "assassinate", "kidnap", "rescue", ...terms] as const).flatMap(action => houses.map(target => ({ action, target })))];
  const options = (own: string, c: Character) => orders.flatMap((order): NonNullable<CampaignView["own"]>["options"] => {
    if (!offered(world, own, order, roads)) return [];
    if (order.action === "visit" || order.action === "home" || order.action === "usurp") return [{ order, change: {} }];
    if (order.action === "court") return [{ order, change: change(c, wedded(c, bride!, { name: "", kind: "wife", age: 150 })) }];
    if (order.action === "retire") return [{ order, change: change(c, successor(world, own).character) }];
    if (order.action === "deed" || order.action === "campaign") return [{ order, change: change(c, rewarded(c, requestFor(world, own, order.action)!.quest)) }];
    if (!("target" in order)) return [{ order, change: change(c, perform(c, order.action)!) }];
    if (order.action === "aid") return [{ order, change: change(c, honored(c, helpHonor)) }];
    if (order.action === "tea") {
      const dislike = favorOf(world, own, order.target);
      return [{ order, change: {}, tea: { regard: favorOf(world, order.target, own) - dislike, chance: Math.round(teaChance(dislike) / 1.28) } }];
    }
    const debt = debtOf(world, own, order.target);
    if (order.action === "assassinate") return [{ order, change: change(c, shamed(c, murderShame)) }];
    // (what it costs to be caught, or to run away, is told apart from it)
    if (order.action === "kidnap") return [{ order, change: {} }];
    if (order.action === "rescue") return [{ order, change: change(c, moved(c, prey(world, own, order.target, "rescue")!)) }];
    if (order.action === "ransom" || order.action === "restore") return [{ order, change: change(c, struck(world, { aggressor: own, target: order.target, what: order.action, land: ransomFor(head(world, order.target)) })[0]) }];
    if (order.action === "raid") {
      const { target } = order, lost = c.family.some(r => r.held === target), left = lost && !world.households[target].player ? shamed(avenged(c, target), 0) : c;
      return [{ order, change: change(c, raided(left, debt, lost && head(world, target).honor <= dishonored)) }];
    }
    return [{ order, change: change(c, debt ? shamed(c, 2 * debt) : c), refusal: refusalCost(c) }];
  });
  // What is done by night is known to those in the house only: the others learn that something is going on there, which they wait for, and not what.
  const told = (a: Affair): AffairView => {
    const spot = spotOf(world, a), at = spot && ("gate" in spot ? where === world.province ? spot : undefined : (spot.province ?? world.province) === where ? { cell: spot.cell } : undefined);
    return { ...at && { at }, ...about(a) };
  };
  const about = (a: Affair): AffairView => {
    if (a.kind === "encounter") return { encounter: { action: a.action, foe: a.foe, people: a.people, stage: a.stage, ...a.quest && { quest: a.quest }, ...a.beset !== undefined && { beset: a.beset }, ...queued(a.action) && { queued: true as const } } };
    const { action, target } = a, wait = queued(action) && { queued: true as const };
    if (a.kind === "challenge") return { challenge: { action, challenger: a.challenger, target, stage: a.stage, ...wait } };
    if (a.kind === "bargain") return { bargain: { action, target, ...own && reserved(world, a).includes(own) && { aggressor: a.aggressor, what: a.what } } };
    const knows = !byNight(a.kind) || (own && (partisan(a, own) || mayHelp(world, a, own)));
    return { war: { action, kind: knows ? a.kind : "murder", target, stage: a.stage, ...knows && { aggressor: a.aggressor, leader: a.leader },
      stands: a.stage === "choose" || !knows ? {} : a.stands, ...wait } };
  };
  const agreeing = ({ aggressor: by, target, what, land }: Bargain) => {
    const c = head(world, target), threat = what === "threat", relative = firstOfKin(c, threat ? undefined : by), after = struck(world, { aggressor: by, target, what, land })[1];
    return { by, what, land, relative: relative && kin(relative), change: change(c, relative && !threat ? moved(after, relative) : after) };
  };
  const joining = (own: string, c: Character, { action, quest, beset, foe, stage }: Encounter) => ({ action, men: stage === "battle" ? brings(world, own) : 0,
    gain: beset !== undefined ? helpHonor : quest ? questShare(c, quest === "castle").honor - c.honor : roadHonor(c.travelMode, foeHonor(c, foe)), owed: beset !== undefined ? aidDebt(c, beset) : 0 });
  const meeting = (own: string, c: Character): Pick<NonNullable<CampaignView["own"]>, "met" | "travelled"> => {
    const round = planning(world), asks = affair?.kind === "encounter" && affair.asked === own ? affair : undefined, foe = asks?.foe ?? (canWalk(world, own) ? c.walk?.foe : undefined);
    return { ...foe && { met: { foe, gain: roadHonor(c.travelMode, foeHonor(c, foe)), flight: roadHonor(c.travelMode, flightCost),
        ...asks ? { by: asks.people[0], action: asks.action } : { helper: helperOf(world, own, foe, here) } } },
      ...spent(c, round) && { travelled: { fights: mostFights - travels(c, round).fights } } };
  };
  // (what somebody means to do is his secret, even when all have to wait for it)
  const waits = heldBy(world), ordered = own && waits?.target ? world.resolving!.orders[own] : undefined;
  const held = waits && { target: waits.target, ...ordered && world.resolving!.left.includes(own as string) && attacks.includes(ordered.action) && ("target" in ordered ? ordered.target : served) === waits.target && { mine: ordered } };
  const reached = own ? joinable(world, own) : undefined, joins = reached && "sides" in reached ? reached : undefined;
  /** Whom his order waits for. */
  const order = own ? world.orders[own] : undefined;
  const delayed = own && world.delayed?.includes(own) ? [order && "target" in order ? order.target : served, ...peers(world)].find(h => busy(world, h)) : undefined;
  const everyone = [...new Set([...houses, ...lords(world)])];
  const profile = (id: string): Profile => {
    const his = head(world, id);
    return { years: Math.floor(his.age / 10), skills: skillsOf(his), family: his.family,
      hostages: everyone.flatMap(household => head(world, household).family.filter(r => r.held === id).map(r => ({ ...kin(r), household }))) };
  };
  return {
    type: "state", world: world.id, province: world.province, here: where, round: world.round, over: world.over, tier: world.tier, names: Object.fromEntries(Object.entries(world.households).map(([id, h]) => [id, h.name])), remaining, answer, planning: planning(world),
    ...world.clock && { clock: { ...world.clock, running: remaining !== null && !world.resolving && !world.over && !!world.clock.speed, pace: pace(world), ...held && { held } } },
    ...affair && told(affair), elsewhere: world.affairs.filter(a => a !== affair).map(told),
    year: Math.floor(world.round / roundsInYear) + 1, turn: world.round % roundsInYear + 1, turns: roundsInYear,
    lord: realm.find(l => l.id === served)!, lords: realm,
    victor: world.victor,
    profiles: Object.fromEntries(everyone.map(id => [id, profile(id)])),
    households: houses.map(id => {
      const h = world.households[id], his = head(world, id), p = h.player;
      const cell = whereabouts(world, id) === where ? his.walk?.cell : undefined;
      return { id, name: h.name, character: his.name, years: Math.floor(his.age / 10), married: his.family.some(r => r.kind === "wife"), children: his.family.filter(r => r.kind !== "wife").length, heir: !!heirOf(his), estate: placeName(world, homeOf(world, id)), lord: lordOf(world, id), gate: gateOf(world, id), ...isLord(world, id) && { castle: true as const }, look: lookOf(id),
        at: his.walk ? cell === undefined ? "Another province" : his.walk.province ?? (roads ? landAt(roads, cell) : "On the road") : placeName(world, his.at),
        host: his.walk ? "" : world.holdings[his.at].household, cell, rank: ranks[id],
        travelMode: cell !== undefined ? his.travelMode ?? "alone" : id === own ? his.travelMode : undefined,
        player: p && world.players[p].name, here: !!p && here(p), covered: !!p && covered(p), decided: !!world.orders[id],
        advantage: p ? undefined : h.advantage };
    }),
    own: own && c ? { household: own, skills: skillsOf(c), order: world.orders[own], family: c.family.map(r => ({ ...r, honor: worth(r) })),
      ...world.households[own].estate && { estate: { ...world.households[own].estate!, home: inHouse(world, own), decreeUsed: world.households[own].decree === world.round, yields: yields(c) } },
      hostages: houses.flatMap(household => head(world, household).family.filter(r => r.held === own).map(r => ({ ...kin(r), household, worth: hostageWorth(r) }))),
      ...bride && { bride: { honor: bride.honor, dowry: bride.dowry, rounds: bride.until - world.round } },
      requests: requestsFor(world, own).map(r => ({ quest: r.quest, rounds: r.until - world.round, by: takenBy(world, r), gain: change(c, rewarded(c, r.quest)) })),
      ...world.beset && world.beset.household !== own && { aid: { household: world.beset.household, men: world.beset.men, owed: aidDebt(c, world.beset.men), reward: helpHonor } },
      ...roads && { canWalk: canWalk(world, own), free: free(world, own) },
      options: options(own, c), stakes: { flight: flightCost, lesson: duelLesson },
      insulted: challenge?.stage === "answer" && challenge.target === own
        ? { by: challenge.challenger, refusal: change(c, shamed(c, refusalCost(head(world, challenge.challenger)))) } : undefined,
      bargain: bargain && agreeing(bargain),
      asked: war && (unasked(world, war).includes(own) || joins?.affair === war) ? { reward: helpHonor, ...byNight(war.kind) ? { men: 0, shame: war.kind === "murder" ? murderShame : war.kind === "kidnap" ? kidnapShame(c, true) : flightCost, owed: 0 }
          : { men: brings(world, own), shame: flightCost, owed: debtFor(brings(world, own)) },
        ...joins?.affair === war ? { sides: joins.sides, late: true as const } : { sides: ["assault" as const, "defense" as const, ...war.kind === "usurpation" ? ["person" as const] : []] } } : undefined,
      joins: joins && !isWar(joins.affair) ? joining(own, c, joins.affair) : undefined,
      barred: reached && "why" in reached ? { action: reached.affair.action, why: reached.why } : undefined, ...busy(world, own) && { busy: true as const }, ...delayed && { delayed },
      ...meeting(own, c),
      fight: fighting ? fightId(affair) : undefined } : undefined,
    news: world.news.filter(n => (!n.private || n.household === own) && heard(n)).slice(-30),
  };
}
