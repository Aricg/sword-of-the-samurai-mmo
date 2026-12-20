// The campaign's one world: how it begins, who has which household, and what a round does to everyone. Nothing here knows
// of connections, clocks or files (campaign-room.ts, save.ts), and all its chance comes from the world's seed.
import { createHash, randomBytes } from "node:crypto";
import { characterSeed, stepSeed } from "../../src/campaign/encounter.ts";
import { actions, advantages, type Action, type CampaignView, type Character, type News, type Skills, type World } from "../../src/campaign/world.ts";
import { provinces, type Province } from "./provinces.ts";
import { assess, decide, favored, grow, msRandom, perform, reignLength, rollCharacter, type Ties } from "./rules.ts";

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
  const world: World = { version: 1, id, seed, province, round: 0, over: false, clans: { clan: { name: houses[4] } },
    households: { lord: { name: houses[4], character: "lord-1" } }, ties: [], orders: {}, players: {}, news: [],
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
export function release(world: World, player: string) {
  const household = householdOf(world, player)!;
  tell(world, { kind: "released", household, player: world.players[player].name });
  delete world.households[household].player;
  delete world.orders[household];
  delete world.players[player];
}

function tell(world: World, ...news: (News extends infer N ? N extends News ? Omit<N, "round"> : never : never)[]) {
  world.news.push(...news.map(n => ({ round: world.round, ...n }) as News));
  // (enough for a page that comes back after a while)
  world.news.splice(0, world.news.length - 120);
}

export const open = (world: World, household: string, action: Action) => !world.over && !!perform(head(world, household), action);
/** His decision for the round under way, which he can change or take back until it is resolved. */
export function order(world: World, household: string, action: Action | null) {
  if (action) world.orders[household] = action;
  else delete world.orders[household];
}

const tiesOf = (world: World, houses: string[]): Ties => {
  const matrix = (value: "debt" | "favor") => houses.map(from => houses.map(to => world.ties.find(t => t.from === from && t.to === to)?.[value] ?? 0));
  return { claims: matrix("debt"), favor: matrix("favor") };
};

/** Everyone acts, one after the other, and time passes. Whoever has no decision is decided for by the AI. */
export function resolve(world: World) {
  const houses = peers(world), first = world.round % houses.length, reign = reignOf(world), ties = tiesOf(world, houses);
  for (const household of [...houses.slice(first), ...houses.slice(0, first)]) {
    const c = head(world, household), { player } = world.households[household];
    let action = world.orders[household];
    // (looked at again now that his turn has come: something before it may have changed what he can do)
    if (!action || !perform(c, action)) {
      action = decide(houses.map(h => head(world, h)), houses.indexOf(household), reign, ties);
      if (player) tell(world, { kind: "covered", household, private: true });
    }
    const after = perform(c, action)!, amount = action === "recruit" ? after.troops - c.troops : undefined;
    Object.assign(c, after);
    // RP announces a rival's recruits, gifts and rents to the player, and never his training.
    tell(world, { kind: "acted", household, action, amount, private: ["kenjutsu", "drill", "rest"].includes(action) });
  }
  world.orders = {};
  for (let i = 0; i < turns; i++) for (const c of Object.values(world.characters)) {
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
  const c = own ? head(world, own) : undefined;
  return {
    type: "state", world: world.id, province: world.province, round: world.round, over: world.over, remaining,
    year: Math.floor(world.round / roundsInYear) + 1, turn: world.round % roundsInYear + 1, turns: roundsInYear,
    lord: { name: world.households.lord.name + " " + world.characters[lord.holder].name, seat: world.holdings[lord.seat].name },
    households: houses.map((id, i) => {
      const h = world.households[id], his = head(world, id), p = h.player;
      return { id, name: h.name, character: his.name, years: Math.floor(his.age / 10), estate: world.holdings[his.at].name, rank: ranks[i].rank,
        player: p && world.players[p].name, here: !!p && here(p), covered: !!p && covered(p), decided: !!world.orders[id],
        advantage: p ? undefined : h.advantage };
    }),
    own: own && c ? { household: own, skills: skillsOf(c), order: world.orders[own],
      options: world.over ? [] : actions.flatMap(action => {
        const after = perform(c, action);
        return after ? [{ action, change: change(c, after) }] : [];
      }) } : undefined,
    news: world.news.filter(n => !n.private || n.household === own).slice(-30),
  };
}
