# Multiplayer code review

Reviewed the combined changes in `387032f..194e927` at `194e927`. The 45 commits include the five skirmish commits that introduced shared combat and networking before the written plan. The findings below describe that revision. All ten have been fixed since, in the commit that added this sentence.

**Fix the lost answer deadline and the two combat outcomes first.** One can stall the entire campaign. The others can permanently change which character leads a household.

## High priority

### 1. A silent helper can stall the season

[Campaign scheduler](scripts/campaign/campaign-room.ts#L195) · `954e7b7`, `630f786`

During planning, face thieves next to another connected player. Leave the help request unanswered with no AI journeys in progress. In a room with a 35 ms answer limit, the request was still in `choose` after 135 ms. With the map omitted it reached `melee`.

`advance` computes the answer and disconnect deadlines, then replaces them with `travellers(map)`, which can return infinity. The pending encounter also suppresses the turn timer. Nothing wakes the room until another event arrives. Take the minimum of the existing deadline and the travel time on both success and retry. Test an idle mapped room in [campaign-encounters.test.ts](test/campaign-encounters.test.ts).

### 2. An ally surrendering can bring a fallen leader back

[Melee settlement](scripts/campaign/world.ts#L948) · [surrender result](scripts/campaign/encounter.ts#L362) · `65c1825`, `48cec21`

Send two attackers into an AI household on a murder mission. Settle the melee with the leader fallen at two wounds and the ally surrendered. The history recorded `house-1-1` as fallen, yet the next attempt fielded that same character unwounded.

The `gaveUp` branch retries before applying anyone else's fate. Resolve deaths and carried wounds before deciding who can retry. End the attack if nobody eligible remains. Cover this pair of fates and a wounded survivor in [campaign-murder.test.ts](test/campaign-murder.test.ts) and [campaign-usurpation.test.ts](test/campaign-usurpation.test.ts).

### 3. Surrender during a duel's fall can prevent succession

[Native fall](native/duel_versus.c#L201) · [surrender handler](scripts/campaign/encounter.ts#L355) · [succession](scripts/campaign/world.ts#L614) · `2406209`, `0d5a8d2`

With seed 1, background 1 and a 120-skill AI against an idle human, the human reached four wounds at step 107. The native fall completed at step 112. Surrendering on the first four-wound worker status produced `surrendered` instead of `fell`. A challenge then applies the flight penalty and keeps the character alive.

Once either duellist has a fatal wound, let the worker finish before accepting an outcome. Preserve simultaneous falls. Exercise surrender from both seats during those final frames in [encounter.test.ts](test/encounter.test.ts).

## Medium priority

### 4. A helper commanding for an AI can lose troops left at home

[Rank conversion](scripts/campaign/world.ts#L407) · [loss settlement](scripts/campaign/world.ts#L969) · `468a5fd`

In the [five-player promotion fixture](test/campaign-promotion.test.ts#L148), release the defending lord and have his human samurai command a raid defense. With 12 troops he lent six. That rounded up to two lord-scale units. Losing both deducted ten troops, leaving two. The loan cap currently excludes commanders. Apply the cap to every lender regardless of command, and check both sides with loans indivisible by five.

### 5. A campaign can start a battle without displaying it

[Host startup](scripts/play-server.ts#L81) · [client frames](src/campaign/client.ts#L266) · [automatic readiness](scripts/campaign/room.ts#L221) · `48cec21`, `2dc48ba`

Give the dev server in [raid-smoke.ts](test/raid-smoke.ts#L12) a temporary `--game` folder containing only the seven [map files](scripts/campaign/map.ts#L88). Chrome reached battle phase `fight` with no battlefield and no visible Ready button. The host ignores the icon error for campaigns and the browser drops each frame. The deployment timer can still start combat. Validate the graphics when starting a campaign or block the battle with an actionable host error before the timer starts.

### 6. The campaign lock permits two writers

[Lock acquisition](scripts/campaign/save.ts#L19) · [release](scripts/campaign/save.ts#L100) · `2dc48ba`

Open the same temporary file twice with `openStore` in one process. Load both copies, save round one through the first and save the older copy through the second. The file went back to round zero. Closing the second store removed the first store's lock. The PID check admits the second owner. Stale lock replacement also uses a nonexclusive write. Require exclusive ownership through recovery and release. Test competing opens, stale recovery and a repeated close in [campaign-world.test.ts](test/campaign-world.test.ts).

### 7. Helping on the road can bypass the seasonal fight limit

[Road prompts and enrollment](scripts/campaign/world.ts#L238) · [limit](scripts/campaign/rules.ts#L403) · `630f786`

Leave a monk prompt pending after two fights, then accept a neighbor's request to fight thieves. After victory the monk was still available. Accepting it raised the count to four and the private view showed −1 remaining. Recheck the limit when accepting either type of fight and clear an obsolete prompt when the last slot is used. Cover both orders of acceptance in [campaign-encounters.test.ts](test/campaign-encounters.test.ts).

### 8. An unrelated challenge changes a kidnapper's ransom

[Ransom calculation](scripts/campaign/world.ts#L1114) · `242f971`

In Omi with seed 21, four human houses and all five stats at 60, have house 1 attempt to kidnap house 2's wife and surrender. It lost 15 land when the other two rested and 12 when house 3 challenged house 4. The kidnapping stayed action 1 with seed 207085647 in both runs.

`ransomed` reads the latest global action counter. Seed the payment from the kidnapping or rescue's own action and step. Compare the same outcome with and without concurrent activity in [campaign-hostages.test.ts](test/campaign-hostages.test.ts).

## Lower priority

### 9. An opponent pressing Ready clears the player's selection

[Battle.receive](src/battle/model.ts#L202) · `adad654`, `4b2d995`

Select red unit 1 during deployment and have blue toggle Ready. The selection went from one unit to none on receipt of the unchanged deployment frame. Clear selection on a new army or invalid unit, and preserve it across readiness updates. Add the assertion before deployment ends in [skirmish-smoke.ts](test/skirmish-smoke.ts).

### 10. The restart test can compare the spectator view with the saved household

[Restart assertion](test/campaign-smoke.ts#L87) · [reconnect sequence](src/campaign/home.ts#L599) · `2dc48ba`

The local test failed twice at line 88. A [spectator can see the same waiting text](src/campaign/home.ts#L325) while the client is reclaiming its household. A temporary driver observed `own` undefined at the original check, then `house-1` with the saved order. The full test passed after waiting for the household. Wait for the expected household ID before keeping the existing deep comparison.

## Coverage and verification

The ranges below include both endpoints. Checks ran on the integrated revision. The intermediate commits were not built separately.

| Commits | Count | Areas reviewed |
| --- | ---: | --- |
| `adad654` through `26fe407` | 5 | Skirmish simulation, input, deployment, LAN host and timing |
| `d12abda` through `ff23f97` | 5 | Plan, native duels and melees, standalone clients and workers |
| `2406209` through `479e8e2` | 9 | Encounter adapters, AI, battle losses, visibility, scenarios and launch instructions |
| `2dc48ba` through `3b0874e` | 7 | Persistence, private turns, challenges, castle, raid, murder and AI takeover |
| `3dab463` through `45a0506` | 4 | Concurrent rooms, map, privacy and expansion to 16 households |
| `8525759` through `430a59c` | 4 | Promotion decisions, rank conversion, office changes and ending |
| `7f919d1` through `b747876` | 5 | Family, heirs, hostages, rescues and negotiations |
| `a4395ba` through `194e927` | 6 | Neighboring provinces, return home, roadside encounters and cleanup |

- `npm run wasm` was up to date. `make -f native/Makefile test-field` and `npm run build` passed. `npm test` passed 275 tests with no skips.
- Chrome passed solo startup, skirmish, duel, melee, linked encounters, raid, both castle defense modes, neighboring households, promotion, family, hostage, bargain, murder, travel and roadside checks. Skirmishes, duels and melees also passed against the built preview.
- The campaign restart passed with separate profiles over loopback LAN. The unmodified local test failed as described in finding 10. Two physical computers and real network latency remain [playtest questions](PLAYTESTS.md).
- Additional checks used temporary saves, room and worker probes, scripted combat results and temporary browser drivers. They are separate from the 275 automated tests.
