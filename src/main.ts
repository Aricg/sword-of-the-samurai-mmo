// The page: the player's copy of the game in, then the reconstructed game (WebAssembly) on a Canvas 2D, with the
// keyboard and the sound.
import createOpenSamurai from "./generated/opensamurai.mjs";
import { BattleView } from "./battle/view.ts";
import { joinSkirmish } from "./battle/skirmish-client.ts";
import { MeleeTrail } from "./melee-trail.ts";
import { packKey } from "./keyboard.ts";
import { startAudio, type GameAudio } from "./audio.ts";
import { devGameFolder, gameDir, hasGame, importGameFiles, listGameFiles, mountGameFiles, persistGameFiles,
  pickedFiles } from "./game-files.ts";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const setup = $("setup"), status = $("status"), play = $<HTMLButtonElement>("play"),
  picker = $<HTMLInputElement>("picker"), sound = $<HTMLSelectElement>("sound"),
  noTitle = $<HTMLInputElement>("no-title"), screen = $<HTMLCanvasElement>("screen"), ended = $("ended");

// the screen: the VGA's 320x200, stretched by CSS to 4:3
const ctx = screen.getContext("2d", { alpha: false })!;
const frame = new ImageData(320, 200);
const meleeTrail = new MeleeTrail();

// the key events, for native/host.c's pump()
const events: number[] = [];
const params = new URLSearchParams(location.search);
const skirmish = params.has("skirmish");
let matchKey: ((code: string) => void) | undefined;
let running = false;
const fell = $("fell");
const keyEvent = (e: KeyboardEvent, pressed: boolean) => {
  if (!running || !fell.hidden) return;
  if (battle.current?.general && e.code === "Tab") return; // reach the tuning controls
  if (battle.key(e, pressed)) {
    e.preventDefault();
    return;
  }
  if (skirmish) {
    if (e.metaKey || e.ctrlKey || e.altKey || !/^(Enter|NumpadEnter|Space|KeyR|Arrow\w+)$/.test(e.code)) return;
    if (e.target instanceof HTMLAnchorElement || e.target instanceof HTMLButtonElement) return;
    e.preventDefault();
    if (pressed && !e.repeat) matchKey?.(e.code);
    return;
  }
  const k = packKey({ code: e.code, shiftKey: e.shiftKey, ctrlKey: e.ctrlKey, altKey: e.altKey,
    capsLock: e.getModifierState("CapsLock") }, pressed, e.repeat);
  if (!k) return;
  // (the game's keys only: Cmd/Ctrl shortcuts such as reload stay the browser's)
  if (e.metaKey || (e.ctrlKey && !/^Key[A-Z]$/.test(e.code))) return;
  e.preventDefault();
  events.push(k);
};
addEventListener("keydown", (e) => keyEvent(e, true));
addEventListener("keyup", (e) => keyEvent(e, false));
// (a key held as the page loses focus: released, so the game does not see it held)
addEventListener("blur", () => {
  for (const code of ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "AltLeft", "ShiftLeft", "ShiftRight",
    "ControlLeft", "Enter", "NumpadEnter", "Space", "Backspace", "Tab"])
    keyEvent(new KeyboardEvent("keyup", { code }), false);
});

const battle = new BattleView(code => {
  keyEvent(new KeyboardEvent("keydown", { code }), true);
  keyEvent(new KeyboardEvent("keyup", { code }), false);
});

let audio: GameAudio | null = null;
const stats = { frames: 0, quit: null as number | null, samples: 0, loudSamples: 0 };
const module = await createOpenSamurai({
  noInitialRun: true,
  onPresent(rgba, melee) {
    stats.frames++;
    if (battle.current) return; // The enlarged battlefield owns the canvas until BATTLE.EXE exits.
    frame.data.set(rgba);
    meleeTrail.draw(frame.data, melee);
    ctx.putImageData(frame, 0, 0);
  },
  // the player fell in a duel or melee (1), or lost (2) or retreated from (3) a battle (native/host.c): go on as if
  // the fight was won, or let the game take its course
  onFell: (kind) => new Promise<boolean>((resolve) => {
    fell.querySelector("p")!.innerHTML = kind === 2 ? "<b>Your army has been defeated.</b> Continue as if you had won the battle?"
      : kind === 3 ? "<b>Your army has retreated.</b> Continue as if you had won the battle?"
      : "<b>You have fallen.</b> Continue as if you had won the fight?";
    const yes = $<HTMLButtonElement>("fell-continue"), no = $<HTMLButtonElement>("fell-accept");
    const answer = (v: boolean) => {
      fell.hidden = true;
      yes.onclick = no.onclick = null;
      screen.focus();
      resolve(v);
    };
    yes.onclick = () => answer(true);
    no.onclick = () => answer(false);
    fell.hidden = false;
    yes.focus();
  }),
  onBattleIcons: rgba => battle.loadIcons(new ImageData(rgba, 320)),
  onBattle: (live, info, units, terrain, visible, orders, figures) =>
    battle.update(live, info, units, terrain, visible, orders, figures),
  onBattleEnd: () => battle.end(),
  nextEvent: () => events.shift() ?? -1,
  onAudio(samples) {
    stats.samples += samples.length;
    for (const v of samples) if (v > 64 || v < -64) stats.loudSamples++;
    audio?.push(samples);
  },
  onQuit(code) {
    battle.end();
    running = false;
    stats.quit = code;
    screen.hidden = true;
    void persistGameFiles(module);
    ended.hidden = false;
    ended.querySelector("p")!.textContent = code < 0
      ? "The game's files are not all there (START.EXE, RP.EXE, the .CAT files, ...). Choose the game's folder again."
      : "The game has ended.";
  },
  onAbort(what) {
    battle.end();
    running = false;
    stats.quit = -2;
    screen.hidden = true;
    ended.hidden = false;
    ended.querySelector("p")!.textContent = `The game stopped (${what}). If it stopped at the start, try another sound: ` +
      "some copies have a sound driver of another version than the one the game was rebuilt from.";
  },
  print: (t) => console.log(t),
  printErr: (t) => console.warn(t),
});
await mountGameFiles(module);

// the dev server's game folder (npm run dev: ./OpenSamurai-data unless --game DIR or --no-game), copied in at each load
const dev = await devGameFolder();
// Concurrent skirmish tabs only need the two local graphics files. Leave
// campaign saves and the shared IndexedDB mount untouched during play.
const graphics = ["MGRAPHIC.EXE", "ICONS.PIC"];
if (dev && skirmish) {
  for (const f of dev.files.filter(f => graphics.includes(f.name.toUpperCase())))
    module.FS.writeFile(gameDir + "/" + f.name, new Uint8Array(await f.read()));
} else if (dev) await importGameFiles(module, dev.files);

const showStatus = () => {
  if (skirmish) {
    $("skirmish").hidden = true;
    sound.closest(".row")!.setAttribute("hidden", "");
    play.textContent = "Join skirmish";
    const files = listGameFiles(module).map(name => name.toUpperCase());
    play.disabled = !graphics.every(name => files.includes(name));
    status.textContent = play.disabled ? "Choose the game folder containing MGRAPHIC.EXE and ICONS.PIC." : "Preparing skirmish…";
    return;
  }
  const n = listGameFiles(module).length;
  play.disabled = !hasGame(module);
  status.textContent = dev && hasGame(module) ? `The game from the dev server's folder, ${dev.dir}.`
    : hasGame(module) ? `The game is here (${n} files, kept in this browser).`
    : n ? "START.EXE is missing: choose the folder with START.EXE, RP.EXE and the .CAT files."
    : "Choose the folder of your copy of Sword of the Samurai (the one with START.EXE).";
};
showStatus();

picker.addEventListener("change", async () => {
  if (!picker.files?.length) return;
  status.textContent = "Copying…";
  const n = await importGameFiles(module, pickedFiles(picker.files));
  picker.value = "";
  showStatus();
  if (skirmish && !play.disabled) play.click();
  else if (hasGame(module)) status.textContent = `Copied ${n} files. ` + status.textContent;
});

// (Tandy first: the AdLib driver of some copies, ASOUND.SAM, is not the version the game was rebuilt from)
// ?sound=T|I|A|N and ?title / ?notitle over the last choice (for ?play)
const launchSound = params.get("sound")?.toUpperCase();
sound.value = launchSound ?? localStorage.getItem("opensamurai.sound") ?? "T";
if (!sound.value) sound.value = "T";
noTitle.checked = params.has("title") ? false : params.has("notitle") ? true : localStorage.getItem("opensamurai.noTitle") === "1";

play.addEventListener("click", async () => {
  if (skirmish) {
    play.disabled = true;
    const fail = (message: string) => {
      running = false;
      screen.hidden = setup.hidden = true;
      ended.hidden = false;
      ended.querySelector("p")!.textContent = message;
      ended.querySelector("button")!.textContent = "Retry";
    };
    if (!("SharedWorker" in window)) return fail("Two-tab skirmishes need SharedWorker support. Try desktop Chrome.");
    try {
      const files = listGameFiles(module);
      for (const name of graphics) {
        const file = files.find(f => f.toUpperCase() === name);
        module.FS.writeFile("/" + name, module.FS.readFile(gameDir + "/" + file));
      }
      if (!module._skirmish_icons()) return fail("Could not read the skirmish graphics from your game folder.");
      matchKey = joinSkirmish(battle, params, fail);
      running = true;
    } catch (error) {
      fail("Could not start the skirmish. " + error);
    }
    return;
  }
  // A sound override is for this launch only; keep the saved choice unless changed in setup.
  if (sound.value !== launchSound) localStorage.setItem("opensamurai.sound", sound.value);
  localStorage.setItem("opensamurai.noTitle", noTitle.checked ? "1" : "0");
  if (sound.value !== "N") {
    try {
      audio = await startAudio();
    } catch (err) {
      console.warn("opensamurai: no sound:", err);
    }
  }
  setup.hidden = true;
  screen.hidden = false;
  screen.focus();
  running = true;
  // the saved games, which the game writes into its folder: to IndexedDB every few seconds and as the page goes
  setInterval(() => void persistGameFiles(module), 5000);
  addEventListener("pagehide", () => void persistGameFiles(module));
  module.callMain([gameDir, `/A${sound.value}`, ...(noTitle.checked ? ["/NT"] : []),
    ...(params.has("classic") ? [] : ["/FIELDWORK"]),
    ...(params.has("career") ? ["/CAREER"] : []),
    ...(params.get("seed")?.match(/^\d+$/) ? ["/SEED=" + params.get("seed")] : []),
    ...(params.get("battletype")?.match(/^\d$/) ? ["/BATTLETYPE=" + params.get("battletype")] : [])]);
});

// ?play: straight into the game; &career: straight to Career Choices (native/host.c's /CAREER) (the sound starts at the first key or click, the browser's rule without one)
if (skirmish || (params.has("play") && hasGame(module))) play.click();

// for testing from the console or a driver: the module and the key queue
Object.assign(globalThis, { openSamurai: { module, events, stats, battle } });
