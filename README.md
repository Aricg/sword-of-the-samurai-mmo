# Sword of the Samurai MMO

## Run locally

Use Node.js, npm, Emscripten (`emcc`), Make and a C compiler. The build expects two local source snapshots alongside `package.json`, `OpenSamurai/source/` and `TacticalBlocksMk2/` (including `sim.ts`). Git ignores both directories. A fresh clone needs those snapshots before it can build.

The original *Sword of the Samurai* game files are available on the [Internet Archive](https://archive.org/search?query=title%3A%22Sword+of+the+Samurai%22). Extract them into `OpenSamurai-data/` at the repository root. The dev server loads that folder by default. You can select another with `--game DIR`.

```sh
npm ci
npm run wasm
npm run dev
```

The dev server opens [Career Choices](http://localhost:5173/?play&career). Use `npm run dev -- --no-game` to try the solo folder picker. Solo saves live in the browser's IndexedDB.

## Play with others

Use a complete game folder on the host. For local play, open two tabs at the address the server prints and append the queries below.

| Mode | Host command | Pages |
| --- | --- | --- |
| Army skirmish | `npm run dev -- --no-open` | `?skirmish=red` and `?skirmish=blue` |
| Duel or melee | Same server | `?duel=red` and `?duel=blue`, or use `?melee=` with the same colors |
| Scripted encounter | `npm run dev -- --no-open --encounter castle` | `?encounter=aki` and `?encounter=bun` |
| Campaign | `npm run dev -- --no-open --campaign friends --province Omi --seed 7` | `?campaign` in each tab, with distinct player names |

On a trusted local network, run `npm run lan` or `npm run lan -- --campaign friends`. Share the printed link: there is no join code, so anyone who can reach the address can play, and a bare link lands in the campaign when one is running. Guests need only a browser. The LAN host uses plain HTTP and WebSocket and binds to a private IPv4 address on port 5174 by default. Keep the development server local. Static `dist/` files alone cannot host multiplayer.

On macOS, `./app.sh start --duel` opens both seats in Chrome. Substitute `--melee`, `--skirmish` or `--campaign friends`. Put `--lan` immediately after `start`, `status` or `stop` to manage the LAN server. Choose the campaign or [scripted encounter](scripts/campaign/scenarios.ts) when the server starts.

### Controls

- **Skirmish** — Choose a formation with the arrows and press Enter on both sides. Select units by number, click or box. Right-click or Ctrl-click to move or attack. S stops, F faces the front, minus strafes and Space pauses. R concedes. Use the wheel to zoom, Alt-drag to pan and V to cycle overlays.
- **Duel and melee** — Enter readies or pauses, arrows move and Space attacks or interacts. Shift or Backspace parries in a duel. In a melee, choose allies, rivals or directed guards. Tab changes the guard you control.
- **Campaign** — Claim a house to start the clock. Walk with arrows, WASD or a click. Esc interrupts the route. Press Enter at a gate to visit. Space on a border arrow changes province. Return home walks to your gate. Use the Family and Hostages tabs for details.

### Real-time campaign

You can play alone against AI households or share the province with other players. Each season lasts 48 seconds at 1×. Estate effort sliders set how much of each task's full gain arrives at the end of a season: 100% earns all of it, 50% half, and leftover fractions carry over. Any player with a house can pause or set the shared speed to 1×, 2× or 4×. The calendar pauses during fights and their decisions, and when the last player leaves. Answer deadlines still use real seconds.

In **Orders**, divide 100% of your effort between recruiting, practicing kenjutsu and drilling. Full effort completes a task in one season. Half effort takes two. Each task repeats until it reaches its limit. **Balance** divides effort evenly among tasks that can still improve.

On your first step from home, choose how to travel on the map. Press **1** to go alone, **2** to travel in disguise or **3** to lead your troops. **Esc** cancels the trip before you leave. In roadside fights you gain or lose full honor alone, none in disguise and half with troops. Visits and border crossings keep your choice until you return home.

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

Neither license covers the original *Sword of the Samurai* game. Its code, data, graphics, sound and names belong to its rights holders, and none of them are in this repository.
