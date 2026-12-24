---
name: samurai-battles
description: Change OpenSamurai army skirmishes, deployment, movement orders, battle rendering, native simulation or campaign army losses.
---

# Change army combat

- For mouse, number keys, formations, zoom or button feedback start in `src/battle/view.ts`. Rendering is in `renderer.ts` in that directory. Red is B, bottom, role 0. Blue is A, top, role 1. Either side can attack. Selection and camera belong to each client.
- Standalone orders pass through `src/battle/skirmish-client.ts`, `src/battle/skirmish.ts` and `scripts/skirmish-server.ts`. Campaign orders pass through `src/campaign/client.ts`, `validControl` in `src/campaign/encounter.ts` and `scripts/campaign/battle.ts`. Both use `give` and `stepTime` in `scripts/battle-engine.ts`. Keep pre-Ready deployment, paused order queuing and live commands distinct.
- In `src/battle/model.ts`, trace `command` → `flush` → `issue` in `native/fieldwork.c`. Each side writes only its own five-word slots into one buffer. Keep native order values in sync with `src/battle/native.ts`. The patched simulation lives in `native/battle.patch`. Units use 16ths of a pixel, the field is 640×400, the bordered grid 164×104, and Fieldwork 900×600. Convert via `src/battle/field.ts`. `skirmish_reinforce` (`battle_reinforce` in the patch) marches more men onto a battle under way. They get the last records of either side, so a unit's number is `unused32` and not its record.
- `Battle.read` builds the commander's visible troops. Send the corresponding figure list and `snapshot()`. Terrain goes on the first frame for each connection or round. Check selection when the other side readies. For missing sprites trace `battleIcons` to `iconSheet` and `BattleView.loadIcons`. For a campaign, `plan` scales armies together, `battleResult` apportions actual losses by force, and `settleStep` converts back to household units. Keep withdrawals separate from deaths.

## Verify

After native changes run `npm run wasm` and `make -f native/Makefile test-field`. Run `node --import tsx --test test/battle.test.ts test/encounter-battle.test.ts`. Exercise both seats with `node --import tsx test/skirmish-smoke.ts` and shared solo behavior with `node --import tsx test/battle-smoke.ts`.
