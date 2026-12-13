# Next session — enemy AI for Fieldwork battles

The user wants to improve the enemy AI in the playable Sword of the Samurai browser port. Keep the original aesthetic, battle setup, combat, career outcomes and modern player controls. **No new enemy controller has been implemented.** The first improvement below is a proposal. The user hasn't chosen a particular tactic or difficulty change yet.

Start from `main` at gameplay checkpoint `839ea17` (F turns in place), following `be35a41` (Fieldwork integration). Read the Fieldwork section in [HANDOFF.md](HANDOFF.md) for controls and build details. Keep changes in the browser project. `OpenSamurai/`, `OpenSamurai-data/` and `TacticalBlocksMk2/` are local, ignored references. Commit a local checkpoint when finished.

## Run and observe

- Run `npm run dev` in the repo root. Use the URL Vite prints with `?play&career`. Last session it was [localhost:5174](http://localhost:5174/?play&career) because 5173 was occupied. Fieldwork is imported directly and needs no second server.
- Choose Skirmish Engagement or First Battle of Kawanakajima (seven or eight Down presses), choose difficulty and dismiss the briefing. Enter starts combat. Try both attacking and defending deployments. Scenarios vary between runs.
- Red is the player (Fieldwork B). Blue is the enemy (A). Drag to select, right-click to move or attack. F stops and turns each selected unit toward its own nearest front in place. Preserve this fix. S stops, V cycles overlays and R retreats.
- In the console during battle, inspect `openSamurai.battle.current`. To see what blue is doing, run the following at different ticks.

```js
{
  const b = openSamurai.battle.current
  console.log(b.tick, b.setup)
  console.table(b.troops.filter(u => u.side === "A").map(
    ({ index, kind, state, men, targetId, x, y, exposure, modifier, effective }) =>
      ({ index, kind, state, men, targetId, x, y, exposure, modifier, effective })
  ))
}
```

## Where decisions happen

- `OpenSamurai/source/battle_setup.c` explains the opening. The general scores three formations and their mirrors against generated terrain. `setup.enemyFormation` 0–2 means defending, 3–5 attacking. Difficulty already affects enemy generalship.
- `OpenSamurai/source/battle.c` is the readable model. See `route`, `seek`, `idle`, `charge_decision`, `engage`, `acquire` and `rout_check`. Attackers follow preset waypoints. Defenders turn toward nearby threats. Both sides use local reactions. There is no Fieldwork commander coordinating blue after deployment.
- The browser executes `battleexe_core.c`. Use the existing trace adapter in `native/fieldwork.c`. At 0x3D68 it reports deployment. At 0x24EE it calls TypeScript once per live step after drawing and visibility, about four times a second. Native handlers then run. At 0x2424 the adapter adds the field modifier once before rout checks. Keep native morale, damage, collision, shooting and results intact.
- `src/battle/model.ts` builds the snapshot in `Battle.read`. It samples influence and exposure for both sides, then flushes player orders. Keep the prototype's independent `Field.step()` loop off. `src/battle/view.ts` handles UI and discards the battle on exit.

## Suggested first experiment

Watch a blue attack after the opening route. Look for an idle infantry block left behind while a nearby ally is under pressure. Capture a reproducible example before changing behavior. If confirmed, try one bounded support order for an eligible idle attacker. Compare time spent isolated, exposure, order count and whether both ranks reach contact. Leave defensive formations and ranged behavior alone for this first comparison.

1. Put decision logic in a deterministic TypeScript function, for example `src/battle/enemy.ts`. Pass in a snapshot and tick. Return an order or no action plus a short reason for debugging. Keep memory per battle. Compare against the existing AI with Fieldwork enabled. `&classic` also disables the field and morale changes, so it changes several variables at once.
2. Keep player selection and orders restricted to red. Both `canOrder` in TypeScript and `commandable` in C currently reject blue. Add a distinct AI path with native side and state checks. `issue` also assumes attack targets are blue. Never let an AI order command red or target a friendly unit.
3. The output buffer has five signed words per record at `(index - 1) * 5` for action, x, y, target or angle, and morale. Preserve word five. Action 2 stops, 3 turns in place, 5 marches and 12 charges. Convert Fieldwork coordinates with `fx` and `fy` to native sixteenths of a pixel. Copy any retained values before the WebAssembly callback returns.
4. Watch visibility. `Battle.read` omits fully concealed blue units but includes all red units for the player's UI. For AI decisions, filter red observations through the native visibility grid. The displayed front and exposure can also reflect hidden red positions. Keep any private AI observations separate from the UI.
5. Avoid repeating orders on every tick. **A blocked charge must pass through idle (2) to enter melee (13).** Reissuing a charge during that transition prevented combat in an earlier build. Allow native reactions time to run. Skip deployment, retreat, routed units, melee and ongoing volleys.

## Verification

The last gameplay checkpoint passed 13 project tests, the production build, both Chrome battle encounters and a Skirmish through native melee to victory. Full career play remains unverified.

```sh
npm run wasm       # after native changes or if generated files are missing
npm test
npm run build
node --import tsx test/battle-smoke.ts
node --import tsx test/battle-smoke.ts --large
node --import tsx test/battle-smoke.ts --fight
```

Use `test/battle.test.ts` for fixed scenarios, including no-order cases and the idle-to-melee transition. Chrome smoke tests use real randomized deployments and write screenshots to `test/generated/shots/`. The default test retreats. The fight variant waits for melee and a result.
