---
name: samurai-encounters
description: Change OpenSamurai encounter requests, native seat mapping, results, AI takeover, linked steps or scripted fight scenarios.
---

# Connect a campaign to a fight

- For a reproducible fight without the world, edit `scripts/campaign/scenarios.ts`. Its `next(results)` returns a step or ends the scenario. Run `npm run dev -- --no-open --encounter castle` and open `?encounter=aki` and `?encounter=bun`. An actual campaign creates requests in `scripts/campaign/world.ts` through `nextFight`.
- `src/campaign/encounter.ts` owns requests, results and `EncounterLedger`. Keep household, character, controller, side and role separate. Identity includes world, action, encounter, step and attempt. A retry increments attempt and keeps the step seed. Reject duplicate results and stale commands. Only commanders can issue battle orders. A helper can command for an AI household.
- In `scripts/campaign/encounter.ts` follow `plan` → `seat` → `start`. Convert the result by character in `duelResult`, `meleeResult` or `battleResult`. Preserve individual wounds, deaths and withdrawals separately from objective success. Test swapped seats and colors.
- `scripts/campaign/room.ts` gathers players, publishes distinct views, pauses and substitutes AI in place. Standalone scenarios use player names. Campaign fights use the campaign credential. Recheck secret steps for visitors and spectators. Keep persistence ahead of the final result notification.
- Coordinate `src/campaign/protocol.ts` and `src/campaign/client.ts` for packet or UI changes. On a fresh step clear old controls and terrain. Reconnection to the same step resumes the last accepted sequence number.

## Verify

Use `node --import tsx --test test/encounter.test.ts test/encounter-room.test.ts test/encounter-takeover.test.ts` and `node --import tsx test/encounter-smoke.ts`. The latter exercises a battle, melee and duel in Chrome. Add a restart or double-settlement test in the corresponding campaign suite when consequences change.
