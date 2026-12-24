---
name: samurai-hosting
description: Change OpenSamurai launch options, Vite dev or preview, trusted LAN hosting, invitations, WebSocket routing and join behavior. Also for deploying to the friends' server and finding out why a fight was slow or stuttered (its log and load records).
---

# Host a game

- For a launch flag, follow `app.sh` → `scripts/dev.ts` or `scripts/lan.ts`. The launcher reuses a running server for standalone seats. Campaign and scenario names are chosen at startup. Check `./app.sh status` before assuming a new flag took effect. Put `--lan` immediately after the action.
- For a new mode, pair the URL parser in `src/start.ts` with `src/lan.ts` and the join form in `index.html`. LAN replaces the entry point at build time. Update printed links and the launcher's parsing together. Use the query for mode/seat. There is no join code; a bare LAN link lands in what `scripts/lan.ts` passes as `LAN_LANDING`.
- `vite.config.ts` attaches `scripts/play-server.ts` in dev and preview. `attachPlay` owns upgrade routing, origin checks, input budgets, heartbeat and cleanup. A room validates the first message, returns a seat or refusal, then owns receive/leave. Import socket paths from the matching client protocol.
- LAN builds in memory on startup with an explicit file list. Keep `scripts/game-folder-plugin.ts`, development routes, local snapshots and campaign saves off that listener. A guest receives rendered output and selected assets. Restart the test host after editing its bundle.

## Verify

Run `npm run build` then `node --import tsx test/skirmish-smoke.ts --built` for preview. `node --import tsx test/campaign-smoke.ts --lan` starts its own loopback server with temporary saves and separate Chrome profiles. For standalone LAN checks start `npm run lan -- --host 127.0.0.1` on a free port and pass the complete quoted Red link to `node --import tsx test/fight-smoke.ts --lan 'RED_DUEL_URL'`. Use empty test seats. These drivers play a real match.

## Deploy to the friends' server

Every code update ends with a deploy: commit, `git push origin main`, then pull on the VPS and restart. The server runs `scripts/lan.ts --campaign friends` as systemd unit `samurai` from `/opt/samurai/app`. Nginx serves it only as `samurai.test`.

```sh
ssh root@64.177.60.182 'cd /opt/samurai/app && sudo -u samurai git pull --ff-only && sudo -u samurai env HOME=/opt/samurai npm ci --no-audit --no-fund && systemctl restart samurai && sleep 40 && journalctl -u samurai -n 1 -o cat'
```

Then verify. It must print the new commit and `active`:

```sh
ssh root@64.177.60.182 'cd /opt/samurai/app && sudo -u samurai git log -1 --oneline && systemctl is-active samurai'
```

Run `git` as `samurai` on the VPS: as root it fails with "dubious ownership". Tell the user the deployed hash. The deploy's last line prints how to join; friends open `http://samurai.test/` and land in the campaign. After native changes, rsync the rebuilt `src/generated/opensamurai.mjs` and `.wasm` to `/opt/samurai/app/src/generated/` before restarting, because they are gitignored. Leave `/opt/samurai/app/campaigns/` alone. It holds the live saves.

## Find out why a fight was slow

Every fight of 3 seconds or more leaves one line in the server's log (`scripts/fight-watch.ts`): how busy the processor was, how long the program and the host thread stalled, and each player's screens and ping. Ping is the time to that player and back, so a high one with an idle processor is the network.

```sh
ssh root@64.177.60.182 "journalctl -u samurai -g '^Watched' -n 20 -o short-iso"
```

`sar` on the VPS records the processor, memory and swap each minute: `sar -u`, `sar -W` for today, `-f /var/log/sysstat/saDD` for another day.
