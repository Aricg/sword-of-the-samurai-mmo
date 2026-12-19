// One duel in its own thread (scripts/duel-room.ts starts it). Messages in: { paused } and
// { fighter, held, tapped }, a fighter being 0 (bottom) or 1 (top). Out: a screen (an ArrayBuffer: 320x200
// colour numbers, then the palette), { wounds } and { fell, withdrew }, bits by fighter.
import { parentPort, workerData } from "node:worker_threads";
import { runDuel } from "./duel-engine.mjs";

// The fight's clock stops while it is paused, and never catches up after the computer slept or stalled.
let paused = false, elapsed = 0, last = performance.now();
const clock = {
  now() {
    const t = performance.now();
    if (!paused) elapsed += Math.min(t - last, 250);
    last = t;
    return elapsed;
  },
  wait(until) {
    const ms = until - clock.now();
    return ms <= 0 ? 0 : paused ? 20 : Math.max(1, ms);
  },
};

const held = [0, 0], tapped = [0, 0];
parentPort.on("message", message => {
  if ("paused" in message) {
    clock.now();
    paused = message.paused;
    held.fill(0);
    tapped.fill(0);
  } else {
    held[message.fighter] = message.held;
    tapped[message.fighter] |= message.tapped;
  }
});

let shown = Buffer.alloc(0), wounds = "", overAt = Infinity;
await runDuel(workerData.game, workerData.setup, {
  clock,
  controls() {
    const [bottom, top] = held.map((bits, i) => bits | tapped[i]);
    tapped.fill(0);
    return bottom | top << 8;
  },
  step(fight) {
    const now = [fight[6], fight[7]];
    if (now.join() !== wounds) parentPort.postMessage({ wounds: now });
    wounds = now.join();
    if (!fight[10] && !fight[11]) return;
    overAt = elapsed;
    parentPort.postMessage({ fell: fight[10], withdrew: fight[11] });
  },
  frame(pixels, palette) {
    // The program fades out after the last pose: keep that pose instead.
    if (elapsed > overAt + 500) return;
    const screen = Buffer.concat([pixels, palette]);
    if (screen.equals(shown)) return;
    shown = screen;
    parentPort.postMessage(new Uint8Array(screen));
  },
});
parentPort.close();
