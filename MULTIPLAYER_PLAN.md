# Multiplayer plan for OpenSamurai Browser

**Goal.** Play Kenjutsu duels and melee missions over the LAN, then bring both
and the existing army battles into **one campaign with any number of rival
careers**. Each player runs a household, makes private decisions and competes
for advancement. Serving the same lord or helping in the same battle leaves
that rivalry intact. The usual AI runs every unclaimed position.

For example, three friends start as samurai under one lord. A fourth local
samurai is AI-controlled. A friend joining later takes over that samurai
with their existing family, obligations and standing. The fifth arrival gets
the nearest eligible rival who can interact with the group right away.
When two players duel, the rest keep their careers and can plan their moves.
Winning promotion never erases the other players.

## Delivery order

| Milestone | Playable result | Proof before moving on |
| --- | --- | --- |
| [1. Duel](#1-ship-the-duel-first) ✅ playable | Two browsers fight a standalone duel | Either fighter can move, parry, wound and win under human control |
| [2. Melee](#2-ship-melee-with-a-human-defender) ✅ playable | Two samurai, allied or enemies, or a samurai against a director of guards | A mission ends correctly through death, escape or success, with other guards still acting |
| [3. Starting province](#3-build-a-shared-campaign-around-local-rivals) | Several players and AI rivals share one lord and calendar | A late join, a challenge, a save and a restart preserve every household |
| [4. All encounters](#4-connect-all-three-encounters-to-the-world) | Challenges, raids and armies affect the same world | One battle → melee → duel sequence updates both sides exactly once |
| [5. Full campaign](#5-complete-the-campaign) | Multiple provinces, ranks, succession and the Shogun ending | One career can advance, inherit or end while the others continue |

**Design choices to playtest.** A campaign can have many players while each
fight has two sides. The proposed first version gives the melee defender one
guard at a time, lets rivals plan turns together and delegates disconnected
careers to the AI after a grace period.

## 1. Ship the duel first

**Status: playable (2026-12-19).** See [HANDOFF.md](HANDOFF.md#duels) for how it
is built. Changed from this plan: human duels resolve both fighters together in
`native/duel_versus.c`, because the native loop lets the bottom fighter win every
simultaneous strike. Chance now decides those. Full compressed frames need only
27 KB/s, so changed tiles were not needed.

Still open:

- [ ] Measure the memory each active fight uses.
- [ ] Add a test for a tap shorter than one 100 ms step. The latch is built.
- [ ] Try a duel between two real computers. LAN play has been tested with two
  isolated browser profiles on one Mac.

### Reuse the skirmish host

Start from `26fe407`. [The server](scripts/skirmish-server.ts) added in
`f7fa2bc` owns one WASM battle, a pair of sockets and one timer per listener.
Keep [the current skirmish](HANDOFF.md#multiplayer-skirmishes) playable
throughout, including its 1.5× pace, deployment number keys, Ready prompt,
Ctrl-click and feedback for early orders.

- [x] Extract the connection handling from `attachSkirmish`. Keep one upgrade
  router for Vite dev, preview and [LAN](scripts/lan.ts). Preserve
  `/skirmish` and its wire format. Route new modes through a versioned
  `/play` connection. Retain origin and code checks, heartbeat, input limits
  and slow-client handling. The LAN listener rejects unknown upgrade paths
  today, so separate competing listeners would break the new modes.
- [x] Give each encounter its own ID, round, role assignments, clock, input
  buffers and final result. Keep Red (`B`) and Blue (`A`) inside the battle
  adapter. A socket identifies its player, and the server assigns their
  role for this fight. Validate the encounter, round, sequence, phase and
  allowed controls on every message. Clients never submit outcomes.
- [x] Share join, Ready, waiting, pause, reconnect, resign and rematch UI
  between [local tabs](src/main.ts) and [LAN](src/lan.ts). Add mode selection
  to `index.html`, `app.sh` and LAN invite links. Keep skirmish as the default
  for existing links. Two Ready votes start a standalone fight. A dropped
  seat freezes play. Closing both seats ends the match. A rematch starts a
  fresh round.
- [x] Send direction and held buttons on change, with a bounded refresh and
  a latch for taps between samples. Sample both players together using the
  server clock. Clear held keys on blur, disconnect, pause and role changes.
  Ignore repeats for Ready and pause. Keep battle order queuing separate.

### Run the native fight on the host

**First implementation checkpoint.** Turn the in-memory Node check into a
repeatable test. The current WASM build reached both Kenjutsu Training and
the Ishiyama outpost through Career Choices with `/AN /CAREER /SEED=1`,
host files in memory and no saved game. Both produced 320×200 frames and
responded to scripted input. Two human inputs and LAN latency still need
testing.

- [x] Run one isolated WASM instance in a Node worker per active fight.
  Follow [native/Makefile](native/Makefile) and [native/battle.patch](native/battle.patch)
  to patch private build copies only. Add an explicit entry after the launcher
  initializes its drivers, timers and random source in `game.c`. Load a
  server-owned practice preset and call `run_duel`, later `run_melee`. Capture
  results before returning to the launcher. Use menu automation only in tests.
- [x] Reuse [GameHost](native/host.c), Asyncify and `onPresent`. Suspend
  execution and exclude paused time from the game clock so reconnect cannot
  fast-forward combat. Copy frame bytes before the WASM callback returns.
  Send compressed, changed frames with a full frame on join or resume.
  Coalesce stale pictures while preserving input and result messages.
  Measure input-to-display delay, bandwidth and memory in two LAN profiles.
  If full frames queue up, send changed tiles with periodic full refreshes.
- [x] Load only required drivers, programs and catalogs from the host's
  `--game` directory. Fail early with the missing filename. Keep game files,
  saves and dev routes off the LAN server. Guests need only a browser.
  Start silent like skirmish. Leave single-player sound and saves untouched.

### Give the second fighter human controls

The running program is `duelexe_core.c`. Use `duel.c` and `duel.h` as the
readable guide to the same rules. Editing `duel_frame` alone would leave
the browser's running duel unchanged.

- [x] Trace the fighter loop at `1000:0594`. At the `103C` dispatch, read
  each human fighter's own controls and enter the common transition logic.
  Keep the AI path at `0B08` for computer opponents. Apply human guard,
  recoil and hold rules to both human fighters. Remove the AI-only reaction
  and telegraph delays for the human opponent. Retain the native drawing
  and outcome routines.
- [x] Show the same arena with clear top and bottom labels. Arrows move in
  screen directions, Space swings, either Shift or Backspace parries, Enter
  pauses. Transform the top fighter's axes once for the mirrored movement
  table. Keep the original seven video ticks per step (about 10 Hz).
- [x] Preserve lane checks, shoulder blows, knockback, falls and starting
  wounds. Record wounds and retreat by fighter. The native retreat line is
  bottom-only. Give the top player an equivalent withdrawal rule and test
  both edges. Keep surrender distinct from falling in battle.

**Acceptance.** Replay seeded input with seats swapped. Cover left, center
and right parries, simultaneous strikes, a short tap, held keys across a
disconnect, four wounds, retreat and rematch. Both clients must see the same
result. Compare the AI path against an unchanged single-player run. Include
Kenjutsu Training and Musashi vs Kojiro.

## 2. Ship melee with a human defender

**Status: playable (2026-12-19).** See [HANDOFF.md](HANDOFF.md#melees). The
first build followed the plan below: the defender had nobody to play until a
guard was alerted, so both screens followed the samurai for 55 to 100% of a
stealth mission, and it looked as if both played the same character. Now each
player has a samurai of his own from the start, together or against each other.
Directing guards is kept as a third way to play. For the campaign, an attack on
a rival's castle should use *Against each other*.

Still open:

- [ ] Enter a duel after a melee that asks for one, carrying a wound. The
  request and the wound are already reported (`MeleeOutcome`).
- [ ] Play the melee with its stairs when the two are enemies.
- [ ] Try it between two real computers.

The plan as first written:

Start with the Outpost of Ishiyama Hongan-ji. The attacker controls the
samurai in slot 0 with the existing arrows and Space to attack or interact.
The defender controls one eligible guard with arrows and Space to attack.
Enter pauses. In practice both see the native scrolling view. In a campaign,
withhold the defender's live view until the intrusion is detected. A marker
identifies the controlled guard to the defender. The next test mission is
Bodyguard vs the Gamblers.

- [ ] Follow [the melee notes](MELEE_AI_HANDOFF.md) and trace the running
  `meleeexe_core.c`. Use `melee_core.c` for reference. Confirm alert, movement,
  attack and recovery timing at `A8E2`, `B11A`, `B1C0` and `B2AE` before
  changing decisions. Preserve the 60 Hz timers, speed calibration and
  reinforcement pacing. The inner loop runs many times per tick.
- [ ] Offer only active, visible, on-screen, alerted combatants in slots 1–6
  who know the intruder's position. Exclude civilians, special objectives,
  fleeing and incapacitated actors. Select the nearest eligible guard and
  let the defender cycle with Tab. With none eligible, show a waiting state
  and let patrols continue. Measure time waiting in a stealth mission.
- [ ] Replace only that guard's decision when due. Use native collision,
  facing, weapon, cooldown, damage and panic routines. Leave everyone else
  on normal AI. Revoke control on loss of eligibility, death, floor change
  or slot reuse. Tag each assignment with a generation so a delayed attack
  cannot control a replacement. Keep the existing native hooks chained.
- [ ] Apply [blood trails](src/melee-trail.ts) to a host-side frame copy.
  The current `onPresent` metadata can include hidden actors. Never transmit
  that array directly. Limit markers to visible actors and test hidden
  ninja, scrolling, corpses and floor changes.
- [ ] End on the mission's actual outcome. Killing the controlled guard
  leaves the defending career alive. Return objective flags, casualties,
  escape, wound and any request for a follow-up duel to the caller.

**Acceptance.** Show one guard under independent control while another
continues its patrol or pursuit. Test blocked steps, attack cooldown, panic,
switching, slot reuse, defender reconnect, mission failure, escape and a
wounded samurai entering a duel. Compare unclaimed guards against native AI
with the override disabled.

## 3. Build a shared campaign around local rivals

### Establish one source of truth

The original campaign (`RP.EXE`) treats character record 0 as the player.
It copies 0x60-byte records between master and working tables, favors record
0 in turn scheduling and regenerates rivals on promotion. Running a copy
per browser would quickly produce incompatible lords, heirs and land claims.
Changing the active record alone also leaves index-based debts, family ties
and the turn order pointing at the wrong people.

- [ ] Build one authoritative TypeScript world on the host. Keep the original
  single-player RP path for solo games and as the reference for rules.
  Separate the domain types and per-player views in `src/campaign/` from
  scheduling, AI, saves and encounter dispatch in `scripts/campaign/`.
  Use `native/` for narrow adapters to the reconstructed routines.
- [ ] Give players, households, living characters, offices, holdings, clans
  and provinces independent IDs. A player controls a household. Its living
  character holds rank, age, skills, honor, family, land, troops and location.
  Record service to a lord, favor, debts, hostages, alliances and rivalries
  separately. A promotion changes office, an heir changes character, and a
  reconnect changes socket. All three preserve the household.
- [ ] Render each player's home options, status scroll, travel map, messages
  and available actions from their own view. Show who shares their lord,
  who is AI-controlled and where the nearest rivals live. Keep private orders,
  undiscovered plots and hidden units out of other players' messages. Let
  players aid, challenge or betray a fellow vassal when the game permits it.
  Resolve rewards, obligations and succession individually.

### Place each arrival close enough to matter

All 48 decoded 20×20 travel grids in the local `RP.CAT` contain
the four estate codes `0x66–0x69` and four hatamoto codes `0x6A–0x6D`.
Multiple tiles can represent one holding. RP also filters destinations by
rank and home province (`261B:0136`, `261B:02CC`). For example, `0x6A` is the
lord's castle at the starting rank. The multiplayer world needs its own
registry of holdings, legal routes and current occupants.

1. Let the host choose a starting province. Generate its households, lord
   and neighboring rivals with the campaign seed. Fill every open position
   with the usual AI from the start. A single human can start playing.
2. Give the first arrivals separate estates under the same lord. Prefer an
   eligible AI peer of the inviter, then one near the largest group of human
   rivals. Exclude reserved households and those resolving an action. Apply
   the same rule to a late join, anchored on current homes.
3. Once local estates fill, search outward through connected holdings by
   actual travel cost. Prefer the same province, then adjacent territory.
   Require a legal visit, challenge or other direct rivalry with an existing
   player on the first available turn. Extend the original destination
   filtering for neighboring human households. A geographically close
   castle that the player cannot visit fails this test.
4. Break ties by stable holding ID. Reserve atomically and transfer control
   between turns, keeping stats, wounds, resources, relationships and
   outstanding commitments. Joining grants no extra turn or reroll.
5. If all reachable positions are human or reserved, the proposed overflow
   rule is to add a vassal household at a nearby castle. Use normal starting
   rolls and a separate estate record. Let visitors choose the household
   at that destination. Keep a single castle owner and garrison. Test the
   impact on total land, troops and promotion odds before enabling this rule.

Use a dynamic roster throughout. Test 1, 2, 3, 4, 5, 9 and larger groups,
including two people claiming the last local rival at the same time.
Players five and nine must have someone nearby to compete with. Neither
the four estate codes nor the number of map tiles defines a player cap.

### Keep the usual AI and one calendar

- [ ] First capture seeded RP turns using `rp_tickHook`, `rp_tick` and
  `rp_trace` from `OpenSamurai/source/rp.h`. Trace the actor selection at
  `106A:0048`, turn handling at `106A:01A8`, rival choices, targets, costs,
  random draws and effects. Include all three ranks. Record data before and
  after promotion, a refusal, a death and an AI-versus-AI action.
- [ ] Give the native AI a temporary local roster with a reversible mapping
  from record indices to world IDs. Include the lord, relevant peers and
  relationships. If the local roster outgrows the native tables, evaluate
  eligible targets in groups and rank the choices once per actor. Extract
  the AI's choice as a legal campaign action. For routines inseparable
  from a single-player screen or hard-coded player
  index, port the decision rules and compare with those traces. Check that
  changing which rival is human leaves other AI decisions unchanged given
  identical inputs. Resolve AI-only events with RP's usual shortcuts.
- [ ] Use a shared turn calendar. Let eligible players plan concurrently,
  submit one action or pass, then resolve in a deterministic rotating order.
  Show outstanding decisions and a deadline. Default to AI when a player
  misses the deadline, including a pending response to a challenge.
  Use the same action checks for humans and AI. Preserve action durations
  and rank-specific cooldowns. Advance age, family, events and reign timers
  once per world tick. Measure against solo RP pacing. Equal opportunities
  for peer households replace the original extra turns for record 0.
- [ ] Recheck ownership and targets at resolution. If two rivals claim the
  same castle, reserve it for the first legal action. Re-evaluate the second
  after the result and allow a new choice without charging twice. Start with
  serial resolution while others inspect their maps and plan. Then run
  disjoint encounters concurrently with a bounded worker pool. Reserve the
  participants, committed troops, objectives and holdings for the entire
  chain. Derive each fight's seed from the campaign seed and action sequence.
  Commit in turn order regardless of which fight finishes first.

**First playable campaign.** Start three humans and one AI in a province.
Allow training, travel, a challenge, refusal with consequences and a duel.
Show the resulting standings to all four households. Transfer the AI role
to a fourth player and test a fifth nearby. Save, restart, resume and verify
that everyone sees the same date, occupants and debts. Prove this before
porting the full set of campaign actions.

### Save and reconnect from the first campaign build

- [ ] Use the join code to admit new players. Issue a separate private
  reconnect credential bound to the player and world. Keep a disconnected
  household reserved. After a visible grace period, let the usual AI cover
  missed turns. An explicit release makes that AI household joinable again.
  Transfer control only at a safe boundary. Suspend the world when everyone
  leaves.
- [ ] During a fight, briefly freeze that fight on a dropped connection.
  If the player stays away, hand their role to the AI and let them reclaim
  it after resolution. Test AI takeover for **either** role. Adapt the duel
  decision table and [army general](src/battle/enemy.ts) for mirrored sides.
  Melee's guard AI cannot play an infiltrator. Build a mission-specific
  fallback for slot 0 that can pursue the objective or withdraw. Until that
  works, save the pending mission for reconnect and surface it in the lobby.
- [ ] Store a versioned, atomic host save outside the game directory. Include
  world state, player reservations, turn order, pending choices, random
  streams, encounter IDs and applied results. Save before each fight and
  after each committed outcome. On restart, resume the next pending step
  or restart an unfinished fight from its saved setup and seed. Never replay
  a settled loss. Keep `TALLTALE.DAT` and [browser saves](src/game-files.ts)
  independent.

## 4. Connect all three encounters to the world

Use RP's handoff at `23BB:0222` and `game.c`'s `rp_subgame` as the reference
for the encounter contract. Build each request on the server with a unique
ID, parent action, participants, controller per role, starting conditions,
seed and next step. The host translates named fields into the native shared
block. Keep the raw block private to that instance.

| Encounter | Campaign inputs | What comes back |
| --- | --- | --- |
| Duel (1) | Opponents, background, swordsmanship, temperament, existing wounds | Winner, who fell or withdrew, wounds for both |
| Melee (3) | Mission, location, persistent castle layout, objective and defenders | Objective and escape flags, casualties, wound, request for duel |
| Battle (2) | Type, ranks, forces, generalship, terrain seed, attack and defense roles | Survivors and losses per force, defeat, retreat or draw |

- [ ] Route fights by the actual characters and holdings involved. A human
  challenged by a rival can accept or refuse. An attacked household can
  direct its guards once alerted. Ordinary training, bandits and unclaimed
  defenders use normal AI. Unrelated players get only public news. Lending
  troops commits those troops to one commander and records the debt and each
  contributor's losses. No permanent team assignment follows.
- [ ] Adapt [Fieldwork](native/fieldwork.c) to accept campaign parameters
  alongside the fixed skirmish preset. Preserve castle placement, valid
  attacker and defender formations, each commander's visibility and the
  two Ready states. AI armies choose a formation and ready automatically.
  For two humans use both actual generalship values and neutralize the
  one-sided difficulty bonuses. `battle_read_parameters` replaces enemy
  generalship for types 0–3 and 7 even at neutral difficulty. Test those
  explicitly with asymmetric forces and swap sides.
- [ ] Translate native results by mode. Check `+4C` won, `+4E` fell/defeated,
  `+62` retreat and `+54` wounded. Preserve melee-specific `+2A`, `+52`,
  `+56` and `+78`. Battle reuses `+56` and `+58` for enemy and player losses.
  Compare with `BATTLE.EXE`'s `486A/0446` and RP's `23BB:00BA` scaling before
  updating troop totals. Map native roles back to household IDs explicitly.
- [ ] Apply each outcome once with its action and encounter IDs. Let the
  mission decide whether a fall means capture, death, an heir or another
  consequence. Disable the single-player “Continue as if you won” aid and
  standalone rematches. A client cannot overwrite a loss by reconnecting.

**Acceptance.** Play a challenge and a castle usurpation. A battle victory
can open a castle melee. If the mission requests a duel, carry the wound
forward and start it once. Keep the lord in office until the chain resolves.
Test failure and withdrawal at each step, duplicate results, a restart between
steps and an unrelated pair fighting at the same time.

## 5. Complete the campaign

1. Expand the home and travel actions to cover the 48 provinces, road
   encounters, service, intrigue, courtship, family, hostages and rescue.
   Track each action's availability, AI decision, costs and outcomes against
   `OpenSamurai/docs/FINDINGS.md` §5.14 and seeded RP runs.
2. Add competing claims on a vacant office, succession crises and promotion
   from samurai to hatamoto to daimyo. Apply rank scaling to the promoted
   household. Preserve everyone else's homes, identities and obligations.
   An eligible heir inherits the career. An heirless defeat ends only that
   career, with the option to take another local AI position.
3. Add province conquest, rebellions, great clans and the Shogun ending.
   Resolve one world winner and show each household's history, score and
   rank, including rivals who served together. Compare the final scoring
   and victory conditions with the original.

**Release checks.** Keep `npm run wasm`, `npm test`, `npm run build` and
`make -f native/Makefile test-field` green. Extend the pattern in
[skirmish-smoke.ts](test/skirmish-smoke.ts) to duel, melee and campaign
drivers for local tabs, preview and isolated LAN profiles. Run the original
skirmish and solo smoke tests too. Test stale input, private information,
AI handoff, simultaneous fights and save recovery under load. Record measured
host capacity and update [HANDOFF.md](HANDOFF.md) with each playable mode.
