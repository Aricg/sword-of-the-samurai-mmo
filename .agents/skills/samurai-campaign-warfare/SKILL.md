---
name: samurai-campaign-warfare
description: Change OpenSamurai campaign challenges, raids, assassinations, castle usurpation, side choices, troop loans or war outcomes.
---

# Change a campaign conflict

Start in `scripts/campaign/world.ts` at the relevant functions. Use `src/campaign/world.ts` for the corresponding saved affair and visible fields.

- Challenges go through `insult`, `answer`, `nextDuel` and `concludeDuel`. Exercise refusal, withdrawal, death and debt cancellation. Check whether the challenger's return home changes a later order.
- For side choices trace `march` → `mayHelp` / `unasked` → `stand` → `muster`. A guest's eligibility for a night attack is fixed at the start. Check late arrivals, absent owners, private responses and the choice to stay away. The public projection in `view` and the request's `secret` flag protect different views.
- `nextStep` casts the current battle, melee or duel. A raid ends at the battle. A castle attack can go through all three. Preserve the required lord, the surviving leader and carried wounds when the controller changes. A guard director and an in-person defender risk different things.
- Apply outcomes in `settleStep` and the appropriate `endRaid`, `settleMurder`, `fail` or `reignEnds`. Inspect `decideStep` for the corresponding unseen fight. Verify force owners against `lent`, `menIn` and `menLost`, including a lender who commands. Check simultaneous death and surrender before retrying.
- An usurpation can change offices across the province. Check `reserved` and `touches` before allowing other actions alongside it.

## Verify

Run `node --import tsx --test test/campaign-challenge.test.ts test/campaign-raid.test.ts test/campaign-murder.test.ts test/campaign-usurpation.test.ts`. For browser behavior use `node --import tsx test/usurpation-smoke.ts` with and without `--person`, or the matching `test/raid-smoke.ts` or `test/murder-smoke.ts`. Test a duplicate result and a restart between steps.
