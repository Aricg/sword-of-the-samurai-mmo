// The native battle of two commanders (native/fieldwork.c) in Node, a step at a time: scripts/skirmish-server.ts's
// skirmishes and scripts/campaign/battle.ts's battles.
import { readFile } from "node:fs/promises";
import createOpenSamurai, { type OpenSamuraiModule } from "../src/generated/opensamurai.mjs";
import type { Battle, Command, Side } from "../src/battle/model.ts";

// 1 is the original pace: 17 ticks of the 70 Hz timer a step. Speed up everything
// together, as the 640 × 400 field takes twice as long to cross.
const speed = 1.5;
/** Milliseconds between two steps. */
export const stepTime = 1000 * 17 / 70.086 / speed;

let compiled: Promise<WebAssembly.Module> | undefined;

/** An instance of its own. `model(side)`: the commander's present one, which reads each deployment and step. */
export async function loadBattle(model: (side: Side) => Battle, onBattleIcons?: (rgba: Uint8ClampedArray<ArrayBuffer>) => void): Promise<OpenSamuraiModule> {
  // Supply the existing browser build directly to Emscripten, without a
  // browser fetch, a DOS event loop or a separate copy of the battle code.
  const wasm = await (compiled ??= readFile(new URL("../src/generated/opensamurai.wasm", import.meta.url)).then(bytes => WebAssembly.compile(bytes)));
  return createOpenSamurai({
    noInitialRun: true,
    instantiateWasm(imports, done) { done(new WebAssembly.Instance(wasm, imports), wasm); },
    onBattle(live, info, units, terrain, visible, orders, redFigures, blueFigures) {
      model("B").read(live, info, units, terrain, visible, orders, redFigures);
      model("A").read(live, info, units, terrain, visible, orders, blueFigures);
    },
    onBattleIcons,
  });
}

/** An order as a client sends it, to the troops its commander has and sees. */
export function give(b: Battle, { units, kind, point, target }: Command) {
  b.select(b.troops.filter(u => units.includes(u.index)));
  return b.command(kind, point, target ? b.get(target) : undefined);
}
