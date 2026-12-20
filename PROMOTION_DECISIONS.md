# What happens when somebody becomes lord?

**Decided on 2026-12-20 and built:** the [suggestion](#suggestion) below, as a trial. Who rises and
how is in `ascend()`, the AI's succession in `replace()`
([scripts/campaign/world.ts](scripts/campaign/world.ts)), and the cuts are in `promoted()`
([rules.ts](scripts/campaign/rules.ts)). The options are kept in case play shows
that another is better. This belongs to
[milestone 5](MULTIPLAYER_PLAN.md#5-full-campaign).

## What the original does

- **Tiers:** samurai (an estate) → hatamoto (a castle) → daimyo (a province).
- **The player succeeds his lord:** he becomes a hatamoto and gets three newly rolled
  rivals of that rank. His old rivals are gone.
- **The player takes the place by force:** he skips a tier and is a daimyo at once.
- **A rival succeeds:** the player stays a samurai under the new lord, and a
  stranger takes the rival's estate. The new reign is shorter (it starts at step 4 of 24).
- **The promoted player keeps** his name, age and family. His numbers are cut:

| | Samurai → hatamoto | Example |
| --- | --- | --- |
| Land, troops | to 20% | 60 → 12 |
| Honor | to 75% | 60 → 45 |
| Swordsmanship | to 60% | 60 → 36 |
| Generalship | to 50% | 60 → 30 |

## 1. Who moves up?

| | What happens | For | Against |
| --- | --- | --- | --- |
| **A. All players together** (your idea) | Each gets a castle, and they go on as rival hatamoto | Nobody is left behind. One set of rules at a time, so the least to build | Winning must bring something extra. Only 4 castles in a province, for up to 16 players |
| **B. Only the winner** | He moves into the castle, and the others now serve him | Most drama: your friend is your lord, and you can overthrow him | Two tiers at once: the winner needs rivals of his own, and the others may feel stuck |
| **C. The winner, then the others one by one** | As B, but the rest can still earn one of the other castles | Everyone can catch up by his own doing | The most to build, and the slowest |

If **A**, two more things to settle:

- **What does the winner get?** First choice of castle, a lead in honor and troops, or
  smaller cuts than the others. One of these, or all.
- **More than four players?** Either the best four get castles and the rest
  serve them as samurai (which is B for those players), or A is only for
  campaigns of up to four.

## 2. What happens to their numbers?

| | Effect |
| --- | --- |
| **Keep them all** | Most continuity. But training stops at 96 and everything at 128, so strong players would have little left to improve |
| **Cut them as the original does** | Whoever was ahead is still ahead, with room to grow. It can feel like a loss, so the page must say that a hatamoto's numbers count for more |
| **Keep skills and honor, cut land and troops** | Your character stays who he is, and only the new household starts small. Same limit on training as keeping all |
| **Roll new ones** | Everyone starts even. The first tier then hardly matters |

In every case name, age, debts and grudges can stay.

## 3. What sets it off?

- **Taking the castle by force:** surely.
- **The lord dies of old age after 36 years:** the first in rank succeeds him, as in the
  original.
- **An AI wins:** do the players move up anyway, or does he become their lord
  and they try again? Moving up anyway would reward losing.

## 4. Where does it end?

- At a fixed time, for example another 36 years, when the first hatamoto becomes daimyo.
- Or only with the daimyo tier and the Shogun ending, which are far from built.

## Suggestion

1. **A, all players together**, for up to four. With more, the best four get castles
   and the others serve them.
2. **Cut the numbers as the original does**, but cut the winner's less, and let him choose
   his castle first.
3. **Force or old age** sets it off. If an AI wins, it becomes the lord and the players
   stay samurai.
4. **End after another 36 years** for now, until there are daimyo.

## The decision

- **Who moves up:** all players together. The best four households get castles, players'
  before the AI's, and the rest serve them in groups of four.
- **Numbers:** cut as in the original. The winner keeps 30% of his land and troops (not 20%), 85%
  of his honor, 70% of his swordsmanship and 60% of his generalship. These four are guesses to playtest.
- **The winner's castle** is the one he took. He does not choose another:
  castles differ only in where they are, so a choice did not seem worth a screen.
- **What sets it off:** a player who takes the castle, or is first in rank when his lord dies. An AI
  who is first becomes lord, and the players serve on.
- **The end:** 36 years after the players rise, when the first of the lords becomes daimyo.
- **Later:** with more than four players, a promotion should affect only the group whose lord fell. They then move
  to a province of their own ([plan](MULTIPLAYER_PLAN.md#5-full-campaign)).
