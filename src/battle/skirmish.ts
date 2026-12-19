import type { BattleFrame, Command, Side } from "./model.ts";

export const colors = { B: "Red", A: "Blue" } as const;
export const opposite = (side: Side) => side === "B" ? "A" : "B";
export type SkirmishInput =
  | { type: "join"; side?: Side; seed: number }
  | { type: "command"; order: Command }
  | { type: "next" | "previous" | "mirror" | "ready" | "pause" | "resign" | "rematch" | "leave" };
export type SkirmishState = {
  type: "state";
  side: Side;
  connected: boolean;
  ready: boolean;
  otherReady: boolean;
  paused: boolean;
  winner?: Side | "draw";
  round: number;
  frame: BattleFrame;
};
export type SkirmishReply = SkirmishState | { type: "error"; message: string };
