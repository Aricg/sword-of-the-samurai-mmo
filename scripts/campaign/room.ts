// The room where a campaign's encounters are fought. The host asks for each with play(): who is in it, as whom, and its
// seed are the request's. Players bring nothing but their controls, which the ledger checks, and each is sent his own view.
import { WebSocket } from "ws";
import type { Side } from "../../src/battle/model.ts";
import { encodeFrame, opposite } from "../../src/battle/skirmish.ts";
import { EncounterLedger, ninjaLimit, type EncounterInput, type EncounterRequest, type EncounterResult, type Force, type Participant } from "../../src/campaign/encounter.ts";
import type { BattleMessage, EncounterMessage, EncounterState } from "../../src/campaign/protocol.ts";
import { change } from "../../src/fight/screens.ts";
import type { FightGame } from "../fight-engine.mjs";
import { FightWatch } from "../fight-watch.ts";
import type { Room } from "../play-server.ts";
import { fatal, plan, start, visibleWounds, type BattleShown, type Colors, type FightStatus, type Plan, type Running } from "./encounter.ts";

type Player = { socket: WebSocket; ready: boolean; sending: boolean; shown?: Uint8Array;
  /** When he last held a key down, and whether he has this battle's terrain. */
  lastInput: number; ground: boolean };
type Shown = { screen?: Uint8Array; status?: FightStatus; battle?: BattleShown };
type Step = { request: EncounterRequest; plan: Plan; colors: Colors; phase: EncounterState["phase"]; paused: boolean;
  views: Map<string, Shown>; running?: Running; watch?: FightWatch; result?: EncounterResult;
  /** How long it has been waiting for everybody to be ready, and for each player who is gone. */
  waited: number; gone: Map<string, number>; relieved: Set<string>;
  settle(result: EncounterResult): void | Promise<void>;
  finish(result: EncounterResult): void; fail(why: unknown): void };

export type EncounterRoom = Room<EncounterMessage> & {
  /**
   * Plays a step with whoever is in it, once they have all come. `colors` chooses them by character: otherwise everyone
   * keeps the one he had. Rejected if the fight breaks down: the same step can then be played again as the next attempt.
   * `settle` gets the result before anybody is told of it.
   */
  play(request: EncounterRequest, colors?: Colors, settle?: Step["settle"]): Promise<EncounterResult>;
  /** Whether somebody can still come into the fight. */
  open(): boolean;
  /** Whether the AI leads the army of that side. */
  leaderless(side: string): boolean;
  /** Somebody comes into it: with his men from his army's edge of a battlefield, or as the second one in a melee. */
  arrive(participant: Participant, force?: Force): void;
  /** Once nobody is connected. */
  empty(): Promise<void>;
};

/** For a campaign, whose players are not just names. */
export type Company = {
  /** Who somebody is, by his credential. */
  identify(credential: string): string | undefined;
  /**
   * The AI stands in for a player who is not `ready` in time, or gone for longer than `grace`, both in milliseconds. It
   * keeps his part to the end of the step.
   */
  ready: number; grace: number;
  /** Whether that time passes. */
  waiting(): boolean };

const playerOf = (p: Participant) => p.controller.by === "human" ? p.controller.player : undefined;
/** Allies lend their troops: a battle does not wait for them. */
const needed = (p: Participant) => p.controller.by === "human" && p.part !== "ally";

export function validEncounterMessage(input: unknown): input is EncounterMessage {
  if (!input || typeof input !== "object" || !("type" in input)) return false;
  if (input.type === "join") {
    const { player, code, credential } = input as Record<string, unknown>;
    return [player, code, credential].every(s => s === undefined || typeof s === "string");
  }
  // (the ledger checks the rest of an input)
  return input.type === "leave" || input.type === "input";
}

export function encounterRoom(load: () => FightGame, icons?: Uint8Array, company?: Company): EncounterRoom {
  const ledger = new EncounterLedger();
  const players = new Map<string, Player>(), roster = new Set<string>(), worn = new Map<string, Side>();
  let step: Step | undefined, last: EncounterResult | undefined, closed = false;
  let leaving: (() => void)[] = [];

  const mine = (player: string) => step?.request.participants.find(p => playerOf(p) === player);
  /** He is dead, and only watches how it goes on. */
  const fallen = (p: Participant) => {
    const { kind } = step!.request.setup;
    return kind !== "battle" && step!.phase === "fight" && (step!.views.get(p.character)?.status?.wounds[p.character] ?? 0) >= fatal[kind];
  };
  /** Somebody else's secret. */
  const barred = (player: string) => !!step?.request.secret && !mine(player) && !step.relieved.has(player);
  const complete = () => step!.request.participants.every(p => !needed(p) || fallen(p) || players.has(playerOf(p)!));

  /** Red and blue: a battle's two armies, otherwise its one or two people. */
  function dress({ participants, setup }: EncounterRequest, chosen: Colors = {}): Colors {
    const groups = setup.kind !== "battle" ? participants.map(p => [p])
      : [true, false].map(attacks => participants.filter(p => (p.side === setup.attacker) === attacks));
    const of = (colors: (character: string) => Side | undefined) => {
      const i = groups.findIndex(g => g.some(p => colors(p.character)));
      if (i < 0) return undefined;
      const color = groups[i].map(p => colors(p.character)).find(Boolean)!;
      return i ? opposite(color) : color;
    };
    const first = of(c => chosen[c]) ?? of(c => worn.get(c)) ?? "B";
    const colors: Colors = {};
    groups.forEach((g, i) => { for (const p of g) worn.set(p.character, colors[p.character] = i ? opposite(first) : first); });
    return colors;
  }

  function publish() {
    if (!step) return;
    const { request, phase, paused, views, colors, result } = step;
    const { world, action, encounter, step: n, attempt, participants, setup } = request;
    const came = Object.fromEntries(participants.map(p => [p.character, +!!p.wounded]));
    for (const [player, { socket }] of players) {
      if (socket.readyState !== WebSocket.OPEN || barred(player)) continue;
      const own = mine(player), { wounds = visibleWounds(request, own, came), ...status } = own && views.get(own.character)?.status || {};
      const state: EncounterState = { type: "state", player, character: own?.character, relieved: step.relieved.has(player) || undefined, id: { world, action, encounter, step: n, attempt },
        kind: setup.kind, mission: setup.kind === "melee" ? setup.mission : undefined, ninjaLimit: own && ninjaLimit(request, own.character), phase, paused,
        people: participants.map(p => {
          const name = playerOf(p), seat = step!.plan.seats.indexOf(p.character);
          return { character: p.character, name: p.name, household: p.household, side: p.side, part: p.part, color: colors[p.character], player: name,
            here: !name || players.has(name) || fallen(p), ready: !name || !!players.get(name)?.ready, seat: seat < 0 ? undefined : seat,
            ninjas: setup.kind === "melee" && own?.side === p.side ? setup.ninjas?.[p.character] : undefined,
            wounds: result ? result.participants.find(r => r.character === p.character)!.wounds : wounds[p.character] };
        }),
        seq: own ? ledger.seq(own.character) : 0, ...status, result: result ?? (last?.action === action ? last : undefined) };
      socket.send(JSON.stringify(state));
    }
  }
  /** His latest screen or battlefield. One screen is on its way to a client at a time: a slow one skips to the latest. */
  function show(name: string) {
    const player = players.get(name), own = mine(name), view = own && step!.views.get(own.character);
    if (!player || !view || player.socket.readyState !== WebSocket.OPEN) return;
    const { socket } = player;
    if (view.battle) {
      if (socket.bufferedAmount > 1024 * 1024) return socket.terminate();
      const { frame, ...rest } = view.battle;
      const message: BattleMessage = { type: "battle", ...rest, frame: encodeFrame(frame, !player.ground) };
      socket.send(JSON.stringify(message));
      player.ground = true;
      return;
    }
    const { screen } = view;
    if (!screen || player.sending || player.shown === screen) return;
    player.sending = true;
    const data = change(player.shown, screen), sent = step!.watch?.sends(name, socket, data.length);
    player.shown = screen;
    socket.send(data, () => {
      sent?.();
      player.sending = false;
      show(name);
    });
  }

  function begin() {
    const now = step!;
    now.phase = "fight";
    const broken = (why: unknown) => {
      if (step !== now || now.phase !== "fight") return;
      now.phase = "stopped";
      now.running?.stop();
      now.watch?.end();
      publish();
      now.fail(why);
    };
    const { setup } = now.request;
    if (setup.kind !== "battle") now.watch = new FightWatch(setup.kind === "melee" ? "melee, mission " + setup.mission + (setup.place ? " place " + setup.place : "") : "duel");
    try {
      now.running = start(now.request.setup.kind === "battle" ? undefined : load(), now.request, { colors: now.colors, show(message) {
        const { character, ...view } = message, shown = now.views.get(character) ?? {};
        now.views.set(character, shown);
        if ("status" in view) shown.status = view.status;
        else if ("screen" in view) shown.screen = view.screen, now.watch?.drew(view.late);
        else shown.battle = view;
        if (step !== now) return;
        if ("status" in view) return publish();
        const name = playerOf(now.request.participants.find(p => p.character === character)!);
        if (name) show(name);
      } });
    } catch (why) {
      return broken(why);
    }
    now.running.result.then(async result => {
      now.watch?.end();
      const { setup } = now.request;
      if (setup.kind === "melee" && setup.ninjas) result.ninjas = setup.ninjas;
      if (step !== now || !ledger.settle(result)) return;
      await now.settle(result);
      if (step !== now) return now.finish(result);
      now.phase = "over";
      now.paused = false;
      now.result = last = result;
      publish();
      now.finish(result);
    }, broken);
  }
  /** Fights begin once everyone in them has come and is ready. A battle's commanders deploy first. */
  function gather() {
    if (step?.phase === "gathering" && complete() &&
        (step.request.setup.kind === "battle" || step.request.participants.every(p => !needed(p) || players.get(playerOf(p)!)!.ready))) begin();
  }
  function pause(paused: boolean) {
    step!.paused = paused;
    step!.running?.pause(paused);
  }
  function handle(name: string, player: Player, input: EncounterInput) {
    // Late controls for an earlier step are expected around its end.
    if (!step || !ledger.accepts(name, input)) return;
    const { phase, running } = step, { character } = input;
    // (the dead neither stop the fight nor give it up)
    if (phase === "fight" && fallen(mine(name)!)) return;
    if ("act" in input) {
      if (input.act === "ready") {
        if (phase !== "gathering") return;
        player.ready = !player.ready;
        gather();
      } else if (phase !== "fight" || !running) return;
      else if (input.act === "pause") {
        if (!complete()) return;
        pause(!step.paused);
      } else if (input.act === "surrender") return running.surrender(character);
      else return step.paused ? undefined : running.cycle(character);
      return publish();
    }
    if ("ninjas" in input) {
      const { setup } = step.request;
      if (phase !== "gathering" || setup.kind !== "melee") return;
      setup.ninjas = { ...setup.ninjas, [character]: input.ninjas };
      return publish();
    }
    if (phase !== "fight" || !running) return;
    if ("battle" in input) return running.command(character, input.battle);
    if (step.paused) return;
    player.lastInput = input.held ? Date.now() : 0;
    running.input(character, input.held, input.tapped, input.guard);
  }
  /** The AI takes his part, for the rest of this step. */
  function standIn(p: Participant) {
    step!.relieved.add(playerOf(p)!);
    p.controller = { by: "ai" };
    const { setup } = step!.request;
    if (step!.phase === "gathering" && setup.kind === "melee") delete setup.ninjas?.[p.character];
    if (step!.phase === "gathering") step!.plan = plan(step!.request, false, step!.colors);
    else step!.running?.standIn(p.character);
  }
  /** Nobody has to wait for ever for somebody who went away, or never came. */
  function wait(ms: number) {
    if (!company || !step || (step.phase !== "gathering" && step.phase !== "fight") || !company.waiting()) return;
    const deploying = step.phase === "fight" ? step.request.participants.filter(p => step!.views.get(p.character)?.battle?.live === false && needed(p)) : [];
    if (step.phase === "gathering" || deploying.length) step.waited += ms;
    const { waited, gone, phase } = step, late = step.request.participants.filter(p => {
      const name = playerOf(p);
      if (name === undefined || !needed(p) || fallen(p)) return false;
      gone.set(name, players.has(name) ? 0 : (gone.get(name) ?? 0) + ms);
      return gone.get(name)! >= company.grace || (phase === "gathering" && waited >= company.ready && !players.get(name)?.ready);
    });
    // Whoever is still arranging his army fights in the formation he has.
    if (!late.length && waited >= company.ready)
      for (const { character } of deploying) if (!step.views.get(character)!.battle!.ready) step.running!.command(character, { type: "ready" });
    if (!late.length) return;
    late.forEach(standIn);
    if (phase === "fight" && step.request.participants.every(p => playerOf(p) === undefined)) step.running?.hurry();
    if (step.paused && complete()) pause(false);
    gather();
    publish();
  }
  const commanderOf = (side: string) => step!.request.participants.find(p => p.side === side && p.part === "commander");
  function arrive(participant: Participant, force?: Force) {
    const { request, colors, phase, running } = step!, { participants, setup } = request, { character } = participant;
    if (setup.kind === "duel") throw new Error("Nobody joins a duel.");
    const now = step!, name = playerOf(participant)!, player = players.get(name);
    if (participant.part === "commander") commanderOf(participant.side)!.part = "ally";
    if (setup.kind === "battle") colors[character] = colors[participants.find(p => p.side === participant.side)!.character];
    else colors[character] = opposite(colors[participants[0].character]);
    worn.set(character, colors[character]);
    participants.push(participant);
    if (setup.kind === "battle" && force) setup.forces.push(force);
    now.relieved.delete(name);
    if (player) player.ready = player.ground = false, player.shown = undefined;
    if (phase === "gathering") {
      now.plan = plan(request, false, colors);
      // (whoever was ready did not know of him)
      gather();
    } else now.plan = running!.arrive(participant, force);
    publish();
    show(name);
  }
  const waiting = company && setInterval(wait, 250, 250);
  // A held key is repeated by its client: one that went quiet has let go.
  const watch = setInterval(() => {
    for (const [name, player] of players) {
      const own = mine(name);
      if (!player.lastInput || Date.now() - player.lastInput <= 2000) continue;
      player.lastInput = 0;
      if (own && step!.phase === "fight") step!.running?.input(own.character, 0, 0, step!.views.get(own.character)?.status?.assignment);
    }
  }, 500);

  return {
    valid: validEncounterMessage,
    play(asked, chosen, settle = () => {}) {
      const request = structuredClone(asked); // (who controls whom can change)
      if (closed) return Promise.reject(new Error("The room is closed."));
      const names = request.participants.map(playerOf).filter(n => n !== undefined);
      if (new Set(names).size !== names.length) throw new Error("A player has one part in an encounter.");
      plan(request); // (refuses what cannot be played before it counts as under way)
      ledger.open(request, !!company);
      step?.running?.stop();
      step?.watch?.end();
      const colors = dress(request, chosen);
      for (const name of names) roster.add(name);
      for (const player of players.values()) {
        player.ready = player.ground = false;
        player.lastInput = 0;
      }
      return new Promise((finish, fail) => {
        step = { request, plan: plan(request, false, colors), colors, phase: "gathering", paused: false, views: new Map(),
          waited: 0, gone: new Map(), relieved: new Set(), settle, finish, fail };
        gather();
        publish();
      });
    },
    open: () => step?.phase === "gathering" || step?.phase === "fight",
    leaderless: side => step?.request.setup.kind === "battle" && commanderOf(side)?.controller.by === "ai",
    arrive,
    empty() {
      return players.size ? new Promise(resolve => leaving.push(resolve)) : Promise.resolve();
    },
    join(socket, input) {
      if (input.type !== "join") return "Join the encounter first.";
      if (!step) return "No encounter is under way here. The host chooses one when it starts.";
      const name = company ? company.identify(input.credential ?? "") : input.player ?? step.request.participants.filter(needed).map(p => playerOf(p)!).find(n => !players.has(n));
      if (company && name === undefined) return "You are not one of this campaign's players.";
      if (name !== undefined && barred(name)) return "You have no part in this fight.";
      if (name === undefined) return "Everyone in this encounter is already here.";
      if (!company && !roster.has(name)) return "Nobody in this encounter is called " + name + ".";
      if (players.has(name)) {
        if (!company) return name + " is already open. Close the other connection and retry.";
        // His latest page is the one he is looking at.
        const { socket: old } = players.get(name)!;
        players.delete(name);
        old.close();
      }
      const player: Player = { socket, ready: false, sending: false, lastInput: 0, ground: false };
      players.set(name, player);
      if (icons) socket.send(icons);
      gather();
      // Deployment has nothing to resume. Anything else waits until somebody goes on.
      const battle = [...step.views.values()].find(v => v.battle)?.battle;
      if (step.phase === "fight" && step.paused && battle && !battle.live && complete()) pause(false);
      publish();
      show(name);
      return {
        receive(message) { if (message.type === "input" && players.get(name) === player) handle(name, player, message); },
        leave() {
          if (players.get(name) !== player) return;
          players.delete(name);
          const own = mine(name);
          if (step?.phase === "fight" && own && needed(own) && !fallen(own)) pause(true);
          publish();
          if (!players.size) {
            for (const resolve of leaving) resolve();
            leaving = [];
          }
        },
      };
    },
    close() {
      closed = true;
      clearInterval(watch);
      clearInterval(waiting);
      step?.running?.stop();
      step?.watch?.end();
    },
  };
}
