// One native duel (native/duel_versus.c) or melee (native/melee_versus.c) in Node, with the game's files in memory.
// Plain JavaScript: the worker that runs it starts without a TypeScript loader.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import createOpenSamurai from "../src/generated/opensamurai.mjs";

const needed = ["MISC.EXE", "NSOUND.SAM", "MGRAPHIC.EXE", "FONTS.SAM",
  "DUEL.EXE", "DUEL.CAT", "MELEE.EXE", "MELEE.CAT", "EGRAPHIC.MEL"];

/** The compiled game and the files a fight needs from the host's copy. Throws naming what is missing. */
export function loadFights(gameDir) {
  const names = readdirSync(gameDir);
  const files = needed.map(name => {
    const file = names.find(n => n.toUpperCase() === name);
    if (!file) throw new Error("Missing " + name + " in " + gameDir);
    return { name, data: new Uint8Array(readFileSync(join(gameDir, file))) };
  });
  const wasm = new WebAssembly.Module(readFileSync(new URL("../src/generated/opensamurai.wasm", import.meta.url)));
  return { files, wasm };
}

/** Runs the program with these arguments to its end, with the module's callbacks for that fight. */
async function run({ files, wasm }, what, args, callbacks) {
  let quit;
  const ended = new Promise((resolve, reject) => { quit = { resolve, reject }; });
  const engine = await createOpenSamurai({
    noInitialRun: true,
    instantiateWasm(imports, done) { done(new WebAssembly.Instance(wasm, imports), wasm); },
    nextEvent: () => -1,
    onQuit: code => code < 0 ? quit.reject(new Error("The " + what + " could not start.")) : quit.resolve(),
    onAbort: why => quit.reject(new Error("The " + what + " stopped: " + why)),
    print() {},
    printErr() {},
    ...callbacks,
  });
  engine.FS.mkdir("/game");
  for (const { name, data } of files) engine.FS.writeFile("/game/" + name, data);
  engine.callMain(["/game", "/AN", ...args]);
  return ended;
}

/**
 * Runs a duel to its end. `clock` has now() and wait(until), in milliseconds: see native/host.c's web_wait.
 * `controls()` gives both fighters' buttons (and whom the AI takes over: native/duel_versus.c), `step(fight)` the twelve numbers of web_duel_step,
 * `frame(pixels, palette)` a screen: views of the module's memory, to be copied.
 */
export function runDuel(game, { background = 0, wounded = 0, seed = 1, ai = [], turned = false }, { clock, controls, step, frame }) {
  return run(game, "duel", ["/VERSUS=" + background, "/WOUNDED=" + wounded, "/SEED=" + seed,
    ...[0, 1].flatMap(i => ai[i] ? ["/AI" + i + "=" + [ai[i].skill, ai[i].bias, ai[i].seed]] : []), ...turned ? ["/TURNED"] : []],
    { clock, onDuelControls: controls, onDuelStep: step, onDuelFrame: frame });
}

/**
 * Runs a melee to its end: `controls(role, strike)` gives a role's directions or strike (the roles:
 * src/fight/protocol.ts's sides()), `cycle()` whether the defender asked for another guard. `step` gets what
 * native/melee_versus.c's report() tells, `end` the results of web_melee_end, `frame` the whole map, 320x400, and
 * who is on it, hidden ones too. It can be left out, and `due()` says whether the next one is wanted. So can `taken()`, the roles the AI goes on with: 1 role 0, 2 role 1, and `joined()`, how somebody comes in as role 1 of a samurai alone (native/melee_versus.c).
 */
export function runMelee(game, { mission = 0x1a, place = 0, play = 0, level = 1, alone = false, defended = false, lord = false, blue = false, seed = 1, nativeGuards = false, wounded = 0, ai = [], ninjas = [0, 0] },
    { clock, controls, cycle, taken, joined, step, end, frame, due }) {
  return run(game, "melee", ["/MELEE=" + mission, "/PLACE=" + place, "/PLAY=" + play, "/LEVEL=" + level, "/SEED=" + seed, "/WOUNDED=" + wounded,
    ...alone ? ["/ALONE"] : [], ...defended ? ["/DEFENDED"] : [], ...lord ? ["/LORD"] : [], ...blue ? ["/BLUE"] : [], ...nativeGuards ? ["/NATIVEGUARDS"] : [], ...ninjas.some(Boolean) ? ["/NINJAS=" + ninjas] : [],
    ...[0, 1].flatMap(i => ai[i] === undefined ? [] : ["/SAMURAI" + i + "=" + ai[i]])],
    { clock, onMeleeControls: controls, onMeleeCycle: cycle, onMeleeTaken: taken, onMeleeJoined: joined, onMeleeState: step, onMeleeEnd: end, onMeleeFrame: frame, meleeFrameDue: due });
}

/** The numbers of web_melee_end by name: src/campaign/encounter.ts's MeleeEnd. */
export function meleeEnd([won, fell, wounded, duel, escaped, fled, kills, guards, loser, loserFell, cleared, ...wounds]) {
  return { won: !!won, fell: !!fell, wounded: !!wounded, duel: !!duel, escaped: !!escaped, fled: !!fled, kills, guards,
    loser, loserFell: !!loserFell, cleared: !!cleared, wounds };
}
