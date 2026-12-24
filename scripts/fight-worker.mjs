// One duel or melee in its own thread (scripts/fight-room.ts starts it). Messages in: { paused }, { cycle } (the
// guards' defender asks for another one) and { role, held, tapped, guard } (the roles: src/fight/protocol.ts's
// sides()), { role, ai } for the AI to go on for him (a duellist's is { skill, bias }), { hurry } once nobody is left
// to play or watch, or { join, wounded } for somebody who comes into the melee of a samurai alone as role 1: "ally", "defender" or "guards". Out: { screen, melee } (a Uint8Array: a duel's 320x200 colour numbers or a melee's 320x400, then the
// palette), { status } and { winner, how, outcome, end }, the winner being a role, "draw", "both" or "nobody",
// and end what the program told, by role (src/campaign/encounter.ts's DuelEnd and MeleeEnd).
import { parentPort, workerData } from "node:worker_threads";
import { meleeEnd, runDuel, runMelee } from "./fight-engine.mjs";

const { mode, game, setup } = workerData;

// The fight's clock stops while it is paused, and never catches up after the computer slept or stalled.
let paused = false, pace = 1, elapsed = 0, last = performance.now();
const clock = {
  now() {
    const t = performance.now();
    if (!paused) elapsed += Math.min(t - last, 250) * pace;
    last = t;
    return elapsed;
  },
  wait(until) {
    const ms = (until - clock.now()) / pace;
    return ms <= 0 ? 0 : paused ? 20 : Math.max(1, ms);
  },
};

const held = [0, 0], tapped = [0, 0], tappedAt = [0, 0];
let assignment = 0, cycle = false, taken = 0, joined = 0;
const release = role => { held[role] = tapped[role] = 0; };
parentPort.on("message", message => {
  if ("paused" in message) {
    clock.now();
    paused = message.paused;
    passed = 0;
    release(0);
    release(1);
  } else if ("cycle" in message) cycle = true;
  else if ("hurry" in message) {
    clock.now();
    pace = message.hurry;
  } else if ("join" in message) {
    const as = ["ally", "defender", "guards"].indexOf(message.join);
    joined = as + 1 | (message.wounded ? 4 : 0);
    setup.play = as;
    clock.now();
    pace = 1;
    release(1);
  } else if ("ai" in message) {
    release(message.role);
    if (mode === "melee") taken |= 1 << message.role;
    else taken |= (1 | message.ai.skill << 1 | (message.ai.bias < 0) << 4) << 16 + 5 * message.role;
  }
  // (not a key meant for a guard the defender no longer directs)
  else if (message.role === 0 || message.guard === assignment) {
    held[message.role] = message.held;
    tapped[message.role] |= message.tapped;
    tappedAt[message.role] = elapsed;
  }
});

// The longest time between two of a melee's passes since the last screen, for the host's log.
let passed = 0, late = 0;
let shown = Buffer.alloc(0), drawnAt = -Infinity, leftOut = false, told = "", overAt = Infinity;
function tell(status) {
  const text = JSON.stringify(status);
  if (text !== told) parentPort.postMessage({ status });
  told = text;
}
function show(pixels, palette, melee) {
  const screen = Buffer.concat([pixels, palette]);
  if (screen.equals(shown)) {
    leftOut = true; // (nobody moved: the next one is wanted at once)
    return;
  }
  shown = screen;
  parentPort.postMessage({ screen: new Uint8Array(screen), melee, late });
  late = 0;
}

if (mode === "duel") await runDuel(game, setup, {
  clock,
  controls() {
    const [bottom, top] = held.map((bits, i) => bits | tapped[i]);
    tapped.fill(0);
    return bottom | top << 8 | taken;
  },
  step(fight) {
    tell({ wounds: [fight[6], fight[7]] });
    const fell = fight[10], withdrew = fight[11];
    if (!fell && !withdrew) return;
    overAt = elapsed;
    const lost = fell || withdrew;
    parentPort.postMessage({ winner: lost === 3 ? "draw" : 2 - lost, how: fell ? "fell" : "withdrew",
      end: { wounds: [fight[6], fight[7]], fell, withdrew } });
  },
  // The program fades out after the last pose: keep that pose instead.
  frame(pixels, palette) { if (elapsed <= overAt + 500) show(pixels, palette); },
});
else await runMelee(game, setup, {
  clock,
  controls(role, strike) {
    const mask = strike ? 16 : 15;
    // (a tap waits for the end of a step, not for that of a recovery)
    const bits = (held[role] | (elapsed - tappedAt[role] < 250 ? tapped[role] : 0)) & mask;
    tapped[role] &= ~mask;
    return bits;
  },
  cycle() {
    const asked = cycle;
    cycle = false;
    return asked;
  },
  taken: () => taken,
  joined() {
    const how = joined;
    joined = 0;
    return how;
  },
  step(s) {
    const [first, second, felled, guard, number, choices] = s;
    if (number !== assignment) release(1);
    assignment = number;
    tell({ wounds: [first, second], felled, ...setup.play === 2 &&
      { guard: guard ? { slot: guard, wounds: second } : undefined, assignment, choices } });
  },
  end(results) {
    const end = meleeEnd(results), { loser, loserFell, wounds, ...outcome } = end, { fell } = outcome;
    const done = outcome.won || outcome.duel || outcome.cleared;
    const result = setup.play === 1
      ? { winner: loser < 0 ? "draw" : 1 - loser, how: loserFell ? "fell" : "withdrew" }
      : { winner: setup.play ? fell || !done ? 1 : 0 : fell || !done ? "nobody" : "both",
        how: fell ? "fell" : done ? "succeeded" : "withdrew" };
    parentPort.postMessage({ ...result, outcome, end });
  },
  // Every other screen: the program draws each 14 ms, give or take some, so that a count comes more evenly than a time would.
  // Those left out are not even copied.
  due() {
    const t = performance.now();
    if (passed) late = Math.max(late, t - passed);
    passed = t;
    const due = leftOut || elapsed >= drawnAt + 35;
    leftOut = !due;
    if (due) drawnAt = elapsed;
    return due;
  },
  frame: show,
});
parentPort.close();
