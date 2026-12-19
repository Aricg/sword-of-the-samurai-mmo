// A standalone duel between two seats. A worker runs the native fight; the clients send the buttons they hold and
// receive its screens. The outcome is the fight's own.
import { randomUUID } from "node:crypto";
import { Worker } from "node:worker_threads";
import { WebSocket } from "ws";
import type { Side } from "../src/battle/model.ts";
import { colors, opposite } from "../src/battle/skirmish.ts";
import { arenas, fighters, type DuelInput, type DuelMessage, type DuelState } from "../src/duel/protocol.ts";
import { loadDuel, type DuelGame } from "./duel-engine.mjs";
import type { Room } from "./play-server.ts";

type Player = { socket: WebSocket; ready: boolean; seq: number; sending: boolean; shown?: Uint8Array; lastInput: number };

const count = (n: unknown) => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
const bits = (n: unknown) => count(n) && (n as number) < 64;
export function validDuelInput(input: unknown): input is DuelInput {
  if (!input || typeof input !== "object" || !("type" in input)) return false;
  const msg = input as DuelInput;
  if (msg.type === "leave") return true;
  if (msg.type === "join")
    return msg.mode === "duel" && (msg.side === undefined || msg.side === "A" || msg.side === "B") &&
      (msg.code === undefined || typeof msg.code === "string") && (msg.seed === undefined || count(msg.seed));
  if (typeof msg.encounter !== "string" || !count(msg.round) || !count(msg.seq)) return false;
  if (msg.type === "controls") return bits(msg.held) && bits(msg.tapped);
  return ["ready", "arena", "pause", "resign"].includes(msg.type);
}

export function duelRoom(load: () => DuelGame): Room<DuelInput> {
  let game: DuelGame | undefined;
  const players = new Map<Side, Player>();
  let encounter = "", round = 0, seed: number | undefined, arena = 0;
  let phase: DuelState["phase"] = "lobby";
  let paused = false, wounds = [0, 0];
  let result: DuelState["result"];
  let worker: Worker | undefined, screen: Uint8Array | undefined;

  function publish() {
    for (const [side, { socket, ready }] of players) {
      if (socket.readyState !== WebSocket.OPEN) continue;
      const state: DuelState = { type: "state", encounter, round, side, phase, connected: players.size === 2, ready,
        otherReady: !!players.get(opposite(side))?.ready, paused, arena, wounds, result };
      socket.send(JSON.stringify(state));
    }
  }
  // One screen on its way to each client; a slow one skips to the latest. The other messages are never dropped.
  function show(player: Player) {
    if (!screen || player.sending || player.shown === screen || player.socket.readyState !== WebSocket.OPEN) return;
    player.sending = true;
    player.shown = screen;
    player.socket.send(screen, () => {
      player.sending = false;
      show(player);
    });
  }
  function stop() {
    void worker?.terminate();
    worker = undefined;
  }
  function finish(outcome: NonNullable<DuelState["result"]>) {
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
    screen = undefined;
    wounds = [0, 0];
    for (const player of players.values()) player.ready = false;
    const fight = new Worker(new URL("./duel-worker.mjs", import.meta.url), {
      // (not the loader the server itself may run under)
      execArgv: [], workerData: { game, setup: { background: arenas[arena].background, seed: (seed ?? Date.now()) + round } } });
    worker = fight;
    fight.on("message", (message: Uint8Array | { wounds: number[] } | { fell: number; withdrew: number }) => {
      if (worker !== fight) return;
      if (message instanceof Uint8Array) {
        screen = message;
        for (const player of players.values()) show(player);
        return;
      }
      if ("wounds" in message) wounds = message.wounds;
      else if (phase === "fight") {
        const lost = message.fell || message.withdrew;
        finish({ winner: lost === 3 ? "draw" : lost === 1 ? "A" : "B", how: message.fell ? "fell" : "withdrew" });
      }
      publish();
    });
    const failed = (why: unknown) => {
      if (worker !== fight || phase !== "fight") return;
      console.error("The duel stopped.", why);
      worker = undefined;
      phase = "lobby";
      for (const { socket } of players.values())
        socket.send(JSON.stringify({ type: "error", message: "The duel stopped unexpectedly. Join again to start over." }));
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
        worker?.postMessage({ fighter: fighters.indexOf(side), held: 0, tapped: 0 });
      }
  }, 500);

  function handle(side: Side, player: Player, input: DuelMessage) {
    // Late messages for an earlier fight are expected around a rematch.
    if (input.encounter !== encounter || input.round !== round || input.seq <= player.seq) return;
    player.seq = input.seq;
    if (input.type === "controls") {
      if (phase !== "fight" || paused) return;
      player.lastInput = input.held ? Date.now() : 0;
      worker?.postMessage({ fighter: fighters.indexOf(side), held: input.held, tapped: input.tapped });
      return;
    }
    if (phase === "fight") {
      if (input.type === "pause" && players.size === 2) setPaused(!paused);
      else if (input.type === "resign") {
        stop();
        finish({ winner: opposite(side), how: "resigned" });
      } else return;
    } else if (input.type === "ready") {
      player.ready = !player.ready;
      if (players.size === 2 && [...players.values()].every(p => p.ready)) start();
    } else if (input.type === "arena" && ![...players.values()].some(p => p.ready)) {
      arena = (arena + 1) % arenas.length;
    } else return;
    publish();
  }

  return {
    valid: validDuelInput,
    join(socket, input) {
      if (input.type !== "join") return "Join the duel first.";
      const side = input.side ?? (players.has("B") ? "A" : "B");
      if (players.has(side)) return colors[side] + " is already open. Close the other connection and retry.";
      try {
        game ??= load();
      } catch (error) {
        return "The host cannot start a duel. " + (error instanceof Error ? error.message : error);
      }
      if (!players.size) {
        encounter = randomUUID();
        round = 0;
        seed = input.seed;
        phase = "lobby";
        paused = false;
        wounds = [0, 0];
        result = screen = undefined;
      }
      const player: Player = { socket, ready: false, seq: 0, sending: false, lastInput: 0 };
      players.set(side, player);
      publish();
      show(player);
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
