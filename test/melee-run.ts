// Runs the native melee on a clock that never waits, for test/melee*.test.ts.
import { existsSync } from "node:fs";
import { loadFights, runMelee, type MeleeSetup } from "../scripts/fight-engine.mjs";
import type { MeleeMap } from "../scripts/melee-screens.ts";

export const skip = !existsSync("OpenSamurai-data/MELEE.EXE") && "needs the game's files";
export const game = skip ? undefined : loadFights("OpenSamurai-data");
export const left = 1, right = 2, up = 4, down = 8, strike = 16;
export const ishiyama = 0x1a, gamblers = 0x1b;
export type Actor = { state: number; x: number; y: number; facing: number; wounds: number; recovery: number; striking: number; weapon: number };
/** `slots` and `wounds` by role: -1 once one of two allies has fallen. `actors` by the program's slots. */
export type Melee = { t: number; wounds: [number, number]; felled: number; guard: number; assignment: number; choices: number;
  alarm: number; floor: number; fast: boolean; slots: [number, number]; seated: boolean; actors: Actor[] };
export type Player = (m: Melee) => number;
export const idle: Player = () => 0;

/** Plays `seconds`, or to the end, after which the samurai walks out or stands until it is over. */
export async function melee(setup: MeleeSetup, samurai: Player, defender: Player, seconds: number, cycle: Player = idle,
    frame?: (map: MeleeMap, pixels: Uint8Array, palette: Uint8Array) => void, taken: Player = idle, joined: Player = idle) {
  let now = 0, start = 0, stop: () => void;
  const states: Melee[] = [];
  let end: number[] | undefined;
  const stopped = new Promise<void>(resolve => { stop = resolve; });
  // (the program has no other way out: the timer it sets next never fires, and leaves the process free to end)
  const clock = { now: () => now, wait(until: number) {
    if (start && until - start > seconds * 1000) {
      const timer = globalThis.setTimeout;
      globalThis.setTimeout = (() => { globalThis.setTimeout = timer; return 0; }) as unknown as typeof setTimeout;
      stop();
      return 1000;
    }
    now = Math.max(now, until);
    return 0;
  } };
  const run = runMelee(game!, setup, {
    clock,
    controls: (role, striking) => states.length ? (role ? defender : samurai)(states.at(-1)!) & (striking ? 16 : 15) : 0,
    cycle: () => !!states.length && !!cycle(states.at(-1)!),
    taken: () => states.length ? taken(states.at(-1)!) : 0,
    joined: () => states.length ? joined(states.at(-1)!) : 0,
    step(s) {
      start ||= now;
      states.push({ t: (now - start) / 1000, wounds: [s[0], s[1]], felled: s[2], guard: s[3], assignment: s[4],
        choices: s[5], alarm: s[6], floor: s[7], fast: !s[11], slots: [s[13], s[14]], seated: !!s[15],
        actors: Array.from({ length: 7 }, (_, e) => {
          const [state, x, y, facing, wounds, recovery, striking, weapon] = s.slice(16 + e * 8);
          return { state, x, y, facing, wounds, recovery, striking, weapon };
        }) });
    },
    end(results) { end = [...results]; },
    ...frame && { frame: (pixels: Uint8Array, palette: Uint8Array, map: MeleeMap) => { frame(map, pixels, palette); } },
  });
  await Promise.race([run, stopped]);
  return { states, end };
}
export const toward = (a: Actor, b: Actor) => (b.x - a.x > 3 ? right : b.x - a.x < -3 ? left : 0) | (b.y - a.y > 3 ? down : b.y - a.y < -3 ? up : 0);
export const gap = (a: Actor, b: Actor) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
/** Goes for the samurai and strikes when he is near. */
export const hunter: Player = m => {
  if (!m.guard) return 0;
  const guard = m.actors[m.guard], samurai = m.actors[0];
  return toward(guard, samurai) | (gap(guard, samurai) < 28 ? strike : 0);
};
/** A repeatable walk about the building that does not leave by its door. */
export const wanderer = (seed: number): Player => m => {
  const h = Math.imul(Math.floor(m.t / 1.3) * 7 + seed * 131, 0x9e3779b1) >>> 9;
  const way = [left, right, up, up, down, left, right, up][h % 8];
  return (way === down && m.actors[0].y > 340 ? up : way) | (m.t % 0.4 < 0.06 ? strike : 0);
};
