---
name: samurai-travel
description: Change OpenSamurai province maps, gates, terrain, walking, routes, interprovince travel, Return home or road encounters.
---

# Change travel or a roadside meeting

- For a click, key or animation start in `src/campaign/overworld.ts`. For movement rules use `src/campaign/travel.ts`. Cells are row × 20 + column on a 320×200 picture. Reuse `canStep`, `duration`, `route` and `ferry` for player and AI paths. A gate can occupy multiple cells. `seatOf` gives the preferred one.
- Host art starts in `native/travel.c`, which includes RP's own map routines. `scripts/campaign/map.ts` transposes the grid, builds variants for one to four castles and pairs border arrows with exits. Province order in `scripts/campaign/provinces.ts` is significant. `atlas` caches foreign maps with empty gates and a route toward home.
- `scripts/campaign/campaign-room.ts` checks the planning round, previous cell and step timing. It rechecks a trip after loading a new map. In `scripts/campaign/world.ts`, trace `walk`, `travel`, `arrive` and `offered`. A private route lives in the browser. A saved walk records position. Only an AI trip needs a destination. Check reload abroad and the reciprocal exit.
- For roadside events follow `roam` → `face` → `help` → `nextMeeting` → `settleMeeting`. Terrain rolls and caps are in `scripts/campaign/rules.ts`. A road encounter can exist during planning. Exercise a silent helper with a map loaded, a helper already facing a foe, the final seasonal fight, and the return to planning. Rivals use `meet` and a challenge order instead. A fight keeps its cell (`spot`); a deed or campaign for the lord gets one from `field`, a few steps from his castle.

## Verify

Run `node --import tsx --test test/campaign-travel.test.ts test/campaign-encounters.test.ts test/campaign-room.test.ts`. The 48-map check needs RP data. For Chrome run `node --import tsx test/travel-smoke.ts` or `node --import tsx test/road-smoke.ts`.
