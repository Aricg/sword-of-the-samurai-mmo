---
name: samurai-campaign-turns
description: Change OpenSamurai seasonal orders, training, economy, rival decisions, rank calculations, action availability or turn resolution.
---

# Change a turn or campaign rule

- `src/campaign/world.ts` contains shared types. `scripts/campaign/world.ts` changes authoritative state. Start at `offered` for what the page can submit, `open` for eligibility, `act` for actual effects and `view` for previews. Validate new wire forms in `scripts/campaign/campaign-room.ts`. Keep target checks and cost previews consistent if the target moves or changes hands.
- Put independent math in `scripts/campaign/rules.ts`. For a home action trace `perform`, `foresee`, `likings` and `decide`. For rank follow `score`, `assess` and the caller's `tiesOf`. `steward` chooses for both unclaimed and late players. Only the former initiate hostile deeds. Use the existing seeded streams and preserve integer rounding.
- `planning` can be one season ahead of `world.round`. `resolve` freezes orders into `resolving` and rotates the first household. `next` uses `touches` and `reserved` to keep a turn away from whoever is in a fight. The season does not wait for fights: `pass` advances time beside them, a player's order for somebody busy goes into `world.delayed` and comes first at the next season's end, and the AI thinks again. Only `heldBy` keeps a round in `resolving` (`due` tells when it can go on): a player attacks the house (`attacks`) of a player who is in another fight, or a reign ends with the round. `reserved` keeps new affairs from beginning and `engaged` (`busy`) keeps people from walking and working. For a new target or side effect include every affected household.
- `pace` caps the shared clock at 1× while any affair is open, and `elapse` does no estate work for whoever is in one.
- The lord's requests (the Lord tab) are rolled in `petition` at the round's end and taken up by the `deed` and `campaign` orders at his castle. `serve` makes a road-encounter affair with a `quest`, fought through `nextQuest` and settled once in `settleQuest`. The AI chooses one in `steward` (`takesUp`). A campaign takes in everyone whose turn this season is a campaign at the same court (`meant`); a player leads before an AI, then the lord's favourite. `decideQuest` settles it by dice when only the AI fights.
- Send player-visible effects through `tell` and `view`. Add a typed news variant, order label and preview in `src/campaign/home.ts` as needed. Compare what the actor, target and unrelated observer see.

## Verify

Run `node --import tsx --test test/campaign-rules.test.ts test/campaign-world.test.ts test/campaign-affairs.test.ts`. For original RP comparisons use `test/rp-oracle.c` and `make -f native/Makefile build/rp/oracle`. The comparison tests need the reference source and game data. Check for skips. Test a seeded round with one action delayed by a fight.
