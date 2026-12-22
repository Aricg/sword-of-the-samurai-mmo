// The multiplayer connections of one listening server (Vite's dev and preview servers, scripts/lan.ts): one
// upgrade handler, and a room for each path. A room seats the sockets and owns the game; this file checks where a
// connection comes from, its pulse and the size and rate of what it sends.
import { randomInt } from "node:crypto";
import { existsSync, renameSync } from "node:fs";
import { resolve } from "node:path";
import type { HttpServer as Server } from "vite";
import { WebSocket, WebSocketServer } from "ws";
import { socketPath } from "../src/battle/skirmish.ts";
import { encounterPath } from "../src/campaign/protocol.ts";
import { campaignFightPath, campaignPath } from "../src/campaign/world.ts";
import { playPath } from "../src/fight/protocol.ts";
import { battleIcons } from "./battle-engine.ts";
import { campaignRoom, type CampaignRoom } from "./campaign/campaign-room.ts";
import { windowArt } from "./campaign/art.ts";
import { atlas, provinceMaps } from "./campaign/map.ts";
import { provinces, type Province } from "./campaign/provinces.ts";
import { encounterRoom } from "./campaign/room.ts";
import { campaignFile, openStore } from "./campaign/save.ts";
import { host, scenarios } from "./campaign/scenarios.ts";
import { createWorld } from "./campaign/world.ts";
import { loadFights, type FightGame } from "./fight-engine.mjs";
import { fightRoom } from "./fight-room.ts";
import { skirmishRoom } from "./skirmish-server.ts";

export type Seat<Input> = { receive(input: Input): void; leave(): void };
export interface Room<Input extends { type: string }> {
  valid(input: unknown): input is Input;
  /** A seat for the first message of a connection, or why it has none. */
  join(socket: WebSocket, input: Input): Seat<Input> | string;
  close(): void;
}
export type LanOptions = { gameDir: string; host: string };

/** The encounter the host chose (--encounter), or none. */
export function chosenEncounter() {
  const name = process.env.OPENSAMURAI_ENCOUNTER;
  if (name && !Object.hasOwn(scenarios, name))
    throw new Error("There is no encounter " + name + ". Choose " + Object.keys(scenarios).join(", ") + ".");
  return name;
}

/** The options of a campaign (--campaign, --province, --seed), for a server that is told them by its environment. */
export const campaignOptions = { campaign: "OPENSAMURAI_CAMPAIGN", province: "OPENSAMURAI_PROVINCE", seed: "OPENSAMURAI_SEED" } as const;
/** The room of the campaign the host chose, going on from its file or begun as it was asked for. */
async function chosenCampaign(dir: string, load: () => FightGame, icons?: Uint8Array, swap: (room: CampaignRoom) => void = () => {}): Promise<Room<any> & { fights?: Room<any> }> {
  const { [campaignOptions.campaign]: name, [campaignOptions.province]: asked, [campaignOptions.seed]: number } = process.env;
  if (!name) return { valid: input => !!input && typeof input === "object" && "type" in input, close() {},
    join: () => "No campaign is under way here. The host starts one with --campaign NAME." };
  const names = Object.keys(provinces) as Province[], province = names.find(p => p.toLowerCase() === asked?.toLowerCase());
  if (asked && !province) throw new Error("There is no province " + asked + ". Choose " + names.join(", ") + ".");
  if (number && !/^\d{1,9}$/.test(number)) throw new Error("A seed is a number of up to nine digits.");
  const store = openStore(campaignFile(name));
  try {
    const saved = store.load();
    if (saved && ((province && saved.province !== province) || (number && saved.seed !== Number(number))))
      throw new Error("The campaign " + name + " has begun in " + saved.province + " with seed " + saved.seed + ". Leave out --province and --seed to go on with it, or choose another name.");
    const seed = saved?.seed ?? (number ? Number(number) : randomInt(1e9));
    const home = province ?? names[seed % names.length];
    const maps = dir !== "none" && existsSync(dir) ? await provinceMaps(dir, saved?.province ?? home, seed) : undefined;
    if (!maps && saved && Object.values(saved.characters).some(c => c.walk && c.died === undefined))
      throw new Error("This campaign has travellers on the map. Start it with the game's folder.");
    const around = maps && atlas(dir, seed, saved?.province ?? home);
    if (around && saved) for (const { walk, died } of Object.values(saved.characters)) if (walk?.province && died === undefined) await around.load(walk.province);
    const art = maps && await windowArt(dir), file = campaignFile(name);
    let where = saved?.province ?? home, restarting = false, room: CampaignRoom;
    // A new game at year one in another province. The old save is kept beside it, renamed.
    const restart = async () => {
      if (restarting) return "A new game is already being set up.";
      restarting = true;
      try {
        const seed = randomInt(1e9), others = names.filter(p => p !== where), province = others[seed % others.length];
        const maps = dir !== "none" && existsSync(dir) ? await provinceMaps(dir, province, seed) : undefined;
        room.end("A new game has begun in " + province + ". Reload to take over a household.");
        renameSync(file, file.replace(/\.json$/, "-ended-" + new Date().toISOString().replace(/[:.]/g, "-") + ".json"));
        room = campaignRoom(openStore(file), () => createWorld(name, seed, province), load, undefined, icons, maps, maps && atlas(dir, seed, province), art, restart);
        where = province;
        swap(room);
        console.log("Campaign " + name + " begun again in " + province + " with seed " + seed + ".");
      } catch (why) {
        console.error("Could not begin a new game.", why);
        return "The host could not begin a new game.";
      } finally {
        restarting = false;
      }
    };
    return room = campaignRoom(store, () => createWorld(name, seed, home), load, undefined, icons, maps, around, art, restart);
  } catch (why) {
    store.close();
    throw why;
  }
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
  // (only a chosen encounter or campaign needs them: a server without the game's files still runs. Without them a battle would go on unseen.)
  const campaigns = !!process.env[campaignOptions.campaign];
  const icons = await battleIcons(dir).catch(why => {
    if (campaigns) throw new Error("A campaign needs the battlefield graphics, MGRAPHIC.EXE and ICONS.PIC. Choose the complete game folder with --game DIR (now " + dir + ").", { cause: why });
    if (encounter) throw why;
  });
  const encounters = encounterRoom(() => game ??= loadGame(), icons || undefined);
  if (encounter) void host(encounters, encounter);
  const campaign = await chosenCampaign(dir, () => game ??= loadGame(), icons || undefined, room => {
    rooms[campaignPath] = room;
    rooms[campaignFightPath] = room.fights;
  });
  const rooms: Record<string, Room<any>> = {
    [socketPath]: await skirmishRoom(lan),
    [playPath]: fightRoom(() => game ?? loadGame()),
    [encounterPath]: encounters,
    [campaignPath]: campaign,
    ...campaign.fights && { [campaignFightPath]: campaign.fights },
  };
  // (a forest's screen took zlib's usual level 6 four times as long, 5 ms on a small server, to be a quarter smaller)
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 2048, perMessageDeflate: { zlibDeflateOptions: { level: 2 } } });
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
      if (input.type !== "join") return reject("Join first.");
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
