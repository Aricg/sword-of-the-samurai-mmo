// Two players in MELEE.EXE (native/melee_versus.c).
#ifndef MELEE_VERSUS_H
#define MELEE_VERSUS_H

#include <stdbool.h>
#include <stdint.h>

enum { PLAY_TOGETHER, PLAY_AGAINST, PLAY_GUARDS };

extern bool melee_versus;         // this melee is the play server's: both players' controls come from it
extern bool melee_versus_native;  // PLAY_GUARDS, but every guard stays with the original AI (to compare)
extern int melee_versus_play;     // two samurai side by side, two enemies, or a samurai against the guards
extern bool melee_versus_alone;   // PLAY_AGAINST without guards or bandits
extern bool melee_versus_defended;  // PLAY_AGAINST in a castle: the second samurai defends its lord, whom the first must still reach
extern bool melee_versus_blue;    // the first samurai is the blue one
extern int melee_versus_wounded;  // who starts with a wound: 1 role 0, 2 role 1 (a samurai)
extern int melee_versus_ai;       // which samurai an AI plays: 1 role 0, 2 role 1 (native/melee_ai.c)
extern uint32_t melee_versus_ai_seed[2];
extern bool melee_versus_lord;    // the mission is after somebody who is at home (always so in the castle and the pirates' stronghold)
extern int melee_versus_mission;  // shared+3A: 01 a rival's house, 05 the lord's castle, 0C an attack at night, 11-17 bandits, 1A, 1B
extern int melee_versus_level;    // shared+36: 0 to 3, the guards' skill and number

void melee_versus_setup(void);          // before run_melee(): the encounter in the shared block
int melee_versus_fn(uint32_t addr);     // meleeexe_cheat: 1 when the function is skipped
void melee_versus_frame(void);          // a frame: the whole map, and what each player sees of it
bool melee_visible(const uint8_t *ds, int i);  // host.c: the enemy is drawn for the player

// native/melee.patch: the program's routines by their offset, called from a hook with its registers kept
int melee_call(int routine, int a, int b, int c, int d);
#endif
