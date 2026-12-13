# OpenSamurai browser port: handoff

The reconstructed C game (`OpenSamurai/source`, unchanged) is compiled to WebAssembly with Emscripten and runs in a TypeScript + Vite page. The page draws each 320×200 frame on a Canvas 2D. This is the same stack as TacticalBlocks Mk2. The player picks their game folder once. Its files and the saved games stay in IndexedDB.

**Working and checked** in headless Chrome against `OpenSamurai-data`:

- the credits and "Career Choices"
- New Game → the province map
- entering the duel (Kenjutsu Training), the melee (Ishiyama outpost, planar EGA) and the battle (Skirmish) from Career Choices
- keyboard input, at about 70 frames a second
- Tandy sound samples: produced at the same point (around frame 539) and in about the same amount as the native reference

## Layout

| Path | What |
|---|---|
| `native/host.c` | The `GameHost` (`OpenSamurai/source/game.h`) for the browser. It replaces SDL's `frontend/main.c`. Frames go out as RGBA, keys come in through `pump()` (same logic as main.c), and sound goes to the page. The game's waits call `emscripten_sleep` (Asyncify). Busy loops yield every 12–50 ms. |
| `native/compat.c` | Fixes for wasm's exact call signatures. melee_core.c calls `FUN_1fe7_0049` with 4 arguments, but melee_rt.c defines it with none. The Makefile redirects that call with a `-D`. The link uses `--fatal-warnings`, so any new mismatch fails the build. |
| `native/Makefile` | Builds `src/generated/opensamurai.{mjs,wasm}` (gitignored) from `build/obj`. A full build takes about 1.5 min and is incremental after that. |
| `src/generated/opensamurai.d.mts` | Hand-written types for the Emscripten module (committed). |
| `src/main.ts` | Wires up the canvas, keys, sound, setup screen and saves. Exposes `globalThis.openSamurai = { module, events, stats }` for drivers and tests. |
| `src/keyboard.ts` | Port of main.c's `bios_key()`/`pc_scan()`, keyed on `KeyboardEvent.code`, so Option+S on a Mac is Alt+S. |
| `src/audio.ts`, `src/audio-worklet.ts` | 44.1 kHz mono → AudioWorklet. Like main.c, it drops chunks when more than ¼ s is queued. |
| `src/game-files.ts` | IDBFS at `/game`: folder import (picker, or the dev server's folder), and syncs to IndexedDB every 5 s and on `pagehide`. |
| `scripts/dev.ts`, `scripts/game-folder-plugin.ts` | `npm run dev`. Serves the game folder at `/__game/` (dev only), and the page copies it into `/game` at each load. |
| `test/keyboard.test.ts` | Unit tests (`npm test`). |
| `test/smoke.ts` | Headless Chrome (playwright-core, uses installed Google Chrome) driving the real page. |

## Commands

```sh
npm ci                    # once
npm run wasm              # emcc (brew install emscripten; 7.0.5 used)
npm test                  # keyboard unit tests
npm run build             # tsc + vite build → dist/
npm run dev               # opens http://localhost:5173/?play&career with ./OpenSamurai-data: Career Choices in < 1 s
npm run dev -- --game DIR # another game folder; --no-game: the folder picker (as deployed); --port N, --no-open
node --import tsx test/smoke.ts [--sound T|I|A|N] [--intro] [--title] [--picker] [--headed] STEPS...
```

**Dev game folder.** `npm run dev` loads the game from `./OpenSamurai-data` (the default; `--game DIR` overrides it) on every page load. You don't need the folder picker. Saved games still go to IndexedDB, not to the folder. URL options: `?play` starts at once. `&career` goes straight to Career Choices, skipping the title, its music and the credits (`/CAREER` in `native/host.c`). It sets the shared block's word 0x31C, the flag RP sets when it sends the player back to START. Without it you get the normal intro. `&sound=T|I|A|N` picks the sound (the last choice otherwise). `&title` / `&notitle` show or skip the title. Without a click, the browser holds the sound until the first key or click. The game still runs and produces samples in the meantime.

Smoke-test steps: `wait:MS`, `frames:N`, `press:CODE` (Playwright key names, e.g. `ArrowDown`, `Alt+KeyS`), `shot:NAME` (PNG of the canvas → `test/generated/shots/`). It prints frames, whether the game quit, and how many sound samples it produced. Each run uses a fresh browser profile and gets the game from the dev folder (`--game DIR`, default `OpenSamurai-data`). `--picker` uses the page's folder picker instead. The game starts at Career Choices (frame ~60). `--intro` shows the credits first, and `--title` adds the title sequence before them. Examples:

```sh
# melee (Career Choices, 5 × Down). Leave about 400 ms between repeated keys (see "Key collapse")
node --import tsx test/smoke.ts frames:60 press:ArrowDown wait:400 press:ArrowDown wait:400 press:ArrowDown wait:400 \
  press:ArrowDown wait:400 press:ArrowDown wait:400 press:Enter wait:5000 press:Enter wait:5000 shot:melee
node --import tsx test/smoke.ts --sound T --title frames:900 shot:title   # Tandy title music: expect "not silent" > 0
```

To compare against the native reference headlessly (its env vars are documented at the top of `OpenSamurai/frontend/main.c`):

```sh
SDL_VIDEODRIVER=offscreen SDL_AUDIODRIVER=dummy OPENSAMURAI_FRAMES=900 OPENSAMURAI_WAV=/path/out.wav \
  ./OpenSamurai-data/opensamurai ./OpenSamurai-data /AT
```

## Known facts and gotchas

- **AdLib (/AA) aborts with this copy of the game.** `ASOUND.SAM` isn't the version the game was rebuilt from, and the native reference aborts too (`asm2c: call to D000:…, which is not known`). The page therefore defaults to Tandy and shows a message on `abort()`. Tandy and the PC speaker run.
- **Key collapse.** RP, DUEL and MELEE's keyboard handler drops a key repeated at the head of the BIOS buffer (`key_collapse`, the original's behaviour). Scripted presses less than about 400 ms apart get merged.
- **Asyncify + setjmp/longjmp** (the game uses them for program exits and to skip the title) works with Emscripten's default JS-based sjlj. Don't switch to `-sSUPPORT_LONGJMP=wasm` or wasm exceptions: Asyncify doesn't support them.
- Compiler warnings from `OpenSamurai/source` are the reference's. Don't edit the reference. Put fixes in `native/`.
- The wasm is about 10 MB (about 1 MB gzipped).

## Not done or untested (next steps, roughly by priority)

1. **Audible sound in a headed browser.** Samples flow, but nobody has listened yet. Check the worklet's timing (crackle or drift) and how the sound resumes after the tab is hidden.
2. **Saves.** Alt+S at the Home Option scroll, reload the page, then Alt+R (or "Restore Saved Game"). This checks the IDBFS persistence in `game-files.ts`. Smoke runs start with a fresh profile, so persistence across reloads needs `--headed` or a persistent context.
3. **Hidden tab.** The browser throttles timers. On return, `game.c`'s `poll()` catches up frame by frame. Check for a burst or freeze and decide whether to cap the catch-up in `host.c`'s clock (for example, pause the clock while `document.hidden`).
4. Not ported: the F4 in-game menu (`frontend/overlay_menu.c`, SDL-based: settings and cheats), joystick (the Gamepad API could feed `GameHost.joystick`), fullscreen (Alt+Enter), `OpenSamurai.ini` settings, MT-32 (Munt isn't included).
5. Safari and Firefox are untested. AudioWorklet and top-level await are required (the build targets es2022).
6. Play-through: a full career, into the Shogun ending (`rp_rt.c` reads files with `fopen` there).
