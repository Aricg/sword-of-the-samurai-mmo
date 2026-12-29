# Sword of the Samurai MMO

![A campaign in Omi Province: the map with four samurai households, the player's skills and estate orders](docs/campaign.png)

## Run locally

Use Node.js 24 or later (`nvm use` reads `.nvmrc`), npm, Emscripten (`emcc`), Make and a C compiler. The build expects two local source snapshots alongside `package.json`, `OpenSamurai/source/` and `TacticalBlocksMk2/` (including `sim.ts`). Git ignores both directories. A fresh clone needs those snapshots before it can build.

The original *Sword of the Samurai* game files are available on the [Internet Archive](https://archive.org/search?query=title%3A%22Sword+of+the+Samurai%22). Extract them into `OpenSamurai-data/` at the repository root. Both servers load that folder by default. You can select another with `--game DIR`.

From the repository root, install the dependencies and build the game once on the host.

```sh
npm ci
npm run wasm
```

For solo play, run `npm run dev` to open [Career Choices](http://localhost:5173/?play&career). Use `npm run dev -- --no-game` to try the solo folder picker. Solo saves live in the browser's IndexedDB.

## Play with others

### Host a campaign on your LAN

Run the same multiplayer server as the VPS. This starts or resumes a local campaign named `friends`.

```sh
npm run lan -- --campaign friends
```

Leave the terminal open. Share the address on the last line, for example `http://192.168.1.42:5174/`. Everyone on the same Wi-Fi or wired LAN can open that link in a browser, enter a distinct player name and claim a household. The link opens the campaign directly. Only the host needs the game files.

The VPS runs the server on `127.0.0.1` behind Nginx. At home, the command above selects a private IPv4 address and listens on port `5174`. If it picks a VPN or the wrong adapter, specify your computer’s Wi-Fi or Ethernet address in place of the example IP.

```sh
npm run lan -- --campaign friends --host 192.168.1.42
```

**Keep the game on your LAN.** Anyone who can reach the server can join without a code. It uses plain HTTP and WebSocket. Allow TCP port `5174` only from your local network and leave router port forwarding off.

Press **Ctrl+C** to stop. Run the same command again to resume `campaigns/friends.json` on this computer. The VPS has its own separate save. To start another campaign, replace `friends` with a new name.

On macOS, `./app.sh start --lan --campaign friends --no-open` starts the server in the background. Use `./app.sh status --lan` to see the links and `./app.sh stop --lan` to stop it. Stop the LAN server before switching campaigns.

For the multiplayer mode picker, run `npm run lan` without a campaign name.

### Test multiplayer on one computer

Keep the development server on your own computer. Use a complete game folder and open two tabs at the address the server prints. Append the queries below. Static `dist/` files alone cannot host multiplayer.

| Mode | Host command | Pages |
| --- | --- | --- |
| Army skirmish | `npm run dev -- --no-open` | `?skirmish=red` and `?skirmish=blue` |
| Duel or melee | Same server | `?duel=red` and `?duel=blue`, or use `?melee=` with the same colors |
| Scripted encounter | `npm run dev -- --no-open --encounter castle` | `?encounter=aki` and `?encounter=bun` |
| Campaign | `npm run dev -- --no-open --campaign demo --province Omi --seed 7` | `?campaign` in each tab, with distinct player names |

On macOS, `./app.sh start --duel` opens both seats in Chrome. Substitute `--melee`, `--skirmish` or `--campaign demo`. Choose the campaign or [scripted encounter](scripts/campaign/scenarios.ts) when the server starts.

### Controls

- **Skirmish** — Choose a formation with the arrows and press Enter on both sides. Select units by number, click or box. Right-click or Ctrl-click to move or attack. S stops, F faces the front, minus strafes and Space pauses. R concedes. Use the wheel to zoom, Alt-drag to pan and V to cycle overlays.
- **Duel and melee** — Enter readies or pauses, arrows move and Space attacks or interacts. Shift or Backspace parries in a duel. In a melee, choose allies, rivals or directed guards. Tab changes the guard you control.
- **Campaign** — Claim a house to start the clock. Walk with arrows, WASD or a click. Esc interrupts the route. Press Enter at a gate to visit. Space on a border arrow changes province. Return home walks to your gate. Use the Family and Hostages tabs for details.

### Real-time campaign

You can play alone against AI households or share the province with other players. Each season lasts 48 seconds at 1×. Estate effort sliders set how much of each task's full gain arrives at the end of a season: 100% earns all of it, 50% half, and leftover fractions carry over. Any player with a house can pause or set the shared speed to 1×, 2× or 4×. While anyone fights or has an answer to give, the clock runs at no more than 1× and everyone else plays on. Whoever is fighting gets no estate work done meanwhile. The calendar pauses when the last player leaves. Answer deadlines use real seconds.

A season waits in one case: a player attacks the house of another player who is in a different fight. The page tells the attacker whom he waits for. Any other order for somebody who is fighting is tried again at the next season’s end.

In **Orders**, divide 100% of your effort between recruiting, practicing kenjutsu and drilling. Full effort completes a task in one season. Half effort takes two. Each task repeats until it reaches its limit. **Balance** divides effort evenly among tasks that can still improve.

On your first step from home, choose how to travel on the map. Press **1** to go alone, **2** to travel in disguise or **3** to lead your troops. **Esc** cancels the trip before you leave. In roadside fights you gain or lose full honor alone, none in disguise and half with troops. Visits and border crossings keep your choice until you return home.

If you enter your lord's castle in disguise, **Orders** also offers to assassinate him. If he dies, his highest-ranked samurai succeeds him. If you fall, surrender or flee, it costs your life.

A fight in the province shows as a red **⚔** on the map, and a click walks you there. On arrival you choose a side, or stay out of it. For a battle set out at the head of your troops: your men march in from the edge of the field, and you can command every unit on your side. In a melee you come in at the bottom of the screen, or at the door of a castle, if there is still room for a second samurai. A duel shows as a grey ⚔, and nobody else can enter it.

The clock keeps running when you travel. All three tasks stop as soon as you leave home and resume from the same progress once you enter your own estate or castle. If you disconnect while others keep playing, your household keeps its location and allocation.

**Raise taxes** or **Give land to the peasants** takes effect immediately, once per season between them. Other orders such as a challenge or raid take effect at season’s end. Select a pending order again to withdraw it.

The host saves campaigns in `campaigns/NAME.json`. Resume with the same name and omit the initial province and seed. Rejoin from the same browser profile and server address with your player name. Closing a tab keeps your household. Giving it up makes it available to others.

## Development

Run `npm run wasm` after native edits, `npm test` for automated tests, `make -f native/Makefile test-field` for native battle checks, and `npm run build` for TypeScript and Vite. Browser smoke tests use installed Google Chrome.

See the [task-specific skills](AGENTS.md), [promotion rules](PROMOTION_DECISIONS.md#the-decision) and [playtest questions](PLAYTESTS.md).

## License

This repository uses two licenses:

- **`native/` and the build output** are under GPLv3 or later, as is the OpenSamurai code they patch and compile. Build output covers the generated `opensamurai.mjs` and `.wasm` files and any `dist/` that includes them. See [native/LICENSE](native/LICENSE).
- **Everything else** is under the [BSD 2-Clause License](LICENSE). Anyone can use, change or redistribute it, including in closed or commercial projects. Keep the copyright notice.

Neither license covers the original *Sword of the Samurai* game. Its code, data, graphics, sound and names belong to its rights holders, and none of its files are in this repository. The screenshot above shows some of its artwork, which the licenses do not cover either.
