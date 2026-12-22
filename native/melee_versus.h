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
extern int melee_versus_ninjas[2];  // how many ninja fight for each samurai, by role: three in all
extern bool melee_versus_lord;    // the mission is after somebody who is at home (always so in the castle and the pirates' stronghold)
extern int melee_versus_mission;  // shared+3A: 01 a rival's house, 05 the lord's castle, 0C an attack at night, 11-17 bandits, 1A, 1B
extern int melee_versus_level;    // shared+36: 0 to 3, the guards' skill and number

void melee_versus_setup(void);          // before run_melee(): the encounter in the shared block
int melee_versus_fn(uint32_t addr);     // meleeexe_cheat: 1 when the function is skipped
void melee_versus_frame(void);          // a frame: the whole map, and what each player sees of it
bool melee_visible(const uint8_t *ds, int i);  // host.c: the enemy is drawn for the player

// native/melee_houses.c: village houses with doorways, their roofs, and who sees whom through their walls
int melee_houses_fn(uint32_t addr);     // 1 when the function is skipped
int melee_house_of(int e);              // 1 + the house the entity is in, 0 for the street
bool melee_houses_see(int a, int b);    // no house's walls stand between the two entities
int melee_houses_roofs(const uint8_t *map, int16_t *rects, uint8_t *pixels, int room);  // how many: x, y, width, height, and two doorways (the cell inside, -1 for none, and the way out) each

// native/melee_places.c: places of our own, laid on the village's ground
enum { PLACE_ORIGINAL, PLACE_FOREST, PLACE_BAMBOO, PLACES };
extern int melee_place;
int melee_places_fn(uint32_t addr);     // 1 when the function is skipped
int melee_places_leaves(const uint8_t *map, int16_t *rects, uint8_t *pixels, int room);  // what is over the fighters, as one roof: how many

// native/melee.patch: the program's routines by their offset, called from a hook with its registers kept
int melee_call(int routine, int a, int b, int c, int d);
#endif
