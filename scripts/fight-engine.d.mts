import type { MeleeEnd } from "../src/campaign/encounter.ts";
import type { MeleeMap } from "./melee-screens.ts";

export type FightGame = { files: { name: string; data: Uint8Array }[]; wasm: WebAssembly.Module };
export type FightClock = { now(): number; wait(until: number): number };
/**
 * background: 0 the village, 1 outside, 2 inside; wounded: 1 the bottom fighter, 2 the top one; ai: the bottom and the
 * top fighter's, if the original opponent plays him (skill 0 to 7, bias -1 or 0, his own seed); turned: chance decides
 * simultaneous blows for the other seat.
 */
export type DuelSetup = { background?: number; wounded?: number; seed?: number; turned?: boolean;
  ai?: ({ skill: number; bias: number; seed: number } | undefined)[] };
/**
 * mission and play: src/fight/protocol.ts's places and Play; level: 0 to 3; alone: two enemies without guards or
 * bandits; defended: two enemies in a castle, whose lord the second one defends; lord: whom the mission is after is at home; blue: role 0 wears blue; nativeGuards: the defender directs nobody; wounded: 1 the samurai in
 * role 0 starts with a wound, 2 the one in role 1; ai: by role, the seed of a samurai played by the AI; ninjas: by role, how many fight for him.
 */
export type MeleeSetup = { mission?: number; place?: number; play?: number; level?: number; alone?: boolean; defended?: boolean; lord?: boolean; blue?: boolean; seed?: number;
  nativeGuards?: boolean; wounded?: number; ai?: (number | undefined)[]; ninjas?: number[] };
export function loadFights(gameDir: string): FightGame;
export function runDuel(game: FightGame, setup: DuelSetup, host: {
  clock: FightClock;
  controls(): number;
  step(fight: Int16Array): void;
  frame(pixels: Uint8Array, palette: Uint8Array): void;
}): Promise<void>;
export function runMelee(game: FightGame, setup: MeleeSetup, host: {
  clock: FightClock;
  controls(role: number, strike: boolean): number;
  cycle(): boolean;
  taken?(): number;
  /** Told once: 1 an ally comes in, 2 the castle's defender, 3 the guards' director, and 4 more if he is wounded. */
  joined?(): number;
  step(state: Int16Array): void;
  end(results: Int16Array): void;
  frame?(pixels: Uint8Array, palette: Uint8Array, melee: MeleeMap): void;
  /** Whether the next screen is wanted: one that is not is neither copied nor given to `frame`. */
  due?(): boolean;
}): Promise<void>;
export function meleeEnd(results: ArrayLike<number> & Iterable<number>): MeleeEnd;
