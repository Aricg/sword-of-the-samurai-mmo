import type { BattleFrame, Command, Side } from "./model.ts";

export const colors = { B: "Red", A: "Blue" } as const;
export const opposite = (side: Side) => side === "B" ? "A" : "B";
export const socketPath = "/skirmish";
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
export function encodeState(state: SkirmishState, includeTerrain: boolean) {
  const { terrain, visible, figures, orders, ...rest } = state.frame;
  const cells: number[] = [];
  for (let i = 0; i < visible.length; ++i) if (visible[i]) cells.push(i, visible[i]);
  return JSON.stringify({ ...state, frame: { ...rest, terrain: includeTerrain ? [...terrain] : undefined,
    cells, figures: [...figures], orders: [...orders] } });
}

export function decodeReply(text: string, previous?: SkirmishState): SkirmishReply {
  const data = JSON.parse(text);
  if (data.type === "error") return data;
  const { terrain, cells, figures, orders, ...rest } = data.frame;
  const map = terrain ? Int8Array.from(terrain) : previous?.frame.terrain;
  if (!map) throw new Error("Missing battlefield");
  const visible = new Uint8Array(map.length);
  for (let i = 0; i < cells.length; i += 2) visible[cells[i]] = cells[i + 1];
  return { ...data, frame: { ...rest, terrain: map, visible, figures: Int16Array.from(figures), orders: new Map(orders) } };
}
