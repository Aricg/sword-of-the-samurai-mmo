// A campaign's duel, melee or battle on the native programs: who takes which of their two roles, and whose each result is.
import { Worker } from "node:worker_threads";
import { characterSeed, duelSkill, type BattleControl, type BattleEnd, type DuelEnd, type EncounterRequest, type EncounterResult,
  type MeleeEnd, type Participant } from "../../src/campaign/encounter.ts";
import { places, Play } from "../../src/fight/protocol.ts";
import { stepTime } from "../battle-engine.ts";
import type { DuelSetup, FightGame, MeleeSetup } from "../fight-engine.mjs";
import { openBattle, type BattleSetup, type CampaignBattle } from "./battle.ts";

/** The characters in roles 0 and 1 of the native program (src/fight/protocol.ts's sides()), null for nobody. */
export type Seats = readonly [string, string | null];
export type Plan = { seats: Seats } & ({ mode: "duel"; setup: DuelSetup } | { mode: "melee"; setup: MeleeSetup } | { mode: "battle"; setup: BattleSetup });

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
      const skill = duelSkill(skills[i].swordsmanship);
      const bias = Math.max(-1, Math.min(0, (skills[i].temperament ?? 0) + (skill >> 1) - 1));
      return { skill, bias, seed: characterSeed(seed, p.character) };
    });
    return { mode: "duel", seats: [seated[0].character, seated[1].character], setup: { background: setup.background, seed, ai,
      wounded: +!!seated[0].wounded | +!!seated[1].wounded << 1, turned: seated[0].character > seated[1].character } };
  }

  if (setup.kind === "battle") {
    const { attacker, castle = false, rank, commanders, forces, irregulars = [] } = setup;
    const sides = [...new Set([...participants, ...forces].map(p => p.side))];
    check(sides.length === 2 && sides.includes(attacker) && irregulars.every(s => sides.includes(s)), "A battle has two sides, one of them attacking.");
    check(participants.every(p => p.part === "commander" || p.part === "ally"), "In a battle one commands or is an ally.");
    check([1, 2, 3].includes(rank), "A battle's rank is 1 to 3.");
    check(forces.every(f => Number.isSafeInteger(f.troops) && f.troops >= 0), "Troops are whole numbers.");
    // The seats follow the attack, never the order of the request or anybody's colour.
    const seated = [attacker, sides.find(s => s !== attacker)!];
    if (swap) seated.reverse();
    const led = seated.map(s => {
      const own = participants.filter(p => p.side === s && p.part === "commander");
      check(own.length === 1, "Each side of a battle has one commander.");
      return own[0];
    });
    const generalship = led.map(p => commanders[p.character]?.generalship);
    check(generalship.every(g => g >= 1 && g <= 128), "A battle needs both generalships, 1 to 128.");
    const troops = seated.map(s => forces.reduce((sum, f) => sum + (f.side === s ? f.troops : 0), 0));
    check(troops.every(Boolean), "Both sides of a battle need troops.");
    // BATTLE.EXE takes at most 128: larger armies are scaled down together.
    const scale = Math.max(128, ...troops) / 128;
    return { mode: "battle", seats: [led[0].character, led[1].character], setup: { seed, castle, rank, generalship,
      attacker: seated[0] === attacker ? 0 : 1, sizes: troops.map(n => Math.max(1, Math.round(n / scale))),
      irregulars: seated.map(s => irregulars.includes(s)), ai: led.map(p => by(p) === "ai") } };
  }

  check(participants.every(p => p.part !== "commander" && p.part !== "ally"), "A melee has no commanders.");
  const place = places.find(p => p.mission === setup.mission);
  check(place, "There is no melee for mission " + setup.mission + ".");
  const guards = participants.filter(p => p.part === "guards"), samurai = participants.filter(p => p.part !== "guards");
  check(samurai.length && samurai.length <= 2 && guards.length <= 1 && participants.length <= 2,
    "A melee takes one or two samurai, or one against whoever directs the guards.");
  const common = { mission: setup.mission, level: setup.difficulty, seed };
  const ai = (...seated: Participant[]) => seated.map(p => by(p) === "ai" ? characterSeed(seed, p.character) : undefined);
  const wounds = (a: Participant, b?: Participant) => +!!a.wounded | +!!b?.wounded << 1;
  if (samurai.length === 1) {
    check(!guards.length || guards[0].side !== samurai[0].side, "The guards' director is the samurai's enemy.");
    return { mode: "melee", seats: [samurai[0].character, guards[0]?.character ?? null],
      setup: { ...common, ai: ai(samurai[0]), wounded: wounds(samurai[0]), play: Play.Guards, nativeGuards: !guards.length || by(guards[0]) === "ai" } };
  }
  if (samurai[0].side === samurai[1].side) {
    const [a, b] = swap ? [samurai[1], samurai[0]] : samurai;
    return { mode: "melee", seats: [a.character, b.character], setup: { ...common, ai: ai(a, b), wounded: wounds(a, b), play: Play.Together } };
  }
  let seated = swap ? [samurai[1], samurai[0]] : samurai;
  if (place.ground !== "open") {
    // Here the roles are the mission's: the intruder is role 0 in a castle, the owner at home.
    const parts = place.ground === "castle" ? ["intruder", "owner"] : ["owner", "intruder"];
    seated = parts.map(part => samurai.find(p => p.part === part)!);
    check(seated.every(Boolean), "Two enemies here are its intruder and its owner.");
  }
  return { mode: "melee", seats: [seated[0].character, seated[1].character],
    setup: { ...common, ai: ai(seated[0], seated[1]), wounded: wounds(seated[0], seated[1]), play: Play.Against, alone: !!setup.alone } };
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
  // (two enemies can fell each other at once: a draw, as in a duel)
  const winner = against ? end.loser < 0 || !standing.length ? null : sideOf(request, seats[1 - end.loser])
    : done && standing.length ? sideOf(request, seats[0])
    : setup.play === Play.Guards ? sideOf(request, seats[1]) : null;
  const result = record(request, winner, p => {
    const role = seats.indexOf(p.character);
    if (!samurai.includes(p.character)) return { fate: "survived", wounds: +!!p.wounded };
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

/**
 * Each household loses its share of its side's losses. (RP divides the armies by its scale before the battle and, by
 * mistake, the losses too after it.)
 */
export function battleResult(request: EncounterRequest, { seats }: Plan, end: BattleEnd, surrendered?: string): EncounterResult {
  const { setup } = request;
  check(setup.kind === "battle", "This was no battle.");
  const sides = seats.map(c => sideOf(request, c)!);
  // (an army on its way out does not win by the enemy's leaving first)
  const gaveUp = surrendered === undefined ? -1 : seats.indexOf(surrendered);
  const winner = gaveUp >= 0 ? sides[1 - gaveUp] : end.standing === null || end.withdrew[end.standing] ? null : sides[end.standing];
  const result = record(request, winner, p => ({ wounds: +!!p.wounded,
    fate: p.character === surrendered ? "surrendered" : end.withdrew[sides.indexOf(p.side)] ? "withdrew" : "survived" }));
  const lost = setup.forces.map(() => 0);
  sides.forEach((side, role) => {
    const own = setup.forces.flatMap((f, i) => f.side === side ? [i] : []);
    const share = 1 - end.left[role] / end.started[role];
    let over = Math.round(own.reduce((sum, i) => sum + setup.forces[i].troops, 0) * share);
    const rest = (i: number) => setup.forces[i].troops * share - lost[i];
    for (const i of own) over -= lost[i] = Math.floor(setup.forces[i].troops * share);
    // What is left over goes to the largest fractions.
    for (const i of own.sort((a, b) => rest(b) - rest(a)).slice(0, Math.max(0, over))) lost[i]++;
  });
  result.forces = setup.forces.map((f, i) => ({ ...f, lost: lost[i] }));
  return result;
}

export type Running = {
  plan: Plan;
  result: Promise<EncounterResult>;
  /** A battle's commander's. */
  command(character: string, control: BattleControl): void;
  /** Controls for a character who fights; `guard`: the assignment they are meant for, from the guards' director. */
  input(character: string, held: number, tapped: number, guard?: number): void;
  surrender(character: string): void;
  pause(paused: boolean): void;
};

const unfit = () => { throw new Error("These controls are for another kind of fight."); };

/** In this thread, which has the time for it: a step takes a small part of its 160 ms. */
function startBattle(request: EncounterRequest, planned: Plan & { mode: "battle" }, show: (message: object) => void): Running {
  let battle: CampaignBattle | undefined, timer: ReturnType<typeof setInterval> | undefined, paused = false, over = false;
  let finish: (result: EncounterResult) => void, fail: (why: Error) => void;
  const result = new Promise<EncounterResult>((resolve, reject) => { finish = resolve; fail = reject; });
  // Each human commander is told only what he sees.
  const tell = () => planned.seats.forEach((character, role) => {
    if (!planned.setup.ai[role])
      show({ character, live: battle!.live, ready: battle!.ready[role], otherReady: battle!.ready[1 - role], frame: battle!.models[role].snapshot() });
  });
  const stop = (surrendered?: string) => {
    over = true;
    clearInterval(timer);
    finish(battleResult(request, planned, battle!.end(), surrendered));
  };
  const loaded = openBattle(planned.setup).then(b => {
    battle = b;
    tell();
    timer = setInterval(() => {
      if (paused || over) return;
      try {
        const done = b.step();
        if (b.live) tell();
        if (done) stop();
      } catch (why) {
        over = true;
        clearInterval(timer);
        fail(why as Error);
      }
    }, stepTime);
  });
  loaded.catch(why => { over = true; fail(why); });
  const role = (character: string) => {
    const at = planned.seats.indexOf(character);
    check(at >= 0, character + " does not command in this battle.");
    return at;
  };
  const act = (what: () => void) => { void loaded.then(() => { if (!over) what(); }).catch(() => {}); };
  return {
    plan: planned,
    result,
    input: unfit,
    command(character, control) {
      const at = role(character);
      act(() => {
        battle!.control(at, control);
        if (!battle!.live) tell();
      });
    },
    surrender(character) { role(character); act(() => stop(character)); },
    pause(now) { paused = now; },
  };
}

/**
 * Runs a request, at the pace of play: a duel or melee in a worker, whose screens and status `show` gets (see
 * fight-worker.mjs), a battle here, `show` getting each human commander's view of it. A battle needs no game files.
 */
export function start(game: FightGame | undefined, request: EncounterRequest, { swap = false, show = (_message: object) => {} } = {}): Running {
  const planned = plan(request, swap);
  if (planned.mode === "battle") return startBattle(request, planned, show);
  check(game, "A duel or melee needs the game's files.");
  const worker = new Worker(new URL("../fight-worker.mjs", import.meta.url),
    { execArgv: [], workerData: { mode: planned.mode, game, setup: planned.setup } });
  let over = false, finish: (result: EncounterResult) => void, fail: (why: Error) => void, 
    wounds = planned.seats.map(c => +!!request.participants.find(p => p.character === c)?.wounded);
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
    command: unfit,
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
        const own = directs && at === 1 ? +!!p.wounded : wounds[at];
        return { fate: at === gone ? "surrendered" : planned.mode === "melee" && own >= 2 ? "fell" : "survived", wounds: own };
      }));
    },
  };
}
