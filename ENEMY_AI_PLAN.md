# Enemy AI refactoring plan

Keep `cab7fcb` as the baseline and improve the general in place. The native
game owns movement, contact, combat and battle results. TypeScript interprets
the field and issues occasional orders. Preserve that division, the player's
controls, visibility rules, seeded battles and the `&nativeai` comparison mode.
See [the handoff](ENEMY_AI_HANDOFF.md) for the controls and test commands.

## 1. Fix task management

- [x] Keep track of a defender throughout a long turn. Restore its stance
  once when the native game reports idle. Leave originally idle units idle
  and yield if combat interrupts the turn.
- [x] Release a charge target as soon as its charger routes or disappears.
  Preserve the reservation while a live charger passes through idle into
  melee. Check that another eligible block can take over on the same tick.
- [x] Reproduce both failures in regression tests, then replay 90° and 155°
  turns in the browser and check the resulting native states.

**Verification.** Both new [regression tests](test/enemy.test.ts) failed on
the baseline and passed after the fix. In Chrome, seed 1, battle type 1,
place one defending blue infantry block at (150, 44) facing 0° or −65°
and one red defender at (150, 160) on open ground. Blue returned to
defending on ticks 19 and 31 respectively and held in place through tick 40.
The charge handoff was also checked with computed exposure in the battle
adapter using simulated rout and removal records.

## 2. Extract the terrain experiment

- [x] Move footprint sampling, ground penalties and `bestShift` into
  [terrain.ts](src/battle/terrain.ts).
- [x] Keep defensive repositioning behind `new EnemyGeneral({ adjustGround: true })`.
  Always check the ground three quarters of the way to a charge target.

**Verification.** The [AI tests](test/enemy.test.ts) cover shifts near banks
and slopes, holding on open ground, and the default charge check on banks,
marsh, slopes and open ground. Orders, logs and notes matched `937726e`
across 12,000 synthetic steps with repositioning both enabled and disabled.

## 3. Name native states and orders

- [x] Share `UnitState`, `UnitKind` and `OrderCode` in
  [native.ts](src/battle/native.ts) using the values from `battle.h` and
  `native/fieldwork.c`. Keep states and orders in separate enums.
- [x] Check all five words of [player](test/battle.test.ts) and
  [enemy](test/enemy.test.ts) orders against literal native values.

**Verification.** The adapter tests cover all six actions, signed turn
angles, target IDs, coordinates in sixteenths of a pixel and the morale
word. With `&nativeai` the blue order words stay zero and morale still
applies. All 34 tests and the production build passed. Chrome passed
Skirmish, the large battle and a Skirmish through native melee to a result.

## 4. Separate task updates from tactical decisions

- [x] Build one observation from all active blue and visible active red units.
  Use it for the [private field](src/battle/model.ts) and [general](src/battle/enemy.ts).
- [x] Update tasks and reserve targets before choosing new orders. Keep
  cooldowns, logs and memory local to each battle.
- [x] Check the optional defensive shift first, then charge, then face the
  front. Deliver new orders and returning defenders' holds in native unit order.
- [x] Compare seeded order traces, including a concealed opponent.

**Verification.** Chrome Skirmish traces matched `4ba02ac` byte for byte
for type 1, seeds 1 and 2 (199 and 250 ticks) and a 100-tick woods scenario
on seed 1. The comparison covered every order word, concealed red IDs, logs
and notes. In the woods run, blue 3 faced south at (60, 100). Red 1 marched
from (228, 100) to (140, 100) through woods east of x = 176, hidden on ticks
2–24. Blue turned east on tick 25 and held on tick 42. Orders, logs and
notes also matched over 12,000 synthetic steps with ground adjustment both
enabled and disabled.

## 5. Add deterministic gameplay scenarios

Turn selected [observer](test/enemy-observe.ts) runs into assertions against
the real WebAssembly simulation. Use fixed seeds, bounded tick counts and
the field's computed exposures. Check flanking, an isolated target, bad
ground, a long turn and an interrupted charge. Compare with `&nativeai` to
distinguish the general's orders from native reactions. Record stalemates
separately so a future advance rule has a baseline.

## Support isolated allies

- [x] Use isolation and enemy pressure from the private observation to find
  allies in need. Compare candidate marches on a copy of the field, including
  any loss of support elsewhere.
- [x] Reserve one helper per ally and wait for its arrival before ordering
  the ally to advance. Yield to native combat and release interrupted tasks.
- [x] Compare the [seeded support scenario](ENEMY_AI_HANDOFF.md#support-regression)
  with native AI. Run `node --import tsx test/enemy-observe.ts --support`.

## After the refactor

Use the scenarios to evaluate flank protection and coordinated advances.
Tune one behavior at a time. Keep changes to balance separate from structural
changes.
