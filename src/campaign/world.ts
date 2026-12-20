// The campaign's world, which only its host has (scripts/campaign/world.ts changes it), and the part of it a player is shown.
// Everything has an id of its own, so that a promotion, an heir or a new connection each changes one thing only.

import type { Fate } from "./encounter.ts";

export const campaignPath = "/campaign/1";
/** Where its players fight, in the room of src/campaign/protocol.ts. */
export const campaignFightPath = "/campaign/1/fight";

/** What a samurai can do with a turn at home. */
export const actions = ["recruit", "kenjutsu", "drill", "give", "rents", "rest"] as const;
export type Action = typeof actions[number];
/**
 * What he does with his round: an action on his own estate, a ride to a household's estate, the way home, or an insult to a
 * household's head, who is in the same place, that only a duel can answer.
 */
export type Order = { action: Action | "home" } | { action: "visit" | "challenge"; target: string };
export const sameOrder = (a?: Order | null, b?: Order | null) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
/** What a family is known for. */
export const advantages = ["swordsmanship", "generalship", "honor", "land"] as const;
export type Advantage = typeof advantages[number];

/** The living head of a household, his skills from 1 to 128. */
export type Character = { name: string; household: string;
  /** In tenths of a year, as RP counts. */
  age: number;
  honor: number; troops: number; swordsmanship: number; generalship: number; land: number;
  /** -1 cautious to 1 aggressive: how he decides when nobody does it for him. */
  temperament: number;
  /** The holding where he is. */
  at: string;
  /** Whom he has set out to challenge, if the AI decided it. */
  after?: string;
  /** The round in which he fell. */
  died?: number };
export type Household = { name: string; character: string; advantage?: Advantage;
  /** Who decides for it. Nobody: the AI, and anyone may take it over. */
  player?: string };
export type Holding = { name: string; kind: "castle" | "estate"; province: string; household: string };
export type Office = { title: "lord" | "samurai"; clan: string; holder: string; seat: string;
  /** The office it serves. */
  under?: string };
export type Tie = {
  /** What `to` owes `from`, and how the lord favours `from` over `to`. */
  from: string; to: string; debt: number; favor: number };
/** Somebody as he was called at the time. */
export type Person = { household: string; name: string };
export type News = { round: number; household: string;
  /** Its head at the time. */
  who: string;
  /** Only for his own eyes. */
  private?: boolean } & (
  | { kind: "acted"; action: Action; amount?: number }
  /** He rode to another's estate, or back to his own. */
  | { kind: "visited"; to: string }
  | { kind: "returned" }
  /** Whom he meant to insult was not there. */
  | { kind: "missed"; whom: Person }
  /** He ignored an insult. */
  | { kind: "refused"; whom: Person }
  | { kind: "duelled"; whom: Person; won: boolean | null; fates: [own: Fate, other: Fate] }
  /** The host could not hold the duel: nothing came of it. */
  | { kind: "parted"; whom: Person }
  /** What a challenge did to him. */
  | { kind: "changed"; change: Partial<Skills> }
  /** A kinsman succeeded him. */
  | { kind: "succeeded"; by: string }
  /** Somebody took the household over, or gave it up. */
  | { kind: "claimed" | "released"; player: string }
  /** The AI decided in his place, or answered an insult for him. */
  | { kind: "covered"; insult?: boolean }
  | { kind: "ill" | "worse" | "died" });
/** A challenge under way, in the middle of a round: it waits for the answer of a player, then for the duel. */
export type Challenge = {
  /** Counts the world's challenges from 1: its encounter's action. */
  action: number;
  challenger: string; target: string;
  stage: "answer" | "duel";
  /** The duel's attempts so far. */
  attempts: number };
/** A duel that has had its consequences, which it has once only. */
export type Settled = { action: number; round: number; attempt: number; winner: string | null;
  people: { character: string; fate: Fate; wounds: number }[] };
export type World = {
  version: 2; id: string; seed: number; province: string;
  /** Rounds resolved, in each of which every household acts once. */
  round: number;
  over: boolean;
  clans: Record<string, { name: string }>;
  households: Record<string, Household>;
  characters: Record<string, Character>;
  holdings: Record<string, Holding>;
  offices: Record<string, Office>;
  ties: Tie[];
  /** By household, for the next round to be resolved. */
  orders: Record<string, Order>;
  /** A round that stopped for a challenge: its orders, and who has not had his turn. */
  resolving?: { orders: Record<string, Order>; left: string[] };
  challenge?: Challenge;
  /** How many challenges there have been. */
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
  /** For the round being planned. */
  | { type: "order"; round: number; order: Order | null }
  /** Whether he demands a duel for the insult. */
  | { type: "answer"; challenge: number; accept: boolean }
  | { type: "release" }
  | { type: "leave" };

export type Skills = Pick<Character, "honor" | "troops" | "swordsmanship" | "generalship" | "land">;
export type HouseholdView = { id: string; name: string; character: string; years: number; estate: string;
  /** Where he is, and whose estate it is. */
  at: string; host: string;
  /** 1: first among the lord's samurai. */
  rank: number;
  /** Nobody: the AI. `here`: connected. `covered`: away for so long that the AI decides for now. */
  player?: string; here: boolean; covered: boolean;
  /** Whether a player has decided this round, never what. */
  decided: boolean;
  /** Of a household to be taken over. */
  advantage?: Advantage };
export type CampaignView = { type: "state"; world: string; province: string; lord: { name: string; seat: string };
  round: number; year: number; turn: number; turns: number; over: boolean;
  /** The round that orders are for: the next one while this one waits for a challenge. */
  planning: number;
  challenge?: Pick<Challenge, "action" | "challenger" | "target" | "stage">;
  households: HouseholdView[];
  /** Whoever has a household. */
  own?: { household: string; skills: Skills; order?: Order;
    /** What each would do to him now. Only those open to him. `refusal`: what ignoring his insult would cost the other. */
    options: { order: Order; change: Partial<Skills>; refusal?: number }[];
    /** He has been insulted, and this is what ignoring it does to him. */
    insulted?: { by: string; refusal: Partial<Skills> };
    /** He has a duel to fight himself. */
    duel: boolean;
    /** What a duel costs whoever flees from it, and teaches its winner. */
    stakes: { flight: number; lesson: number } };
  /** Until the AI decides for whoever has not. Null: nobody has decided yet. */
  remaining: number | null;
  news: News[] };
export type CampaignReply = CampaignView
  | { type: "welcome"; credential: string }
  /** What he asked for was not done. He stays connected. */
  | { type: "refused"; message: string; forget?: boolean }
  | { type: "error"; message: string };
