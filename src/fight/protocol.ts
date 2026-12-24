import type { Side } from "../battle/model.ts";

export const playPath = "/play/1";

/** What the lobby lets either player choose: the first value, then the next at each click. */
type Option = { name: string; values: readonly string[] };
export const Play = { Together: 0, Against: 1, Guards: 2 } as const;
/** The melees: the program's mission, and the ground: a castle to enter, one's own house at night, or the open. `place`: one of ours
 * in place of the mission's own map (native/melee_places.c). */
export const places = [
  { name: "The lord's castle", mission: 0x05, ground: "castle" },
  { name: "Night attack at home", mission: 0x0c, ground: "home" },
  { name: "Bandits in the rice fields", mission: 0x11, ground: "open" },
  { name: "Bandits in a village", mission: 0x12, ground: "open" },
  { name: "Bandits on the road", mission: 0x17, ground: "open" },
  { name: "Ninja ambush", mission: 0x13, ground: "open" },
  { name: "The bandits' fortress", mission: 0x15, ground: "castle" },
  { name: "The pirates' stronghold", mission: 0x16, ground: "castle" },
  { name: "Outpost of Ishiyama Hongan-ji", mission: 0x1a, ground: "castle" },
  { name: "The gamblers", mission: 0x1b, ground: "open" },
  { name: "Bandits in the forest", mission: 0x12, ground: "open", place: 1 },
  { name: "Bandits in bamboo", mission: 0x12, ground: "open", place: 2 },
] as const;
export const placeOf = (at: (typeof places)[number]) => "place" in at ? at.place : 0;
/** And where only the campaign goes. */
export const grounds = [...places, { name: "A rival's house", mission: 0x01, ground: "castle" }, { name: "A rival's house", mission: 0x07, ground: "castle" },
  { name: "A rival's house", mission: 0x08, ground: "castle" }, { name: "Night attack at home", mission: 0x0d, ground: "home" },
  { name: "The kidnappers’ den", mission: 0x14, ground: "castle" }] as const;
/** The two fights of /play: each option's values are numbered as listed. */
export const modes = {
  duel: {
    title: "Duel",
    options: [{ name: "Arena", values: ["Kenjutsu Training", "Musashi vs Kojiro", "Village"] }] as Option[],
  },
  melee: {
    title: "Melee",
    options: [
      { name: "Play", values: ["Together", "Against each other", "Samurai vs guards"] },
      { name: "Place", values: places.map(p => p.name) },
      { name: "Difficulty", values: ["Wakizashi", "Katana", "No-Dachi", "Tanto"] },
      { name: "Guards and bandits", values: ["Yes", "No"] },
      { name: "Owner", values: ["Blue", "Red"] },
    ] as Option[],
  },
};
export type Mode = keyof typeof modes;

/** The label of a fight's option, or nothing where it has no meaning. */
export function optionName(mode: Mode, options: readonly number[], option: number) {
  const { name } = modes[mode].options[option];
  if (mode === "duel" || option < 3) return name;
  const [play, place] = options;
  if (option === 3) return play === Play.Against ? name : undefined;
  return play === Play.Guards ? "Guards" : play === Play.Against && places[place].ground !== "open" ? name : undefined;
}

/**
 * Who plays roles 0 and 1. A duel: the fighter at the bottom, the one at the top. A melee: the two samurai; of two
 * enemies in a castle the intruder then its owner, at home the owner then the intruder; or the samurai, then the
 * guards' defender.
 */
export function sides(mode: Mode, options: readonly number[]): readonly [Side, Side] {
  if (mode === "duel" || !optionName(mode, options, 4)) return ["B", "A"];
  const chosen: Side = options[4] ? "B" : "A", other: Side = options[4] ? "A" : "B";
  return options[0] === Play.Against && places[options[1]].ground === "home" ? [chosen, other] : [other, chosen];
}

/** The controls, by the directions of the screen: native/duel_versus.c and melee_versus.c read the same bits. */
export const Control = { Left: 1, Right: 2, Up: 4, Down: 8, Sword: 16, Parry: 32 } as const;

/** Everything after joining names the encounter and round it is meant for, and counts up. */
export type FightMessage = { encounter: string; round: number; seq: number } & (
  /** `guard`: the assignment these keys are meant for (a melee's defender). */
  | { type: "controls"; held: number; tapped: number; guard?: number }
  | { type: "option"; option: number }
  | { type: "ready" | "pause" | "resign" | "cycle" });
export type FightInput =
  | { type: "join"; mode: Mode; side?: Side; seed?: number; code?: string }
  | { type: "leave" }
  | FightMessage;
/** What the melee program tells its caller: the campaign's handoff (RP's 23BB:0222). */
export type MeleeOutcome = { won: boolean; fell: boolean; wounded: boolean; duel: boolean; escaped: boolean;
  fled: boolean; cleared: boolean; kills: number; guards: number };
export type FightState = {
  type: "state";
  mode: Mode;
  encounter: string;
  round: number;
  side: Side;
  role: number;
  phase: "lobby" | "fight" | "over";
  connected: boolean;
  ready: boolean;
  otherReady: boolean;
  paused: boolean;
  options: number[];
  /** Of roles 0 and 1: 0 to 4, in a melee 0 to 2. Null for an enemy's in a melee until it is over. */
  wounds: (number | null)[];
  /** How many guards or bandits the samurai have felled. */
  felled?: number;
  /** For the guards' defender only: the guard he directs, the number of that assignment and who else he could take. */
  guard?: { slot: number; wounds: number };
  assignment?: number;
  choices?: number;
  /** "both" and "nobody": two allies. */
  result?: { winner: Side | "draw" | "both" | "nobody"; how: "fell" | "withdrew" | "resigned" | "succeeded"; outcome?: MeleeOutcome };
};
// Binary messages are screens, the first whole and the later ones as changes (screens.ts): 320x200 colour numbers, then 256 palette entries of red, green and blue, 0 to 63.
export const pixels = 320 * 200;
export const screenBytes = pixels + 256 * 3;
