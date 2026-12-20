import type { BattleFrame, Command, Side } from "./model.ts";

export const colors = { B: "Red", A: "Blue" } as const;
export const opposite = (side: Side) => side === "B" ? "A" : "B";
export const socketPath = "/skirmish";
const index = (n: unknown) => typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= 24;
export function validCommand(order: unknown): order is Command {
  if (!order || typeof order !== "object") return false;
  const { kind, units, point, target } = order as Command;
  if (!Array.isArray(units) || !units.length || units.length > 24 || !units.every(index)) return false;
  if (kind === "move" || kind === "strafe") return !!point && Number.isFinite(point.x) && Number.isFinite(point.y);
  if (kind === "attack") return index(target);
  return kind === "stop" || kind === "reform";
}

export type SkirmishInput =
  | { type: "join"; side?: Side; seed?: number; code?: string }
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

// JSON preserves the command data, but not Map or typed arrays. Send terrain
// once per round/connection and only occupied cells from the visibility grid.
export function encodeFrame(frame: BattleFrame, includeTerrain: boolean) {
  const { terrain, visible, figures, orders, ...rest } = frame;
  const cells: number[] = [];
  for (let i = 0; i < visible.length; ++i) if (visible[i]) cells.push(i, visible[i]);
  return { ...rest, terrain: includeTerrain ? [...terrain] : undefined, cells, figures: [...figures], orders: [...orders] };
}
export type EncodedFrame = ReturnType<typeof encodeFrame>;
export function decodeFrame({ terrain, cells, figures, orders, ...rest }: EncodedFrame, previous?: BattleFrame["terrain"]): BattleFrame {
  const map = terrain ? Int8Array.from(terrain) : previous;
  if (!map) throw new Error("Missing battlefield");
  const visible = new Uint8Array(map.length);
  for (let i = 0; i < cells.length; i += 2) visible[cells[i]] = cells[i + 1];
  return { ...rest, terrain: map, visible, figures: Int16Array.from(figures), orders: new Map(orders) };
}

export function encodeState(state: SkirmishState, includeTerrain: boolean) {
  return JSON.stringify({ ...state, frame: encodeFrame(state.frame, includeTerrain) });
}
export function decodeReply(text: string, previous?: SkirmishState): SkirmishReply {
  const data = JSON.parse(text);
  return data.type === "error" ? data : { ...data, frame: decodeFrame(data.frame, previous?.frame.terrain) };
}
