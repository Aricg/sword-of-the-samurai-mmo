# Multiplayer plan for OpenSamurai Browser

**Start here:** [what is open in 4A](#4a-campaign-warfare). [HANDOFF.md](HANDOFF.md#campaign) says how
everything built so far plays and works. This file holds what is open: finished work leaves it.

People have not played the campaign yet, only scripts. Do that first: the timers and the pace are guesses.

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

[Playable](HANDOFF.md#duels).

- [ ] Test a tap shorter than one 100 ms step and held keys across a disconnect.
- [ ] Compare the solo AI path with the reference in Kenjutsu Training and
  Musashi vs Kojiro. Test play between two real computers.

## 2. Standalone melee

[Playable](HANDOFF.md#melees).

- [ ] Check blocked movement, cooldowns, panic, guard replacement, reconnect,
  concealed actors and trails when slots change. Compare unclaimed guards
  with native AI using the [guard tests](test/melee-guards.test.ts) and
  [melee notes](MELEE_AI_HANDOFF.md). Test play between two real computers.

## 3A. Encounter integration

[Playable](HANDOFF.md#campaign-encounters).

- [ ] Play all six scenarios between two computers, one of them through to its duel. Only local tabs and
  two LAN profiles on one Mac have been tried.
- [ ] Melees use a fixed swordsmanship of 64 for everyone (`melee_versus_setup`), and the AI's samurai has
  one strength. `MeleeStep` has no field for the characters' own.
- [ ] Undecided by the user: a battle ends without a winner after 1200 steps (over three minutes) without a
  loss, so a defender can wait out a passive attacker (`undecided` in `battle.ts`).
- [ ] Compare `BATTLE.EXE`'s `486A/0446` and RP's `23BB:00BA` scaling before changing troop totals.

## 3B. Campaign foundation

[Playable](HANDOFF.md#campaign).

- [ ] Alliances come with their rules. Keep them, like debts and hostages, apart from the characters.
- [ ] Compare which actor RP selects (`106A:0048`, `106A:01A8`) with seeded traces (`rp_tickHook`, `rp_tick`
  and `rp_trace` in `OpenSamurai/source/rp.h`).
- [ ] RP's AI also weighs bold deeds against the actions at home (`DS:0368`), and raised rents count
  towards unrest (`DS:061C`). Neither is ported, nor are action cooldowns.
- [ ] The countdown of a round (90 s) and the wait for an absent player (60 s) are guesses. Let play show.

## 3C. First playable campaign

[Playable](HANDOFF.md#campaign). People still have to play it.

## 4A. Campaign warfare

[Usurpation, defending the lord in person, raids, murder, kidnapping and rescue](HANDOFF.md#campaign) are done. Open:

- Whether an attack on the lord can be won is not known. He has 122 men, and a young
  samurai about 30. Play it before changing any number.
- The AI starts about 14 raids in a campaign. Each asks every player for a side and can stop
  the round for 90 s. Let play show whether that is too often.
- Not ported: RP's AI threatens first, before a murder or a kidnapping, and can be bought off with land (window 0x60). A visitor
  can ask for a hostage for land or praise (`119E:0206`).
- Raiding the estate of somebody who is away.
- The castle has two roles, so an ally of the usurper goes before a defender, and a third player only watches.
  Nobody can help at a player's house by night for the same reason. Revisit it when the program can take a third samurai.
- An AI household never defends the lord in person. Let people play it before giving it to the AI too.
- A player whose part the AI took gets it back only in the next step, though melees and battles
  could give it back in the middle.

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

[Walking one province, up to 16 households in it, and fights at once](HANDOFF.md#campaign) are done. Open:

- [ ] Travel between provinces and other road events.
- [ ] Newcomers begin at 15 even late in a reign, when the older houses are ahead of them. Let play show whether that matters.
- [ ] Measure melees at once and the delay over a real network ([figures so far](HANDOFF.md#campaign)).

## 5. Full campaign

[Promotion to lord](HANDOFF.md#campaign) ([the decision](PROMOTION_DECISIONS.md)), families and heirs are done. Open:

- A lord who is a player is safe from his samurai while he is away. Let play show whether that is abused.
- A fresh lord has few men, so his samurai can overthrow him more easily than one of RP's 122.
- The daimyo is only news. Provinces, and what is beyond the first of the lords, are step 3.
- Half of RP's brides are carried off and have to be rescued on the way (mission 0x19).
- A campaign without players has about ten brides, six weddings and fourteen children. Let play show whether that is the right pace.

### The rest

1. Connect the 48 provinces and add more road encounters, service and intrigue.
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

- [ ] Keep `npm run wasm`, `npm test`, `npm run build` and
  `make -f native/Makefile test-field` green. Run the [solo](test/smoke.ts),
  [skirmish](test/skirmish-smoke.ts) and [duel and melee](test/fight-smoke.ts)
  smoke tests. Add a campaign driver for local tabs, preview and isolated LAN
  profiles. Verify LAN play between two physical computers.
- [ ] Test stale input, private information, AI handoff, simultaneous fights
  and save recovery under load. Record measured host capacity and update
  [HANDOFF.md](HANDOFF.md) with each playable milestone.
