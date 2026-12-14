# Enemy AI in the melee (MELEE.EXE)

**Goal (user, 2026-12-13): improve the AI of enemy units in melee encounters.** These notes record how the original AI works. Read them before changing anything.

**Not the battle AI.** [ENEMY_AI_HANDOFF.md](ENEMY_AI_HANDOFF.md) and [ENEMY_AI_PLAN.md](ENEMY_AI_PLAN.md) cover the army battles (`BATTLE.EXE`, Fieldwork, `src/battle/`). The melee is a separate program: one samurai against guards, ninja and bandits, seen from above, in castles, villages and paddies. None of the battle code applies to it.

## Which code runs

The reference has two copies of the melee. Only one of them runs in the browser.

| File | Role |
|---|---|
| `OpenSamurai/source/meleeexe_core.c` | **What the browser runs.** Recompiled from the machine code (asm2c): C over emulated 8086 registers, ~44k lines. Function `a_1000_XXXX` is original address `1000:XXXX`. `game.c` `run_melee()` → `meleeexe_entry`. |
| `OpenSamurai/source/melee_core.c` | **Read this one.** The same program translated through Ghidra into readable C and hand-corrected (`FIX` comments). It was verified tick for tick against the real game (FINDINGS.md §5.3). Function `f_xxxx` is address `1000:XXXX`. It is linked into the wasm but `game.c` does not run it. |
| `OpenSamurai/docs/FINDINGS.md` §5.3 | Data-segment layout, timers, verification. |
| `OpenSamurai/source/cheats.c` (MELEE section) | The stealth cheat already overrides AI functions at runtime. Use it as the model for changes (see [How to change it](#how-to-change-it)). |

The function names in this document are the readable `f_xxxx` names. Line numbers refer to `melee_core.c` at `b40625a`. To find the code the browser actually runs, search `meleeexe_core.c` for the same address, e.g. `// 1000:5B78`.

## The data model

All state lives in arrays at fixed addresses in the data segment, indexed by entity `e`. There are 7 entities, and **0 is the player**. Below, `[X + e]` means the byte at `DS:X + e`.

| Address | Meaning | Confidence |
|---|---|---|
| `734C + e` | behaviour state: 0 inactive/dead, 1 unaware (rounds), 2 alert (hunting the player), 3 another mode, 4 a further state that no handler acts on | states 1/2: FINDINGS + cheats.c. States 3 and 4 not traced |
| `AE6B + e` | entity present/active | read from usage |
| `AE64 + e` | entity's cell (floor of 11 × 14 cells, 154 per floor) | read from usage |
| `7776 + e`, `79EE + e` | entity's tile x, y. Tiles are 4 × 4 px, 77 × 98 per floor, 7 × 7 per cell. `f_7c38()` = player's tile as `y * 77 + x` | read from usage |
| `7596 + e` | facing, as a direction 0/2/4/6 (`f_1c36` = opposite, `f_1c46`/`f_1c56` = turn one way/the other) | inferred |
| `9D90 + e` | guard knows the player's position. Set by sharing the player's cell (`f_ba4c`), a corpse noticed (`f_2eb6`) or the alarm | FINDINGS + cheats.c |
| `9DD5 + e` | guard has recognised the player (`f_ba90`) | FINDINGS |
| `72D0 + e` | guard noticed an attack (`f_a50e`) | FINDINGS |
| `9E18 + e` | wounds. Dies at 2 (`f_13b8`) | cheats.c |
| `8B36 + e` | combat sub-mode 0–4 used inside hunting (see below) | partly traced |
| `7353 + e` | per-guard skill/rank. Scales random rolls | inferred |
| `3434` | alarm raised | FINDINGS |
| `3558` | current floor | read from usage |
| `8D28 + cell` | **player sightline map** (below) | traced |
| cell byte at `((cell + floor*180) * 7) - 0x60FE` | **deaths in this cell** (below) | traced |
| `0058` + 2·index | 77 countdown timers at 60 Hz. All pacing (moves, attacks, AI) runs on them | FINDINGS |

The main loop (`1000:006A–00A7`) runs about 21 passes per tick. Each pass decrements every timer once per elapsed tick. A guard acts when its timer runs out.

## The state machine

`f_a8b2` → `f_a8e2` (`melee_core.c:11058`) dispatches on `[734C + e]`:

| State | Handler | Notes |
|---|---|---|
| 0 | `f_aaae` | inactive |
| 1 | `f_aa36` | rounds (unaware) |
| 2 | `f_b11a` | **hunting** — all the interesting behaviour |
| 3 | `f_b5ec` | **fleeing** (see [Running away](#running-away)). Runs a countdown (`f_1c66`); when it expires the guard returns to state 2 facing a random direction |
| 4 | `f_aaac` | does nothing |

The only setters are `f_aa12` and `f_aa24` (the latter for spawns). 1 → 2 transitions happen in `f_ba00`, `f_ba4c` (the guard shares the player's cell), `f_ba90` (the guard sees the player, `f_6ac8` = same room or `[9D90+e]`), and the alarm. `f_1fce` handles two guards bumping into each other. An unaware guard (1) can drag an alert one (2) back to 1, and an alert one can raise an unaware one.

### Hunting (`f_b11a`, `melee_core.c:11598`)

1. `f_b91e`: if the alarm is off, check corpses in the guard's cell and along its four straight lines (`f_2eb6`). Then adjust sub-mode `[8B36+e]` by distance to the player (`f_75c4`). Over 13 sets mode 4. Under 9 sets mode 0.
2. If the guard does not know where the player is and its timer `f_c74c` says so, it drops back to state 1.
3. Sub-mode 0/1 → `f_b1c0`; sub-mode 2/3/4 → `f_b2ae`.

**`f_b1c0`.** `f_7788` checks whether the player is within 8 tiles (circular, using `f_1a26` as a square), and only if the guard knows where the player is.
- **Not close:** `f_ae62` → `f_ac64` picks a direction. If `[9D90+e]` is set, it heads directly toward the player (`f_8986(e, 0)`). Otherwise `f_ac9a` picks the open neighbouring cell nearest its target cell (a path map). Then it steps with `f_ab12`.
- **Close:** face the player. Attack (`f_af30` / `f_ae80`) if within 7 tiles in sub-mode 1. Otherwise `f_b742` may attack (`f_a440`, chance from `f_1b80`), then `f_b334` jockeys for position:
  - If the player faces the guard, the guard rolls against its skill `[7353+e]`. If it fails, it may back off one step (`f_b526`: 75%) or sidestep onto a cell line (`f_55fc`).
  - Sub-mode 1 keeps exactly 7 tiles away (closer → step back, farther → step in). This looks like the ranged guards' spacing. `f_1d9c` also fires a projectile (`[353B]`) in mode 1 when the guard is lined up with the player, facing him, within 7 tiles, and its weapon type `[8134+e]` is 2 or 3.

**`f_b2ae`** (sub-modes 2–4): `f_b084` decides whether to stay engaged. Otherwise the guard approaches through `f_af4e`, axis by axis toward the player, turning if the direct axis is blocked (`f_59c2`).

## Waiting at the corner

**This is the behaviour the user noticed.** Sometimes a hunting guard stops short of a corner and waits, especially when bodies are piled up. That is a deliberate rule in `f_5b78` (`melee_core.c:6559`). Every hunting step goes through `f_ab12` (`melee_core.c:11217`), which calls it first. If it returns 1, the guard does not move that tick. It re-checks every AI tick.

```c
// f_5b78(e, dir): 1 = hold
if (state[e] == 2                                     // hunting
    && sightline[cell[e]] == 0                        // not in the player's line of sight
    && sightline[cell[e] + cellDelta[dir]] != 0       // the next cell is
    && deaths[cellOf(tile[e] + tileDelta[dir])] > 4)  // more than 4 have died in the cell of the tile ahead
    return 1;
```

Its inputs:

- **Sightline map `[8D28 + cell]`.** `f_3856` (`melee_core.c:4162`) clears it, then walks from the player's cell (`[AE64]`) in each of the four directions while the passage is open (`f_2ae0`). Each cell reached gets 2 if it lies in the player's facing direction, otherwise 1. The player's own cell stays 0. It is rebuilt at level set-up (`f_437c`) and in `f_c4e0`, apparently when the player changes cell.
- **Death count.** When an entity dies, `f_13b8` (`melee_core.c:2017`) increments it for the dead entity's cell (`f_2420`) and records the corpse. `f_2440` (`melee_core.c:3033`) reads it. `f_2540` resets it at set-up. The threshold `> 4` is a literal in `f_5b78`.
- **Directions.** `DS:4104 + dir/2` gives the cell delta (signed byte) for a direction, and `DS:3572 + dir` the tile delta. `f_8a34(tile)` converts a tile to its cell.

The death count is read for the cell containing the tile directly ahead of the guard. Mid-cell that is the guard's own cell; at the cell boundary it is the next cell.

## Running away

State 3 is a panic state. A guard enters it only through `f_1ce4` (`melee_core.c:2566`), which sets state 3, sets its destination `[774F+e]` to 3, starts its timer `0x74 + 2e` at 40 ticks and sets a countdown `[AE45+e]` in seconds.

**Trigger 1: someone dies.** `f_13b8` (the death handler) calls `f_1ca2` (`melee_core.c:2547`) for **every other active guard on the level**, whatever its distance, unless the dead entity's `[8947+e]` is set. `f_1ca2` requires that the guard knows the player's position (`[9D90+e]`), or that the location type `[353A]` is not 1. It also requires that `[34AE + [3450]]` is 0 (a per-mission switch). It then rolls `f_19a0(skill)`:

```c
i = min(7, rand(8) + DS:40F4[skill]);          // 40F4 = {0,1,2,3}
outcome = DS:40E4[(kills > 0) * 8 + i];        // no kills: {3,3,0,0,0,0,0,0}; kills: {3,3,3,0,0,0,0,0}
if (outcome == 3) flee;
```

`[7340]` counts deaths and is incremented before the loop, so the second row always applies. The flee chance per death is 3/8, 2/8, 1/8 or 0 for skill `[7353+e]` 0–3. Higher skill makes a guard braver.

**Trigger 2: panic spreads.** In `f_1fce` (two guards bump), if exactly one of the pair is fleeing, the other one starts fleeing too. In mission `[3450] == 6`, bumping into entity 6 also makes a guard flee (`f_7108`).

**Duration** (`f_19f8`): `3 * DS:40F8[max(0, rand(8) - DS:4100[skill])]` seconds. `40F8 = {2,4,5,8,10,12,14,16}` and `4100 = {0,2,4,0}`, so 6–48 s, and shorter for skills 1 and 2.

**Where it goes** (`f_b5ec` → `f_add4`): outside location type 1, a guard on an edge cell steps off the edge (`f_ad2c`/`f_ad7a`). In location type 3 it heads directly away from the player (`f_8986(0, e)`), turning when blocked. Otherwise it follows the path map toward destination 3 (`f_ac9a`). Once it is in the destination cell (`f_c74c`), `f_8580` heads for an exit: stairs in type 1 (`f_83ce`), the map edge elsewhere. Whether leaving the map removes the guard has not been traced. All steps still go through `f_ab12`, so the corner hold can apply, but only in state 2. A fleeing guard never holds.

**Afterwards.** When the countdown ends, the guard returns to state 2 (hunting) facing a random direction. For the first 40 ticks after a flee starts, `f_b334` gives the guard a 75% chance of backing off when the player faces it, instead of 25%.

The tables were read from the unpacked data segment (MELEE.EXE is EXEPACKed; Ghidra's DS `20BA` = image offset `0x10BA0`). As a sanity check, `DS:4104` reads `{-11, 1, 11, -1}`, the cell deltas for an 11-wide floor.

### Other reasons a guard stands still

Not all waiting comes from `f_5b78`:

- **Blocked step** (`f_ae80`, `melee_core.c:11435`). If the way is blocked (`f_5950`: another entity via `f_1e7c`, or a wall/tile via `f_7ece`), the guard tries the turned direction (`f_7c84`). If that is blocked too, it stays put and sometimes flips which way it will turn next time (`f_7c54`, chance from skill). Two guards can stall in a corridor this way.
- **Spacing between guards.** `f_1e7c` → `f_1d9c` refuses a move that would bring two active entities within 2 tiles on both axes (about three cells away, per FINDINGS). Guards queue behind one another.
- **Range keeping.** Sub-mode 1 holds at 7 tiles (above).
- **Edges.** `f_5562` turns a guard back at the extremes of its local coordinates.

## How to change it

The browser runs `meleeexe_core.c` unchanged, and CLAUDE.md treats `OpenSamurai/` as reference: **don't edit it.** Put new work in `native/` (like `native/fieldwork.c` for battles) or `src/`.

The recompiled program has two hooks at every function entry, with `addr = 0x1000XXXX`:

- `meleeexe_trace(addr)` — observe only. Use it to log or sample state, e.g. read `[734C+e]`, the guards' tiles and the sightline map once per pass.
- `meleeexe_cheat(addr)` — return 1 to **skip** the original function. The hook must pop the near return address itself (`R.sp += 2`) and put any result in `R.ax`. See `melee_skip()` and `melee_stealth()` in `cheats.c`. Arguments are `arg(k) = word at SS:SP+2+2k`. Data-segment bytes are `far_ptr(R.ds, X)`.

`game.c` installs `meleeexe_cheat = cheats_melee_fn` for the whole run (`game.c:1101`). A new AI layer must therefore **chain** to `cheats_melee_fn` rather than replace it, or the stealth, walk-speed and invulnerability cheats stop working. Battle AI is enabled by the `/FIELDWORK` switch in `native/host.c:204`. A melee AI switch should follow that pattern, so the original behaviour stays available for comparison (as `&nativeai` does for battles).

Small, safe override points found so far:

| Function | Override idea |
|---|---|
| `f_5b78` (hold) | change the `> 4` threshold, or hold on other conditions (e.g. an ally already waiting, a wounded guard) |
| `f_ac64` / `f_ac9a` (where to go) | flanking: approach from a different neighbouring cell than the one in the player's sightline |
| `f_b334` / `f_b526` / `f_55fc` (positioning) | better spacing, backing off when outnumbered by bodies |
| `f_aa12` (state change) | coordinated alerts |
| `f_1e7c` / `f_1d9c` (spacing) | let guards surround rather than queue |

## Caveats and next steps

- All addresses are hex. Code addresses are in segment `1000`. All of the above was read from `melee_core.c`. None of it has been confirmed by a live trace in the browser yet. Before relying on a field, log it through `meleeexe_trace` during a real fight. Ishiyama outpost is reachable from Career Choices; see HANDOFF.md.
- Not yet traced: state 4, what destination 3 is per map, whether a fleeing guard that leaves the map is gone for good, the exact meanings of `[8B36+e]` modes 2–4, `f_b084`, `f_c74c`'s timer, `f_6ac8`'s room test, and the projectile path.
- The recompiled code keeps the original's stack and random-number order. Any override that calls `rand` (`f_170e`) changes every later roll. Replays and seeded comparisons will then diverge from the native run. That is expected, but compare like with like.
- Pacing comes from the 60 Hz timers. A "smarter" guard that acts every pass instead of on its timer will be much faster than intended.
