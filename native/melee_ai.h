// An AI's samurai in MELEE.EXE (native/melee_ai.c): the buttons he presses, from what his own screen shows.
#ifndef MELEE_AI_H
#define MELEE_AI_H

#include <stdbool.h>
#include <stdint.h>

// He is the program's samurai, entity 0, as on every turn of either player's.
typedef struct
{
  int role, ticks;
  const uint8_t *seen;  // the cells of this floor he knows, 154 (NULL: those the program has drawn)
  uint8_t foes;         // bits of the entities on his screen who are his enemies, and who are his friends
  uint8_t friends;
  int follow;           // the friend who leads him, or 0: he leads himself
  bool mission;         // the mission is his to fulfil (else: two enemies, and he is after the other one)
  bool intruder;        // a castle's, of two enemies: he may leave it
} MeleeAiView;

void melee_ai_start(int role, uint32_t seed, int ticks);  // ticks: later than 0 if he goes on for a player
int melee_ai_move(const MeleeAiView *v);     // directions: 1 left, 2 right, 4 up, 8 down
bool melee_ai_strike(const MeleeAiView *v);
bool melee_ai_behind(int role);               // his friend stands in his way

#endif
