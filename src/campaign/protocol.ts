// What a campaign encounter's room (scripts/campaign/room.ts) and its page (src/campaign/client.ts) tell each other.
// Binary messages are a duel's or melee's screens (src/fight/protocol.ts), or the battlefield's icons.
import type { Side } from "../battle/model.ts";
import type { EncodedFrame } from "../battle/skirmish.ts";
import type { EncounterInput, EncounterRequest, EncounterResult, Part, StepId } from "./encounter.ts";

export const encounterPath = "/encounter/1";
export type EncounterMessage =
  /** Without a player: whoever has not come yet. In a campaign the credential says who he is. */
  | { type: "join"; player?: string; credential?: string; code?: string }
  | { type: "leave" }
  | { type: "input" } & EncounterInput;

export type Person = {
  character: string; name?: string; household: string; side: string; part: Part;
  /** Nobody's but his own: allies in a melee have two. A battle's are its armies'. */
  color: Side;
  /** Who plays him, unless it is the AI. */
  player?: string;
  here: boolean; ready: boolean;
  /** His place in the native program: 0 is a duel's bottom fighter. None for an ally who lends troops. */
  seat?: number;
  /** Null: not for this player to know. */
  wounds: number | null;
  /** The ninja he has hired: told to his own side. */
  ninjas?: number;
};
export type EncounterState = {
  type: "state";
  player: string;
  /** His own, unless he has no part in this step. */
  character?: string;
  /** He had one, until the AI took it over. */
  relieved?: boolean;
  id: StepId;
  kind: EncounterRequest["setup"]["kind"];
  mission?: number;
  /** The most ninja he may hire. */
  ninjaLimit?: number;
  phase: "gathering" | "fight" | "over" | "stopped";
  paused: boolean;
  people: Person[];
  /** The last control of his that counted. */
  seq: number;
  felled?: number;
  /** For the guards' director only. */
  guard?: { slot: number; wounds: number };
  assignment?: number;
  choices?: number;
  /** This step's, or until it is over that of the step before. */
  result?: EncounterResult;
};
export type BattleMessage = { type: "battle"; live: boolean; ready: boolean; otherReady: boolean; frame: EncodedFrame };
export type EncounterReply = EncounterState | BattleMessage | { type: "error"; message: string };
