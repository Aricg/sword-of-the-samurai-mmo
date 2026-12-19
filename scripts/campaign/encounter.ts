// A campaign's duel or melee on the native programs: who takes which of their two roles, and whose each result is.
import { Worker } from "node:worker_threads";
import { characterSeed, duelSkill, type DuelEnd, type EncounterRequest, type EncounterResult, type MeleeEnd, type Participant }
  from "../../src/campaign/encounter.ts";
import { places, Play } from "../../src/fight/protocol.ts";
import type { DuelSetup, FightGame, MeleeSetup } from "../fight-engine.mjs";

/** The characters in roles 0 and 1 of the native program (src/fight/protocol.ts's sides()), null for nobody. */
export type Seats = readonly [string, string | null];
export type Plan = { seats: Seats } & ({ mode: "duel"; setup: DuelSetup } | { mode: "melee"; setup: MeleeSetup });

const check: (ok: unknown, why: string) => asserts ok = (ok, why) => { if (!ok) throw new Error(why); };
const by = (p: Participant) => p.controller.by;

/** The native fight for a request. `swap`: the fighters trade seats, where the programs tell them apart by nothing else. */
export function plan(request: EncounterRequest, swap = false): Plan {
  const { participants, setup, seed } = request;
  check(new Set(participants.map(p => p.character)).size === participants.length, "A character can be in a fight only once.");
  if (setup.kind === "duel") {
    check(participants.length === 2 && participants[0].side !== participants[1].side && participants.every(p => p.part === "fighter"),
      "A duel needs two fighters, each on a side of his own.");
    const seated = swap ? [participants[1], participants[0]] : participants;
    const skills = seated.map(p => setup.fighters[p.character]);
    check(skills.every(Boolean), "A duel needs both swordsmanships.");
    const ai = seated.map((p, i) => {
      if (by(p) !== "ai") return undefined;
      const skill = duelSkill(setup.difficulty, skills[i].swordsmanship, skills[1 - i].swordsmanship);
      const bias = Math.max(-1, Math.min(0, (skills[i].temperament ?? 0) + (skill >> 1) - 1));
      return { skill, bias, seed: characterSeed(seed, p.character) };
    });
    return { mode: "duel", seats: [seated[0].character, seated[1].character], setup: { background: setup.background, seed, ai,
      wounded: +!!seated[0].wounded | +!!seated[1].wounded << 1, turned: seated[0].character > seated[1].character } };
  }

  const place = places.find(p => p.mission === setup.mission);
  check(place, "There is no melee for mission " + setup.mission + ".");
  const guards = participants.filter(p => p.part === "guards"), samurai = participants.filter(p => p.part !== "guards");
  check(samurai.length && samurai.length <= 2 && guards.length <= 1 && participants.length <= 2,
    "A melee takes one or two samurai, or one against whoever directs the guards.");
  check(samurai.every(p => by(p) === "human"), "An AI cannot play a samurai in a melee yet.");
  check(!participants.some(p => p.wounded), "A samurai cannot start a melee wounded yet.");
  const common = { mission: setup.mission, level: setup.difficulty, seed };
  if (samurai.length === 1) {
    check(!guards.length || guards[0].side !== samurai[0].side, "The guards' director is the samurai's enemy.");
    return { mode: "melee", seats: [samurai[0].character, guards[0]?.character ?? null],
      setup: { ...common, play: Play.Guards, nativeGuards: !guards.length || by(guards[0]) === "ai" } };
  }
  if (samurai[0].side === samurai[1].side) {
    const [a, b] = swap ? [samurai[1], samurai[0]] : samurai;
    return { mode: "melee", seats: [a.character, b.character], setup: { ...common, play: Play.Together } };
  }
  let seated = swap ? [samurai[1], samurai[0]] : samurai;
  if (place.ground !== "open") {
    // Here the roles are the mission's: the intruder is role 0 in a castle, the owner at home.
    const parts = place.ground === "castle" ? ["intruder", "owner"] : ["owner", "intruder"];
    seated = parts.map(part => samurai.find(p => p.part === part)!);
    check(seated.every(Boolean), "Two enemies here are its intruder and its owner.");
  }
  return { mode: "melee", seats: [seated[0].character, seated[1].character],
    setup: { ...common, play: Play.Against, alone: !!setup.alone } };
}

function record(request: EncounterRequest, winner: string | null, of: (p: Participant) => Pick<EncounterResult["participants"][0], "fate" | "wounds">): EncounterResult {
  const { world, action, encounter, step, attempt, objective, participants, setup } = request;
  return { world, action, encounter, step, attempt, objective, kind: setup.kind, winner,
    participants: participants.map(p => ({ household: p.household, character: p.character, ...of(p) })) };
}
const sideOf = (request: EncounterRequest, character: string | null) =>
  request.participants.find(p => p.character === character)?.side ?? null;

export function duelResult(request: EncounterRequest, { seats }: Plan, end: DuelEnd): EncounterResult {
  const lost = end.fell || end.withdrew;
  return record(request, lost === 1 || lost === 2 ? sideOf(request, seats[2 - lost]) : null, p => {
    const role = seats.indexOf(p.character);
    return { fate: end.fell >> role & 1 ? "fell" : end.withdrew >> role & 1 ? "withdrew" : "survived", wounds: end.wounds[role] };
  });
}

/** The shared block's `won` and `fell` speak of the program's own samurai only: they never decide a character's fate. */
export function meleeResult(request: EncounterRequest, { seats, setup }: Plan & { mode: "melee" }, end: MeleeEnd): EncounterResult {
  const against = setup.play === Play.Against, done = end.won || end.duel || end.cleared;
  const samurai = seats.filter((c, role) => c && !(setup.play === Play.Guards && role)) as string[];
  const fell = (c: string) => samurai.includes(c) && end.wounds[seats.indexOf(c)] >= 2;
  const standing = samurai.filter(c => !fell(c));
  const winner = against ? end.loser < 0 ? null : sideOf(request, seats[1 - end.loser])
    : done && standing.length ? sideOf(request, seats[0])
    : setup.play === Play.Guards ? sideOf(request, seats[1]) : null;
  const result = record(request, winner, p => {
    const role = seats.indexOf(p.character);
    if (!samurai.includes(p.character)) return { fate: "survived", wounds: 0 };
    const left = against ? end.loser === role : !done;
    return { fate: fell(p.character) ? "fell" : left ? "withdrew" : "survived", wounds: end.wounds[role] };
  });
  result.guards = { felled: end.kills, total: end.guards };
  // (the program sets it outside castles whatever happened, even with nobody left to escape)
  result.escaped = end.escaped && standing.length > 0;
  if (end.duel && standing.length && !against)
    result.duel = { challengers: standing, opponent: request.setup.kind === "melee" ? request.setup.lord : undefined };
  return result;
}

export type Running = {
  plan: Plan;
  result: Promise<EncounterResult>;
  /** Controls for a character who fights; `guard`: the assignment they are meant for, from the guards' director. */
  input(character: string, held: number, tapped: number, guard?: number): void;
  surrender(character: string): void;
  pause(paused: boolean): void;
};

/** Runs a request in a worker, at the pace of play. `show` gets the worker's screens and status: see fight-worker.mjs. */
export function start(game: FightGame, request: EncounterRequest, { swap = false, show = (_message: object) => {} } = {}): Running {
  const planned = plan(request, swap);
  const worker = new Worker(new URL("../fight-worker.mjs", import.meta.url),
    { execArgv: [], workerData: { mode: planned.mode, game, setup: planned.setup } });
  let over = false, finish: (result: EncounterResult) => void, fail: (why: Error) => void, wounds = planned.seats.map(() => 0);
  const result = new Promise<EncounterResult>((resolve, reject) => { finish = resolve; fail = reject; });
  worker.on("message", message => {
    if (over) return;
    if (message.status) wounds = message.status.wounds;
    if (!message.end) return show(message);
    over = true;
    finish(planned.mode === "duel" ? duelResult(request, planned, message.end) : meleeResult(request, planned, message.end));
  });
  worker.on("error", why => { over = true; fail(why instanceof Error ? why : new Error(String(why))); });
  worker.on("exit", () => { if (!over) over = true, fail(new Error("The fight stopped.")); });
  const role = (character: string) => {
    const at = planned.seats.indexOf(character);
    check(at >= 0, character + " is not in this fight.");
    return at;
  };
  return {
    plan: planned,
    result,
    input(character, held, tapped, guard = 0) { worker.postMessage({ role: role(character), held, tapped, guard }); },
    pause(paused) { worker.postMessage({ paused }); },
    surrender(character) {
      const gone = role(character);
      if (over) return;
      over = true;
      void worker.terminate();
      const side = sideOf(request, character);
      const other = request.participants.find(p => p.side !== side);
      const directs = planned.mode === "melee" && planned.setup.play === Play.Guards;
      finish(record(request, other?.side ?? null, p => {
        const at = planned.seats.indexOf(p.character);
        const own = directs && at === 1 ? 0 : wounds[at];
        return { fate: at === gone ? "surrendered" : planned.mode === "melee" && own >= 2 ? "fell" : "survived", wounds: own };
      }));
    },
  };
}
