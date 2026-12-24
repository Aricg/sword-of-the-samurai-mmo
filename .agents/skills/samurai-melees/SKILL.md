---
name: samurai-melees
description: Change OpenSamurai melee missions, allies, castle defenders, stealth, directed guards, samurai AI, vision or blood trails.
---

# Change a melee

- Match the mission in `src/fight/protocol.ts` (`places` for the lobby, `grounds` also includes campaign missions) to `seat` in `scripts/campaign/encounter.ts` and `runMelee` in `scripts/fight-engine.mjs`. At home the owner is role 0, in a castle the intruder is role 0. A defender preserves the mission and the meeting with the lord.
- For a place of our own (`place` beside a village mission, `/PLACE=`) see `native/melee_places.c`: it lays the map on the village's ground, trunks stand on the cells' corners so that every cell stays reachable, and treetops travel as a roof. Draw in `scripts/melee-art/tiles.py`, then `python3 scripts/melee-art/export.py` writes `native/melee_art.h`. Check with `test/melee-places.test.ts`.
- In `native/melee_versus.c` start at `melee_versus_fn` and follow `samurai_fn` or `guards_fn`. The program runs the current samurai as entity 0. `exchange` swaps records with slot 1 and a survivor can take over permanently. Include new per-actor fields in the applicable swap tables or private state. Use `slot_of` and `role_at` for identity. `join` lets a second player into the melee of a samurai alone, as an ally, a defender or the guards' director (`Module.onMeleeJoined`, once a pass). The cross-calls into the original routines live in `native/melee.patch`.
- For AI decisions follow `controls` into `native/melee_ai.c` for survey, mission targets, movement and strikes. For directed guards check eligibility, `choose`, assignment changes and takeover. A guard's wounds belong to the guard. Drop input for previous assignments.
- Hired ninjas (`/NINJAS=`) take enemy slots 5, 4, 3. For a ninja's turn `pose` puts his quarry, or the samurai he follows, in entity 0, so the original ninja AI runs unchanged; `turn_on_ninja` does the same for an enemy whose nearest target is a ninja. Price and limits: `ninjaCost` and `ninjaSlots` in `src/campaign/encounter.ts`. The world charges the honor when the result is settled.
- `report` sends status while the exit hook supplies the final result to `meleeEnd`. Check each fighter's wounds independently when an ally falls. For visuals trace `melee_versus_frame` → `scripts/melee-screens.ts` → `src/melee-trail.ts`. Test separate views, concealment, slot reuse and floor changes on the 320×400 host map before sending 320×200 screens.

## Verify

Rebuild with `npm run wasm` for native edits. Run `node --import tsx --test test/melee*.test.ts test/encounter-melee.test.ts test/encounter-defender.test.ts`. Use `test/melee-run.ts` for clock-driven fixtures and `node --import tsx test/fight-smoke.ts` for controls.
