// The campaign's world, which only its host has (scripts/campaign/world.ts changes it), and the part of it a player is shown.
// Everything has an id of its own, so that a promotion, an heir or a new connection each changes one thing only.

export const campaignPath = "/campaign/1";

/** What a samurai can do with a turn at home. */
export const actions = ["recruit", "kenjutsu", "drill", "give", "rents", "rest"] as const;
export type Action = typeof actions[number];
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
  at: string };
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
export type News = { round: number; household: string;
  /** Only for his own eyes. */
  private?: boolean } & (
  | { kind: "acted"; action: Action; amount?: number }
  /** Somebody took the household over, or gave it up. */
  | { kind: "claimed" | "released"; player: string }
  /** The AI decided in his place. */
  | { kind: "covered" }
  | { kind: "ill" | "worse" | "died" });
export type World = {
  version: 1; id: string; seed: number; province: string;
  /** Rounds resolved, in each of which every household acts once. */
  round: number;
  over: boolean;
  clans: Record<string, { name: string }>;
  households: Record<string, Household>;
  characters: Record<string, Character>;
  holdings: Record<string, Holding>;
  offices: Record<string, Office>;
  ties: Tie[];
  /** By household, for the round under way. */
  orders: Record<string, Action>;
  /** `key`: of the secret he comes back with, its hash only. */
  players: Record<string, { name: string; key: string }>;
  news: News[];
};

export type CampaignMessage =
  | { type: "join"; code?: string }
  /** Back to the household he left, with the credential he was given. */
  | { type: "return"; credential: string }
  | { type: "claim"; name: string; household: string }
  | { type: "order"; round: number; action: Action | null }
  | { type: "release" }
  | { type: "leave" };

export type Skills = Pick<Character, "honor" | "troops" | "swordsmanship" | "generalship" | "land">;
export type HouseholdView = { id: string; name: string; character: string; years: number; estate: string;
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
  households: HouseholdView[];
  /** Whoever has a household. */
  own?: { household: string; skills: Skills; order?: Action;
    /** What each would do to him now. Only those open to him. */
    options: { action: Action; change: Partial<Skills> }[] };
  /** Until the AI decides for whoever has not. Null: nobody has decided yet. */
  remaining: number | null;
  news: News[] };
export type CampaignReply = CampaignView
  | { type: "welcome"; credential: string }
  /** What he asked for was not done. He stays connected. */
  | { type: "refused"; message: string; forget?: boolean }
  | { type: "error"; message: string };
