# Multiplayer plan for OpenSamurai Browser

**Start here:** [4A](#4a-campaign-warfare), after reading
[what is done and what comes next](#continue-here-for-4a). Players and AI can now
[walk the starting province](#walking-the-starting-province), visit estates
and meet on the road. [Controls and play instructions](HANDOFF.md#campaign).
Players can [become lords](#5-full-campaign) and [found families](#families) too. [Kidnapping and rescue](#done-kidnapping-and-rescue) are done, and what is next stands at their end. Families, promotion, murders, raids and the fight for the lord's castle have been tested with scripts
and in Chrome, but people have not played them yet. Do that first: the
timers and the pace are guesses. Up to 16 players now fit
in one province, and [their fights run at once](#run-independent-encounters-together). Step 5 of [3A](#continue-here) needs two computers.

**Goal.** Bring the three playable LAN games into **one campaign with any
number of rival careers**. Each player runs a household, makes private
decisions and competes for advancement. The AI runs unclaimed households.
A promotion, death or change of allegiance in one career leaves the others
in play.

Three friends might serve the same lord, defend a castle together and later
challenge each other for promotion. A fourth friend can take over the local AI
rival with their family, debts and standing intact. As the campaign expands,
a fifth arrival gets the nearest eligible rival who can interact with the
group right away.

**Keep participation open.** Let players fight alongside or against one
another wherever the situation and game mechanics allow. Serving the same
lord, making an alliance or sharing a color in an earlier fight never locks
players into teams. Treat the options in [4A](#4a-campaign-warfare) as examples
to playtest. Add a restriction only when a specific objective, character's
situation or technical limit requires it. Record the reason and revisit it
as the adapters improve.

**Scope.** This plan is phase one, for up to 16 players. More players, and new rules for groups
of more than four, are [phase two](#phase-two-not-now), which nobody should start now.

## Delivery order

| Milestone | Playable result | Proof before moving on |
| --- | --- | --- |
| [1. Duel](#1-standalone-duel) ✅ playable | Two human fighters | Either can move, parry, wound, withdraw and win |
| [2. Melee](#2-standalone-melee) ✅ playable | Two allies, two enemies or a samurai against directed guards | Each player controls their own role and the mission resolves |
| [3A. Encounter integration](#3a-encounter-integration) ✅ but for two computers | The host can run all three games from a campaign request | Scripted fights return individual results and a wounded fighter can enter a duel |
| [3B. Campaign foundation](#3b-campaign-foundation) ✅ playable, no fights | Four samurai households, one lord and one calendar | Late join, disconnect, save and restart preserve every household |
| [3C. First playable campaign](#3c-first-playable-campaign) ✅ playable | Training, province map, road meetings, challenges, refusal and duels | A challenge changes the right careers exactly once across a restart |
| [4A. Campaign warfare](#4a-campaign-warfare) **under way**: usurpation ✅ with a defender in person ✅, raids ✅, assassination ✅, kidnapping and rescue ✅ | Raids, army battles and linked missions | Test allied and opposing roles and complete a battle → melee → duel sequence |
| [4B. Expanded multiplayer](#4b-expanded-multiplayer) **under way**: neighbouring lords ✅, fights at once ✅ | Nearby rivals beyond the starting estates and simultaneous encounters | Players five and nine can compete locally and unrelated fights resolve independently |
| [5. Full campaign](#5-full-campaign) **under way**: players become lords ✅, families and heirs ✅ | All provinces, ranks, succession and the Shogun ending | One career can advance, inherit or end while the others continue |

### Keep standalone play available

[Army skirmishes](HANDOFF.md#multiplayer-skirmishes) were playable before
milestone 1. Preserve their 1.5× pace, deployment number keys, Ready prompt,
Ctrl-click and feedback for early orders. Keep solo play and all three
standalone modes available throughout campaign development.

- [The shared server](scripts/play-server.ts) routes `/skirmish` and `/play/1`
  in Vite dev, preview and [LAN](scripts/lan.ts). Preserve existing links,
  wire formats, origin and join-code checks, heartbeat, input limits and
  slow-client handling. Keep host game files, saves and dev routes off the
  LAN listener. Guests need only a browser.
- [The skirmish room](scripts/skirmish-server.ts) owns one WASM battle per
  listener. [The fight room](scripts/fight-room.ts) hosts one duel and one
  melee, each in its own [worker](scripts/fight-worker.mjs). Standalone
  players choose options, ready up, pause, reconnect, resign and rematch.
  A dropped seat freezes play and closing both seats ends the match.
- Preserve the host clock, short-tap latch, key release on blur or pause,
  compressed screens and separate battle order queue. Keep changes to native
  code in [private build copies](native/Makefile).

## 1. Standalone duel

**Playable.** See [Duels](HANDOFF.md#duels). [The human duel](native/duel_versus.c)
steps both fighters before resolving blows. Chance settles simultaneous hits.
Both fighters can guard, take wounds and withdraw over their own edge. The
native solo duel retains its AI. [Duel tests](test/duel.test.ts) cover the
three arenas, mirrored seats, parries, simultaneous strikes, starting wounds,
four wounds and withdrawal.

- [ ] Test a tap shorter than one 100 ms step and held keys across a disconnect.
- [ ] Compare the solo AI path with the reference in Kenjutsu Training and
  Musashi vs Kojiro. Test play between two real computers.

## 2. Standalone melee

**Playable.** See [Melees](HANDOFF.md#melees) and the
[mission and role definitions](src/fight/protocol.ts).

- **Together** gives each player a samurai. Allies can injure one another.
  Either can take the stairs, and a survivor can continue after an ally falls.
- **Against each other** gives each player a samurai from the start. The
  mission determines who owns the castle and whom the guards serve. In the
  open, bandits can attack both. The lobby can also remove guards and bandits.
- **Samurai vs guards** lets the defender direct one alerted guard and cycle
  with Tab. Patrols continue under AI control. The defender waited for 55–100%
  of some stealth missions, so keep direct samurai control available too.

[The native adapter](native/melee_versus.c) uses enemy slot 1 for the second
samurai and can transfer slot 0 to a surviving ally. Guard assignments have
a generation number to reject input for a previous guard. [Host-side screens](scripts/melee-screens.ts)
handle scrolling, visibility, [blood trails](src/melee-trail.ts) and private
markers. Keep the full map and hidden actor list on the host.

- [ ] Check blocked movement, cooldowns, panic, guard replacement, reconnect,
  concealed actors and trails when slots change. Compare unclaimed guards
  with native AI using the [guard tests](test/melee-guards.test.ts) and
  [melee notes](MELEE_AI_HANDOFF.md). Test play between two real computers.
- [x] Support stairs and the lord encounter when enemy samurai share a castle.
  *Done for campaigns: the part `defender` (4A). The standalone opposing mode
  still skips both.*

## 3A. Encounter integration

**First checkpoint.** Run a seeded challenge duel from a test request with
two named characters. Swap their seats, verify their individual results,
then run the same test with an AI opponent on either side. Use the same
interface for melee and battle before building the world. A scripted host
can exercise all three without a campaign UI or a running RP session.

### Continue here

**State.** Duels, melees and battles run from a campaign request, with real
clients, human or AI on either side. Try one with
`./app.sh start --encounter castle`. [Campaign encounters](HANDOFF.md#campaign-encounters)
explains how each works and lists the others.

| File | What it has |
| --- | --- |
| [src/campaign/encounter.ts](src/campaign/encounter.ts) | Request, result, step seeds and `EncounterLedger`. Names characters, never seats or colors |
| [scripts/campaign/encounter.ts](scripts/campaign/encounter.ts) | `plan()` seats the characters and refuses unsupported requests, `start()` runs one, the `…Result()` functions translate its ending |
| [scripts/campaign/battle.ts](scripts/campaign/battle.ts) | The battle itself, on the host's thread. Duels and melees use [the worker](scripts/fight-worker.mjs) |
| [scripts/campaign/room.ts](scripts/campaign/room.ts) | The room. `play(request)` returns the result: this is what a campaign calls |
| [scripts/campaign/scenarios.ts](scripts/campaign/scenarios.ts) | Scripted hosts, until there is a campaign |
| [src/campaign/client.ts](src/campaign/client.ts), [protocol.ts](src/campaign/protocol.ts) | The page and its messages |
| `test/encounter*.test.ts` | Scripted requests. Helpers: `encounter-run.ts`, `melee-run.ts`, `battle-run.ts` |

Suggested order:

1. ✅ **Enter a melee wounded.** `wounded` on a participant now counts in
   melees too (`/WOUNDED=`: bit 0 for role 0, bit 1 for role 1's samurai). It
   is set once, after the second samurai is placed, and an owner's old wound
   no longer makes him stand up. Tested in each seat and all three ways to play.
2. ✅ **See a real mission 5 ask for its duel.** Two AI allies fight their way
   up to the lord, one of them is wounded, and the program asks for the duel.
   Either of them can then fight it in either seat, with his own wounds
   (`test/encounter-melee.test.ts`, seed 8).
3. ✅ **Give an AI a samurai in a melee.** [melee_ai.c](native/melee_ai.c)
   plays either role: alone, with an ally, against a rival or against the
   guards (not yet tried with a person directing them).
   [How it works](HANDOFF.md#the-ais-samurai). AI-only melees ended in all
   ten places.
4. ✅ **A room that plays a request with real clients**, at `/encounter/1`
   beside the standalone rooms. Clients are sent only what they may see and
   send only controls. Colors are chosen apart from roles, and swapping them
   changes nothing in a melee. In a battle red is the army at the bottom, so
   there the color chooses the end of the field.
5. **Play it between two computers**, all six scenarios. Only local tabs and
   two LAN profiles on one Mac have been tried, and no linked scenario has
   been played through to its duel by people.

**For 3B.**

- In the scripted encounters a seat is claimed by player name (`?encounter=aki`)
  and the join code. A campaign passes `Company` to the room, which then knows
  its players by their credentials.
- A lost player pauses the fight until he is back. In a campaign the AI
  takes over for him after a grace period.
  An ally who only lends troops is not waited for.
- `EncounterLedger` is in memory. The campaign keeps its own record of what was
  settled (`World.settled`).
- A room plays one encounter at a time.

**Also open.**

- Melees use a fixed swordsmanship of 64 for everyone (`melee_versus_setup`).
  `MeleeStep` has no field for the characters' own.
- A battle ends undecided after 1200 steps (over three minutes) without a
  loss, so a defender can wait out a passive attacker. The user has been told
  and has not decided whether to keep it: `undecided` in `battle.ts`.
- Battles between two commanders, LAN skirmishes included, no longer give red
  the first blow. Solo play keeps it. The last 110 battles between AIs went
  58 to red, 50 to blue and 2 undecided, at ranks 1 and 2 only.

- The AI samurai has one strength, whatever his character's swordsmanship.
  In the few castle fights between two AIs without guards, the owner won
  most: he sees the whole floor, the intruder only where he has been.
- Two enemies in a melee who fell each other at once now draw, as in a duel.
  The standalone rooms still name a winner.

**Last checks.** After step 4: `tsc`, every unit test file, `vite build`, the
encounter smoke test (local and on a LAN server) and the fight and skirmish
smoke tests (local). Native code did not change. The solo battle and solo smoke
tests were not run. Nothing has been played between two computers.

### Separate the mission from who plays it

Use RP's handoff at `23BB:0222` and `rp_subgame` in
`OpenSamurai/source/game.c` as the reference. Extend the
[fight engine](scripts/fight-engine.mjs) and [Fieldwork](native/fieldwork.c)
with adapters that accept the following data from the host.

| Encounter | Starting conditions | Result |
| --- | --- | --- |
| Duel (1) | Opponents, background, swordsmanship, temperament, starting wounds | Winner or draw, wounds, fall, withdrawal or surrender by fighter |
| Melee (3) | Mission, location, persistent layout, objective, participants, guards and their allegiances | Objective, escape, casualties, wounds and fate by participant, any requested duel and its opponents |
| Battle (2) | Type, ranks, forces and owners, generalship, terrain seed, attack and defense roles | Victory, defeat, retreat or draw, survivors and losses by force |

- [x] Give each request a world ID, parent action ID, encounter ID, step,
  attempt number, seed and objective. For each participant, record household,
  character, side for this step and who controls the role (human or AI). A player
  may direct guards without putting their own character in combat. Allow
  several participants on a side, even when the current engine can provide
  only one controller for it.
- [x] Keep native slots, Red (`B`), Blue (`A`) and socket identities separate
  from character IDs. Map them at the adapter boundary. A castle owner can
  be role 1 during an intrusion and role 0 in a night attack at home.
  Preserve identity across slot changes, controller changes and linked fights.
  *A battle's color still decides its end of the field.*
- [x] Have the host choose the setup, assign roles and derive each step's seed
  from the campaign seed, action sequence and step. Validate encounter,
  attempt, role, sequence, phase and controls. Send each player only their
  view. Clients never submit results or choose encounter seeds. Campaign
  fights offer neither rematches nor the solo “Continue as if you won” aid.

### Translate results before changing a career

The native shared block describes one player. In a seeded
[melee between rivals](test/melee.test.ts#L66) (rice fields, seed 2, no bandits),
both `won` and `fell` were set while role 1 fell and role 0 was unharmed.
The [worker](scripts/fight-worker.mjs) already checks the loser separately.
Using those two flags alone could kill the winner's character.

- [x] Return a final record for **each participant** alongside the mission
  result. Record who fell, withdrew, surrendered or survived and their final
  wounds. Keep guard casualties separate from the defender's character.
  The campaign decides capture, death, inheritance, honor and rewards.
- [ ] Keep the raw block private to the instance. Check `+4C` won, `+4E`
  fell/defeated, `+62` retreat and `+54` wounded. Preserve melee's `+2A` duel
  request, `+52` escape, `+56` kills and `+78` guards. Battle reuses `+56` and
  `+58` for enemy and player losses. Compare `BATTLE.EXE`'s `486A/0446` and
  RP's `23BB:00BA` scaling before updating troop totals.
- [x] Adapt [Fieldwork](native/fieldwork.c) to accept campaign parameters
  alongside the fixed skirmish preset. Preserve castle placement, valid
  attacker and defender formations, each commander's visibility and the
  two Ready states. AI armies choose a formation and ready automatically.
  For two humans use both actual generalship values and neutralize the
  one-sided difficulty bonuses. `battle_read_parameters` replaces enemy
  generalship for types 0–3 and 7 even at neutral difficulty. Test those
  explicitly with asymmetric forces and swap sides.
  *Uses types 4, 5, 8 and 9, which keep both generalships. Two commanders
  also strike at once on meeting, where the original favors red.*
- [x] Adapt the duel decision table for either seat. With the seats swapped,
  the same characters get the same fight. The AI never withdraws.
  **Departure from solo RP:** an AI's skill is its character's own
  swordsmanship. `DUEL.EXE` compares it with the player's, adds the
  difficulty and puts any weaker opponent at top skill.
- [x] See a real mission 5 ask for its duel, and hand the wound on to it.
- [x] Test AI control from either side. *In battles the [army general](src/battle/enemy.ts) leads either army and presses an
  attack.* Preserve native guard behavior. A samurai in a melee has an AI
  of his own, which pursues the objective or withdraws.

**Acceptance.** Run each adapter with swapped assignments, human opponents,
allies where supported, and AI roles. Include a fallen ally whose partner
finishes, a dead guard whose controller survives, asymmetric armies and a
wounded intruder entering a duel in either seat. Swap colors while holding
roles and inputs fixed and verify the same characters receive the same
results. Reject duplicate results and stale input from a previous step.
Start with serial encounters. *Shown in tests. Still to show: people playing
on two computers.*

## 3B. Campaign foundation

### What 3B built

**State.** `./app.sh start --campaign NAME [--province X] [--seed N] [--lan]`
runs a campaign. It began at rank one, for one lord's reign (180 rounds, 36 years), and now goes on
until the players have been lords for as long. [How it works](HANDOFF.md#campaign).

| File | What it has |
| --- | --- |
| [src/campaign/world.ts](src/campaign/world.ts) | The world's types, a player's view and the messages |
| [scripts/campaign/rules.ts](scripts/campaign/rules.ts), [provinces.ts](scripts/campaign/provinces.ts) | RP's rules at rank one, compared with RP itself |
| [scripts/campaign/world.ts](scripts/campaign/world.ts) | Creation, claims, orders, rounds and views. No clocks, files or sockets |
| [scripts/campaign/campaign-room.ts](scripts/campaign/campaign-room.ts), [save.ts](scripts/campaign/save.ts) | Connections, deadlines and the file |
| [src/campaign/home.ts](src/campaign/home.ts) | The page |
| [test/rp-oracle.c](test/rp-oracle.c) | Calls single functions of RP, to compare a rule with |

**Departures from solo RP, on purpose.**

- A round is two RP turns and everyone acts in each. In RP the player acts
  every second turn and each rival every sixth. Humans keep their pace, and
  the AI gets three times the actions it has in solo play.
- All four are rolled like RP's player, each with another family advantage,
  and all begin at 15. Nobody is rerolled to make a player start fourth.
- Training has its effect without the practice fight.
- The lord never dies early.
- The countdown (90 s) starts with the first decision of a round. An absent
  player is waited for 60 s. Both are guesses to be playtested.

**Still missing.** RP's AI also weighs bold deeds against the actions at home
(`DS:0368`), and raised rents count towards unrest (`DS:061C`). Neither is ported.

### Establish one source of truth

The original campaign (`RP.EXE`) treats character record 0 as the player.
It copies 0x60-byte records between master and working tables, favors record
0 in turn scheduling and regenerates rivals on promotion. Running a copy
per browser would quickly produce incompatible lords, heirs and land claims.
Changing the active record alone also leaves index-based debts, family ties
and the turn order pointing at the wrong people.

- [x] Build one authoritative TypeScript world on the host. Keep the original
  single-player RP path for solo games and as the reference for rules.
  Separate the domain types and per-player views in `src/campaign/` from
  scheduling, AI, saves and encounter dispatch in `scripts/campaign/`.
  Use `native/` for narrow adapters to the reconstructed routines.
- [ ] (IDs and families done. Hostages and alliances come with their rules.)
  Give players, households, living characters, offices, holdings, clans
  and provinces independent IDs. A player controls a household. Its living
  character holds rank, age, skills, honor, family, land, troops and location.
  Record service to a lord, favor, debts, hostages, alliances and rivalries
  separately. A promotion changes office, an heir changes character, and a
  reconnect changes socket. All three preserve the household.
- [x] (Starting province, four households.)
  Render each player's home options, status scroll, travel map, messages
  and available actions from their own view. Show who shares their lord,
  who is AI-controlled and where the nearest rivals live. Keep private orders,
  undiscovered plots and hidden units out of other players' messages. Let
  players aid, challenge or betray a fellow vassal when the game permits it.
  Resolve rewards, obligations and succession individually.

### Start with four estates and one lord

- [x] Let the host choose a province and seed. Generate four samurai households
  under a separate lord. Allow one to four humans in this first scenario.
  Use a dynamic roster so further arrivals in 4B can join an existing save.
- [x] Give every peer the same character generation rules and access to family
  advantages. Solo RP rerolls rivals until the player ranks fourth
  (`OpenSamurai/docs/FINDINGS.md` §5.14). Skip that bias for multiplayer.
  Test for an advantage from join order across many seeds. Late arrivals
  inherit an existing career without rerolling it.
- [x] Fill unclaimed positions with AI. Reserve eligible households atomically.
  Transfer control between turns, preserving stats, wounds, family, troops,
  debts and pending commitments. Joining grants no additional turn.

### Keep one calendar

- [ ] (Home actions, AI choices, challenges, refusals and scores compared function
  by function with `test/rp-oracle.c`. Actor selection is open.)
  Capture seeded rank-one turns with `rp_tickHook`, `rp_tick` and `rp_trace`
  from `OpenSamurai/source/rp.h`. Trace actor selection at `106A:0048`, turn
  handling at `106A:01A8`, choices, targets, costs, random draws and effects.
  Include a refusal and an AI-versus-AI action. Extend traces as ranks open.
- [ ] (Home actions and challenges ported. Hostages and alliances are open.)
  Map a temporary native roster to world IDs and back, including the lord,
  relevant peers and relationships. Extract legal AI choices. Port rules
  tied to a single-player screen or index and compare with the traces.
  Keep unrelated AI decisions stable when only the human controller changes.
  Use RP's shortcuts for AI-only events.
- [x]
  Let eligible players plan concurrently, submit one action or pass, then
  resolve serially in deterministic rotating order. Show outstanding decisions
  and deadlines. Use AI for missed decisions, including challenge responses.
  Recheck targets and costs at resolution. If an earlier action invalidates
  a choice, offer a replacement without charging twice.
- [ ] (Ages, the reign, walking and duels done. Action cooldowns remain.)
  Give peers equal opportunities. Preserve action durations and cooldowns.
  Advance age, family, events and reign timers once per world tick. Compare
  the pace with solo RP. Keep maps and planning available during a fight.

### Save and reconnect from the first campaign build

- [x] Use the join code to admit new players. Issue a separate private
  reconnect credential bound to the player and world. Keep a disconnected
  household reserved. After a visible grace period, let the usual AI cover
  missed turns. An explicit release makes that AI household joinable again.
  Transfer control only at a safe boundary. Suspend the world when everyone
  leaves.
- [x] Briefly freeze a fight on disconnect, clear held input and hand the
  missing role to AI after the grace period. Allow the player to reclaim
  control after resolution. *Every role has an AI that can take over in the middle.*
- [ ] (Done for single-step encounters. Chains come with 4A.)
  Store a versioned, atomic host save outside the game directory. Include
  world state, player reservations, turn order, pending choices, random
  streams, encounter IDs and applied results. Save before each fight and
  after each committed outcome. On restart, resume the next pending step
  or restart an unfinished fight from its saved setup and seed. Never replay
  a settled loss. Keep `TALLTALE.DAT` and [browser saves](src/game-files.ts)
  independent.

**Acceptance.** Start three humans and one AI, let the AI take a turn, then
transfer that household to a fourth player. Race two claims for the same
estate. Disconnect and reconnect, save, restart and verify the date,
occupants, relationships, pending orders and each player's private view.
*Passes in `test/campaign-room.test.ts` and, in Chrome, `test/campaign-smoke.ts`.*

## 3C. First playable campaign

- [x] Enable training, local travel, visits, challenges, acceptance, refusal
  and duels. Use the same action checks for humans and AI. Let a human
  challenged by a rival decide privately. Show each party the stakes before
  their decision and publish the resulting standings.
- [x] Compare challenge consequences with RP's `177D:16D0` and
  `OpenSamurai/docs/FINDINGS.md` §5.14. Check favor, debts, honor, desertion,
  swordsmanship, withdrawal and the consequences of falling. Apply the same
  rules to either human seat. Record any deliberate departures from solo RP.
- [x] Reserve both participants until resolution. In one atomic save, record
  the applied action and encounter IDs, each career's changes and the next
  pending step. Ignore a duplicate result or a result from a superseded
  attempt. Publish the outcome after saving it.

**Acceptance.** Play a refusal and an accepted challenge with three humans
and an AI. Repeat with the challenger and target swapped and with an AI
opponent. Restart before the duel and after settlement, resubmit the result
and verify every cost, wound, obligation and reward applied once. The other
players keep their careers and can plan their next actions. *Shown in
`test/campaign-challenge.test.ts` and, in Chrome, `test/campaign-smoke.ts`.
Still to show: people playing it.*

### Continue here for 4A

**State.** [How it plays and how a challenge runs](HANDOFF.md#campaign).

**Departures from solo RP, on purpose.**

- Walking takes place during planning. Entering a new holding takes a round
  and an insult there takes the next. Two travellers can challenge each other
  in the current round. RP's player can walk to a rival and insult him in one turn.
- The lord's favor moves 12 towards every challenger. RP does this for its player
  only.
- Whoever falls dies. RP's player can be captured and released, depending on
  the difficulty, but its rivals never are.
- The dead man's household goes on under a kinsman, rolled like RP's newcomers but
  at 15 and with the family's advantage. His player keeps it. RP brings in a
  stranger, unless there is an heir. Heirs come with families in milestone 5.
- Where RP depends on the difficulty, the AI here uses Katana's value.
- The AI walks to its target's estate even if he is away. RP follows him.

**Done in 4A: usurpation.** [How it plays](HANDOFF.md#campaign). Its state is
`World.war`, its steps are cast by `nextStep()` and settled by
`settleStep()` in [world.ts](scripts/campaign/world.ts). Departures from solo RP:

- The others choose sides. RP knows no allies or defenders here. The AI's choice
  (`takesSide()`) is made up: debtors follow, the bold take a side by their
  honor, and of the rest only the most honorable defend the lord.
- The usurper dies if he fails, as in RP, but his house goes on.
- If he wins he is lord, and the others play on ([milestone 5](#5-full-campaign)). RP makes him a daimyo at once.
- Both ways to help lend half a household's men. The castle's melee uses difficulty
  1 of 0–3, as the scripted encounter does.
- As in RP, the AI never marches on the lord. Battles with no player in command
  are settled by RP's dice, never played.

**Done in 4A: raids.** [How they play](HANDOFF.md#campaign). A raid is also a
`World.war`, with a household as its `target` and the battle as its only step
(`endRaid()`). The AI's choice of it, what it expects and what it costs are compared
with RP (`177D:3132`). Departures from solo RP and findings:

- The others choose sides. RP has no helpers in a raid: `177D:39F6` has the
  raider's kidnapped family killed ([hostages](#done-kidnapping-and-rescue)).
- RP lets the estate of somebody who is away be raided, for half the raider's honor
  and no battle. Here that is not offered: it frees no hostages either.
- RP counts a debt to the victim twice, four times its amount in honor. Kept.
- The AI starts about 14 raids in a campaign without players (144 simulated), and
  now only a challenge in every fifth campaign. Each raid asks every player for a
  side and can stop the round for 90 s. Whether that is too often is for playing
  to show.

**Done in 4A: assassination.** [How it plays](HANDOFF.md#campaign). Also a `World.war`,
told apart by its `kind`, without a battle (`settleMurder()`). RP's mission 1 (the victim
asleep, `1B28:0952`) when the victim is an AI's, its mission 0C (a night attack at
home, `119E:148E`) when he is a player's. What the AI expects, when it tries and its dice
are compared with RP. Departures and findings:

- **Only players staying in that house can take part**, because asking the others would tell them.
  At a player's house they cannot, since mission 0C has one role for each side. Revisit it
  when the program can take a third samurai.
- The murderer pays 16 honor, as RP's rivals do. RP's player pays nothing.
- Whoever surrenders in there is caught and dies. RP lets its player concede for free, and may
  release him if he falls.
- RP's rivals plot against its player once each (`DS:0604`, never reset), and against
  each other without limit. Here it is once for each pair of households
  (`Household.plotted`). Without that a passive player met about 55 attempts in a campaign, and with it
  about 3 (144 simulated campaigns).
- RP's rivals wait two to four turns in the house before they strike, and may first threaten the player,
  who can buy them off. Here they strike in the round after they arrive. The threat is open.
- RP has its rivals overrate the player's swordsmanship by 32 when they plan a murder. Left out.

**Done in 4A: defending the lord in person.** [How it plays](HANDOFF.md#campaign-encounters).
The defender chooses it with his side (`War.inPerson`). Decisions and findings:

- The program knows one floor at a time, so the defender never takes the stairs and is put ahead of
  an intruder who does. He can therefore not chase him, and an intruder can break off a fight by climbing.
- Only a player defends in person. An AI household that sides with the lord sends its men and no more,
  although the AI can play the part (it does in the tests). In eight castles at difficulty 0, an AI
  usurper met an AI defender and lost six times. Let people play it before giving it to the AI too.
- The AI plays a defender who is not ready in time. It also goes on for him if he
  leaves in the middle.
- Against a murder a guest still can only direct the guards.

**Next in 4A.**

- [Kidnapping and rescue](#done-kidnapping-and-rescue) are done. What else
  remains of 4A is below and in the open boxes of [its section](#4a-campaign-warfare).
- Whether an attack on the lord can be won is not known. He has 122 men, and a young
  samurai about 30. Play it before changing any number.
- The castle has two roles, so an ally of the usurper goes before a defender,
  who then only had the army, and a third player only watches.
- A player whose part the AI took gets it back only in the next step. Giving it back in the
  middle is possible in melees and battles, if play shows that it is missed.
- Wounds are kept in `World.settled` and have no effect later, as in RP.

## 4A. Campaign warfare

### Offer every feasible way to participate

For each encounter, start from the objective, who is present or can legally
intervene, and which forces they can command. Offer eligible players their
available roles and let them choose whom to support, oppose or decline to
help. Explain any costs, obligations or risks before commitment. Let AI fill
unclaimed roles. Reassess the available roles at each step as the situation
changes. Carry casualties, promises and committed resources forward.

The following are **examples to try**. Keep other combinations available
when the mission can support them.

| Situation | Ways to fight alongside each other | Ways to oppose each other |
| --- | --- | --- |
| Raid, rescue or assassination | Enter together, escort a rescuer or defend the target together | Play the intruder and owner, intercept a rival or direct alerted guards |
| Castle usurpation | Join the assault or help the lord defend the castle | Command opposing armies, defend the castle in person or direct guards, then fight the deciding duel |
| Road encounter or bandits | Escort another household or clear the road together | Fight a rival while bandits threaten both, or intervene on behalf of a target |
| Army battle | Lend troops or command separate contingents on the same side | Lead opposing forces or reinforce opposing commanders |
| Duel | Support a champion in the surrounding mission or take part in a series of duels | Face each other directly, including after fighting together earlier |

- [ ] Offer **Together**, **Against each other** and **Samurai vs guards**
  wherever their controls fit. Try combining them as support for more
  controllers grows. For example, two allied intruders could face a third
  player directing guards. Preserve friendly fire, individual escape and
  injury records, private views and AI behavior. For stealth missions, hide
  the intruder's view from a guard director before detection. Show an owner
  what their own character can see. Keep uninvolved players on public news.
- [ ] (Lending, debts and losses done for usurpation and raids.) Let allies lend troops to a commander, record any debt and attribute losses
  to the contributing households. Also test independent command of allied
  contingents. Give each unit one controller at a time and reject conflicting
  orders. Test multiple humans on one or both sides as controls permit.
- [ ] A duel currently supports two fighters. Preserve the roles of other
  participants through the surrounding mission. Allow new opponents or
  champions when the objective permits. Keep the identity of a required
  opponent, such as the lord in a usurpation.

### Resolve linked encounters

- [ ] (Done for usurpation: the round waits for the whole chain.)
  Reserve the participants, committed troops, objectives and holdings for
  the entire chain. Recheck ownership afterward before resolving another
  claim. Persist each completed step with its consequences and the next
  encounter's setup. Keep the lord in office until the claim is settled.
- [x] Test the original usurpation path (`177D:3132`) with a type 6 battle,
  mission 5 castle infiltration and a duel with the lord. The attacker must
  reach the lord alive. A fall or leaving without the required duel fails
  the attempt. Carry any wound into the correct duel seat. The campaign
  schedules the duel once, with the launcher's automatic handoff disabled.
- [ ] (Done but for pursuit across floors: the defender falls back instead.)
  Use native or player-directed guards to prove that path first. Also
  support allied infiltration and direct opposition by the owner. For direct
  opposition, restore the meeting that triggers the duel before the melee
  can resolve the lord's fate. Test stairs, pursuit and visibility across
  floors. A raid whose objective ends in melee can still finish there.

**Acceptance.** Play the same castle objective with allies, human opposition
and AI where feasible. Verify that a change of controller leaves the mission's
success conditions intact. Test failure, withdrawal, duplicate results and a
restart between every pair of steps. Have two households cooperate in one
encounter and fight each other in the next without resetting their histories.
Repeat in reverse. Check that no previous assignment hides a legal choice.

## 4B. Expanded multiplayer

### Walking the starting province

- [x] Draw the campaign's province using the host's own RP routines and
  game files. Keep the original map, walking frames and samurai portraits.
  Add the current household names and colours, and mark the local samurai.
- [x] Let people walk or pick a route while planning. Pace each step on
  the host and save it before publishing. Only offer entry at the right
  gate. Unclaimed rivals walk their visits and homeward trips too.
- [x] Stop a route on meeting a traveller. Allow either party to pass or
  challenge. Use the existing refusal and duel rules, with an outdoor arena.
  Keep a traveller out of estate actions until he enters.

`test/campaign-travel.test.ts` checks the routes between every pair of
estates and castles in each of the 48 starting provinces, including Izumi's
ferry. `test/campaign-room.test.ts` covers a saved journey and intercepting
an AI. `test/campaign-smoke.ts --lan` plays a road meeting in Chrome.
Each save still covers one province. Travel between provinces and other road
events remain open.

### Place each arrival close enough to matter

All 48 decoded 20×20 travel grids in the local `RP.CAT` contain
the four estate codes `0x66–0x69` and four hatamoto codes `0x6A–0x6D`.
Multiple tiles can represent one holding. RP also filters destinations by
rank and home province (`261B:0136`, `261B:02CC`). For example, `0x6A` is the
lord's castle at the starting rank. The multiplayer world needs its own
registry of holdings, legal routes and current occupants.

**Done: up to 16 households in one province.** [How it plays](HANDOFF.md#campaign).
The codes `0x6B–0x6D` are three more castles, which RP shows one rank later.
Each gets a lord with four samurai, who live below it. This is the overflow rule
of step 5, applied from the fifth player on. Decisions and what is open:

- A lord comes only when somebody claims one of his samurai and no AI household is left, so
  campaigns of up to four players are as before. The newcomer sees the four choices first.
- Newcomers begin at 15 with the same kind of rolls as the first four, even late in a reign. Their
  local rivals do too, but the older houses are ahead of them. Let play show whether that matters.
- The AI compares itself with its own lord's samurai only, in fours as in RP, so nothing has to be
  split into groups. It never rides out against other lords' men.
- Insults and raids move the lord's favor only between men of the same lord.
- If any player becomes lord, all the players rise (milestone 5).
- A seventeenth player can only watch. More than 16 is for [phase two](#phase-two-not-now).

The steps as planned:

1. Extend the seeded world with neighboring rivals and holdings. Let the
   usual AI run every unclaimed position.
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

### Run independent encounters together

- [x] (Not needed while each lord has four samurai.) When the roster outgrows the native tables, evaluate eligible targets in
  groups and rank the choices once per actor. Compare with the local AI
  traces and check that no rival disappears at a group boundary.
- [x] (Tested in `test/campaign-affairs.test.ts`: fights at once, their rooms, a restart and a full host. Results are applied as they finish, not in turn order, because fights under way share nobody.
  Whoever has a fight of his own when a raid begins is not asked for help.)
  Use a bounded worker pool and route by encounter ID. Run disjoint fights
  concurrently. Serialize overlapping claims, including a shared ally,
  garrison or objective. Commit in turn order regardless of finish order.
- [ ] (Duels and battles done, up to 8 at once: [figures](HANDOFF.md#campaign). Melees and the delay over
  a real network are open.) Measure memory, input latency, bandwidth and simultaneous fight capacity
  on the host. Queue excess fights visibly and keep the rest of the world
  available for planning.

**Acceptance.** Run two duels at once alongside a separate army
battle. Reverse the finish order, drop a player, then recover from a save.
Verify private views, inputs, timers and results stay with their encounters.
A second claim on a reserved castle must wait for the first chain to settle.
*Shown in `test/campaign-affairs.test.ts`, without browsers. Still to show: people playing it.*

## 5. Full campaign

**Done: from samurai to lord.** All players rise together ([the decision](PROMOTION_DECISIONS.md),
[how it plays](HANDOFF.md#campaign)). `World.tier` is 2 from then on. Departures and what is open:

- In RP only the player is promoted, to three newly rolled rivals. Here the rivals stay the same people, and an AI's
  household is cut like a player's, so the lords start weaker than RP's.
- RP makes a usurper daimyo at once. Here he is a lord like the others, with smaller cuts.
- A dead lord's house is not lost: a kinsman serves from the estate that became free, and its player keeps it.
- Samurai can take a castle from a player. He leads his army, directs his guards and fights the duel himself,
  but he is safe while he is away. Let play show whether that is abused.
- A fresh lord has few men, so his samurai can overthrow him more easily than one of RP's 122.
- Lords and samurai cannot insult, raid or murder each other. RP lets a samurai murder his lord.
- Samurai who live through both reigns are 87, with little swordsmanship left. They can leave the house to an heir now.
- The daimyo is only news. Provinces, and what is beyond the first of the lords, are step 3.
- How a promotion treats more than four players stays as it is until [phase two](#phase-two-not-now).

### Families

**Done: brides, children, heirs and retirement.** [How it plays](HANDOFF.md#campaign). The wedding, the births, the honor of a family,
inheritance and what the AI expects of people with families are compared with RP. Departures and findings:

- **An heir has the better of RP's share and a kinsman's skills.** With RP's share alone he had a worse score than a kinsman in about 90% of
  cases (96 simulated campaigns), because in RP a player without an heir has lost. Nobody would have wanted a son.
- An heir under fifteen begins at fifteen. RP's player waits for him while the others gain 16 of everything, and a rival's young heir dies.
- All who want a bride ask for her in one season, and the first in rank gets her. The AI does not marry her while a player could still come, except in her last season.
- In RP half of all brides are carried off and have to be rescued on the way (mission 0x19). Open: it belongs with the rescues.
- RP has children arrive at ten years old. The page says only when the heir is of age.
- Those 96 campaigns, without players, had about ten brides, six weddings and fourteen children each in 36 years. From the 18th year on
  about a third of the samurai had an heir. Whether that is the right pace is for play to show.
- An AI who becomes lord while nobody plays the lords loses his family from sight, since he is given what all of RP's lords have.
- The AI never retires. RP's rivals can, but it never brings them forward.

### Done: kidnapping and rescue

[How it plays](HANDOFF.md#campaign). It finishes 4A's missions. Both are a `War` by their `kind`, secret like a murder (`settleAbduction()`), and a relative's
`held` names the household that keeps him. What the AI expects, whom it kidnaps and its dice are compared with RP (`177D:1B68`, `177D:24E8`, `177D:39F6`).

What RP does, where this plan was wrong before:

- **A raid on the captor does not free hostages. He has them killed** (`177D:39F6`). Only RP's player, as a captor, does not. If the captor raids and is beaten, his hostages go home (`177D:2A8E`).
- The AI comes to a player's house for a relative in mission 0x0D, whether to kidnap or to rescue. Missions 7, 8 and 0x0D all play with the AI's samurai.
- A kidnapper who kills the master in a duel carries nobody off.

Departures:

- Whoever falls in a fight that is played dies, as everywhere here, and whoever surrenders is let go for land. RP's rivals only ever pay, and so do they here when nobody plays it.
- A player who beats another player in a raid gets his family back from him.
- A player who is away directs the guards at home (mission 8 or 7).
- The AI tries it once with each household (`Household.schemed`), as RP's rivals do with its player.
- A kidnapper who is caught owes the victim 16. RP books that the wrong way round, and so do its rivals' expectations, which are kept.
- RP takes a rescued hostage off the wrong side's count and gives honor by the captor's family. Not kept, so the AI values a rescue more than RP's rivals do. That is the one part of its choice not compared.
- Whoever becomes lord, or stops being a rival otherwise, gets his family back and sends his hostages home.
- In 12 campaigns with a passive player the AI took 30 hostages and 25 came home.

Open:

- The AI demands land first (window 0x60), as it does before a murder, and a visitor can ask for a hostage for land or praise (`119E:0206`).
- Raiding the estate of somebody who is away. It would free nobody.
- Brides carried off on the way (mission 0x19).

**Next:** people should play it. After that the open threats and bargains above, or the rest of milestone 5.

### The rest

1. Connect the 48 provinces and add more road encounters, service, intrigue, hostages and rescue.
   Track each action's availability, AI decision, costs and outcomes against
   `OpenSamurai/docs/FINDINGS.md` §5.14 and seeded RP runs.
2. Add competing claims on a vacant office, succession crises and promotion
   from samurai to hatamoto to daimyo. Apply rank scaling to the promoted
   household. Compare seeded turns at all three ranks, including before and
   after promotion and death. Preserve other homes, identities and obligations.
   An eligible heir inherits the career. An heirless defeat ends only that
   career, with the option to take another local AI position.
3. Add province conquest, rebellions, great clans and the Shogun ending.
   Resolve one world winner and show each household's history, score and
   rank, including rivals who served together. Compare the final scoring
   and victory conditions with the original.

## Phase two: not now

**Do not work on any of this until the user opens phase two.** Phase one keeps what there is: up to
**16 players** in one province, of whom up to **four** become lords at a promotion.

- Support more than 16 players.
- Replace the rules for more than four players as a whole: who rises, who serves whom, and where they live.
  Today a promotion affects the whole province. All old lords leave, the best four households get
  its castles, and the others are moved under them. The idea so far is that only the group whose lord fell
  rises, and moves to a neighbouring province with four castles of its own, while everybody else stays as he was.

## Release checks

- [x] Fix [the melee test clock](test/melee-run.ts#L24). Reaching the time
  limit leaves WASM waiting on a repeating timer. The review at `2664f15`
  passed all 78 tests with forced exit, but ordinary `npm test` hung.
  Ensure interrupted test fights release their timers and the suite exits
  normally.
- [ ] Keep `npm run wasm`, `npm test`, `npm run build` and
  `make -f native/Makefile test-field` green. Run the [solo](test/smoke.ts),
  [skirmish](test/skirmish-smoke.ts) and [duel and melee](test/fight-smoke.ts)
  smoke tests. Add a campaign driver for local tabs, preview and isolated LAN
  profiles. Verify LAN play between two physical computers.
- [ ] Test stale input, private information, AI handoff, simultaneous fights
  and save recovery under load. Record measured host capacity and update
  [HANDOFF.md](HANDOFF.md) with each playable milestone.
