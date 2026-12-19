// One native duel between two human fighters (native/duel_versus.c) in Node, with the game's files in memory.
// Plain JavaScript: the worker that runs it starts without a TypeScript loader.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import createOpenSamurai from "../src/generated/opensamurai.mjs";

const needed = ["MISC.EXE", "NSOUND.SAM", "MGRAPHIC.EXE", "FONTS.SAM", "DUEL.EXE", "DUEL.CAT"];

/** The compiled game and the files a duel needs from the host's copy. Throws naming what is missing. */
export function loadDuel(gameDir) {
  const names = readdirSync(gameDir);
  const files = needed.map(name => {
    const file = names.find(n => n.toUpperCase() === name);
    if (!file) throw new Error("Missing " + name + " in " + gameDir);
    return { name, data: new Uint8Array(readFileSync(join(gameDir, file))) };
  });
  const wasm = new WebAssembly.Module(readFileSync(new URL("../src/generated/opensamurai.wasm", import.meta.url)));
  return { files, wasm };
}

/**
 * Runs a duel to its end. `clock` has now() and wait(until), in milliseconds: see native/host.c's web_wait.
 * `controls()` gives both fighters' buttons, `step(fight)` the twelve numbers of web_duel_step,
 * `frame(pixels, palette)` a screen: views of the module's memory, to be copied.
 */
export async function runDuel({ files, wasm }, { background = 0, wounded = 0, seed = 1 }, { clock, controls, step, frame }) {
  let quit;
  const ended = new Promise((resolve, reject) => { quit = { resolve, reject }; });
  const engine = await createOpenSamurai({
    noInitialRun: true,
    instantiateWasm(imports, done) { done(new WebAssembly.Instance(wasm, imports), wasm); },
    clock,
    nextEvent: () => -1,
    onDuelControls: controls,
    onDuelStep: step,
    onDuelFrame: frame,
    onQuit: code => code < 0 ? quit.reject(new Error("The duel could not start.")) : quit.resolve(),
    onAbort: what => quit.reject(new Error("The duel stopped: " + what)),
    print() {},
    printErr() {},
  });
  engine.FS.mkdir("/game");
  for (const { name, data } of files) engine.FS.writeFile("/game/" + name, data);
  engine.callMain(["/game", "/AN", "/VERSUS=" + background, "/WOUNDED=" + wounded, "/SEED=" + seed]);
  return ended;
}
