# What people have to play

These questions need a person or a second computer. See [how to play with others](README.md#play-with-others). Take an item out once it is answered.

**The campaign is ready for a person to test.** At this stage of development, play it as a human from the first page on. Some automated
checks were taken out of `npm test` on 2026-12-21 in favour of play: the AI's own challenges, murders and raids over a long campaign, a
claimed house taking its player's name, any player joining another lord's raid, and the shared campaign clock (walking, seasons, estate
time, taxes and restarts in `campaign-room`).

## Two computers

- A duel, a melee and an army skirmish over the LAN.
- All [scripted encounters](scripts/campaign/scenarios.ts), one of them through to its duel. Only local tabs and separate LAN profiles on one Mac have been tried.
- The delay over a real network with several fights at once.

## Does it feel right?

- **Pace.** Does a 12-second season leave enough time to travel and manage the estate? Can players agree on a shared speed? The answer deadline (90 s) and the wait for an absent player (60 s) are guesses.
- **Fights you travel to.** The clock runs at 1× while anybody fights, and a fight stays on the map until it is over. Is there time to walk there before it ends? Is the
  ⚔ easy to find, and does arriving in the battle (men from the edge) or the melee (at the bottom of the screen) feel right?
- **A held season.** It waits only while a player attacks the house of one who is in another fight. How often does that happen with friends, and is the line about it clear enough?
- **Raids.** The AI starts about 14 in a campaign. Only players at the gate with their men are asked for a side now. Do they ever get there in time?
- **The castle.** Nobody knows whether an attack on the lord can be won. He has 122 men, and a young samurai about 30. Play it before
  changing any number, and before an AI household may defend the lord in person.
- **Passive armies.** A battle ends without a winner after 1200 steps (over three minutes) without a loss, so a defender can wait out a passive
  attacker (`undecided` in `battle.ts`). Is that wanted?
- **Newcomers** begin at 15 even late in a reign, when the older houses are ahead of them.
- **Lords.** One who is a player is safe from his samurai while he is away: is that abused? A fresh lord has few men, so he is easier to
  overthrow than one of RP's with 122.
- **Families.** A campaign without players has about ten brides, six weddings and fourteen children.
- **Threats.** An AI who wants a hostage asks for 12 to 20 land first. Is paying ever the better choice?
- **Encounters on the road.** They are rolled about every three cells of open country (`rollEvery` in `rules.ts`), a guess at RP's one or two in a trip.
  Are they too many? Is 8 to 12 honor worth the season and the risk? The AI meets nobody.
- **The lord's requests.** How often he asks, how long a request stays and what it brings are guesses (`questChance` in `rules.ts`), not RP's.
  The AI takes them up too (`takesUp`): in a long run with no players it leaves none to be forgotten. Is that too eager? Do the hostage, ronin and assassin melees (missions 0x1A, 0x1B and the castle without a lord) end
  when the deed is done? Is the enemy army (three to five quarters of one's own) a fair fight?
  With two players in one campaign, does each order his own units, and is half the honour (`questShare`) worth lending one's men?
- **Who dares a bold deed.** An AI samurai goes only while his chance of winning beats his honour's share of 128 (`worthRisk` in `rules.ts`), not RP's, whose rivals go whatever they have. Do honourable AI samurai stay home often enough, and do the rest still go?
- **Invaders.** How often they come (`besetChance` in `rules.ts`, about one round in eleven) is a guess. RP's numbers decide how many come and what helping brings, which is honor and a debt but no land. Is helping worth the men? With two players at one defence, does each order his own units?
- **Hired ninjas.** Before a melee a player may hire up to three, or two in all beside a second samurai (`ninjaSlots` in `encounter.ts`), at 2 honor each
  (`ninjaCost`), and always keeps 1 honor. Are they worth it, or too strong? In the pirates' stronghold an AI samurai seemed slower to reach the stairs with them.
- **Names.** Each seat has a historical house (`houses.ts`), and a player's house takes the family name he types. Can everyone tell at a glance on the map, the roster and the news which houses are players'? Do the province's clans read as right to someone who knows the period?
