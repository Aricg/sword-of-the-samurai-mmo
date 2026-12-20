---
name: samurai-duels
description: Change OpenSamurai Kenjutsu duels, parry and strike timing, movement, retreat, wounds or a human or AI duellist.
---

# Change a duel

- `native/duel.patch` changes the launcher and branches from the reconstructed DUEL loop for versus mode. `native/duel_versus.c` implements `duel_versus_begin`, separation, `human`, `decide` and `duel_versus_step`. Preserve the original solo path when tuning versus rules. For solo key mapping see `duel_button` in `native/host.c`.
- Directions are screen-relative. Both fighters act before impacts are resolved. Test mirrored lanes and simultaneous blows. A fourth wound fells a fighter. A retreat counts movement on that fighter's edge. The two wound bits apply to bottom and top separately on entry.
- For campaign skill follow `duelSkill` in `src/campaign/encounter.ts` → `duellist` and `seat` in `scripts/campaign/encounter.ts` → `runDuel` in `scripts/fight-engine.mjs`. Keep the random stream tied to character identity when seats change. Mid-step control changes arrive in the high bits of the worker's controls.
- `web_duel_step` reports wounds at indices 6 and 7, fall and withdrawal masks at 10 and 11. Pair any format change with `scripts/fight-worker.mjs`, `duelResult` and the test harness. Check surrender during the falling animation as well as normal retreat. The campaign applies succession and honor after the result.

## Verify

Run `npm run wasm` for C or patch edits. Use `node --import tsx --test test/duel.test.ts test/encounter.test.ts test/campaign-challenge.test.ts` for both seats, carried wounds, refusal and restarts. Exercise the real controls with `node --import tsx test/fight-smoke.ts`.
