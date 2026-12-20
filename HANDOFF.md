# OpenSamurai browser port: handoff

The reconstructed C game (`OpenSamurai/source`, unchanged) is compiled to WebAssembly with Emscripten and runs in a TypeScript + Vite page. The page draws on a Canvas 2D at 320×200, switching to 640×400 during enhanced battles. This is the same stack as TacticalBlocks Mk2. The player picks their game folder once. Its files and the saved games stay in IndexedDB.

**Working and checked** in headless Chrome against `OpenSamurai-data`:

- the credits and "Career Choices"
- New Game → the province map
- entering the duel (Kenjutsu Training), the melee (Ishiyama outpost, planar EGA) and the battle (Skirmish) from Career Choices
- keyboard input, at about 70 frames a second
- Tandy sound samples: produced at the same point (around frame 539) and in about the same amount as the native reference

## Multiplayer skirmishes

### Play across the local network

1. On the host Mac, run `./app.sh start --lan`. It opens Red and Blue in two new Chrome windows and prints both links and a join code. Add `--no-open` to print the links without opening a browser.
2. On the other computer, open the full Blue link, including the code after `#`. Alternatively, open the printed base address and enter the code after Red joins. The guest needs only a browser. Both computers must be able to reach each other on the same network.
3. Choose formations and press **Ready** or Enter on both computers. Both armies start defensively, so give them orders to engage.
4. Keep the host awake. Run `./app.sh status --lan` to see the links again and `./app.sh stop --lan` to stop hosting. Restarting generates a new code.

Use a trusted network. Traffic is plain HTTP and WebSocket. Anyone with the code can claim a vacant seat. The host binds to a private IPv4 address on TCP port 5174. If the host has multiple network interfaces, pass `--host IP` with the desired local address. Use `--port N` to change the port and `--game DIR` to choose a folder other than `OpenSamurai-data`. Allow incoming connections to Node on the host's private network if prompted. Guest Wi-Fi may isolate devices.

For a foreground server use `npm run lan` and stop it with Ctrl-C. Pass options after `--`. Run `npm ci` and `npm run wasm` on a fresh checkout. The LAN server builds its client in memory on startup. Restart it to pick up code changes.

### Play in two tabs

Run `./app.sh start --skirmish` to open Red and Blue in two Chrome windows, or open [Multiplayer skirmish](http://localhost:5173/?skirmish) on the local dev server. Click **Open Blue in a new tab**. The dev and LAN servers host separate matches. The dev and Vite preview browsers use their own local game data. A static copy of `dist` needs a matching WebSocket server for multiplayer.

### Duels

Run `./app.sh start --duel`, or `./app.sh start --lan --duel` for the network, to open both fighters in Chrome. The LAN server always hosts both modes: `?duel=red` and `?duel=blue` links are printed beside the skirmish ones, and the join form has a mode list. Red is the fighter at the bottom, Blue the one at the top. Arrows move by the directions of the screen, Space with a direction cuts, Shift or Backspace guards, Enter readies, pauses and resumes. Switching windows lets go of every key. A lost connection pauses the fight until someone resumes it. Duels are silent.

- `scripts/play-server.ts` is the only upgrade handler. It routes `/skirmish` and the versioned `/play/1` to a room (`skirmish-server.ts`, `fight-room.ts`) and checks origin, code, heartbeat, size and rate.
- `scripts/fight-worker.mjs` runs one WASM instance per duel or melee through `fight-engine.mjs`. Its clock stops while paused. It sends changed screens as palette indices, and a slow client skips to the latest.
- `native/duel.patch` and `native/duel_versus.c` (`/VERSUS=background`) replace the two fighters' turns in `1000:0594`. Everything else, including the AI duel, is the original code. Deliberate differences from the original: both fighters step before blows land, chance settles simultaneous blows, both start 30 pixels from their own retreat line, and overlapping bodies separate evenly.
- `test/duel.test.ts` checks the rules on a clock that never waits. `test/fight-smoke.ts [--built | --lan RED_DUEL_URL]` checks a duel and melees in two pages and prints the key-to-screen delay (about 120 ms) and bandwidth (about 27 KB/s a player).

### Melees

Run `./app.sh start --melee`, or `./app.sh start --lan --melee`, or open `?melee=red` and `?melee=blue`. Either player sets the options in the lobby:

- **Play: Together.** Two samurai start side by side. Enemies go for whoever is nearer. Your blades and arrows hurt your ally. If one falls, the other goes on. Either one taking the stairs brings the other along. Either one walking out ends it.
- **Play: Against each other.** In a castle the owner sits in his room until his player moves, and the intruder starts at the door. The guards serve the owner. In *Night attack at home* the owner wakes among his dead guards and the attackers serve the intruder. In the open the two start far apart and bandits attack both. **Guards and bandits: No** leaves the two alone. Stairs are shut, so both stay on one floor.
- **Play: Samurai vs guards.** The second player directs one alerted guard at a time, under a yellow mark, and Tab takes another. Until a guard is on the samurai's track he only watches, which in a stealth mission was 55 to 100% of the time.

Each player has his own screen around his own samurai, in his own colour. An intruder sees only where he has been. Enemies are not told each other's wounds. The second wound fells. Melees are silent.

How it works, in `native/melee_versus.c` (`/MELEE=mission /PLAY=0-2 /LEVEL /ALONE /BLUE`) over `native/melee.patch`:

- The program knows one samurai, entity 0. The second lives in enemy slot 1. For his turn (`1000:1230`) the two records change places and the original player's code runs for him. An enemy who is after him takes his turn with the same exchange. When the program's own samurai falls, the survivor takes his place for good.
- Anything new that the program keeps per entity, or for its player alone, belongs in `records8`, `records16`, `arrows16` or `own`. A missing one shows up as one player's state leaking into the other's.
- The screens come from the program's off-screen page 2, which always holds the whole 320×400 map. `scripts/melee-screens.ts` cuts out each player's part and hides what he does not know. The worker's map and actor list tell of hidden people and are never sent to a client.
- `src/fight/protocol.ts` lists the places, the options and which side plays which role.
- `test/melee.test.ts` and `test/melee-guards.test.ts` run the native melee on a clock that never waits.

Known limits: the blood trail follows slots, so it may jump when a survivor takes over. Melees have not been tried between two real computers.

### Campaign encounters

The campaign's fights (milestone 3A): a host asks for each one and gets every character's result. The [campaign](#campaign) asks for its duels itself. The other fights are played from a script for now. Run `./app.sh start --encounter NAME`, with `--lan` for the network, or `npm run dev -- --encounter NAME` and open `?encounter=aki` and `?encounter=bun`. Stop a running server first, because the encounter is chosen when it starts. Once everybody has left, it starts over.

| Name | What happens |
| --- | --- |
| `challenge` | Aki and Bun duel |
| `guards` | Aki enters a castle, Bun directs its guards |
| `rivals` | Aki enters Bun's castle |
| `defender` | Aki enters a castle, Bun defends its lord with his own sword |
| `battle` | Aki's army marches on Bun's |
| `castle` | Both enter a castle, and one of them fights its lord with the wounds he has |
| `usurpation` | A battle with Aki in command of Bun's men too, then `castle` |

- `scripts/campaign/room.ts` is the room, at `/encounter/1`. `play(request)` resolves with the result once the fight is over. It seats each human of the request by player name, waits until they are ready, checks every control with the ledger and pauses when one is lost. If the fight breaks down, `play` rejects and the host can ask for the same step as the next attempt. There is no rematch, and clients are never told the seed or the skills.
- `src/campaign/client.ts` is the page for all three kinds of fight. It stays open from step to step. Whoever has no part in a step is told only its outcome. It shares the keys and help with the standalone fights through `src/fight/pad.ts`.
- `test/encounter-room.test.ts` checks the room with fake connections. `test/encounter-smoke.ts [--lan AKI_URL]` checks the page in Chrome. `--lan` needs a server started with a duel or melee.

- `src/campaign/encounter.ts` has the request (participants by household and character, side, part, controller, seed), the result (each character's fate and wounds, apart from the mission's outcome) and `EncounterLedger`, which lets one step run at a time and refuses stale controls and duplicate results.
- `scripts/campaign/encounter.ts`: `plan()` seats the characters in the native roles and refuses what the programs cannot play, `start()` runs the request in `fight-worker.mjs`, and `duelResult()` and `meleeResult()` translate the ending. The shared block's `won` and `fell` never decide a character's fate. Both are set when role 1 falls to an unharmed role 0.
- **A lord's defender** (`/DEFENDED`, the part `defender`) is an enemy samurai in a castle whose mission stays the intruder's: the stairs, the lord and the duel he asks for are the original's. The program knows one floor at a time, so the defender cannot take the stairs. He begins at those up, and when the intruder changes floors he falls back ahead of him: to the next stairs, to the lord's room or, if the intruder comes down again, to the way out. The guards are his. They are alarmed by what he sees only if he sees the intruder. If he falls, the intruder goes on and he watches. `test/encounter-defender.test.ts` covers it.
- `native/duel_versus.c` has the original opponent's decisions for either seat (`/AI0=skill,bias,seed`, `/AI1=`). Each AI has its own random stream, seeded by character, and `/TURNED` mirrors the coin toss for simultaneous blows, so that swapping seats changes nothing for the characters. It has not been compared step by step with the solo duel.
- Battles: `scripts/campaign/battle.ts` deploys and steps the native battle (`encounter_start` in `native/fieldwork.c`). It shares `scripts/battle-engine.ts` with the skirmish room and needs no game files. The attacker has native seat 0 (red, at the bottom) whatever the order of the request, and `swap` puts him on top. Each side has one commander, human or AI, and any number of allies who lend troops. Commanders choose among their role's three formations, ready up, give orders and can withdraw over their own edge (R). `start()` shows each human commander his own view only, without the enemy's generalship or size, and an ally that of his commander.
- Both generalships count as given and difficulty changes nothing (native types 4, 5, 8 and 9). Losses are shared between the households in proportion to their troops. Men who left the field are not lost. RP's own conversion (`23BB:00BA`) divides the losses by the army scale a second time instead of multiplying them back, so it is not used.
- The native ranks stop after their opening routes, and most battles without a player never ended. An attacking AI now presses on after 64 steps without a loss (`attacks` in `src/battle/enemy.ts`, off in single player). A battle in which nobody falls for 1200 steps, over three minutes, ends undecided.
- With two commanders both sides strike at once on meeting. The original gives red the first blow, which won red about 60% of even battles. This also applies to the LAN skirmishes.
- `test/encounter*.test.ts` run scripted requests.

#### The AI's samurai

`native/melee_ai.c` presses a samurai's buttons in either role (`/SAMURAI0=seed`, `/SAMURAI1=seed`, or `ai` in `MeleeSetup`). `controls()` in `native/melee_versus.c` asks it instead of the player and tells it only what that player's screen shows: the cells he knows and who is in sight. Each has his own random stream, seeded by character.

- He finds his way over the floor's tiles, doors included, and never through cells he does not know. He goes to the nearest unknown room, but takes the stairs up first once he has found them.
- He shoots when lined up at a distance, steps in to strike and backs off until he can strike again. He holds back when his ally is in the line.
- On a mission he goes to the lord or the object, or clears the place, then leaves. Within a few steps of the lord, the stairs or the door he no longer stops to fight.
- He gives a castle mission up after 90 seconds without anything new, or six minutes in all, counted from when he took over if he goes on for a player (`taken()` in `runMelee`, `standIn()` in `scripts/campaign/encounter.ts`). Two enemies in the open cannot leave.
- With a person he follows, and leaves the stairs and the door to him. Of two AIs one leads. They change over when the other stands in the way, because a corridor is too narrow to pass.
- Without `onMeleeFrame` the program skips painting the screens, which makes tests faster.
- `test/melee-ai.test.ts` covers missions, `test/melee-ai-rivals.test.ts` two enemies, `test/encounter-takeover.test.ts` an AI who goes on for a player, in battles too.

### Campaign

Samurai households who train, walk the province, trade insults, duel (milestone 3C), raid, murder and kidnap from each other and fight over the lord's castle (the first parts of 4A). There are four under one lord. The fifth player brings a neighbouring lord with four more, up to 16 households under four lords. Run `./app.sh start --campaign NAME`, with `--lan` for the network, or `npm run dev -- --campaign NAME` and open `?campaign`. `--province Izu` and `--seed 12` choose how a new campaign begins. The same name goes on with it later, from `campaigns/NAME.json`. Stop a running server first, because the campaign is chosen when it starts. The map and fights use the host's game files. Build with `npm run wasm` after updating the native adapter. A development host started with `--no-game` keeps the old ride menu. A save with travellers on the road needs the game folder.

- **Playing.** Enter a name and choose a household. The yellow arrow marks your samurai. At home, use keys 1–6 to recruit, practise kenjutsu, drill, give land, raise rents or do nothing. Select an order again to withdraw it. The first order starts a 90 s countdown. When everyone has chosen and the AI has finished travelling, the season passes. The AI covers missing orders at the deadline. Five seasons make a year. After 180 seasons the lord dies, and the first of his samurai succeeds him.
- **Travel.** Use the arrows or WASD, including diagonals. Click or tap the ground, a gate or its name to follow a route. Esc stops walking. Roads and bridges are fast, hills and rivers slow. In Izumi, walk east or west from the ferry landing to cross. Walking is free during planning. At a gate, press Enter or choose the entry action to spend the season there. You can also walk on, wait on the road or retrace your steps to the place you left. Withdraw a pending order before walking again.
- **Other provinces.** Walk onto a yellow arrow, or click it or the name beside it. Its corners light up, and Space, Enter or another click takes you to that province, as Enter does in RP. You come out at the arrow that points back. Travel is free during planning, and whoever is abroad when the season ends stays there.
  - **Return home**, below *Wait here*, walks you to your own gate, through other provinces too. It stops for the same things as any walk, such as meeting somebody. Choose it again to go on. It is no order and costs no season.
  - Nobody lives there yet: the estates and castles on those maps cannot be entered. Players who meet there can insult each other as on any road.
  - Only those in the same province see each other. The others read "in another province".
  - The AI never leaves home. If you give up your household abroad, its head is back at his estate at once.
- **Meeting rivals.** Your route stops when another traveller is within one cell. Passing AI rivals pause for five seconds. Walk on, wait, or insult the other samurai. A challenge goes ahead if the two are still together when the season resolves. They duel outdoors if the target accepts. At an estate, enter one season and challenge a rival staying there the next.
- **Encounters on the road.** Somebody may stop you while you walk, at home and in other provinces: RP's thieves, ronin, ninja, kidnappers, bandits in their fortress, pirates, a travelling samurai, three brothers, a violent monk or bullies, depending on the terrain.
  - Walking on or *Go on your way* costs nothing. Nobody comes while you stand still, and the AI's samurai meet nobody.
  - A gang is a melee, where the second wound kills. The pirates' leader wants a duel after it. The samurai and the monk want one duel, the brothers three, and your wounds stay with you.
  - Winning brings 8 to 12 honor, twice that for the brothers, and 4 swordsmanship for each fight. Fleeing or surrendering costs 32 honor and 4 swordsmanship.
  - Another player beside you is asked to help against a gang, and gets the same if he does. If one of you is out of it the other goes on alone.
  - As RP's trips take a turn, a fight takes up your season: you can still walk, insult whom you meet and enter an estate, but do nothing at home. Three fights a season at most. The season waits for the fight, then for you.
- **Neighbouring lords.** When all households have players, the next to arrive chooses among the samurai of another lord. His castle then appears on everybody's map (RP shows these castles one rank later).
  - His samurai live below it. Walk to its gate and choose whose house to enter. From one house there you can enter the next without walking.
  - You can insult, raid and murder them, and they you. Only their own lord's place is open to them.
  - Each lord's samurai are ranked among themselves. Their everyday news is told only there. Fights are told to all.
  - Players may help in any fight for a castle, and in a raid that has another player in it. AI households help only their own lord and his samurai, and never set out against other lords' men.
- **Becoming lord.** When a player takes the castle, or is first when his lord dies, all the players rise with him.
  - The best four households get the province's four castles, players' before the AI's. The others serve them, in groups of four. The old lords are gone.
  - Everybody keeps his name, age and debts. A lord's land and men count five times a samurai's, so his numbers are cut. The winner's are cut less.
  - Lords train, travel, insult, raid and murder among themselves as samurai do, and raids between them are battles of the second rank. Their samurai can send men.
  - Samurai can still take their lord's place while he is at home. A player who is lord leads his army, then directs his guards, then fights the duel. If he loses it he dies, and a kinsman serves from the winner's old estate.
  - Whoever arrives later takes over an AI's castle, or serves a lord.
  - If the AI is first when the lord dies, it becomes lord, and the dead lord's house gets its estate. The players try again under him, for 150 seasons.
  - 180 seasons after the players rose the daimyo dies, the first of the lords takes his place, and the campaign is over.
- **Families.** A wife, then up to three children. The **Family** tab of your estate tells how they are, and the **Hostages** tab who is held where.
  - Now and then the lord looks for a husband for a bride. Enter his castle within eight seasons and ask for her hand. At the season's end the first in rank of all who asked marries her. AI samurai come forward when a player does, and otherwise only in the last season. It costs land, and her father's honor rubs off on yours. Lords ask the daimyo from their own castles.
  - Children come by themselves. The first son is the heir. RP counts children from their tenth year, so he is of age five years later. A wife adds 4 honor, the heir 8, other children 2 each, and this part cannot be lost by dishonor.
  - When the head of a house dies his heir takes over, with the house's debts and the lord's favor. In each skill he has a part of his father's (half as a boy, most as an old man) or what a kinsman would have, whichever is more. He begins unmarried. Without an heir it is a kinsman, as before.
  - Once the heir is fifteen you can leave him the house while you live. The button shows what that changes.
- **Challenges.** A man insulted to his face decides privately within 90 s between a duel and pretending not to hear. Ignoring it costs him as much honor as the challenger has, at least 32. The challenger is then sent home.
- **Duels** open on the campaign's page for the two players in them. The fourth wound kills: a kinsman with new skills takes over the house, and the player keeps it. Fleeing or surrendering costs 32 honor. The winner gains 4 swordsmanship, a loser who lives loses 4. The round waits, and everybody can already plan the next one. Two AIs settle theirs by RP's dice.
- **Taking the lord's place.** Enter the castle in one round and march on it in the next. Each other player then chooses in private, within 90 s, to join the assault, defend the lord or stay at home. AI households take sides too. Then come three steps:
  1. An army battle. The usurper commands his own men and those lent to him. A player who defends the lord commands the lord's 122 men and those lent to him. Without one the AI does.
  2. The way to the lord through his castle. The usurper goes in with an ally, or alone against a player who defends the lord. When he chose his side, that player also chose whether to direct the guards, in no danger, or to stand in the way with his own sword. If he falls, a kinsman succeeds him and the usurper goes on. If he surrenders, he loses 32 honor and the step begins again without him.
  3. A duel with the lord, with the wounds from the castle. If the usurper fell there, the ally who got through fights it, and takes the castle himself.
- **What it costs.** Failing at any step kills the usurper, and his allies lose 32 honor. If the lord lives, his defenders gain 4. Both commanders gain or lose 4 generalship. Men who fall are gone, and the usurper owes an ally half the men he lent. If the lord dies, the usurper has his castle (see *Becoming lord*).
- **Raids.** Enter a rival's estate in one round and raid it in the next if he is at home. The others choose sides as they do for the castle, then one army battle decides it. Only men are won or lost. A raid costs the raider 16 honor, and four times what he owed the other, whose debt to him is also forgotten. Whoever leads his army off the field loses 32. Both commanders gain or lose 4 generalship. Whoever was helped owes half the men he was lent, and a defender's helper gains 4 honor. An AI's army is led by a player who helps it, if there is one. The AI raids too.
- **Murder.** Enter a rival's estate in one round and murder him in the next if he is at home.
  - An AI's head sleeps among his guards (RP's mission 1). He dies in his bed, or wakes and fights a duel. A player wakes and meets the murderer himself in his own house (mission 0C).
  - Nobody is told who did it, except a player who was the victim. It costs the murderer 16 honor. Whoever falls or surrenders in there dies, and everyone learns why he came. Walking out costs nothing but the lesson. A victim who flees his own house loses 32 honor. As in RP, each fight teaches its winner 4 swordsmanship and costs a loser who lives as much.
  - A player who is staying at an AI's house that night is asked whether he goes in too, directs the guards or sees nothing. The others read only that something is stirring in that house.
  - The AI murders too, once with each household. That is about three attempts on a player in a campaign.
- **Kidnapping and rescue.** Enter a rival's estate in one round, and carry off one of his family in the next, whether he is at home or not: his heir first, then his wife. The same way you bring your own back from whoever holds them.
  - A hostage costs the family the honor he or she brings, and counts 6 towards the captor's rank, or 12 for an heir. An heir who is held cannot be given the house.
  - It is secret like a murder, and a guest can take part. You pass the guards (RP's missions 8 and 7), and the master may wake for a duel. A player at home meets the intruder himself (mission 0D), and one who is away directs his guards.
  - Surrendering costs a kidnapper 12 to 20 land, half his own honor and a debt of 16, and a rescuer 20 to 28 land. Leaving without a hostage costs a quarter of it, or 32. Falling means death.
  - **If you raid an AI who holds your family, he has them killed.** The order says so. Beating a player in a raid frees them.
- **Bargains.** Both are private, and the other one has 90 s to answer.
  - An AI names its price before it carries off one of a player's family: 12 to 20 land. Whoever pays is left alone by that house for good. Otherwise it comes the same night. A late or absent player's steward never pays.
  - Enter the house of somebody whose relative you hold, and offer him or her back if the master is at home: for a fifth of their land, or for 16 honor, which they lose. An AI may refuse, the proud ones more often, and a player decides for himself.
- **Nobody is waited for indefinitely.** The AI fights for whoever is not ready in 90 s or stays away for 60 s, and keeps his part to the end of that duel, melee or battle. It goes on from where he stood: his samurai, his army, or the guards, who are the program's again. Once nobody is left to play or watch, the rest goes by eight times as fast. A commander who does not press Ready within 90 s fights in the formation he has. While a player is late or away, the AI answers insults for him, but never rides out to challenge anybody.
- **Coming and going.** Households without a player are the AI's and can be taken over at any time, as they are. The browser keeps a private credential for each player and world, and the host only its hash. Whoever leaves keeps his household: the round waits for him for 60 s, then the AI covers him until he is back. "Give up this household" opens it to others, but not during one's own duel. With no player connected, time stands still. A LAN server has a new join code each time it starts, so players open the new link, at the same address.
- **Privacy.** A page gets its own skills and orders, and of the others only the rank, who plays them, where they are, whether they have decided and the news RP would tell. Training is private, and so is what a challenge did to somebody in numbers.
- **The rules** (`scripts/campaign/rules.ts`) are RP's, ported. `make -f native/Makefile build/rp/oracle` builds RP's own functions with `test/rp-oracle.c`, and `test/campaign-rules.test.ts` compares them over random cases. It is skipped without the game's files.
- **Fights without a player are never played.** If no player commands or fights, `decideUnseen()` settles the step at once with RP's dice for its rivals: battles by men times generalship (`177D:3550`, compared with RP in `test/campaign-rules.test.ts`), duels and murders by swordsmanship (`119E:148E`), the castle by its odds for bold deeds.
- **How a war runs.** A war in `world.affairs` is a usurpation (`target` is the lord's household: `lord`, `lord-2` and so on), a raid or a murder (`target` is a household), by its `kind`. A murder's request is `secret`: `view()` and the encounter room keep it from everybody without a part in it. It stops the round like a challenge. `nextFight()` casts the step under way from whoever is there, and `settle()` applies its result and moves on to the next step. Both are saved, so a restart goes on with the same step as its next attempt.
- **Several fights at once.** Challenges and wars under way are in `world.affairs`, and nobody has a part in two. `resolve()` lets everyone take his turn who has nothing to do with them (`next()`), and is called again when `due()`. Results are applied as they come in. Each affair has an encounter room of its own in `campaign-room.ts`, behind the one address, and those beyond `Times.fights` wait. The castle's fight can change everybody's place, so nothing else goes on beside it. `test/campaign-affairs.test.ts` covers all this, with two duels beside a battle.
- **How many fights at once.** `node --import tsx scripts/measure-fights.ts` (one minute) plays 1, 4 and 8 duels, then battles, without sockets or browsers. On a Mac with 12 cores, 8 duels kept their 100 ms between screens on 36% of one core and 435 MB in all. 8 battles took 11%. The host's own thread was never more than 3 ms late (99%). A duel sends each player about 630 KB/s, so on a slow network that is the limit to watch. Melees were not measured.
- **Households and lords.** `peers(world, household)` in `scripts/campaign/world.ts` are those under the same lord, and `peers(world)` all of them. From `world.tier` 2 on that includes the lords, who compete with each other. Offices, not households, tell who is lord, and a holding's `gate` is a fixed place on the map whoever lives there. `measured()` and `menIn()` change between a lord's numbers and a samurai's. `test/campaign-promotion.test.ts` and, in Chrome, `test/promotion-smoke.ts` cover all this. `extend()` adds a lord with his samurai, by the seed, and `openTo()` shows him to whoever arrives before anybody has chosen there. `gateOf()` is a household's gate on the map, which below a castle is the castle's. `test/campaign-neighbours.test.ts` and, in Chrome, `test/neighbour-smoke.ts` cover it.
- **How encounters work.** `roam()` in `world.ts` rolls RP's `2706:0C0A` (`encountered()` in `rules.ts`, compared with RP) as a player walks, and puts whom he meets in `walk.foe`, which his next step leaves behind. `face()` makes an `encounter` in `world.affairs` of it, the only affair that can be there before the round is resolved. `Character.road` counts the rolls and fights of a season. `test/campaign-encounters.test.ts` and, in Chrome, `test/road-smoke.ts` cover it.
- **How bargains work.** `threaten()` and `offer()` in `world.ts` put a `bargain` in `world.affairs`, and `agree()` ends it. It is no fight: `warOf()` and `challengeOf()` pass over it. `test/bargain-smoke.ts` plays both sorts in Chrome.
- **How families work.** `Character.family` lists the relatives, and `honor` includes what they add (`withHonor()` in `rules.ts` keeps it apart). `homeLife()` in `world.ts` runs weddings, brides and births at the end of each round, each from a random stream of its own. `world.brides` has one bride at most for each lord's samurai, and one for the lords. `successor()` says who would take over a house now. `test/campaign-family.test.ts` and, in Chrome, `test/family-smoke.ts` cover it.
- **How a challenge runs.** `resolve()` in `scripts/campaign/world.ts` stops in the middle of a round with a challenge in `world.affairs` and goes on when it is called again. `campaign-room.ts` gets the answer, asks its own encounter room (at `/campaign/1/fight`, players known by their credential) for the duel and calls `settle()` with the result. Each attempt is saved before it begins, and a result is saved before anybody is told. A restart plays an unfinished duel again from the start as the next attempt. A duel that breaks down three times is called off without consequences.
- **The save** is replaced whole after every change, before anyone is told of it. A file that is damaged or from another version is never overwritten. Saves of versions 1 to 8 become version 9 on their next write. An optional `walk` on the living character records the current cell, gate and any AI destination. On reconnect, a human resumes from the saved cell and chooses a new path. `NAME.json.lock` keeps two servers from sharing one file. One left by a killed server is taken over.
- **Map data.** `native/travel.c` calls RP's map and picture routines on the host. `scripts/campaign/map.ts` pairs each visible gate with its cells. The host sends the current province, terrain, walking frames, portraits and palette on joining, and again when a lord is added. `provinceMaps()` has a map for each number of lords. `src/campaign/travel.ts` shares routing and terrain costs. The host checks each step, saves it and publishes each traveller's position. Routes and AI objectives stay private.
- **Between provinces.** The terrain under an arrow is the number of the province it leads to, plus 0x35. `exitsOf()` in `scripts/campaign/map.ts` collects these cells and finds the painted names. A page sends `travel` with its own cell only, and the host works out the rest (`travel()` in `world.ts`). `walk.province` is set only away from the campaign's province, so older saves need no change. `atlas()` draws a province when somebody first goes there, in 20 to 85 ms. `test/travel-smoke.ts` plays it in Chrome.
- `test/campaign-travel.test.ts` checks all 48 provinces with the game files and exercises gates and road meetings. `test/campaign-world.test.ts`, `test/campaign-room.test.ts`, `test/campaign-challenge.test.ts`, `test/campaign-usurpation.test.ts`, `test/campaign-raid.test.ts` and `test/campaign-murder.test.ts` need no browser. `test/campaign-hostages.test.ts` covers kidnappings and rescues, and `test/hostage-smoke.ts` plays one in Chrome with the tabs. `test/murder-smoke.ts` plays a murder in Chrome. `test/raid-smoke.ts` plays a raid in Chrome. `test/usurpation-smoke.ts [--person]` plays the fight for the castle in Chrome, with a defender who directs the guards or fights himself. `test/campaign-smoke.ts [--lan]` starts its own server, restarts it halfway and plays in Chrome through gate entry, a refusal, a duel and a meeting on the road.

### Controls and rules

- Red starts at the bottom and Blue at the top. Each player can cycle or mirror their own formation before pressing Ready. Use `?skirmish=red` or `?skirmish=blue` for a particular side. Add `&seed=1` before the fragment on the first connection for repeatable terrain.
- Select troops by clicking, dragging a box, choosing a roster row or pressing a number. Each side's numbering starts at 1. Right-click ground to move or an enemy to attack. S stops, F faces the front, and minus strafes.
- Space pauses both sides. You can queue orders while paused and press Space to resume. The camera and selection stay local.
- Closing one browser freezes the battle until someone reopens that side's link. R or **Resign** concedes after confirmation. Both sides can request a rematch. Closing both sides ends the match.

### Implementation and checks

`scripts/skirmish-server.ts` runs one WASM simulation per listening server. It steps at 1.5× the native battle pace (`speed` in that file), applies orders from the socket assigned to each army and runs Fieldwork for each commander's visible ranks. It sends separate snapshots and draw lists over `/skirmish`. Both armies have 175 men, generalship 64 and no difficulty bonus. The enemy general is off. Native reactions, ranged fire, morale, routs and combat remain active. Skirmishes skip the campaign and audio.

`scripts/lan.ts` serves a dedicated browser client from `src/lan.ts`. The host reads MGRAPHIC.EXE and ICONS.PIC locally and sends the battlefield sprite rows after a successful join. The LAN listener serves no game directory, saves or development routes. Keep the development server on localhost.

Run `node --import tsx test/skirmish-smoke.ts` for the two-tab Chrome test. Add `--built` after `npm run build` to exercise Vite preview and the game folder picker. To test a running, empty LAN server in two isolated Chrome profiles, add `--lan 'RED_URL'` instead, replacing RED_URL with the complete printed Red link. The test plays a match and releases both seats.

## Fieldwork battles

The [enemy AI handoff](ENEMY_AI_HANDOFF.md) describes blue's general (`src/battle/enemy.ts`), which faces the front, charges exposed red blocks and sends support to isolated allies. It also covers the test hooks `?seed=N`, `?battletype=N`, `&nativeai` and `openSamurai.battle.scenario`.

`npm run dev` still opens Career Choices. Choose **Battle Encounter: Skirmish Engagement** or **First Battle of Kawanakajima**, pick difficulty, then press Enter at the briefing. The command panel appears at deployment. Any campaign encounter that launches BATTLE.EXE takes the same path. Add `&classic` to `?play&career` to disable the entire adapter, including its morale changes. V cycles the graphics only.

- The battlefield is **640×400**. Wheel up over a point to zoom in 2×. Alt-drag or middle-drag to pan. Wheel down to see the whole field. The zoom button centres on the first selected rank or the middle of the field.
- **Enemy AI** appears beside the battlefield during deployment and play. On smaller screens it moves below the board. Drag the nine sliders or focus one and use the arrow keys. Hover for the meaning of each setting. Yellow numbers mark changes from the defaults. Settings survive reloads in this tab. Reset defaults restores the original values and Export JSON saves a copy. The panel is absent with `&nativeai` or `&classic`.
- Up/down cycle the original formations, left/right mirror, Enter begins. The panel buttons send the same keys. Red is yours. The blue count includes visible enemy blocks only. The game still decides the initial routes and starts them on Enter.
- Click a red rank or a roster row, drag a box, or press 1-9 for that unit (0 the one nearest the pointer). Shift adds to a box or toggles a rank. Esc clears the selection. Right-click open ground to march. Right-click blue to attack. A single rank targets that block. Multiple ranks take separate sectors, advancing to the sampled front in empty sectors. The game controls contact and ranged acquisition. A right-click march can redirect a charge before contact.
- Point at a destination and press **−** (main keyboard or numpad) to strafe. Each selected rank keeps its facing and moves at the original game's slower pace when going sideways or backward. Groups use the same spacing as a right-click march.
- F cancels the current orders and turns each available selected block in place. Each faces across the closest section of the white front toward enemy territory, sampled once when you press F. With no front, F stops the unit and keeps its heading. F on multiple blocks also groups them for double-click recall. F on a single member leaves its group intact. S stops current orders. Native idle reactions still apply. Units in melee, turning to an attacker, falling back or routing refuse modern orders. R is the original whole-army retreat.
- Point at the map for terrain and red/blue influence. Hover a block for men, state, base morale, exposure, field modifier and the last effective morale, including the original situational effects. Terrain speed hints are per cell. The game applies the slowest ground under the figures. Woods can conceal enemies. V cycles influence with front, front only, and neither. Selection and order markers remain available.

### Where battle data comes from

The local `TacticalBlocksMk2/` reference is now required at build time alongside `OpenSamurai/`. Both are ignored snapshots. No second development server is needed. Its BSD notice ships in `public/Fieldwork-LICENSE.txt`. Run `npm run wasm` after updating the native adapter. Neither the reference code nor the game files need edits.

- The campaign passes battle type, rank, difficulty, sizes and generalship through the shared block. For a readable description see `OpenSamurai/source/battle_setup.c` and `battle.h`. Type chooses attack/defence and castle placement. Rank and size determine formation variants and manpower. Difficulty adjusts enemy generalship. The game seeds terrain from its clock and scores three opposing formations and their mirrors on the terrain under the figures. Cavalry in marsh disqualifies a candidate. The game generates another map if all fail.
- The Makefile applies `native/battle.patch` to private copies under `build/battle`. Enhanced encounters enter `fieldwork_run` after the briefing. This runs the reconstructed `battle_setup.c` and `battle.c` simulation using the game's seed, timer, keyboard, formation tables and campaign parameters. The original executable still handles results and campaign losses. Classic skips this branch.
- Terrain and visibility are 164×104 including a two-cell border on every side. The 160×100 interior uses 4×4 pixel cells. Deployment preserves spacing and leaves 50 extra pixels behind each side. Forward routes cross another 100 pixels. The browser receives the 64-byte unit records. The separate overlay maps positions from sixteenths of a pixel to Fieldwork's 900×600 coordinates.
- At deployment, `native/fieldwork.c` reads the player's decoded `ICONS.PIC` from MGRAPHIC page 1. The browser caches the sheet for that encounter. Each native drawing pass sends `figures` as triples of centre x, centre y and sprite index in draw order. It uses the game's eight directions, including the pending turn toward an attacker, and positions the player's rank numbers after each block. `src/battle/renderer.ts` draws the original 15×15 figures, numbers and volleys over the expanded terrain and influence colors. The build contains no icon sheet.
- Each visible, non-routed block contributes one equal influence source. `Field` uses scale 0.65 (radius about 100 battlefield pixels). `traceFront` supplies the white contour and heat map. The original Fieldwork exposure combines lack of allied support, nearby enemies and opposing bearings. Both sides get `clamp(round((35 - exposure) * 0.32), -20, 10)` before the rout checks, once per step, after native morale modifiers. Base morale never accumulates this change. These are tuning choices. **Rout shock** (unverified in play): when the native game reports a visible block newly routing, its allies within the influence radius lose up to 18 morale on that word, tapering with distance, capped at −24 and recovering one point per step. Concealed blue routs cause no shock, and a general retreat clears it. The roster shows ⚠ with the value. Defeated, fully concealed enemy and routed blocks have no field contribution.
- The adapter sends march, stop, turn and charge orders to native records. The C simulation handles turning, collision, shooting, damage, AI, retreat and victory checks. Its original DOS drawing and per-action sound routines are absent. It can obstruct a turn or pick a different ranged target. The prototype's independent HP and movement loop never run.
- During deployment or battle inspect `openSamurai.battle.current` in the console. It exposes `setup`, `troops`, `terrain`, `visible`, `front`, `field`, `orders` and `tick`. The adapter is discarded on exit from BATTLE.EXE.
- `npm test` includes deterministic battle fixtures. `make -f native/Makefile test-field` exercises the expanded C simulation and sprite selection. `node --import tsx test/battle-smoke.ts` drives the actual game in headless Chrome, including formation changes, group orders and retreat. Add `--large` for Kawanakajima. Add `--compare` to check the player's deployment pixels against classic mode, accounting for the new margins. Add `--fight` to play through combat on seed 1. The driver orders idle ranks to attack visible opponents after the initial group attack. Without follow-up orders, units can remain out of contact. Screenshots go to `test/generated/shots/`.

## Layout

| Path | What |
|---|---|
| `native/host.c` | The `GameHost` (`OpenSamurai/source/game.h`) for the browser. It replaces SDL's `frontend/main.c`. Frames go out as RGBA, keys come in through `pump()` (same logic as main.c), and sound goes to the page. The game's waits call `emscripten_sleep` (Asyncify). Busy loops yield every 12–50 ms. |
| `native/compat.c` | Fixes for wasm's exact call signatures. melee_core.c calls `FUN_1fe7_0049` with 4 arguments, but melee_rt.c defines it with none. The Makefile redirects that call with a `-D`. The link uses `--fatal-warnings`, so any new mismatch fails the build. |
| `native/Makefile` | Builds `src/generated/opensamurai.{mjs,wasm}` (gitignored) from `build/obj`. A full build takes about 1.5 min and is incremental after that. |
| `src/generated/opensamurai.d.mts` | Hand-written types for the Emscripten module (committed). |
| `src/main.ts` | Wires up the canvas, keys, sound, setup screen and saves. Exposes `globalThis.openSamurai = { module, events, stats, battle }` for drivers and tests. |
| `src/keyboard.ts` | Port of main.c's `bios_key()`/`pc_scan()`, keyed on `KeyboardEvent.code`, so Option+S on a Mac is Alt+S. |
| `src/audio.ts`, `src/audio-worklet.ts` | 44.1 kHz mono → AudioWorklet. Like main.c, it drops chunks when more than ¼ s is queued. |
| `src/game-files.ts` | IDBFS at `/game`: folder import (picker, or the dev server's folder), and syncs to IndexedDB every 5 s and on `pagehide`. |
| `scripts/dev.ts`, `scripts/game-folder-plugin.ts` | `npm run dev`. Serves the game folder at `/__game/` (dev only), and the page copies it into `/game` at each load. |
| `test/keyboard.test.ts` | Unit tests (`npm test`). |
| `test/smoke.ts` | Headless Chrome (playwright-core, uses installed Google Chrome) driving the real page. |

## Encounter controls

- **Kenjutsu:** **Space** swings, either **Shift** (or Backspace) parries, and **Enter** pauses or resumes.
- **Melee:** Once the fight starts, **Space** attacks or interacts and **Enter** pauses or resumes.
  After the first wound, the player and each visible enemy leave blood drops while moving. Each trail holds up to 24 marks. When an enemy dies or leaves, its trail stays on the floor even if a new guard takes its place. Hidden enemies leave no new drops. Changing floors or leaving melee clears all trails. `native/host.c` reads positions, visibility, wounds and the scroll offset. `src/melee-trail.ts` draws on the browser's frame copy, leaving the game state and video memory untouched.

- **Continue after death or defeat (testing aid):** in the campaign, when the player falls in a duel or melee, or loses or retreats from a battle, a dialog offers **Continue as if you won** or **Accept fate**. Continue rewrites the result in the shared block (+4C won = 1, +4E fell/defeated = 0, +62 ran away/retreated = 0) before RP reads it. Battle losses still count the men BATTLE.EXE reported lost (+56, +58). `native/host.c` does this from RP's `rp_trace` hook: it arms at 23BB:0222 (the hand-off to an action game) and checks on RP's first function entry afterwards. A duel or melee is detected by its keyboard handler, a battle by `battle_trace` (which forwards to Fieldwork when that is on).

Arrow keys and menu controls are unchanged.

## Commands

Use `./app.sh start` to open the game in two Chrome windows for testing and leave the dev server running in the background. Every start opens two windows (Red and Blue for a skirmish or LAN match), including when the server is already running; `--no-open` opens none. `./app.sh status` shows its URL. `./app.sh stop` stops this checkout’s dev server, including one launched with `npm run dev`. Use `./app.sh start --no-sound` to open the game without sound for this launch only, even if the server is already running. Add `--no-open` to print the quiet link without opening a tab.

```sh
npm ci                    # once
npm run wasm              # emcc (brew install emscripten; 7.0.5 used)
npm test                  # keyboard unit tests
npm run build             # tsc + vite build → dist/
npm run dev               # opens http://localhost:5173/?play&career with ./OpenSamurai-data: Career Choices in < 1 s
npm run dev -- --game DIR # another game folder; --no-game: the folder picker (as deployed); --port N, --no-open
node --import tsx test/smoke.ts [--sound T|I|A|N] [--intro] [--title] [--picker] [--headed] STEPS...
```

**Dev game folder.** `npm run dev` loads the game from `./OpenSamurai-data` (the default; `--game DIR` overrides it) on every page load. You don't need the folder picker. Saved games still go to IndexedDB, not to the folder. URL options: `?play` starts at once. `&career` goes straight to Career Choices, skipping the title, its music and the credits (`/CAREER` in `native/host.c`). It sets the shared block's word 0x31C, the flag RP sets when it sends the player back to START. Without it you get the normal intro. `&sound=T|I|A|N` picks the sound (the last choice otherwise). `&title` / `&notitle` show or skip the title. Without a click, the browser holds the sound until the first key or click. The game still runs and produces samples in the meantime.

Smoke-test steps: `wait:MS`, `frames:N`, `press:CODE` (Playwright key names, e.g. `ArrowDown`, `Alt+KeyS`), `shot:NAME` (PNG of the canvas → `test/generated/shots/`). It prints frames, whether the game quit, and how many sound samples it produced. Each run uses a fresh browser profile and gets the game from the dev folder (`--game DIR`, default `OpenSamurai-data`). `--picker` uses the page's folder picker instead. The game starts at Career Choices (frame ~60). `--intro` shows the credits first, and `--title` adds the title sequence before them. Examples:

```sh
# melee (Career Choices, 5 × Down). Leave about 400 ms between repeated keys (see "Key collapse")
node --import tsx test/smoke.ts frames:60 press:ArrowDown wait:400 press:ArrowDown wait:400 press:ArrowDown wait:400 \
  press:ArrowDown wait:400 press:ArrowDown wait:400 press:Enter wait:5000 press:Enter wait:5000 shot:melee
node --import tsx test/smoke.ts --sound T --title frames:900 shot:title   # Tandy title music: expect "not silent" > 0
```

To compare against the native reference headlessly (its env vars are documented at the top of `OpenSamurai/frontend/main.c`):

```sh
SDL_VIDEODRIVER=offscreen SDL_AUDIODRIVER=dummy OPENSAMURAI_FRAMES=900 OPENSAMURAI_WAV=/path/out.wav \
  ./OpenSamurai-data/opensamurai ./OpenSamurai-data /AT
```

## Known facts and gotchas

- **AdLib (/AA) aborts with this copy of the game.** `ASOUND.SAM` isn't the version the game was rebuilt from, and the native reference aborts too (`asm2c: call to D000:…, which is not known`). The page therefore defaults to Tandy and shows a message on `abort()`. Tandy and the PC speaker run.
- **Key collapse.** RP, DUEL and MELEE's keyboard handler drops a key repeated at the head of the BIOS buffer (`key_collapse`, the original's behaviour). Scripted presses less than about 400 ms apart get merged.
- **Asyncify + setjmp/longjmp** (the game uses them for program exits and to skip the title) works with Emscripten's default JS-based sjlj. Don't switch to `-sSUPPORT_LONGJMP=wasm` or wasm exceptions: Asyncify doesn't support them.
- Compiler warnings from `OpenSamurai/source` are the reference's. Don't edit the reference. Put fixes in `native/`.
- The wasm is about 10 MB (about 1 MB gzipped).

## Not done or untested (next steps, roughly by priority)

1. **Audible sound in a headed browser.** Samples flow, but nobody has listened yet. Check the worklet's timing (crackle or drift) and how the sound resumes after the tab is hidden.
2. **Saves.** Alt+S at the Home Option scroll, reload the page, then Alt+R (or "Restore Saved Game"). This checks the IDBFS persistence in `game-files.ts`. Smoke runs start with a fresh profile, so persistence across reloads needs `--headed` or a persistent context.
3. **Hidden tab.** The browser throttles timers. On return, `game.c`'s `poll()` catches up frame by frame. Check for a burst or freeze and decide whether to cap the catch-up in `host.c`'s clock (for example, pause the clock while `document.hidden`).
4. Not ported: the F4 in-game menu (`frontend/overlay_menu.c`, SDL-based: settings and cheats), joystick (the Gamepad API could feed `GameHost.joystick`), fullscreen (Alt+Enter), `OpenSamurai.ini` settings, MT-32 (Munt isn't included).
5. Safari and Firefox are untested. AudioWorklet and top-level await are required (the build targets es2022).
6. Play-through: a full career, into the Shogun ending (`rp_rt.c` reads files with `fopen` there).
