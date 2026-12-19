// Two human fighters in DUEL.EXE (native/duel_versus.c).
#ifndef DUEL_VERSUS_H
#define DUEL_VERSUS_H

#include <stdbool.h>
#include <stdint.h>

extern bool duel_versus;         // this duel has two human fighters
extern int duel_versus_background;  // 0 the village, 1 outside, 2 inside
extern int duel_versus_wounded;     // who starts wounded: 1 the bottom fighter, 2 the top one

// native/duel.patch's calls from the duel loop, 1000:0594
void duel_versus_begin(void);
void duel_versus_separate(void);
void duel_versus_step(uint16_t bp);

#endif
