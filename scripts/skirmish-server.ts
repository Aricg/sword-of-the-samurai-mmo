// One authoritative native battle per listening server. A socket owns one
// commander. The clients supply intent, never simulation state or timing.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { WebSocket } from "ws";
import { Battle, formations, type Side } from "../src/battle/model.ts";
import { colors, opposite, encodeState, validCommand, type SkirmishInput, type SkirmishState } from "../src/battle/skirmish.ts";
import { give, loadBattle, stepTime } from "./battle-engine.ts";
import type { LanOptions, Room } from "./play-server.ts";

function army(side: Side) {
  return { model: new Battle({ commander: side }), formation: 0, mirror: 0, ready: false };
}

export function validInput(input: unknown): input is SkirmishInput {
  if (!input || typeof input !== "object" || !("type" in input)) return false;
  const msg = input as SkirmishInput;
  switch (msg.type) {
    case "join":
      return (msg.side === undefined || msg.side === "A" || msg.side === "B") &&
        (msg.code === undefined || typeof msg.code === "string") &&
        (msg.seed === undefined || Number.isSafeInteger(msg.seed));
    case "command": return validCommand(msg.order);
    case "next": case "previous": case "mirror": case "ready": case "pause":
    case "resign": case "rematch": case "leave": return true;
    default: return false;
  }
}

type Player = { socket: WebSocket; round: number };

export async function skirmishRoom(lan?: LanOptions): Promise<Room<SkirmishInput>> {
  const armies = { B: army("B"), A: army("A") };
  const players = new Map<Side, Player>();
  let round = 0;
  let paused = false;
  let winner: SkirmishState["winner"];
  let timer: ReturnType<typeof setInterval> | undefined;
  let graphics: Uint8Array | undefined;

  const engine = await loadBattle(side => armies[side].model, rgba => {
    // Only the six sprite rows used by the battlefield renderer.
    graphics = new Uint8Array(rgba.slice(37 * 320 * 4, 133 * 320 * 4).buffer);
  });
  if (lan) {
    const files = readdirSync(lan.gameDir);
    for (const name of ["MGRAPHIC.EXE", "ICONS.PIC"]) {
      const file = files.find(f => f.toUpperCase() === name);
      if (!file) throw new Error("Missing " + name + " in " + lan.gameDir);
      engine.FS.writeFile("/" + name, readFileSync(join(lan.gameDir, file)));
    }
    if (!engine._skirmish_icons() || !graphics) throw new Error("Could not load the battlefield graphics.");
  }

  function publish() {
    for (const [side, player] of players) {
      const { socket } = player;
      if (socket.readyState !== WebSocket.OPEN) continue;
      if (socket.bufferedAmount > 1024 * 1024) { socket.terminate(); continue; }
      const own = armies[side];
      socket.send(encodeState({ type: "state", side, connected: players.size === 2, ready: own.ready,
        otherReady: armies[opposite(side)].ready, round, paused, winner, frame: own.model.snapshot() },
        player.round !== round));
      player.round = round;
    }
  }

  function deploy() {
    const { B: red, A: blue } = armies;
    engine._skirmish_deploy(red.formation, red.mirror, blue.formation, blue.mirror);
  }
  function start(seed = Date.now()) {
    round++;
    paused = false;
    winner = undefined;
    armies.B = army("B");
    armies.A = army("A");
    engine._skirmish_start(seed);
    deploy();
  }
  function finish(result: NonNullable<SkirmishState["winner"]>) {
    clearInterval(timer);
    winner = result;
    paused = false;
    armies.B.ready = armies.A.ready = false;
  }
  function begin() {
    armies.B.ready = armies.A.ready = false;
    const step = () => {
      if (paused || players.size !== 2) return;
      const result = engine._skirmish_step();
      if (result) finish(result === 1 ? "B" : result === 2 ? "A" : "draw");
      publish();
    };
    timer = setInterval(step, stepTime);
    step();
  }

  function handle(side: Side, input: SkirmishInput) {
    const own = armies[side], b = own.model;
    if (winner) {
      if (input.type !== "rematch") return;
      own.ready = !own.ready;
      if (armies.B.ready && armies.A.ready) start();
    } else if (!b.live) {
      if (input.type === "ready") {
        own.ready = !own.ready;
        if (armies.B.ready && armies.A.ready) return begin();
      } else if (!own.ready) {
        if (input.type === "mirror") own.mirror ^= 1;
        else if (input.type === "next" || input.type === "previous") {
          const n = formations.length;
          own.formation = (own.formation + (input.type === "next" ? 1 : -1) + n) % n;
        } else return;
        deploy();
      }
    } else if (input.type === "command") {
      give(b, input.order);
      if (!paused && players.size === 2) return;
    } else if (input.type === "pause" && players.size === 2) {
      paused = !paused;
    } else if (input.type === "resign") {
      finish(opposite(side));
    } else return;
    publish();
  }

  return {
    valid: validInput,
    join(socket, input) {
      if (input.type !== "join") return "Join the skirmish first.";
      const side = input.side ?? (players.has("B") ? "A" : "B");
      if (players.has(side)) return colors[side] + " is already open. Close the other connection and retry.";
      if (!players.size) start(input.seed);
      players.set(side, { socket, round: 0 });
      if (graphics) socket.send(graphics);
      publish();
      return {
        receive: message => handle(side, message),
        leave() {
          players.delete(side);
          armies[side].ready = false;
          if (!players.size) clearInterval(timer);
          publish();
        },
      };
    },
    close() { clearInterval(timer); },
  };
}
