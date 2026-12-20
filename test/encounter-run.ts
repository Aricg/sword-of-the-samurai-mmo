// Campaign requests for test/encounter*.test.ts, and the native duel on a clock that never waits.
import { duelResult, meleeResult, plan } from "../scripts/campaign/encounter.ts";
import { meleeEnd, runDuel } from "../scripts/fight-engine.mjs";
import type { Controller, DuelEnd, EncounterRequest, MeleeStep, Participant } from "../src/campaign/encounter.ts";
import { game, idle, melee, type Player } from "./melee-run.ts";

export const human = (player: string): Controller => ({ by: "human", player }), ai: Controller = { by: "ai" };
export const someone = (character: string, side: string, controller: Controller, more: Partial<Participant> = {}): Participant =>
  ({ household: "house of " + character, character, side, part: "fighter", controller, ...more });
export function request(participants: Participant[], setup: EncounterRequest["setup"], more: Partial<EncounterRequest> = {}): EncounterRequest {
  return { world: "w", action: "a1", encounter: "e1", step: 0, attempt: 0, seed: 1, objective: "challenge", participants, setup, ...more };
}

export type Seen = { n: number; y: number[]; state: number[]; wounds: number[] };
/** `input(character, fight, role)` gives a human's controls. Undefined if it was not over after `steps`. */
export async function fight(asked: EncounterRequest, input: (character: string, seen: Seen, role: number) => number = () => 0,
    { swap = false, steps = 6000 } = {}) {
  const planned = plan(asked, swap);
  if (planned.mode !== "duel") throw new Error("not a duel");
  const seen: Seen[] = [];
  let now = 0, end: DuelEnd | undefined, stop = () => {};
  const stopped = new Promise<void>(resolve => { stop = resolve; });
  const run = runDuel(game!, planned.setup, {
    clock: { now: () => now, wait(until) {
      if (seen.length > steps) {
        const timer = globalThis.setTimeout;
        globalThis.setTimeout = (() => { globalThis.setTimeout = timer; return 0; }) as unknown as typeof setTimeout;
        stop();
        return 1000;
      }
      now = Math.max(now, until);
      return 0;
    } },
    step(v) {
      seen.push({ n: seen.length, y: [v[2], v[3]], state: [v[4], v[5]], wounds: [v[6], v[7]] });
      if (v[10] || v[11]) end = { wounds: [v[6], v[7]], fell: v[10], withdrew: v[11] };
    },
    controls: () => [0, 1].reduce((bits, role) => bits | input(planned.seats[role]!, seen.at(-1)!, role) << 8 * role, 0),
    frame() {},
  });
  await Promise.race([run, stopped]);
  return { planned, seen, end, result: end && duelResult(asked, planned, end) };
}

/** The same for a melee, its AIs included: `players` are whoever is not one. */
export async function playMelee(people: Participant[], setup: MeleeStep, { seed = 1, seconds = 150, players = [idle, idle] as [Player, Player], swap = false } = {}) {
  const asked: EncounterRequest = request(people, setup, { seed }), planned = plan(asked, swap);
  if (planned.mode !== "melee") throw new Error("not a melee");
  const { states, end } = await melee(planned.setup, ...players, seconds);
  return { planned, states, result: end && meleeResult(asked, planned, meleeEnd(end)) };
}
