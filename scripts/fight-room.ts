// A standalone duel or melee between two seats. A worker runs the native fight; the clients send the buttons they
// hold and receive its screens. The outcome is the fight's own.
import { randomUUID } from "node:crypto";
import { Worker } from "node:worker_threads";
import { WebSocket } from "ws";
import type { Side } from "../src/battle/model.ts";
import { colors, opposite } from "../src/battle/skirmish.ts";
import { modes, optionName, placeOf, places, Play, sides, type FightInput, type FightMessage, type FightState, type MeleeOutcome, type Mode }
  from "../src/fight/protocol.ts";
import { change } from "../src/fight/screens.ts";
import type { FightGame } from "./fight-engine.mjs";
import { FightWatch } from "./fight-watch.ts";
import { MeleeScreens, type MeleeMap } from "./melee-screens.ts";
import type { Room, Seat } from "./play-server.ts";

type Player = { socket: WebSocket; ready: boolean; seq: number; sending: boolean; shown?: Uint8Array; lastInput: number };
type Status = Pick<FightState, "wounds" | "felled" | "guard" | "assignment" | "choices">;
/** What a fight's worker sends: scripts/fight-worker.mjs. */
type Report =
  | { screen: Uint8Array; melee?: MeleeMap; late?: number }
  | { status: Status }
  | { winner: 0 | 1 | "draw" | "both" | "nobody"; how: "fell" | "withdrew" | "succeeded"; outcome?: MeleeOutcome };

const count = (n: unknown) => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
const bits = (n: unknown) => count(n) && (n as number) < 64;
export function validFightInput(input: unknown): input is FightInput {
  if (!input || typeof input !== "object" || !("type" in input)) return false;
  const msg = input as FightInput;
  if (msg.type === "leave") return true;
  if (msg.type === "join")
    return typeof msg.mode === "string" && Object.hasOwn(modes, msg.mode) &&
      (msg.side === undefined || msg.side === "A" || msg.side === "B") &&
      (msg.code === undefined || typeof msg.code === "string") && (msg.seed === undefined || count(msg.seed));
  if (typeof msg.encounter !== "string" || !count(msg.round) || !count(msg.seq)) return false;
  if (msg.type === "controls") return bits(msg.held) && bits(msg.tapped) && (msg.guard === undefined || count(msg.guard));
  if (msg.type === "option") return count(msg.option);
  return ["ready", "pause", "resign", "cycle"].includes(msg.type);
}

// The options' values as the native programs number them (native/host.c's arguments).
const setups = {
  duel: ([arena]: number[]) => ({ background: [2, 1, 0][arena] }),
  melee: (options: number[]) => ({ play: options[0], mission: places[options[1]].mission, place: placeOf(places[options[1]]), level: [1, 2, 3, 0][options[2]],
    alone: !!options[3], blue: sides("melee", options)[0] === "A" }),
};

/** One match of each mode: the first message of a connection says which. */
export function fightRoom(load: () => FightGame): Room<FightInput> {
  let game: FightGame | undefined;
  const matches = { duel: match("duel", () => game!), melee: match("melee", () => game!) };
  return {
    valid: validFightInput,
    join(socket, input) {
      if (input.type !== "join") return "Join the fight first.";
      try {
        game ??= load();
      } catch (error) {
        return "The host cannot start a fight. " + (error instanceof Error ? error.message : error);
      }
      return matches[input.mode].join(socket, input);
    },
    close() {
      matches.duel.close();
      matches.melee.close();
    },
  };
}

function match(mode: Mode, game: () => FightGame) {
  const players = new Map<Side, Player>();
  let encounter = "", round = 0, seed: number | undefined, options = modes[mode].options.map(() => 0);
  let phase: FightState["phase"] = "lobby";
  let paused = false, status: Status = { wounds: [0, 0] };
  let result: FightState["result"];
  let watched: FightWatch | undefined;
  let worker: Worker | undefined, screens: Uint8Array[] = [];
  const role = (side: Side) => sides(mode, options).indexOf(side);
  const allies = () => mode === "melee" && options[0] === Play.Together;
  const enemies = () => mode === "melee" && options[0] === Play.Against;

  function publish() {
    for (const [side, { socket, ready }] of players) {
      if (socket.readyState !== WebSocket.OPEN) continue;
      // Whom the defender directs is his own business, and how an enemy does.
      const { wounds, felled, ...defender } = status, mine = role(side);
      const hidden = enemies() && phase === "fight";
      const state: FightState = { type: "state", mode, encounter, round, side, role: role(side), phase,
        connected: players.size === 2, ready, otherReady: !!players.get(opposite(side))?.ready, paused, options,
        wounds: wounds.map((n, i) => hidden && i !== mine ? null : n), felled,
        ...role(side) === 1 && defender, result };
      socket.send(JSON.stringify(state));
    }
  }
  // One screen on its way to each client; a slow one skips to the latest. The other messages are never dropped.
  function show(side: Side, player: Player) {
    const screen = screens[role(side)];
    if (!screen || player.sending || player.shown === screen || player.socket.readyState !== WebSocket.OPEN) return;
    player.sending = true;
    const data = change(player.shown, screen), sent = watched?.sends(colors[side], player.socket, data.length);
    player.shown = screen;
    player.socket.send(data, () => {
      sent?.();
      player.sending = false;
      show(side, player);
    });
  }
  function stop() {
    watched?.end();
    void worker?.terminate();
    worker = undefined;
  }
  function finish(outcome: NonNullable<FightState["result"]>) {
    watched?.end();
    phase = "over";
    paused = false;
    result = outcome;
    for (const player of players.values()) player.ready = false;
  }
  function start() {
    stop();
    round++;
    phase = "fight";
    paused = false;
    result = undefined;
    screens = [];
    status = { wounds: [0, 0] };
    const drawing = new MeleeScreens(), watching = watched = new FightWatch(mode + (mode === "melee" ? " in " + places[options[1]].name : ""));
    for (const player of players.values()) player.ready = false;
    const fight = new Worker(new URL("./fight-worker.mjs", import.meta.url), {
      // (not the loader the server itself may run under)
      execArgv: [], workerData: { mode, game: game(), setup: { ...setups[mode](options), seed: (seed ?? Date.now()) + round } } });
    worker = fight;
    fight.on("message", (message: Report) => {
      if (worker !== fight) return;
      if ("screen" in message) {
        watching.drew(message.late);
        screens = message.melee ? drawing.compose(message.screen, message.melee, status.guard?.slot)
          : [message.screen, message.screen];
        for (const [side, player] of players) show(side, player);
        return;
      }
      if ("status" in message) status = message.status;
      else if (phase === "fight") {
        const { winner, how, outcome } = message;
        finish({ winner: typeof winner === "number" ? sides(mode, options)[winner] : winner, how, outcome });
      }
      publish();
    });
    const failed = (why: unknown) => {
      if (worker !== fight || phase !== "fight") return;
      console.error("The " + mode + " stopped.", why);
      worker = undefined;
      phase = "lobby";
      for (const { socket } of players.values())
        socket.send(JSON.stringify({ type: "error", message: "The fight stopped unexpectedly. Join again to start over." }));
    };
    fight.on("error", failed);
    fight.on("exit", failed);
  }
  function setPaused(value: boolean) {
    paused = value;
    worker?.postMessage({ paused });
  }
  // A held key is repeated by its client: one that went quiet has let go.
  const watch = setInterval(() => {
    for (const [side, player] of players)
      if (player.lastInput && Date.now() - player.lastInput > 2000) {
        player.lastInput = 0;
        worker?.postMessage({ role: role(side), held: 0, tapped: 0, guard: status.assignment });
      }
  }, 500);

  function handle(side: Side, player: Player, input: FightMessage) {
    // Late messages for an earlier fight are expected around a rematch.
    if (input.encounter !== encounter || input.round !== round || input.seq <= player.seq) return;
    player.seq = input.seq;
    if (input.type === "controls") {
      if (phase !== "fight" || paused) return;
      player.lastInput = input.held ? Date.now() : 0;
      worker?.postMessage({ role: role(side), held: input.held, tapped: input.tapped, guard: input.guard ?? 0 });
      return;
    }
    if (phase === "fight") {
      if (input.type === "cycle") {
        if (status.assignment !== undefined && role(side) === 1 && !paused) worker?.postMessage({ cycle: true });
        return;
      }
      if (input.type === "pause" && players.size === 2) setPaused(!paused);
      else if (input.type === "resign") {
        stop();
        finish({ winner: allies() ? "nobody" : opposite(side), how: "resigned" });
      } else return;
    } else if (input.type === "ready") {
      player.ready = !player.ready;
      if (players.size === 2 && [...players.values()].every(p => p.ready)) start();
    } else if (input.type === "option" && input.option < options.length && optionName(mode, options, input.option) && ![...players.values()].some(p => p.ready)) {
      // (a finished fight's result and last screen stay with who was who)
      if (phase === "over") phase = "lobby", result = undefined, screens = [], status = { wounds: [0, 0] };
      options = options.map((value, i) => i === input.option ? (value + 1) % modes[mode].options[i].values.length : value);
    } else return;
    publish();
  }

  return {
    join(socket: WebSocket, input: FightInput & { type: "join" }): Seat<FightInput> | string {
      const side = input.side ?? (players.has("B") ? "A" : "B");
      if (players.has(side)) return colors[side] + " is already open. Close the other connection and retry.";
      if (!players.size) {
        encounter = randomUUID();
        round = 0;
        seed = input.seed;
        phase = "lobby";
        paused = false;
        status = { wounds: [0, 0] };
        result = undefined;
        screens = [];
      }
      const player: Player = { socket, ready: false, seq: 0, sending: false, lastInput: 0 };
      players.set(side, player);
      publish();
      show(side, player);
      return {
        receive(message) {
          if (message.type !== "join" && message.type !== "leave") handle(side, player, message);
        },
        leave() {
          players.delete(side);
          if (!players.size) stop();
          else {
            for (const other of players.values()) other.ready = false;
            // Whoever stayed decides when to go on.
            if (phase === "fight") setPaused(true);
          }
          publish();
        },
      };
    },
    close() {
      clearInterval(watch);
      stop();
    },
  };
}
