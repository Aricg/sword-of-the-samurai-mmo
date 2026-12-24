---
name: samurai-fight-rooms
description: Change OpenSamurai standalone duel and melee lobbies, rematches, real-time controls, pause, worker timing or screen delivery.
---

# Change a real-time fight

- Start with `src/fight/protocol.ts` for modes, option indices, `sides`, input bits and packet types. Coordinate `optionName`, the lobby in `src/fight/client.ts`, and `setups` plus `validFightInput` in `scripts/fight-room.ts`. A server has one match per mode. Roles can swap even when colors stay fixed.
- The host assigns the encounter, round and seat. Ignore stale rounds and out-of-order sequences. Losing a player pauses the fight. Leaving both seats ends the worker. Check the ready flags, held keys and old worker messages across a rematch.
- `src/fight/pad.ts` supplies both standalone and campaign controls. Preserve the short-tap latch, held-key repeats, blur release and forgetting input on pause or reassignment. `scripts/fight-worker.mjs` tracks host time, paused time, guard assignment and AI takeover. Its worker starts with empty `execArgv`. Keep the engine runnable without a TypeScript loader and sync `scripts/fight-engine.d.mts` with `scripts/fight-engine.mjs`.
- Status is JSON. A client frame is 320×200 indices followed by 256 RGB triples. A connection gets its first one whole and then only changes (`src/fight/screens.ts`): both rooms encode against `player.shown`, and `painter` must be given every one. The worker's full melee map stays on the host. Check `scripts/melee-screens.ts` before changing cropping. Keep one screen in flight per player and skip ahead to the latest on completion.

## Verify

Run `node --import tsx test/fight-smoke.ts` for a duel and all melee roles in Chrome. For shared controls run `node --import tsx --test test/encounter-room.test.ts test/encounter-takeover.test.ts` as well. Campaign readiness and grace periods live in `scripts/campaign/room.ts`.
