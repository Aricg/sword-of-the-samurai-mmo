// The multiplayer connections of one listening server (Vite's dev and preview servers, scripts/lan.ts): one
// upgrade handler, and a room for each path. A room seats the sockets and owns the game; this file checks where a
// connection comes from, its code, its pulse and the size and rate of what it sends.
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import type { HttpServer as Server } from "vite";
import { WebSocket, WebSocketServer } from "ws";
import { socketPath } from "../src/battle/skirmish.ts";
import { encounterPath } from "../src/campaign/protocol.ts";
import { playPath } from "../src/fight/protocol.ts";
import { battleIcons } from "./battle-engine.ts";
import { encounterRoom } from "./campaign/room.ts";
import { host, scenarios } from "./campaign/scenarios.ts";
import { loadFights } from "./fight-engine.mjs";
import { fightRoom } from "./fight-room.ts";
import { skirmishRoom } from "./skirmish-server.ts";

export type Seat<Input> = { receive(input: Input): void; leave(): void };
export interface Room<Input extends { type: string }> {
  valid(input: unknown): input is Input;
  /** A seat for the first message of a connection, or why it has none. */
  join(socket: WebSocket, input: Input): Seat<Input> | string;
  close(): void;
}
export type LanOptions = { code: string; gameDir: string; host: string };

/** The encounter the host chose (--encounter), or none. */
export function chosenEncounter() {
  const name = process.env.OPENSAMURAI_ENCOUNTER;
  if (name && !Object.hasOwn(scenarios, name))
    throw new Error("There is no encounter " + name + ". Choose " + Object.keys(scenarios).join(", ") + ".");
  return name;
}

/** Returns the encounters' room, where a host can play its own. */
export async function attachPlay(server: Server, lan?: LanOptions) {
  const dir = lan?.gameDir ?? process.env.OPENSAMURAI_GAME ?? "OpenSamurai-data", encounter = chosenEncounter();
  const loadGame = () => {
    if (dir === "none" || !existsSync(dir)) throw new Error("It has no game folder.");
    return loadFights(resolve(dir));
  };
  // The LAN host learns of a missing file when it starts; a dev server without the game's files still runs.
  let game = lan && loadGame();
  // (only a chosen encounter needs them: a server without the game's files still runs)
  const icons = await battleIcons(dir).catch(why => { if (encounter) throw why; });
  const encounters = encounterRoom(() => game ??= loadGame(), icons || undefined);
  if (encounter) void host(encounters, encounter);
  const rooms: Record<string, Room<any>> = {
    [socketPath]: await skirmishRoom(lan),
    [playPath]: fightRoom(() => game ?? loadGame()),
    [encounterPath]: encounters,
  };
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 2048, perMessageDeflate: true });
  server.on("upgrade", (req, socket, head) => {
    const room = Object.hasOwn(rooms, req.url ?? "") ? rooms[req.url!] : undefined;
    if (!room) {
      if (lan) socket.destroy();
      return; // Vite's own development socket
    }
    const host = req.headers.host;
    if (!host || (lan && host.split(":")[0] !== lan.host) ||
        (req.headers.origin !== "http://" + host && req.headers.origin !== "https://" + host)) {
      socket.destroy();
      return;
    }
    sockets.handleUpgrade(req, socket, head, connection => connect(connection, room));
  });
  function connect(socket: WebSocket, room: Room<any>) {
    let seat: Seat<any> | undefined;
    let alive = true, count = 0;
    const heartbeat = setInterval(() => {
      if (!seat || !alive) return socket.terminate();
      alive = false;
      socket.ping();
    }, 5000);
    const budget = setInterval(() => { count = 0; }, 1000);
    socket.on("pong", () => { alive = true; });
    socket.on("error", () => socket.terminate());
    socket.on("close", () => {
      clearInterval(heartbeat);
      clearInterval(budget);
      seat?.leave();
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
      if (!room.valid(input)) return reject("Invalid input.");
      if (input.type === "leave") return socket.close();
      if (seat) {
        if (input.type !== "join") seat.receive(input);
        return;
      }
      if (input.type !== "join" || (lan && input.code !== lan.code)) return reject("Check the join code and try again.");
      const joined = room.join(socket, input);
      if (typeof joined === "string") reject(joined);
      else seat = joined;
    });
  }
  server.once("close", () => {
    for (const socket of sockets.clients) socket.terminate();
    for (const room of Object.values(rooms)) room.close();
    sockets.close();
  });
  return encounters;
}
