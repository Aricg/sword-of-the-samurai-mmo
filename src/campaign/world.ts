// The campaign's world, which only its host has (scripts/campaign/world.ts changes it), and the part of it a player is shown.
// Everything has an id of its own, so that a promotion, an heir or a new connection each changes one thing only.

import type { Fate } from "./encounter.ts";
import type { ProvinceMap, TravelMode, WindowArt, Wood } from "./travel.ts";

export const campaignPath = "/campaign/1";
/** Where its players fight, in the room of src/campaign/protocol.ts. */
export const campaignFightPath = "/campaign/1/fight";

/** What a samurai can do with a turn at home. */
export const tasks = ["recruit", "kenjutsu", "drill"] as const;
export type Task = typeof tasks[number];
export type Effort = Record<Task, number>;
export const actions = [...tasks, "give", "rents", "rest"] as const;
export type Action = typeof actions[number];
export const speeds = [0, 1, 2, 4] as const;
export type Speed = typeof speeds[number];
/** Simulated milliseconds. Wall time belongs to the live host only. */
export type CampaignClock = { season: number; elapsed: number; speed: Speed };
/** The three shares total 100. A season of effort at 100% (100 × season milliseconds) earns a task's full gain; less earns that fraction of it. */
export type Estate = { effort: Effort; progress: Effort };

export function balanced(gains: Partial<Effort>): Effort {
  const effort = { recruit: 0, kenjutsu: 0, drill: 0 };
  const available = tasks.filter(t => gains[t]), split = available.length ? available : tasks;
  split.forEach((t, i) => { effort[t] = Math.floor(100 / split.length) + +(i < 100 % split.length); });
  return effort;
}

/** Keep the other two shares in proportion, splitting evenly when both were zero. */
export function allocate(effort: Effort, task: Task, share: number): Effort {
  const [a, b] = tasks.filter(t => t !== task), left = 100 - share;
  const first = Math.round(left * (effort[task] === 100 ? 0.5 : effort[a] / (100 - effort[task])));
  return { ...effort, [task]: share, [a]: first, [b]: left - first };
}
/**
 * What he does with his round: an action on his own estate, a ride to a household's estate or to the lord's castle, the way
 * home, an insult to a household's head, who is in the same place, that only a duel can answer, a tea ceremony for one who is played by the AI, a raid on him at his own
 * estate or his murder in the night there, the kidnapping of one of his
 * family from it or the rescue of one's own, for which he need not be at home, or before the castle an attempt to take the lord's place by force, or to win the
 * hand of a bride he has announced. Whoever has a grown heir can leave the house to him. A captor can take his hostage back to the family, at home, for land
 * (`ransom`) or for the honour of it (`restore`).
 */
export type Order = { action: Action | "home" | "usurp" | "court" | "retire" | Errand } | { action: "visit" | "challenge" | "tea" | "raid" | "assassinate" | "kidnap" | "rescue" | "aid" | Terms; target: string };
export const sameOrder = (a?: Order | null, b?: Order | null) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
/** What a family is known for. */
export const advantages = ["swordsmanship", "generalship", "honor", "land"] as const;
export type Advantage = typeof advantages[number];

/** One of a family, its head not counted. RP has children count from their tenth year on, `age` in tenths of a year like his. */
export type Relative = { name: string; kind: "wife" | "son" | "daughter"; age: number;
  /** The first son takes over the house. */
  heir?: true;
  /** The household that keeps this one as a hostage. */
  held?: string };
/** The living head of a household, his skills from 1 to 128. */
export type Character = { name: string; household: string;
  /** In tenths of a year, as RP counts. */
  age: number;
  /** Honour includes what his family adds to it. */
  honor: number; troops: number; swordsmanship: number; generalship: number; land: number;
  /** A wife first, and three children at most. */
  family: Relative[];
  /** -1 cautious to 1 aggressive: how he decides when nobody does it for him. */
  temperament: number;
  /** The last holding entered. While walking he is outside it. Only the AI keeps a destination here. */
  at: string;
  /** Chosen on the first step from home. A visit interrupts the walk but continues the same trip. */
  travelMode?: TravelMode;
  /** `province`: which one the cell is in, if it is not the campaign's own. */
  walk?: { cell: number; gate?: string; to?: string; province?: string;
    /** Who stands before him there. He can fight them, or walk on. */
    foe?: Foe;
    /** What they fight among, there or not far from there. */
    wood?: Wood };
  /** His travels in the round being planned: how often it was rolled whom he meets, and how many fights he had. `walked`: since the last roll. */
  road?: { round: number; rolls: number; fights: number; walked: number };
  /** What he has set out to do to somebody, if the AI decided it. */
  after?: Order;
  /** The round in which he fell, or left the house to his heir. */
  died?: number };
export type Household = { name: string; character: string; advantage?: Advantage;
  /** A player's house has his name: this is the one it had before, and has again once he leaves it. */
  formerly?: string;
  /** Who decides for it. Nobody: the AI, and anyone may take it over. */
  player?: string;
  estate?: Estate;
  /** Last season in which rents were raised or land was given away. */
  decree?: number;
  /** The households whose heads the AI has tried to murder for it: it tries once with each. */
  plotted?: string[];
  /** And those it has tried to kidnap somebody from. */
  schemed?: string[] };
export type Holding = { name: string; kind: "castle" | "estate"; province: string; household: string;
  /** The gate on the map by which it is entered: a name that stays the same whoever lives there. */
  gate: string };
export type Office = { title: "lord" | "samurai"; clan: string; holder: string; seat: string;
  /** The round from which a lord's reign is counted. */
  began?: number;
  /** The office it serves. */
  under?: string };
/** A bride whose father looks for a husband among the samurai of one lord, or among the lords. */
export type Bride = {
  /** The office her suitors serve, or `daimyo` if they are lords. */
  court: string;
  /** Her father's honour, and the land he asks for her. */
  honor: number; dowry: number;
  /** The round that is too late for her. */
  until: number;
  /** The households whose heads have asked for her in the round under way. */
  suitors: string[] };
export type Tie = {
  /** What `to` owes `from`, and how the lord favours `from` over `to`, which is how much `to` dislikes `from` (RP's status screen, 2209:0929). */
  from: string; to: string; debt: number; favor: number };
/** What somebody breaks into a house for, if not for its master's life. */
export type Abduction = "kidnap" | "rescue";
/** What a captor gives a hostage back for: land or honour. */
export const terms = ["ransom", "restore"] as const;
export type Terms = typeof terms[number];
/** Whom a traveller meets on the way, in RP's order (2706:0C0A): all but the swordsman, the brothers and the monk come as a gang. */
export const foes = ["thieves", "ronin", "ninja", "kidnappers", "bandits", "pirates", "swordsman", "brothers", "monk", "bullies"] as const;
export type Foe = typeof foes[number];
/**
 * What a lord asks of his samurai, in RP's words on its status screen: a bold deed, which one does alone with his sword, or a campaign, for which
 * he takes his army. Whoever sees to it first has the honour of it.
 */
export const deeds = ["bandits", "swordsman", "hostage", "ronin", "assassin"] as const;
export const campaigns = ["castle", "pass", "invasion", "monks"] as const;
export type Quest = typeof deeds[number] | typeof campaigns[number];
/** The order that takes it up, at the lord's castle: a bold deed or a campaign, as RP has at most one of each at a time. */
export type Errand = "deed" | "campaign";
export const errandOf = (quest: Quest): Errand => (deeds as readonly string[]).includes(quest) ? "deed" : "campaign";
/**
 * Invaders who march on a samurai's estate (23F7:0268), and are fought at the end of `round` by him and all who brought their men to help him
 * (119E:0FE6), each with all his men. A player among them commands, or it is decided by RP's dice.
 */
export type Beset = { household: string; men: number; round: number;
  /** Who has brought his men so far. */
  helpers: string[] };
/** One of them. `court`: the office whose samurai are asked, or `daimyo` for the lords. */
export type Request = { court: string; quest: Quest;
  /** The round that is too late for it. */
  until: number };
/** One of a family, as he is told of. */
export type Kin = Pick<Relative, "name" | "kind" | "heir">;
/** Somebody as he was called at the time. */
export type Person = { household: string; name: string };
export type News = { round: number; household: string;
  /** Its head at the time. */
  who: string;
  /** The lord he served, and his castle, or himself if he is one. (Not in older news.) */
  lord?: string; castle?: string;
  /** Only for his own eyes. */
  private?: boolean } & (
  | { kind: "acted"; action: Action; amount?: number }
  /** He rode to another's estate, or back to his own. */
  | { kind: "visited"; to: string }
  | { kind: "returned" }
  /** Whom he meant to insult, raid or murder was not there, or nobody whom he could take or bring home. */
  | { kind: "missed"; whom: Person; raid?: boolean; murder?: boolean; tea?: boolean; night?: Abduction; terms?: Terms }
  /** He invited him to a tea ceremony. */
  | { kind: "tea"; whom: Person; accepted: boolean }
  /** He ignored an insult. */
  | { kind: "refused"; whom: Person }
  | { kind: "duelled"; whom: Person; won: boolean | null; fates: [own: Fate, other: Fate] }
  /** The host could not hold the duel: nothing came of it. */
  | { kind: "parted"; whom: Person }
  /** What a challenge did to him. */
  | { kind: "changed"; change: Partial<Skills> }
  /** He marched on the lord's castle. */
  | { kind: "rose" }
  /** He marched on another's estate, and how it ended: null, undecided. */
  | { kind: "raided"; whom: Person }
  | { kind: "fought"; whom: Person; won: boolean | null }
  /** Whom he helped in either, with how many men. `whom`: the head of the estate, if it is not the castle. */
  | { kind: "sided"; stand: Exclude<Stand, "away">; men: number; whom?: Person }
  /** A step of the fight for the castle, told of whoever leads the assault. `fell`: who was killed in it. */
  | { kind: "stormed"; stage: WarStep; won: boolean; fell: Person[] }
  /** He was found dead, and nobody knows who did it, except whoever is told so himself. */
  | { kind: "murdered"; by?: Person }
  /** Who was cut down in his house by night, having come to murder him, or for a hostage. */
  | { kind: "foiled"; by: Person[]; night?: Abduction }
  /** He went to murder `whom`, who lives, or lived through it himself. Or he went for a hostage and left without one. Nobody else knows. */
  | { kind: "crept"; whom: Person; victim?: boolean; night?: Abduction }
  /** Somebody of his family was taken from his house, or is at home again from that of `from`. `whose`: told to the other one, who has or had the hostage. */
  | { kind: "kidnapped"; relative: Kin; by: Person; whose?: Person }
  | { kind: "freed"; relative: Kin; from: Person; how: "rescued" | "won" | "sent" | Terms; whose?: Person }
  /** He was caught in the house of `whom` by night, and bought his freedom with land. Or (`victim`) `whom` was caught in his. */
  | { kind: "ransomed"; whom: Person; land: number; night: Abduction; victim?: true }
  /** He gave `whom` land, so that nobody of his family would be carried off. Or (`victim`) `whom` gave it to him. */
  | { kind: "bribed"; whom: Person; land: number; victim?: true }
  /** He would not have his relative back from `whom` on these terms. Or (`captor`) `whom` would not from him. */
  | { kind: "declined"; whom: Person; relative: Kin; terms: Terms; captor?: true }
  /** Whoever held them had them killed because he attacked him. */
  | { kind: "avenged"; relatives: Kin[]; by: Person }
  /** He paid for it with his life. */
  | { kind: "executed" }
  /** The host could not hold the fight, for the castle or with `whom`, and everybody went home. */
  | { kind: "dispersed"; whom?: Person }
  /** He fought whom he met on the way, and how it ended for him. Null: it was never finished. */
  | { kind: "met"; foe: Foe; end: "won" | "fell" | "fled" | null }
  /** The lord, or the daimyo, asks his samurai for something, and nobody did it in time. */
  | { kind: "asked" | "forgotten"; quest: Quest; daimyo?: boolean }
  /** Invaders march on his estate with `men`, and he asks the others for help (RP: "… is under attack by a group of invaders"). */
  | { kind: "beset"; men: number }
  /** He brought his men to help defend the estate of `whom`. */
  | { kind: "aiding"; whom: Person }
  /** How the defence of his estate ended: null, never fought. `land`: what he lost of it. `whom`: told to one who helped, with the honour he had of it. */
  | { kind: "defended"; won: boolean | null; land?: number; whom?: Person; honor?: number }
  /** He took it up, and how it ended for him. `lost`: his army was beaten, and he lives. Null: it was never finished. `lent`: he brought his men to another's campaign. */
  | { kind: "served"; quest: Quest; end: "won" | "fell" | "fled" | "lost" | null; honor?: number; land?: number; lent?: true }
  /** He killed the lord and has his castle. */
  | { kind: "usurped" }
  /** A kinsman succeeded him, or his own son. */
  | { kind: "succeeded"; by: string; heir?: true }
  /** A player's man died without an heir: his game is over, and his house, `house`, was dissolved. The household goes on under another name, for the AI. */
  | { kind: "ended"; player: string; house: string }
  /** He left the house to his heir. */
  | { kind: "retired"; by: string }
  /** The lord, or the daimyo, announces a bride. */
  | { kind: "bride"; daimyo?: boolean }
  /** He asked for her, and in the end married her, or somebody better did. */
  | { kind: "courted" }
  | { kind: "wed"; dowry: number }
  | { kind: "jilted"; by: Person }
  | { kind: "born"; child: string; son: boolean; heir?: true }
  /** Somebody took the household over, gave it up, or was kicked from it by another. */
  | { kind: "claimed"; player: string;
    /** What the house was called before it took his name. */
    house?: string }
  | { kind: "released" | "kicked"; player: string }
  /** The AI decided in his place, answered an insult for him, or kept him out of the others' war. */
  | { kind: "covered"; insult?: boolean; war?: boolean; bargain?: boolean }
  /** `daimyo`: not the lord himself, but the one above all of them. */
  | { kind: "ill" | "worse" | "died"; daimyo?: boolean }
  /** He succeeded a lord who left nobody better. */
  | { kind: "inherited" }
  /** His house lost its castle, and serves the new lord. */
  | { kind: "reduced" }
  /** All the players rose together: he has a castle, or serves one who has. */
  | { kind: "ascended"; seat: string }
  | { kind: "serves"; whom: Person }
  /** The first of the lords at the end. */
  | { kind: "daimyo" });
/** Where on the map something goes on: at a holding's gate, or at a cell of the campaign's province or of another one. */
export type Spot = { gate: string } | { cell: number; province?: string };
/** A challenge under way, which can outlast its round: it waits for the answer of a player, then for the duel. */
export type Challenge = {
  kind: "challenge";
  /** Counts the world's challenges from 1: its encounter's action. */
  action: number;
  challenger: string; target: string;
  stage: "answer" | "duel";
  /** The duel's attempts so far. */
  attempts: number };
/** Whom a household supports in a war: the attacker, the defender or nobody. */
export const stands = ["assault", "defense", "away"] as const;
export type Stand = typeof stands[number];
/** The fight for the castle: the army before it, the way to the lord, and the duel with him. */
export const warSteps = ["battle", "melee", "duel"] as const;
export type WarStep = typeof warSteps[number];
/**
 * An attack on somebody: whoever is there chooses whom to help, then it is fought step by step, while the seasons go on. Others can come and join it. A usurpation is
 * for the lord's place, and has all the steps. A raid on one of his samurai is a battle and no more. A murder has no battle, and
 * no duel if he dies in his sleep. It is a secret, kept from all who are not there. So are a kidnapping and a rescue, which are a way into the same house for one
 * of the family kept there, with a duel only if its master wakes.
 */
export type War = {
  kind: "usurpation" | "raid" | "murder" | Abduction;
  /** Counted with the challenges. */
  action: number;
  aggressor: string;
  /** The lord's household (`lord`, `lord-2` and so on), or the one raided or to lose its head. */
  target: string;
  /** Who takes the castle if it falls, or does the murder: the aggressor, or the ally who went on without him. */
  leader: string;
  stage: "choose" | WarStep;
  /** This step's so far. */
  attempts: number;
  /** The other households', once they have chosen. */
  stands: Record<string, Stand>;
  /** Those of the lord's defenders who meet the usurper in the castle themselves, and do not direct its guards. */
  inPerson?: string[];
  /** The men each of them lent. */
  lent: Record<string, number>;
  /** The households of the assault whose heads were wounded on the way. */
  wounded: string[];
  /** Households that nobody asks for help: those with a fight of their own when it began, strangers to both, or for a murder all that were not in the house. */
  busy?: string[];
  /** The master of the house is not at home: whoever breaks in does not meet him, and a player directs his guards. */
  absent?: true;
  /** The raided man held somebody of the raider's family. */
  wronged?: true;
  /** Who led the attacker's and the defender's army in the attempt under way: households, or the lord's. */
  commanders?: [string, string];
  /** The households with a player in the attempt under way. */
  cast: string[];
  /** How many have a part in it, the AI's too: a melee has room for two. */
  parts?: number };
/**
 * Somebody wants an answer from a player, in private: an AI who will carry off one of his family if he gets no land (`threat`), or a
 * captor who offers him a hostage back.
 */
export type Bargain = {
  kind: "bargain";
  /** Counted with the challenges. */
  action: number;
  aggressor: string; target: string;
  what: "threat" | Terms;
  /** What agreeing costs the target, if it is not honour. */
  land: number;
  stage: "answer" };
/**
 * A player's fight with whom he met on the way, while the round is still being planned. A gang is a melee, and the pirates' leader wants a duel
 * after it. The swordsman and the monk want one duel, the brothers three.
 */
export type Encounter = {
  kind: "encounter";
  /** Counted with the challenges. */
  action: number;
  foe: Foe;
  /** What a melee with them is fought among, instead of on its mission's own ground. */
  wood?: Wood;
  /** The households of those who fight, the one who met them first. One other player who stood beside him may help against a gang. */
  people: string[];
  /** What the lord asked for, if he did: then it is no meeting on the way. Its fight is a battle for a campaign. */
  quest?: Quest;
  /** The invaders' men, when it is the defence of the estate of the first of `people`. */
  beset?: number;
  /** Who commands a campaign that several brought their men to, the others' men beside his. Chosen as its battle is cast. */
  leader?: string;
  /** He has not said yet whether he helps. */
  asked?: string;
  stage: "choose" | "melee" | "duel" | "battle";
  /** The honor each of them gets if they win. */
  gains: Record<string, number>;
  /** Counts the fights of it, and the attempts at the present one. */
  step: number; attempts: number;
  wounded: string[];
  cast: string[];
  /** As for a war. */
  parts?: number;
  /** Where it is fought. (Not in older saves.) */
  spot?: Spot;
  /** Who came there and stays out of it. */
  declined?: string[] };
/** What stops those who have a part in it, while the others go on with the round. */
export type Affair = Challenge | War | Bargain | Encounter;
/** A fight that has had its consequences, which it has once only. `step`: of a war, else 0. */
export type Settled = { action: number; step: number; round: number; attempt: number; winner: string | null;
  people: { character: string; fate: Fate; wounds: number }[] };
export type World = {
  version: 9; id: string; seed: number; province: string;
  /** Rounds resolved, in each of which every household acts once. */
  round: number;
  /** Added when a host first runs a campaign, including pre-clock saves. */
  clock?: CampaignClock;
  over: boolean;
  /** 1: the samurai compete, and their lords are the AI's. 2: the best of them have become lords, and compete as such. */
  tier: 1 | 2;
  /** The household whose head became daimyo, which ended the campaign. (In the first versions: lord.) */
  victor?: string;
  clans: Record<string, { name: string }>;
  households: Record<string, Household>;
  characters: Record<string, Character>;
  holdings: Record<string, Holding>;
  offices: Record<string, Office>;
  ties: Tie[];
  /** One for each court at a time. */
  brides: Bride[];
  /** At most a bold deed and a campaign for each court at a time. (Not in older saves.) */
  requests?: Request[];
  /** An estate invaders march on, one at a time, and whose it was last. (Not in older saves.) */
  beset?: Beset; besetLast?: string;
  /** By household, for the next round to be resolved. */
  orders: Record<string, Order>;
  /** Players' orders put off to this season's end, as their targets were busy. They come first. */
  delayed?: string[];
  /** A round held up at its end (`heldBy`): its orders, and who has not had his turn. */
  resolving?: { orders: Record<string, Order>; left: string[] };
  /** Under way, in the order in which they began. Nobody has a part in two of them. */
  affairs: Affair[];
  /** How many challenges and wars there have been. */
  challenges: number;
  settled: Settled[];
  /** `key`: of the secret he comes back with, its hash only. */
  players: Record<string, { name: string; key: string }>;
  news: News[];
};

export type CampaignMessage =
  | { type: "join"; code?: string }
  /** Back to the household he left, with the credential he was given. */
  | { type: "return"; credential: string }
  | { type: "claim"; name: string; household: string }
  | { type: "effort"; effort: Effort }
  | { type: "speed"; speed: Speed }
  | { type: "walk"; round: number; from: number; to: number; mode?: TravelMode }
  /** By the arrow he stands on, to the province it points to. */
  | { type: "travel"; round: number; from: number }
  /** For the round being planned. */
  | { type: "order"; round: number; order: Order | null }
  /** Whether he demands a duel for the insult. */
  | { type: "answer"; challenge: number; accept: boolean }
  /** Whom he helps in a war between others, before it is fought or while it is. `inPerson`: he defends the lord with his own sword. */
  | { type: "stand"; war: number; stand: Stand; inPerson?: boolean }
  /** Whether he agrees to a bargain. */
  | { type: "agree"; bargain: number; accept: boolean }
  /** Whether he fights whom he met. `encounter`: another's fight, who asks for his help or which he has come to. */
  | { type: "face"; round: number; fight: boolean; encounter?: number }
  | { type: "release" }
  /** Hands another player's household to the AI, for one who left his window open. */
  | { type: "kick"; household: string }
  /** Ends this game for everyone and begins a new one at year one, in another province. */
  | { type: "restart" }
  | { type: "leave" };

export type Skills = Pick<Character, "honor" | "troops" | "swordsmanship" | "generalship" | "land">;
/** `men`: as his samurai count them. */
export type LordView = { id: string; name: string; seat: string; gate: string; men: number;
  /** His clan's name, and which portrait is his. */
  clan: string; look: number };
export type HouseholdView = { id: string; name: string; character: string; years: number; estate: string;
  /** What everybody knows of his family. */
  married: boolean; children: number; heir: boolean;
  /** The household of the lord he serves, or his own if he is one, and the gate of his home. */
  lord: string; gate: string; castle?: true;
  /** Which colour and portrait are his, always the same. */
  look: number;
  /** Where he is, and whose estate it is. */
  at: string; host: string;
  /** Only those outside a holding have a position on the road. Of somebody in another province than this player neither it nor a host is told. */
  cell?: number;
  /** Visible on the road here, and to the traveller himself during a visit. */
  travelMode?: TravelMode;
  /** 1: first among his lord's samurai, or among the lords. */
  rank: number;
  /** Nobody: the AI. `here`: connected. `covered`: away for so long that the AI decides for now. */
  player?: string; here: boolean; covered: boolean;
  /** Whether a player has decided this round, never what. */
  decided: boolean;
  /** Of a household to be taken over. */
  advantage?: Advantage };
/** What anybody can look up about a samurai or a lord: himself, his family, and those of other families who are in his hands. */
export type Profile = { years: number; skills: Skills; family: Relative[]; hostages: (Kin & { household: string })[] };
/** One of them. `queued`: the host has no room for its fight yet. `at`: where it is fought, on this player's map. */
export type AffairView = {
  at?: { gate: string } | { cell: number };
  challenge?: Pick<Challenge, "action" | "challenger" | "target" | "stage"> & { queued?: true };
  /** `stands`: the other households', once all have chosen. Until then nobody is told whose choice is missing. */
  /** Without an `aggressor`: somebody is at his house by night, and this player does not know who. */
  war?: Pick<War, "action" | "kind" | "target" | "stage"> & Partial<Pick<War, "aggressor" | "leader">> & { stands: Record<string, Stand>; queued?: true };
  /** Nobody else is told with whom he speaks, or what about. */
  bargain?: Pick<Bargain, "action" | "target"> & Partial<Pick<Bargain, "aggressor" | "what">>;
  encounter?: Pick<Encounter, "action" | "foe" | "people" | "stage" | "quest" | "beset"> & { queued?: true } };
/** Its own challenge or war is the one he has a part in, or else the oldest. The others are `elsewhere`. */
export type CampaignView = AffairView & { type: "state"; world: string; province: string;
  /** The province this player is in, whose map he has. */
  here: string;
  /** The player's own, or else the first. */
  lord: LordView; lords: LordView[];
  round: number; year: number; turn: number; turns: number; over: boolean; tier: 1 | 2;
  /** `pace`: how fast it goes now, which is no more than 1 while anybody is in a fight. */
  clock?: CampaignClock & { running: boolean; pace: number;
    /** Why the season does not end: somebody, whom it is about, has to finish his fight first. `mine`: what this player has ordered against him. */
    held?: { target?: string; mine?: Order } };
  /** Of every household there has been. */
  names: Record<string, string>;
  /** The round that orders are for: the next one while this one waits for a challenge or a war. */
  planning: number;
  elsewhere: AffairView[];
  victor?: string;
  households: HouseholdView[];
  /** Of every household and every lord. Who holds a hostage is no secret here, though the news of the night tells only the two families. */
  profiles: Record<string, Profile>;
  /** Whoever has a household. */
  own?: { household: string; skills: Skills; order?: Order;
    /** He has a part in something, and no work gets done at home. */
    busy?: true;
    /** Whose fight put his order off to this season's end. */
    delayed?: string;
    estate?: Estate & { home: boolean; decreeUsed: boolean; yields: Partial<Effort> };
    /** With the honor each brings him at home. */
    family: (Relative & { honor: number })[];
    /** Those of other families who are in his hands, and what each counts for his rank. */
    hostages: (Kin & { household: string; worth: number })[];
    /** What his lord, or the daimyo, asks of him and his peers now. `rounds`: how long it is to be had. `by`: who is at it. `gain`: what doing it would bring him. */
    requests: { quest: Quest; rounds: number; by?: string; gain: Partial<Skills> }[];
    /** Invaders march on another's estate, and he can bring his men to help: how many come, and what he would be owed and have for it. */
    aid?: { household: string; men: number; owed: number; reward: number };
    /** A bride he could ask for if he is rich enough and goes to the castle. `rounds`: how long she is to be had. */
    bride?: { honor: number; dowry: number; rounds: number };
    canWalk?: boolean;
    /** He could walk but for a paused clock: a walk home can be set for when it resumes. */
    free?: boolean;
    /** What each would do to him now. Only those open to him. `refusal`: what ignoring his insult would cost the other. `tea`: how the one invited feels about
     * him, below 0 a dislike, and how likely he is to accept, in percent. */
    options: { order: Order; change: Partial<Skills>; refusal?: number; tea?: { regard: number; chance: number } }[];
    /** He has been insulted, and this is what ignoring it does to him. */
    insulted?: { by: string; refusal: Partial<Skills> };
    /** He has to agree to something or not, and this is what agreeing does to him. `relative`: who comes home then, or is taken first if he does not. */
    bargain?: { by: string; what: Bargain["what"]; land: number; relative?: Kin; change: Partial<Skills> };
    /** He is asked whom he helps: the men it takes, what defending brings him, what a failed assault on the lord, a murder or being caught at a kidnapping costs, and what he is owed for his men. */
    asked?: { men: number; reward: number; shame: number; owed: number;
      /** The sides that have room for him, and whether it is being fought already. `person`: the defenders', with his own sword. */
      sides: ("assault" | "defense" | "person")[]; late?: true };
    /** He has come to somebody's fight against strangers, and can join it. `gain`: the honor of winning it. */
    joins?: { action: number; men: number; gain: number; owed: number };
    /** He stands where others fight, and cannot join them: why. */
    barred?: { action: number; why: "men" | "full" | "spent" };
    /** He has met somebody, or one beside him has (`by`) and asks for his help. `gain`: the honor of beating them. `helper`: who could be asked for his. */
    met?: { foe: Foe; by?: string; action?: number; gain: number; flight: number; helper?: string };
    /** He has fought on the way, which leaves no time for anything at home. `fights`: how many more he could have this season. */
    travelled?: { fights: number };
    /** He has a part in the fight under way: which one it is. */
    fight?: string;
    /** What a duel costs whoever flees from it, and teaches its winner. */
    stakes: { flight: number; lesson: number } };
  /** Milliseconds to the next season, if the clock is running. */
  remaining: number | null;
  /** Milliseconds to the deadline for the answer that his affair waits for. */
  answer: number | null;
  news: News[] };
/** What a new player is told of one of those he competes with, or of himself. `look`: whose portrait goes with it. */
export type Introduction = { look: number; text: string };
export type CampaignReply = CampaignView
  | ProvinceMap
  | WindowArt
  | { type: "welcome"; credential: string; introductions: Introduction[] }
  /** What he asked for was not done. He stays connected. */
  | { type: "refused"; message: string; forget?: boolean }
  | { type: "error"; message: string };
