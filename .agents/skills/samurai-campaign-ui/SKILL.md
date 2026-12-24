---
name: samurai-campaign-ui
description: Change OpenSamurai's campaign page, orders, news, tabs, responsive layout, join screen, status text or transition into and out of fights.
---

# Change the campaign page

- Start with `src/campaign/home.ts`. Its `el` helper adds the `campaign-` prefix to IDs in `index.html`. Layout and breakpoints are in `src/campaign/home.css`. Map controls and animated positions are in `src/campaign/overworld.ts`. RP's window pictures replace the map for a meeting on the road or fresh news (`scene` and `windowOf` in `home.ts`). The host extracts them once with `scripts/campaign/art.ts` (`shownWindows`): add a window there before using it.
- For an order, inspect `choices` → `choose` → `render`. The same rows drive numbered keys, button values and disabled states. Preserve the selected order's undo path if a target moves. Keep focus and click targets stable across unrelated map updates. Tabs handle arrow keys before map navigation.
- For a missing field check the viewer's `CampaignView` in `src/campaign/world.ts` and `view` in `scripts/campaign/world.ts`. Use the host's options and previews. Render player names as text. `told` formats news, `status` and `progress` describe the current and simultaneous affairs. `marks` puts every fight with an `at` on the map as a button that walks there. `own.asked` (`late` once it is under way) and `own.joins` ask on arrival, `own.barred` tells why not, and `clock.held` why the season cannot end. Test a spectator, a participant and an unrelated household.
- `remember` stores the player name in the URL. Reconnect starts with a public state before the private household arrives. Wait for `own.household` when asserting restored orders. A spectator can see the same waiting text. `goAndFight` opens a second socket via `joinEncounter` in `src/campaign/client.ts`. `comeBack` aborts that visit. Scope new listeners to the visit and check held keys and focus after returning.

## Verify

Run `npm run build` and `node --import tsx test/campaign-smoke.ts` for shared local tabs or add `--lan` for separate profiles. Inspect `openSamurai.campaign()` and `openSamurai.encounter()` in the driver. Check the narrow screenshot in `test/generated/shots/` and test both keyboard and pointer input.
