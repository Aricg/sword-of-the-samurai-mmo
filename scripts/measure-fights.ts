// How many fights at once this host can hold: node --import tsx scripts/measure-fights.ts. Plays each kind alone, then as many as there are
// pairs among sixteen players, and tells how evenly the screens come, how soon a key is seen, what is sent and the memory it takes.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve as path } from "node:path";
import { monitorEventLoopDelay } from "node:perf_hooks";
import { WebSocket } from "ws";
import type { Seat } from "./play-server.ts";
import { campaignRoom } from "./campaign/campaign-room.ts";
import { openStore } from "./campaign/save.ts";
import { answer, claim, createWorld, order, peers, resolve, stand, unasked } from "./campaign/world.ts";
import { loadFights } from "./fight-engine.mjs";
import type { EncounterState } from "../src/campaign/protocol.ts";

const game = loadFights(path(process.env.OPENSAMURAI_GAME ?? "OpenSamurai-data")), dir = mkdtempSync(join(tmpdir(), "opensamurai-"));
const pause = (ms: number) => new Promise(r => setTimeout(r, ms));
const at = (values: number[], share: number) => [...values].sort((a, b) => a - b)[Math.floor((values.length - 1) * share)] ?? NaN;
const seconds = 8;

async function measure(deed: "challenge" | "raid", pairs: number) {
  const world = createWorld("m", 21, "Omi"), keys: string[] = [], houses: string[] = [];
  for (let i = 1; i <= pairs * 2 || i <= 4; i++) {
    const c = claim(world, "P" + i, "house-" + i);
    if (typeof c === "string") throw new Error(c);
    keys.push(c.credential);
    houses.push("house-" + i);
  }
  const each = (does: (i: number) => Parameters<typeof order>[2]) => {
    for (const h of peers(world)) {
      const i = houses.indexOf(h);
      order(world, h, i >= 0 && i < pairs * 2 && i % 2 === 0 ? does(i) : { action: "rest" });
    }
    resolve(world);
  };
  each(i => ({ action: "visit", target: houses[i + 1] }));
  if (deed === "raid") for (const h of houses) world.characters[world.households[h].character].travelMode = "troops";
  each(i => ({ action: deed, target: houses[i + 1] }));
  for (let n = 0; n < 99 && world.affairs.length < pairs; n++) {
    for (const a of world.affairs) if (a.kind === "raid") for (const h of unasked(world, a)) stand(world, h, "away", false, a.action);
    resolve(world);
  }
  for (const a of [...world.affairs]) if (a.kind === "challenge" && a.stage === "answer") answer(world, true, a.action);
  for (const a of world.affairs) if (a.kind === "raid") for (const h of unasked(world, a)) stand(world, h, "away", false, a.action);

  const room = campaignRoom(openStore(join(dir, deed + pairs + ".json")), () => world, () => game, { turn: 1e6, answer: 1e6, grace: 1e6, fights: pairs });
  const pages = keys.map(credential => {
    const seat = room.join({ readyState: WebSocket.OPEN, send() {}, close() {} } as unknown as WebSocket, { type: "join" }) as Seat<any>;
    seat.receive({ type: "return", credential });
    return seat;
  });
  let measuring = false, bytes = 0;
  const gaps: number[] = [], delays: number[] = [];
  const fighters = keys.slice(0, pairs * 2).map(credential => {
    let last: EncounterState, screen: number | undefined, pressed: number | undefined, seq = 0;
    const socket = { readyState: WebSocket.OPEN, bufferedAmount: 0, close() {}, terminate() {}, send(data: string | Uint8Array, done?: () => void) {
      const reply = typeof data === "string" ? JSON.parse(data) : undefined, now = performance.now();
      if (reply?.type === "state") last = reply;
      if (measuring) bytes += data.length;
      if (!reply || reply.type === "battle") {
        if (measuring && screen !== undefined) gaps.push(now - screen);
        screen = now;
        if (pressed !== undefined) delays.push(now - pressed);
        pressed = undefined;
      }
      if (done) setImmediate(done);
    } };
    const seat = room.fights.join(socket as unknown as WebSocket, { type: "join", credential }) as Seat<any>;
    if (typeof seat === "string") throw new Error(seat);
    seq = last!.seq;
    const send = (what: object) => seat.receive({ type: "input", ...last.id, character: last.character, seq: ++seq, ...what });
    return { seat, send, get state() { return last; }, press() { pressed = performance.now(); send({ held: 1, tapped: 1 }); } };
  });
  for (const f of fighters) f.send(deed === "raid" ? { battle: { type: "ready" } } : { act: "ready" });
  while (fighters.some(f => f.state.phase !== "fight")) await pause(20);
  await pause(500);
  const loop = monitorEventLoopDelay({ resolution: 5 }), cpu = process.cpuUsage();
  loop.enable();
  measuring = true;
  for (let t = 0; t < seconds * 2; t++) {
    if (deed === "challenge") for (const f of fighters) if (f.state.phase === "fight") f.press();
    await pause(500);
  }
  measuring = false;
  loop.disable();
  const used = process.cpuUsage(cpu), kind = deed === "raid" ? "battle" : "duel";
  console.log([pairs + " " + kind + (pairs > 1 ? "s" : ""), "still on " + fighters.filter(f => f.state.phase === "fight").length / 2,
    "screens every " + at(gaps, .5).toFixed(0) + " ms (95%: " + at(gaps, .95).toFixed(0) + ")", deed === "challenge" ? "next screen after a key " + at(delays, .5).toFixed(0) + " ms (95%: " + at(delays, .95).toFixed(0) + ")" : "",
    (bytes / seconds / fighters.length / 1024).toFixed(0) + " KB/s a player", "host thread late by " + (loop.percentile(99) / 1e6 - 5).toFixed(0) + " ms (99%)",
    "CPU " + ((used.user + used.system) / 1e4 / seconds).toFixed(0) + "% of a core", "memory " + Math.round(process.memoryUsage().rss / 2 ** 20) + " MB"].filter(Boolean).join(" · "));
  for (const f of fighters) f.seat.leave();
  for (const p of pages) p.leave();
  room.close();
  await pause(300);
}
for (const deed of ["challenge", "raid"] as const) for (const pairs of [1, 4, 8]) await measure(deed, pairs);
process.exit(0);
