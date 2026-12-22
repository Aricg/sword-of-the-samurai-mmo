---
name: samurai-testing
description: Aric's rule for how long a test may run, the current longest test, and how to time tests. Read before writing, changing or running any automated test, smoke test or trial in this repository.
---

# Test a change

- Add tests freely if each runs no longer than the longest one already here. Ask Aric before adding a longer one.
- Short trials of a feature in action are welcome, such as dropping ninjas into a melee for some seconds and counting their kills.
- Avoid tests that start the game, load in and play through a campaign. Aric has had to trim those several times.
- Aric does the playtesting. Questions for a person go in [PLAYTESTS.md](../../../PLAYTESTS.md).

## The limit: 36 seconds

Measured 2026-12-22 on Aric's 12-core Mac, during a full `npm test` (308 tests, 69 s in all):

| Longest tests | Time |
| --- | --- |
| `encounter-takeover`: an intruder taken over late has as much patience as one from the start | 36 s |
| `campaign-challenge`: a player against an AI household, which demands its duel at once | 24 s |
| `campaign-hostages`: the program: somebody is carried off, or the master asks for his duel | 19 s |

Test files run in parallel, but tests inside one file run one after another unless the file sets `concurrency`. So the slowest file sets the total: `encounter-takeover.test.ts` at 65 s, then `campaign-challenge.test.ts` at 43 s. Put a slow new test in a quick file or its own file.

## Time a test

Use Node 24 (`nvm use`). Every run prints each test's time in brackets. Time only the file you changed, then compare it with the limit:

```sh
node --import tsx --test test/NAME.test.ts
```

A test takes longer in the full run, when files compete for the processor. When you do run all of `npm test`, update the table if the longest test has changed.
