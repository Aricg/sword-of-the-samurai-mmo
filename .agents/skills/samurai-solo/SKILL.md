---
name: samurai-solo
description: Change the OpenSamurai solo browser port, Emscripten build, host callbacks, local game loading, keyboard, audio or IndexedDB saves.
---

# Change the solo port or WASM boundary

- `src/start.ts` loads `src/main.ts` for solo and the local skirmish graphics path. For solo startup follow `callMain` into `native/host.c`. `?play&career` skips the intro. Use `?play&career&classic` to compare the original army loop. The continue-after-defeat dialog uses `continue_trace` before RP reads the shared result. Multiplayer outcomes are settled elsewhere.
- Follow `src/keyboard.ts` → `keyEvent` → `pump` for BIOS scan codes and mode-specific keys. RP can collapse repeated presses. Space repeated test inputs by about 400 ms. Follow `onAudio` → `src/audio.ts` → `src/audio-worklet.ts` for 44.1 kHz mono. Tandy is the default. A mismatched AdLib driver can abort even in the reference game. Compare the same files with Tandy and listen after the first key or click.
- `src/game-files.ts` mounts IDBFS at `/game`. Dev loads its folder through `/__game/` on each visit. Test Alt+S on the home scroll, reload in the same profile and use Alt+R. Include the picker path with `--no-game`. Server campaign JSON has a separate lifecycle.
- For native work edit `native/`. `native/Makefile` patches build copies with zero fuzz. Preserve Asyncify waits and the JS longjmp configuration. `native/compat.c` handles a mismatched melee call signature. Mirror new exports and callbacks in the tracked `src/generated/opensamurai.d.mts`. Copy retained heap views before returning to WASM. Check Node callers in `scripts/host-module.ts` or `scripts/fight-engine.mjs` if the boundary is shared.

## Verify

Run `npm run wasm` after native edits, then `npm run build`. Use `node --import tsx --test test/keyboard.test.ts test/melee-trail.test.ts` or `node --import tsx test/smoke.ts frames:60 shot:career`. The Chrome driver accepts `--picker`, `--sound T --title`, `press:ArrowDown` and `wait:400`. Inspect `openSamurai.stats` for frames, exit and sample counts.
