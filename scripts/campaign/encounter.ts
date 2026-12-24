// A campaign's duel, melee or battle on the native programs: who takes which of their two roles, and whose each result is.
import { Worker } from "node:worker_threads";
import { characterSeed, duelSkill, type BattleControl, type BattleEnd, type DuelEnd, type DuelStep, type EncounterRequest, type EncounterResult,
  type Force, type MeleeEnd, type Participant } from "../../src/campaign/encounter.ts";
import type { BattleFrame, Side } from "../../src/battle/model.ts";
import { grounds, Play, type FightState } from "../../src/fight/protocol.ts";
import { stepTime } from "../battle-engine.ts";
import type { DuelSetup, FightGame, MeleeSetup } from "../fight-engine.mjs";
import { MeleeScreens } from "../melee-screens.ts";
import { openBattle, type BattleSetup, type CampaignBattle } from "./battle.ts";

/** The characters in roles 0 and 1 of the native program (src/fight/protocol.ts's sides()), null for nobody. */
export type Seats = readonly [string, string | null];
export type Plan = { seats: Seats } & ({ mode: "duel"; setup: DuelSetup } | { mode: "melee"; setup: MeleeSetup } | { mode: "battle"; setup: BattleSetup;
  /** How many of the request's men one of the program's stands for. */
  scale: number });

const check: (ok: unknown, why: string) => asserts ok = (ok, why) => { if (!ok) throw new Error(why); };
const by = (p: Participant) => p.controller.by;

/** Who is red (B) and who blue, by character. */
export type Colors = Record<string, Side>;
/**
 * The native fight for a request. `swap`: the fighters trade seats, where the programs tell them apart by nothing else.
 * Colours decide nothing in a duel or melee. In a battle red is the army at the bottom: they choose the attacker's seat
 * instead of `swap`.
 */
export function plan(request: EncounterRequest, swap = false, colors?: Colors): Plan {
  const { setup, participants } = request;
  if (colors && setup.kind === "battle")
    swap = participants.some(p => p.side === setup.attacker && p.part === "commander" && colors[p.character] === "A");
  const planned = seat(request, swap);
  if (planned.mode === "melee") planned.setup.blue = colors?.[planned.seats[0]] === "A";
  return planned;
}
/** How the AI fights for somebody in a duel. */
function duellist({ swordsmanship, temperament = 0 }: DuelStep["fighters"][string]) {
  const skill = duelSkill(swordsmanship);
  return { skill, bias: Math.max(-1, Math.min(0, temperament + (skill >> 1) - 1)) };
}
function seat(request: EncounterRequest, swap: boolean): Plan {
  const { participants, setup, seed } = request;
  check(new Set(participants.map(p => p.character)).size === participants.length, "A character can be in a fight only once.");
  if (setup.kind === "duel") {
    check(participants.length === 2 && participants[0].side !== participants[1].side && participants.every(p => p.part === "fighter"),
      "A duel needs two fighters, each on a side of his own.");
    const seated = swap ? [participants[1], participants[0]] : participants;
    const skills = seated.map(p => setup.fighters[p.character]);
    check(skills.every(Boolean), "A duel needs both swordsmanships.");
    const ai = seated.map((p, i) => by(p) === "ai" ? { ...duellist(skills[i]), seed: characterSeed(seed, p.character) } : undefined);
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
    return { mode: "battle", scale, seats: [led[0].character, led[1].character], setup: { seed, castle, rank, generalship,
      attacker: seated[0] === attacker ? 0 : 1, sizes: troops.map(n => Math.max(1, Math.round(n / scale))),
      irregulars: seated.map(s => irregulars.includes(s)), ai: led.map(p => by(p) === "ai") } };
  }

  check(participants.every(p => p.part !== "commander" && p.part !== "ally"), "A melee has no commanders.");
  const place = grounds.find(p => p.mission === setup.mission);
  check(place, "There is no melee for mission " + setup.mission + ".");
  const guards = participants.filter(p => p.part === "guards"), samurai = participants.filter(p => p.part !== "guards");
  check(samurai.length && samurai.length <= 2 && guards.length <= 1 && participants.length <= 2,
    "A melee takes one or two samurai, or one against whoever directs the guards.");
  const hired = (...seated: Participant[]) => seated.map(p => setup.ninjas?.[p.character] ?? 0);
  const common = { mission: setup.mission, level: setup.difficulty, seed, lord: !!setup.lord, ...setup.place && { place: setup.place } };
  const ai = (...seated: Participant[]) => seated.map(p => by(p) === "ai" ? characterSeed(seed, p.character) : undefined);
  const wounds = (a: Participant, b?: Participant) => +!!a.wounded | +!!b?.wounded << 1;
  if (samurai.length === 1) {
    check(!guards.length || guards[0].side !== samurai[0].side, "The guards' director is the samurai's enemy.");
    return { mode: "melee", seats: [samurai[0].character, guards[0]?.character ?? null],
      setup: { ...common, ai: ai(samurai[0]), ninjas: hired(samurai[0]), wounded: wounds(samurai[0]), play: Play.Guards, nativeGuards: !guards.length || by(guards[0]) === "ai" } };
  }
  if (samurai[0].side === samurai[1].side) {
    const [a, b] = swap ? [samurai[1], samurai[0]] : samurai;
    return { mode: "melee", seats: [a.character, b.character], setup: { ...common, ai: ai(a, b), ninjas: hired(a, b), wounded: wounds(a, b), play: Play.Together } };
  }
  let seated = swap ? [samurai[1], samurai[0]] : samurai;
  const defended = samurai.some(p => p.part === "defender");
  check(!defended || (place.ground === "castle" && setup.lord && !setup.alone), "A defender needs a lord in his castle.");
  if (place.ground !== "open") {
    // Here the roles are the mission's: the intruder is role 0 in a castle, the owner at home.
    const parts = place.ground === "castle" ? ["intruder", defended ? "defender" : "owner"] : ["owner", "intruder"];
    seated = parts.map(part => samurai.find(p => p.part === part)!);
    check(seated.every(Boolean), "Two enemies here are its intruder and its owner.");
  }
  return { mode: "melee", seats: [seated[0].character, seated[1].character],
    setup: { ...common, ai: ai(seated[0], seated[1]), ninjas: hired(seated[0], seated[1]), wounded: wounds(seated[0], seated[1]), play: Play.Against, alone: !!setup.alone, defended } };
}

function record(request: EncounterRequest, winner: string | null, of: (p: Participant) => Pick<EncounterResult["participants"][0], "fate" | "wounds">): EncounterResult {
  const { world, action, encounter, step, attempt, objective, participants, setup } = request;
  return { world, action, encounter, step, attempt, objective, kind: setup.kind, winner,
    participants: participants.map(p => ({ household: p.household, character: p.character, ...p.name && { name: p.name }, ...of(p) })) };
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
  // (a lord's defender stands in the way of a mission, which is the intruder's as if he were alone)
  const against = setup.play === Play.Against && !setup.defended, done = end.won || end.duel || end.cleared;
  const samurai = seats.filter((c, role) => c && !(setup.play === Play.Guards && role)) as string[];
  const fell = (c: string) => samurai.includes(c) && end.wounds[seats.indexOf(c)] >= 2;
  const standing = samurai.filter(c => !fell(c));
  // (two enemies can fell each other at once: a draw, as in a duel)
  const winner = against ? end.loser < 0 || !standing.length ? null : sideOf(request, seats[1 - end.loser])
    : done && (setup.defended ? !fell(seats[0]) : standing.length) ? sideOf(request, seats[0])
    : setup.play === Play.Guards || setup.defended ? sideOf(request, seats[1]) : null;
  const result = record(request, winner, p => {
    const role = seats.indexOf(p.character);
    if (!samurai.includes(p.character)) return { fate: "survived", wounds: +!!p.wounded };
    const left = against ? end.loser === role : !done && !(setup.defended && role);
    return { fate: fell(p.character) ? "fell" : left ? "withdrew" : "survived", wounds: end.wounds[role] };
  });
  result.guards = { felled: end.kills, total: end.guards };
  // (the program sets it outside castles whatever happened, even with nobody left to escape)
  result.escaped = end.escaped && standing.length > 0;
  const challengers = setup.defended ? standing.filter(c => c === seats[0]) : standing;
  if (end.duel && challengers.length && !against)
    result.duel = { challengers, opponent: request.setup.kind === "melee" ? request.setup.lord : undefined };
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

/** Whose wounds he may know while a step lasts: in a duel both, else his own side's, and the guards' director the samurai's. */
export function visibleWounds(request: EncounterRequest, viewer: Participant | undefined, wounds: Record<string, number>): Record<string, number | null> {
  return Object.fromEntries(request.participants.map(p => [p.character,
    viewer && (request.setup.kind === "duel" || p.side === viewer.side || viewer.part === "guards") ? wounds[p.character] : null]));
}

/** What one human participant is shown: his own screen, what he knows of the fight, or his view of a battle. */
export type FightStatus = Pick<FightState, "felled" | "guard" | "assignment" | "choices"> & { wounds: Record<string, number | null> };
export type BattleShown = { live: boolean; ready: boolean; otherReady: boolean; frame: BattleFrame };
export type Shown = { character: string } & ({ screen: Uint8Array; late?: number } | { status: FightStatus } | BattleShown);

export type Running = {
  plan: Plan;
  result: Promise<EncounterResult>;
  /** A battle's commander's, or an ally's unit orders for his commander's army. */
  command(character: string, control: BattleControl): void;
  /** Controls for a character who fights; `guard`: the assignment they are meant for, from the guards' director. */
  input(character: string, held: number, tapped: number, guard?: number): void;
  /** The guards' director takes another one. */
  cycle(character: string): void;
  surrender(character: string): void;
  /** The AI goes on for him, to the end of the fight. */
  standIn(character: string): void;
  /** Somebody comes into it, who is in its request already. In a battle with `force`, as an ally or as the commander in the AI's place. */
  arrive(participant: Participant, force?: Force): Plan;
  /** Nobody is left to play or watch: the rest goes by faster. */
  hurry(): void;
  pause(paused: boolean): void;
  /** Ends it without a result. */
  stop(): void;
};

const unfit = () => { throw new Error("These controls are for another kind of fight."); };

/** The wounds that kill. */
export const fatal = { duel: 4, melee: 2 };

/** How much faster a fight goes on without any people. */
const hurried = 8;

/** In this thread, which has the time for it: a step takes a small part of its 160 ms. */
function startBattle(request: EncounterRequest, planned: Plan & { mode: "battle" }, show: (message: Shown) => void): Running {
  let battle: CampaignBattle | undefined, timer: ReturnType<typeof setInterval> | undefined, paused = false, over = false;
  let finish: (result: EncounterResult) => void, fail: (why: Error) => void;
  const result = new Promise<EncounterResult>((resolve, reject) => { finish = resolve; fail = reject; });
  // Each human commander is told only what he sees, and neither the enemy's generalship nor the size of his army. An
  // ally watches his commander's view.
  const viewers = () => planned.seats.map(c => request.participants.filter(p => by(p) === "human" &&
    (p.character === c || p.part === "ally" && p.side === sideOf(request, c))));
  const tell = () => viewers().forEach((people, role) => {
    const { live, ready, models } = battle!, frame = models[role].snapshot();
    const setup = { ...frame.setup, ...role ? { playerSize: 0, generalship: 0 } : { enemySize: 0, enemyGeneralship: 0 } };
    for (const { character } of people)
      show({ character, live, ready: ready[role], otherReady: ready[1 - role], frame: { ...frame, setup } });
  });
  const stop = (surrendered?: string) => {
    over = true;
    clearInterval(timer);
    finish(battleResult(request, planned, battle!.end(), surrendered));
  };
  const loaded = openBattle(planned.setup).then(b => {
    battle = b;
    if (over) return;
    tell();
    run(stepTime);
  });
  const run = (every: number) => {
    clearInterval(timer);
    timer = setInterval(() => {
      if (paused || over) return;
      try {
        const done = battle!.step();
        if (battle!.live) tell();
        if (done) stop();
      } catch (why) {
        over = true;
        clearInterval(timer);
        fail(why as Error);
      }
    }, every);
  };
  loaded.catch(why => { over = true; fail(why); });
  const role = (character: string) => {
    const at = planned.seats.indexOf(character);
    check(at >= 0, character + " does not command in this battle.");
    return at;
  };
  /** The army he gives orders to: his own, or as an ally his commander's. */
  const army = (character: string) => {
    const p = request.participants.find(p => p.character === character);
    return p?.part === "ally" ? planned.seats.findIndex(c => sideOf(request, c) === p.side) : role(character);
  };
  const act = (what: () => void) => { void loaded.then(() => { if (!over) what(); }).catch(() => {}); };
  return {
    plan: planned,
    result,
    input: unfit,
    cycle: unfit,
    standIn(character) {
      const at = role(character);
      act(() => {
        battle!.standIn(at);
        if (!battle!.live || paused) tell();
      });
    },
    arrive({ character, side, part }, force) {
      const at = planned.seats.findIndex(c => sideOf(request, c) === side);
      check(at >= 0, character + " has no army in this battle.");
      if (part === "commander") planned = { ...planned, seats: at ? [planned.seats[0], character] : [character, planned.seats[1]] };
      act(() => {
        run(stepTime);
        if (part === "commander") battle!.lead(at);
        if (force?.troops) battle!.reinforce(at, Math.max(1, Math.min(128, Math.round(force.troops / planned.scale))));
        if (!battle!.live || paused) tell();
      });
      return planned;
    },
    hurry() { act(() => run(stepTime / hurried)); },
    command(character, control) {
      const at = army(character);
      check(at >= 0, character + " has no army in this battle.");
      act(() => {
        battle!.control(at, control);
        if (!battle!.live || paused) tell();
      });
    },
    surrender(character) { role(character); act(() => stop(character)); },
    pause(now) { paused = now; },
    stop() {
      over = true;
      clearInterval(timer);
    },
  };
}

/**
 * Runs a request, at the pace of play: a duel or melee in a worker, a battle here. `show` gets what each human
 * participant may see, and nothing else of the fight. A battle needs no game files.
 */
export function start(game: FightGame | undefined, request: EncounterRequest,
    { swap = false, colors, show = () => {} }: { swap?: boolean; colors?: Colors; show?: (message: Shown) => void } = {}): Running {
  let planned = plan(request, swap, colors);
  if (planned.mode === "battle") return startBattle(request, planned, show);
  check(game, "A duel or melee needs the game's files.");
  const worker = new Worker(new URL("../fight-worker.mjs", import.meta.url),
    { execArgv: [], workerData: { mode: planned.mode, game, setup: planned.setup } });
  let over = false, finish: (result: EncounterResult) => void, fail: (why: Error) => void,
    wounds = planned.seats.map(c => +!!request.participants.find(p => p.character === c)?.wounded);
  const result = new Promise<EncounterResult>((resolve, reject) => { finish = resolve; fail = reject; });
  const directs = () => planned.mode === "melee" && planned.setup.play === Play.Guards;
  let viewers = planned.seats.map(c => request.participants.find(p => p.character === c && by(p) === "human"));
  // (the wounds of whoever directs the guards are not those of his guard, which the program tells)
  const own = (p: Participant) => directs() && p.part === "guards" ? +!!p.wounded : wounds[planned.seats.indexOf(p.character)];
  const drawing = new MeleeScreens();
  let guard: number | undefined;
  // The worker tells of hidden people and the whole map: only what is cut out for a viewer leaves here.
  function tell({ screen, melee, late, status }: any) {
    if (screen) {
      if (!viewers.some(Boolean)) return;
      const screens = melee ? drawing.compose(screen, melee, guard) : [screen, screen];
      viewers.forEach((p, role) => { if (p) show({ character: p.character, screen: screens[role], late }); });
    } else if (status) {
      const { felled, guard: directed, assignment, choices } = status;
      wounds = status.wounds;
      guard = directed?.slot;
      const all = Object.fromEntries(request.participants.map(p => [p.character, own(p)]));
      for (const p of viewers) if (p) show({ character: p.character, status: { wounds: visibleWounds(request, p, all), felled,
        ...p.part === "guards" && { guard: directed, assignment, choices } } });
    }
  }
  worker.on("message", message => {
    if (over) return;
    if (!message.end) return tell(message);
    over = true;
    finish(planned.mode === "melee" ? meleeResult(request, planned, message.end) : duelResult(request, planned, message.end));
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
    standIn(character) {
      const { setup } = request;
      worker.postMessage({ role: role(character), ai: setup.kind === "duel" ? duellist(setup.fighters[character]) : true });
    },
    arrive(participant) {
      const { character, part, wounded } = participant;
      check(planned.mode === "melee" && !planned.seats[1], "Nobody else can come into this fight.");
      const { ai, ...setup } = planned.setup;
      planned = { ...planned, seats: [planned.seats[0], character], setup: { ...setup, ai: ai && [ai[0], undefined],
        ...part === "guards" ? { play: Play.Guards, nativeGuards: false } : part === "defender" ? { play: Play.Against, defended: true } : { play: Play.Together } } };
      viewers = [viewers[0], participant];
      wounds = [wounds[0], +!!wounded];
      worker.postMessage({ join: part === "guards" ? "guards" : part === "defender" ? "defender" : "ally", wounded: !!wounded });
      return planned;
    },
    hurry() { worker.postMessage({ hurry: hurried }); },
    cycle(character) { if (directs() && role(character) === 1) worker.postMessage({ cycle: true }); },
    stop() {
      over = true;
      void worker.terminate();
    },
    pause(paused) { worker.postMessage({ paused }); },
    surrender(character) {
      const gone = role(character);
      // (nobody gives up once a duel's last wound is dealt: the program shows the fall, and tells who lies there)
      if (over || (planned.mode === "duel" && wounds.some(w => w >= fatal.duel))) return;
      over = true;
      void worker.terminate();
      const side = sideOf(request, character);
      const other = request.participants.find(p => p.side !== side);
      finish(record(request, other?.side ?? null, p => ({ wounds: own(p),
        fate: p.character === planned.seats[gone] ? "surrendered" : planned.mode === "melee" && own(p) >= 2 ? "fell" : "survived" })));
    },
  };
}
