---
name: samurai-promotion
description: Change OpenSamurai player expansion, offices, lord succession, promotion, rank scaling or the daimyo ending.
---

# Change who rules a province

- Read the decision section of `PROMOTION_DECISIONS.md` for the current design. In `scripts/campaign/world.ts`, start at `openTo` and `extend` for arrivals. The selection screen previews an expanded copy. Only `claim` should install the chosen expansion. Test the fifth, ninth and sixteenth players and a late join after promotion.
- A player controls a household. A household has a current character. An office names its holder, seat and superior office. A holding has a gate. Several homes can share a gate, and a household ID like `lord` can later refer to a vassal. Use `officeOf`, `lordOf`, `homeOf` and `gateOf` instead of deriving roles from IDs.
- Follow `pass` for a natural succession or `reignEnds` for conquest. `ascend` redistributes the province when a player first rises. `replace` exchanges two offices. `settleIn` resets travel and orders. `forget` reconciles favor and hostages. Check every active character has a valid location after a change.
- In `scripts/campaign/rules.ts`, `promoted` and `fromBelow` convert standing. For mixed-rank warfare follow `measured`, `scaleOf`, `menIn` and `menLost` in the host world. At the ending compare `world.victor`, visible ranks, news and the orders still offered.

## Verify

Run `node --import tsx --test test/campaign-neighbours.test.ts test/campaign-promotion.test.ts`. Reuse the `sound` fixture checks after a transition. For Chrome run `node --import tsx test/neighbour-smoke.ts` or `node --import tsx test/promotion-smoke.ts`.
