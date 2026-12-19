// Two fighters, each a player or the AI, in DUEL.EXE (native/duel_versus.c).
#ifndef DUEL_VERSUS_H
#define DUEL_VERSUS_H

#include <stdbool.h>
#include <stdint.h>

extern bool duel_versus;         // this duel is the play server's
extern bool duel_versus_turned;  // chance's choice between simultaneous blows is for the other seat
extern int duel_versus_background;  // 0 the village, 1 outside, 2 inside
extern int duel_versus_wounded;     // who starts wounded: 1 the bottom fighter, 2 the top one

typedef struct { bool on; int skill, bias; uint32_t seed; } DuelVersusAi;  // skill 0-7; bias -1 (bolder) or 0
extern DuelVersusAi duel_versus_ai[2];  // the bottom fighter, the top one

// native/duel.patch's calls from the duel loop, 1000:0594
void duel_versus_begin(void);
void duel_versus_separate(void);
void duel_versus_step(uint16_t bp);

#endif
