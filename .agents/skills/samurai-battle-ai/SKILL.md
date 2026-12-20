---
name: samurai-battle-ai
description: Tune OpenSamurai battlefield AI, enemy tactics, support marches, visibility, exposure, rout shock and morale.
---

# Change battlefield decisions

- Begin in `src/battle/enemy.ts` for `EnemyGeneral.step`, task memory, front facing and charges. `Assault.plan` handles an attacker stalled without losses. A defender waiting at home has different goals. `src/battle/support.ts` evaluates candidate moves on a private field and `src/battle/terrain.ts` checks routes.
- `Battle.read` in `src/battle/model.ts` presents the AI with its own army as blue, swapping side labels when it commands red. Preserve native indices and coordinates. Check `observeForces` for visibility before changing target choice. `takeOver` starts AI control mid-battle. Exercise both initial and inherited command.
- Tune defaults in `src/battle/tuning.ts` and their live controls in `src/battle/tuning-panel.ts`. The solo panel can have tab-local overrides. Reset before comparing defaults. Use `?play&career&seed=1` and the same battle for each run. Add `&nativeai` to compare the original AI on the enhanced field. Use `&battletype=N` for a specific battle type.
- For morale inspect the field and shock calculations in `model.ts`, then `fieldwork_morale` in `native/fieldwork.c`. Adjust effective morale at the native check. A newly observed rout can shock nearby allies. An unseen, already routed or removed rank should not trigger a new break.

## Verify

Use `node --import tsx --test test/enemy.test.ts test/battle.test.ts test/encounter-battle-ai.test.ts test/encounter-takeover.test.ts`. For a repeatable engagement use `node --import tsx test/battle-smoke.ts --fight`. Inspect `openSamurai.battle.current` and its general's decision log. `test/enemy-observe.ts` provides a longer observation driver.
