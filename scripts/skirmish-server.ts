// One authoritative native battle per listening server. A socket owns one
// commander. The clients supply intent, never simulation state or timing.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { HttpServer as Server } from "vite";
import { WebSocket, WebSocketServer } from "ws";
import createOpenSamurai from "../src/generated/opensamurai.mjs";
import { Battle, formations, type Side } from "../src/battle/model.ts";
import { colors, opposite, socketPath, encodeState, type SkirmishInput, type SkirmishState } from "../src/battle/skirmish.ts";

// 1 is the original pace: 17 ticks of the 70 Hz timer a step. Speed up everything
// together, as the 640 × 400 field takes twice as long to cross.
const speed = 1.5;

function army(side: Side) {
  return { model: new Battle({ commander: side }), formation: 0, mirror: 0, ready: false };
}

const index = (n: unknown) => typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= 24;
export function validInput(input: unknown): input is SkirmishInput {
  if (!input || typeof input !== "object" || !("type" in input)) return false;
  const msg = input as SkirmishInput;
  switch (msg.type) {
    case "join":
      return (msg.side === undefined || msg.side === "A" || msg.side === "B") &&
        (msg.code === undefined || typeof msg.code === "string") &&
        (msg.seed === undefined || Number.isSafeInteger(msg.seed));
    case "command": {
      if (!msg.order) return false;
      const { kind, units, point, target } = msg.order;
      if (!Array.isArray(units) || !units.length || units.length > 24 || !units.every(index)) return false;
      if (kind === "move" || kind === "strafe")
        return !!point && Number.isFinite(point.x) && Number.isFinite(point.y);
      if (kind === "attack") return index(target);
      return kind === "stop" || kind === "reform";
    }
    case "next": case "previous": case "mirror": case "ready": case "pause":
    case "resign": case "rematch": case "leave": return true;
    default: return false;
  }
}

type Player = { socket: WebSocket; round: number };
export type LanOptions = { code: string; gameDir: string; host: string };

export async function attachSkirmish(server: Server, lan?: LanOptions) {
  const armies = { B: army("B"), A: army("A") };
  const players = new Map<Side, Player>();
  let round = 0;
  let paused = false;
  let winner: SkirmishState["winner"];
  let timer: ReturnType<typeof setInterval> | undefined;
  let graphics: Uint8Array | undefined;

  // Supply the existing browser build directly to Emscripten, without a
  // browser fetch, a DOS event loop or a separate copy of the battle code.
  const wasm = await WebAssembly.compile(readFileSync(new URL("../src/generated/opensamurai.wasm", import.meta.url)));
  const engine = await createOpenSamurai({
    noInitialRun: true,
    instantiateWasm(imports, done) { done(new WebAssembly.Instance(wasm, imports), wasm); },
    onBattle(live, info, units, terrain, visible, orders, redFigures, blueFigures) {
      armies.B.model.read(live, info, units, terrain, visible, orders, redFigures);
      armies.A.model.read(live, info, units, terrain, visible, orders, blueFigures);
    },
    onBattleIcons(rgba) {
      // Only the six sprite rows used by the battlefield renderer.
      graphics = new Uint8Array(rgba.slice(37 * 320 * 4, 133 * 320 * 4).buffer);
    },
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
    timer = setInterval(step, 1000 * 17 / 70.086 / speed);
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
      const { units, kind, point, target } = input.order;
      b.select(b.troops.filter(u => units.includes(u.index)));
      b.command(kind, point, target ? b.get(target) : undefined);
      if (!paused && players.size === 2) return;
    } else if (input.type === "pause" && players.size === 2) {
      paused = !paused;
    } else if (input.type === "resign") {
      finish(opposite(side));
    } else return;
    publish();
  }

  const sockets = new WebSocketServer({ noServer: true, maxPayload: 2048, perMessageDeflate: true });
  server.on("upgrade", (req, socket, head) => {
    if (req.url !== socketPath) {
      if (lan) socket.destroy();
      return; // Vite's own development socket
    }
    const host = req.headers.host;
    if (!host || (lan && host.split(":")[0] !== lan.host) ||
        (req.headers.origin !== "http://" + host && req.headers.origin !== "https://" + host)) {
      socket.destroy();
      return;
    }
    sockets.handleUpgrade(req, socket, head, connection => sockets.emit("connection", connection));
  });
  sockets.on("connection", (socket: WebSocket) => {
    let side: Side | undefined;
    let alive = true, count = 0;
    const heartbeat = setInterval(() => {
      if (!side || !alive) return socket.terminate();
      alive = false;
      socket.ping();
    }, 5000);
    const budget = setInterval(() => { count = 0; }, 1000);
    socket.on("pong", () => { alive = true; });
    socket.on("error", () => socket.terminate());
    socket.on("close", () => {
      clearInterval(heartbeat);
      clearInterval(budget);
      if (!side || players.get(side)?.socket !== socket) return;
      players.delete(side);
      armies[side].ready = false;
      if (!players.size) clearInterval(timer);
      publish();
    });
    const reject = (message: string) => {
      socket.send(JSON.stringify({ type: "error", message }));
      socket.close(1008);
    };
    socket.on("message", (raw, binary) => {
      if (socket.readyState !== WebSocket.OPEN) return;
      if (binary || ++count > 50) return reject("Invalid or excessive input.");
      let input: unknown;
      try { input = JSON.parse(raw.toString()); } catch { return reject("Invalid message."); }
      if (!validInput(input)) return reject("Invalid skirmish order.");
      if (input.type === "leave") return socket.close();
      if (!side) {
        if (input.type !== "join" || (lan && input.code !== lan.code)) return reject("Check the skirmish code and join again.");
        const requested = input.side ?? (players.has("B") ? "A" : "B");
        if (players.has(requested)) return reject(colors[requested] + " is already open. Close the other connection and retry.");
        if (!players.size) start(input.seed);
        side = requested;
        players.set(side, { socket, round: 0 });
        if (graphics) socket.send(graphics);
        publish();
      } else if (input.type !== "join") handle(side, input);
    });
  });
  server.once("close", () => {
    clearInterval(timer);
    for (const socket of sockets.clients) socket.terminate();
    sockets.close();
  });
}
