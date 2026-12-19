import type { Side } from "../battle/model.ts";

// Red is the fighter at the bottom of the screen, blue the one at the top.
export const fighters: readonly Side[] = ["B", "A"];
export const playPath = "/play/1";
/** The original's two duel encounters and the backdrop only its campaign uses; native/host.c's /VERSUS numbers. */
export const arenas = [
  { name: "Kenjutsu Training", background: 2 },
  { name: "Musashi vs Kojiro", background: 1 },
  { name: "Village", background: 0 },
] as const;

/** The controls, by the directions of the screen: native/duel_versus.c reads the same bits. */
export const Control = { Left: 1, Right: 2, Up: 4, Down: 8, Sword: 16, Parry: 32 } as const;

/** Everything after joining names the encounter and round it is meant for, and counts up. */
export type DuelMessage = { encounter: string; round: number; seq: number } & (
  | { type: "controls"; held: number; tapped: number }
  | { type: "ready" | "arena" | "pause" | "resign" });
export type DuelInput =
  | { type: "join"; mode: "duel"; side?: Side; seed?: number; code?: string }
  | { type: "leave" }
  | DuelMessage;
export type DuelState = {
  type: "state";
  encounter: string;
  round: number;
  side: Side;
  phase: "lobby" | "fight" | "over";
  connected: boolean;
  ready: boolean;
  otherReady: boolean;
  paused: boolean;
  arena: number;
  /** Red's and blue's, 0 to 4. */
  wounds: number[];
  result?: { winner: Side | "draw"; how: "fell" | "withdrew" | "resigned" };
};
// Binary messages are screens: 320x200 colour numbers, then 256 palette entries of red, green and blue, 0 to 63.
export const pixels = 320 * 200;
export const screenBytes = pixels + 256 * 3;
