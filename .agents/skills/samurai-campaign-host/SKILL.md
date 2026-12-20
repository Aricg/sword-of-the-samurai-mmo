---
name: samurai-campaign-host
description: Change OpenSamurai persistent campaign hosting, claims, reconnects, saves, deadlines, concurrent fight scheduling and recovery.
---

# Change a persistent campaign room

- Startup is `chosenCampaign` in `scripts/play-server.ts`. Follow `campaignFile` and `openStore` in `scripts/campaign/save.ts` for locks, migrations and replacement of the JSON file. Use a temporary `OPENSAMURAI_CAMPAIGNS` directory in tests. Keep existing saves readable, migrate missing fields before use, and test reopening and simultaneous writers.
- In `scripts/campaign/campaign-room.ts`, pair `validCampaignMessage` with the relevant `receive` branch. Check player identity and planning round or action ID again after asynchronous work. `commit` changes a clone, saves it, then installs it. Returning false skips the write. Compare the published view to the last saved copy on errors.
- `advance` schedules turns, answers, absent players and map movement. Combine deadlines using the earliest pending time. Exercise an idle mapped room with no further messages, and an empty room. Use short injected `Times` in tests.
- `fight` tracks each action separately. Queue excess fights, save the attempt before play, settle once before publication and retire rooms when their readers leave. `/campaign/1` and `/campaign/1/fight` are separate connections. Check disconnects on each, replacement tabs and re-entry after a host restart.
- The browser stores the return credential in `src/campaign/home.ts`. The host saves its hash. Keep the credential and other players' orders out of campaign views and logs.

## Verify

Run `node --import tsx --test test/campaign-room.test.ts test/campaign-affairs.test.ts test/campaign-world.test.ts` and `node --import tsx test/campaign-smoke.ts --lan`. For capacity work `node --import tsx scripts/measure-fights.ts` measures local duels and battles with simulated connections. Real network delay needs a separate playtest.
