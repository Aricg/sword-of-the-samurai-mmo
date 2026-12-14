# Enemy AI for Fieldwork battles

This covers the army battles only. For enemies in the one-samurai melee encounters, see [MELEE_AI_HANDOFF.md](MELEE_AI_HANDOFF.md).

**Direction (user, 2026-12-13): the Fieldwork field is blue's main input.** A defending blue army should not stand frozen. When red goes round a flank, the white front bends, and blue should face it (its own F) or advance. Stopping on favourable terrain comes later. Keep the original aesthetic, battle setup, combat, career outcomes and modern player controls.

## Current state

`src/battle/enemy.ts` (`EnemyGeneral`) runs once per live step for blue blocks in the defending stance (1) or idle (2). It never touches the general's block, routed units or units marching, charging, turning, in melee or shooting.

- **Facing.** If visible red is within 150 px (but not within 40, where the native stance turns by itself), and the block is more than 30° off the angle across its nearest front, it turns in place (action 3). A defender then returns to the defending stance (action 1). An idle block stays idle.
- **Advance.** Infantry or cavalry with morale above 2 charge (action 12) the nearest visible red block within 90 px that has exposure ≥ 45 and is at least 10 worse than its own. The charger needs two thirds of the target's men. One charger per target. No charge if the cell three quarters of the way there is bank, marsh or slope. A charge is never reissued, including while it passes through idle into melee.
- **Support.** After choosing advances and before turning, the general matches free infantry and cavalry to isolated allies under visible pressure. It tries each move on a copy of blue's private Fieldwork field. See [support.ts](src/battle/support.ts) and the [seeded regression](#support-regression).
- A block rests 8 steps after each action. Every order goes to `general.log` with a reason. Skipped charges go to `general.notes`.
- Blue's view is private (`Battle.observe`). `aiField` and `aiFront` hold all blue plus the red in the native visibility grid, so red in woods is unseen. `Force.front` and `Force.exposure` come from this field, not the displayed one.
- **Ground adjustment** (the earlier step 1) is kept behind `new EnemyGeneral({ adjustGround: true })` and is off. It moves a defender up to 32 px along its facing, keeping the facing (action 15), to where blue stands dry and the attacker would stand on bank or slope, then holds.
- **Native side (`native/fieldwork.c`).** Red takes 2, 3, 5 and 12. Blue takes 1 (hold, with the defender's tolerance of first losses), 3, 12 (red targets only) and 15. Each side's orders are refused for the other.

### Live tuning

The **Enemy AI** panel is visible from deployment through combat. Six sliders control when blue calls for support, how far a helper moves and how much exposure the move must save. Three control the target exposure, advantage and reach required for a charge. Hover a slider for its meaning. Distances use native pixels.

The general reads [these values](src/battle/tuning.ts) on each step. Changing a slider preserves reservations and cooldowns. March destinations stay fixed once issued, though raising the pressure threshold can stop a march if the ally no longer needs it. March timeouts scale up for moves longer than 40 pixels.

The tab keeps settings in session storage across reloads so you can replay the same seed. Changed values appear in yellow. Use **Reset defaults** before a baseline run or **Export JSON** to save the current values. The thresholds and seeded results below assume the defaults.

### First results (seeds 1–2, `--type 1`, Skirmish)

On seed 1 the native game stalls: the last blue block holds in state 1, red goes idle out of reach, and the run times out at tick 1238. With the AI, blue turns to the front and the battle ends at tick 199 (blue lost). Seed 2 ends the same either way (blue wins with 32 men), with two AI turns. The AI has not yet been seen to charge in a real battle. Exposure thresholds are untuned. In large seed 1 (Kawanakajima) the armies deploy close, archers shoot from the first step, and the AI made no decisions. Blue lost by tick 104. The paired native run failed with a page navigation error in the observer, which is not yet understood.

## Test hooks

- `?seed=N` (`/SEED=N`) fixes the game's one random seed. The same seed repeats the map, deployment and a battle with no player input exactly. Verified twice on seed 11.
- `?battletype=N` (`/BATTLETYPE=N`, 0–9) overrides the campaign's battle type for the battle only. 4, 7 and 9: red defends and blue attacks. Others: blue defends. 0, 4, 5 and 6 have castles. 1 or 2 give red attacking on its native route without a castle. The campaign's value is restored at the result.
- `&nativeai` disables the general but keeps the Fieldwork morale. `&classic` disables the whole adapter.
- `openSamurai.battle.scenario = { terrain, units, remove }` (`Scenario` in `model.ts`) is set before a battle and applied at its first live step. It paints terrain rectangles and places units (native pixels, degrees, states 1, 2, 4 or 5 with `to`). Painted terrain changes the rules but not the drawn background.
- `node --import tsx test/enemy-observe.ts --seeds 1,2 --type 1 [--large] [--scenario file.json] [--native]` plays each seed with and without the AI, giving red no orders. It prints the deployment, the decisions, the mean melee terrain modifier per side and the men left.

## Next

1. Write flanking scenarios: a red block sent round a blue flank in state 5, then check that blue turns or charges. Tune `exposed`, `margin` and `reach` from the logged exposures.
2. Compare more seeds, Skirmish and `--large`.
3. Decide what blue does when red holds back. The native seed 1 stall shows a defender never advancing. A slow advance along the front once red stops approaching is the obvious candidate.
4. Bring terrain back as a modifier on these decisions: where to stop when advancing, and whether to wait.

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

## Reference: terrain (the earlier step 1, now `adjustGround`)

Start with blue defending (`setup.enemyFormation < 3`). The original general already scores deployment terrain in `battle_setup.c`. The new decision is where to hold **after deployment**. Preserve the native terrain rules in `battle.c` (`terrain_divisor`, `unit_pass`, `damage`).

| Ground | Grid code | Speed | Melee attack score at full coverage |
|---|---:|---:|---:|
| Open / crest | 0 / −6 | Full | Unchanged |
| Slope | −3 | Half | −8 |
| Stream bank | −2 | Half | −16 |
| Marsh | −7 | Quarter, cavalry one eighth | −16 |
| Woods | −9 | Full, cavalry half | Unchanged |

The game averages the penalty over the cells sampled under each figure in the attacking block. It adds that modifier to the melee score before clamping to 0–12 and rolling damage. The crest gives no direct bonus. Uphill and downhill use the same rule. Ranged damage and morale have no direct terrain modifier.

1. Capture a defending scenario with a crossing. Use `b.terrain` and `b.cell(point)` in Fieldwork coordinates. Compare the likely footprints of both ranks at contact. A good position keeps blue on dry ground while red is still on costly cells. A crest too far from the crossing may let red clear the slope first.
2. Prefer holding a good position. If needed, try a short adjustment by a free infantry block before contact, keeping nearby allies in support. Avoid chasing across the bank. Native turn and stop orders can leave defenders idle (state 2), where they may charge. Verify the actual behavior after the order.
3. Test a crossing, a slope and an open field with no advantage. Compare against the same snapshot with native orders. Check terrain under both sides at contact, casualties, exposure and repeated orders. For diagnostics, the live terrain modifier is signed word 13 of each 32-word unit record, currently omitted from `Troop`.

### Morale when evaluating a defensive position

Casualties permanently reduce base morale. Each step the game rebuilds effective morale from that base, applies situational effects and then adds Fieldwork's −20 to +10 adjustment plus any rout shock (down to −24 near an ally that just broke, recovering one point per step; untuned and unverified in play). Flank and rear penalties can overwhelm a terrain advantage. A routed block stops contributing influence, so neighbors may become more exposed. See `damage_apply`, `morale_mods` and `rout_check` in `battle.c` and `fieldMorale` in `src/battle/model.ts`. The panel's last morale is from the preceding check.

### Implementation notes

1. Put decision logic in a deterministic TypeScript function, for example `src/battle/enemy.ts`. Pass in a snapshot and tick. Return an order or no action plus a short reason for debugging. Keep memory per battle. Compare against the existing AI with Fieldwork enabled. `&classic` also disables the field and morale changes, so it changes several variables at once.
2. Keep player selection and orders restricted to red. Both `canOrder` in TypeScript and `commandable` in C currently reject blue. Add a distinct AI path with native side and state checks. `issue` also assumes attack targets are blue. Never let an AI order command red or target a friendly unit.
3. The output buffer has five signed words per record at `(index - 1) * 5` for action, x, y, target or angle, and morale. Preserve word five. Action 2 stops, 3 turns in place, 5 marches and 12 charges. Convert Fieldwork coordinates with `fx` and `fy` to native sixteenths of a pixel. Copy any retained values before the WebAssembly callback returns.
4. Watch visibility. `Battle.read` omits fully concealed blue units but includes all red units for the player's UI. For AI decisions, filter red observations through the native visibility grid. The displayed front and exposure can also reflect hidden red positions. Keep any private AI observations separate from the UI.
5. Avoid repeating orders on every tick. **A blocked charge must pass through idle (2) to enter melee (13).** Reissuing a charge during that transition prevented combat in an earlier build. Allow native reactions time to run. Skip deployment, retreat, routed units, melee and ongoing volleys.

## Support regression

Run `node --import tsx test/enemy-observe.ts --support` to compare the general and `&nativeai` in the same 32-step Skirmish. On seed 1, type 1, red 1 holds at (160, 160) facing blue 3 at (160, 108). Blue 4 starts at (160, 28). The ground is open. Blue 4 advances 36 pixels on tick 2 and resumes defending on tick 21.

| Blue 3 at tick 32 | Isolation | Total exposure | Effective morale |
|---|---:|---:|---:|
| Native AI | 31.7 | 40.5 | 57 |
| With support | 16.2 | 25.0 | 62 |

The general considers stationary allies with isolation ≥ 24 and proximity plus surround ≥ 7, most exposed first. Each gets at most one helper. A potential helper must be free, have morale above 2 and be at least 60 pixels from visible red. A march covers up to 40 pixels toward the ally, leaving 44 pixels of spacing or more. The route must avoid bad ground and castles. The ally must gain at least 6 exposure points, with at least 4 left after subtracting any exposure increases for the helper and other blue units. These thresholds are initial tuning choices.

A supported ally may turn in place. The general waits for help to arrive before ordering it to charge. Native combat can interrupt either block. The helper stops if its ally leaves, pressure subsides, red closes within 48 pixels or the march takes 96 steps. A defender holds on arrival and an idle helper stays idle.

In a sideways variant with blue 4 starting at (80, 108), blue 3 initially charged on tick 44 while help was still on the way. After adding the wait, blue 4 reached (116, 108) and blue 3 charged on tick 88. These scenarios check coordination and exposure. Win rates and frequency in unmodified deployments remain unmeasured.

## Verification

The support checkpoint passed 44 project tests, the production build and the paired Chrome support regression. Full career play remains unverified.

```sh
npm run wasm       # after native changes or if generated files are missing
npm test
npm run build
node --import tsx test/battle-smoke.ts
node --import tsx test/battle-smoke.ts --large
node --import tsx test/battle-smoke.ts --fight
```

Use `test/battle.test.ts` for fixed scenarios, including no-order cases and the idle-to-melee transition. Chrome smoke tests use real randomized deployments and write screenshots to `test/generated/shots/`. The default test retreats. The fight variant waits for melee and a result.
