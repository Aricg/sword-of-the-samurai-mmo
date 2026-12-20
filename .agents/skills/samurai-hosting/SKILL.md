---
name: samurai-hosting
description: Change OpenSamurai launch options, Vite dev or preview, trusted LAN hosting, invitations, WebSocket routing and join behavior.
---

# Host a game

- For a launch flag, follow `app.sh` → `scripts/dev.ts` or `scripts/lan.ts`. The launcher reuses a running server for standalone seats. Campaign and scenario names are chosen at startup. Check `./app.sh status` before assuming a new flag took effect. Put `--lan` immediately after the action.
- For a new mode, pair the URL parser in `src/start.ts` with `src/lan.ts` and the join form in `index.html`. LAN replaces the entry point at build time. Update printed links and the launcher's parsing together. Use the query for mode/seat and the fragment for the code.
- `vite.config.ts` attaches `scripts/play-server.ts` in dev and preview. `attachPlay` owns upgrade routing, origin and join checks, input budgets, heartbeat and cleanup. A room validates the first message, returns a seat or refusal, then owns receive/leave. Import socket paths from the matching client protocol.
- LAN builds in memory on startup with an explicit file list. Keep `scripts/game-folder-plugin.ts`, development routes, local snapshots and campaign saves off that listener. A guest receives rendered output and selected assets. Restart the test host after editing its bundle.

## Verify

Run `npm run build` then `node --import tsx test/skirmish-smoke.ts --built` for preview. `node --import tsx test/campaign-smoke.ts --lan` starts its own loopback server with temporary saves and separate Chrome profiles. For standalone LAN checks start `npm run lan -- --host 127.0.0.1` on a free port and pass the complete quoted Red link to `node --import tsx test/fight-smoke.ts --lan 'RED_DUEL_URL'`. Use empty test seats. These drivers play a real match.
