// Two human fighters in DUEL.EXE. native/duel.patch calls these from the duel loop (1000:0594) only when a duel
// was started with /VERSUS; without it the original loop, with its AI opponent, runs unchanged.
//
// The original steps the player, lets the opponent's blow land on him, then steps the opponent and lets the
// player's blow land: whoever is stepped first wins an exchange of simultaneous blows. Here both fighters step
// before either blow lands, and chance picks the winner of an exchange. The transitions, holds, guards, lanes and reach are duel_frame()'s (duel.c, from the same
// machine code) with the human's rules for both; wounds, drawing and the outcome stay with the original routines.
#include <emscripten.h>
#include <stdbool.h>
#include <stdint.h>
#include <string.h>

#include "asm2c.h"
#include "dsimage.h"
#include "duel.h"
#include "duel_versus.h"

bool duel_versus;
int duel_versus_background, duel_versus_wounded;

// 1000:1624 and 202D, from duel.patch
void duel_wound(int fighter);
int duel_random(int n);

enum { BOTTOM, TOP, LEFT = 1, RIGHT = 2, UP = 4, DOWN = 8, SWORD = 16, PARRY = 32 };
// Each fighter's retreat line. The middle of the arena is (A2, 6E): turning it half round swaps the fighters.
static const int16_t line[2] = { 0xA0, 0x3C };
static int16_t retreat[2];
static int withdrew;

// Both fighters' controls for this step: the bottom one's in bits 0-7, the top one's in 8-15.
EM_JS(int, web_duel_controls, (void), { return Module.onDuelControls(); });
// The fight as the step begins: x, y, state, wounds and retreat of each, then who fell and who withdrew (bits).
EM_JS(void, web_duel_step, (const int16_t *fight), { Module.onDuelStep(HEAP16.slice(fight >> 1, (fight >> 1) + 12)); });

#define X ((i16a *)DSP(0x4FC4))
#define Y ((i16a *)DSP(0x4FCE))
#define STATE ((i16a *)DSP(0x61F0))
#define WOUNDS ((i16a *)DSP(0x4DB8))
#define OVERSHOULDER ((i16a *)DSP(0x4FC8))
#define LOCAL(at) ((i16a *)far_ptr(R.ss, (u16)(bp + (at))))

static int clamp(int v, int lo, int hi) { return v < lo ? lo : v > hi ? hi : v; }

// Before the first frame, and before the wound the bottom fighter may bring from a melee (shared+54): the same
// distance to each retreat line. (The original starts the player 40 from his, the opponent 20 from the far edge.)
void duel_versus_begin(void)
{
  X[BOTTOM] = X[TOP] = 0xA2;
  Y[BOTTOM] = 0x82;
  Y[TOP] = 0x5A;
  retreat[BOTTOM] = retreat[TOP] = 0;
  withdrew = 0;
  if (duel_versus_wounded & 2) duel_wound(TOP);
}

// The fighters' bounds and bodies after a move: the one further from his own line gives way.
void duel_versus_separate(void)
{
  for (int i = 0; i < 2; i++) Y[i] = (int16_t)clamp(Y[i], line[TOP], line[BOTTOM]);
  int overlap = Y[TOP] + 0x10 - Y[BOTTOM], middle = Y[TOP] + Y[BOTTOM] - 0xDC;
  if (overlap <= 0) return;
  if (!middle) overlap = (overlap + 1) / 2;
  if (middle <= 0) Y[BOTTOM] += (int16_t)overlap;
  if (middle >= 0) Y[TOP] -= (int16_t)overlap;
}

static void step(int i, int controls, u16 bp)
{
  i16a *prev = LOCAL(0xFF92) + i, *hold = LOCAL(0xFF7C) + i, *button = LOCAL(0xFFAA) + i, *state = STATE + i;
  *prev = *state;
  if (WOUNDS[i] > 3)  // the fall advances every frame
  {
    if (*state < DUEL_DOWN) ++*state;
    return;
  }
  int turn = i == BOTTOM ? 1 : -1;  // the controls are the screen's, the tables each fighter's own
  int x = turn * (!!(controls & RIGHT) - !!(controls & LEFT)), y = turn * (!!(controls & DOWN) - !!(controls & UP));
  *button = controls & PARRY ? 2 : controls & SWORD ? 1 : 0;
  if (controls & SWORD && Y[i] == line[i]) Y[i] -= (int16_t)turn;  // off the retreat line

  const DuelStateEntry *e = &duel_states[*state];
  if (e->autoNext == -1 || (*button == 1) != (e->autoNext < 0)) *state = e->next[y * 3 + x + 4];
  else *state = (int16_t)(e->autoNext < 0 ? -e->autoNext : e->autoNext);
  if (*state == -2) *state = (int16_t)(*prev + 1);
  else if (*state == -3) *state = *prev;
  if (*button == 2)
  {
    *state = x < 0 ? DUEL_GUARD_LEFT : x ? DUEL_GUARD_RIGHT : DUEL_GUARD_CENTRE;
    *hold = 0;
  }
  if (*hold < 1) *hold += duel_states[*state].hold;
  else --*hold, *state = *prev;
  // a swing from the shoulder cannot be parried
  if (*prev + 1 == *state && (*state == DUEL_CHACK_START || *state == DUEL_RHACK_START || *state == DUEL_LHACK_START))
    OVERSHOULDER[i] = 1;
}

// One blow: the lanes it reaches and the guard that meets it (guard - lane), from 1000:119F-13B3.
typedef struct { int16_t impact[2], recoil; int8_t guard, from, to; } Blow;
static const Blow blows[] = {
  { { DUEL_CHACK_IMPACT, DUEL_CHACK_IMPACT }, DUEL_CHACK_RECOIL, 0, -1, 1 },
  { { DUEL_RHACK_IMPACT, DUEL_RSLASH_IMPACT }, DUEL_RHACK_RECOIL, -1, 0, 1 },
  { { DUEL_LHACK_IMPACT, DUEL_LSLASH_IMPACT }, DUEL_LHACK_RECOIL, 1, -1, 0 },
};

// In place of the two fighters' turns (1000:0A35-1513), with the distances the loop has just measured.
void duel_versus_step(uint16_t bp)
{
  i16a *prev = LOCAL(0xFF92), *hold = LOCAL(0xFF7C), *button = LOCAL(0xFFAA);
  int near = *LOCAL(0xFFAE), lane = *(i16a *)DSP(0x4FC2);

  int fell = (STATE[BOTTOM] == DUEL_DOWN) | (STATE[TOP] == DUEL_DOWN) << 1;
  // As for the player in the original, time on the line runs only while somebody moves, and adds up. A fighter
  // already falling has lost: nobody withdraws from that.
  bool moved = prev[BOTTOM] != STATE[BOTTOM] || prev[TOP] != STATE[TOP];
  if (moved && WOUNDS[BOTTOM] < 4 && WOUNDS[TOP] < 4)
    for (int i = 0; i < 2; i++)
      if (Y[i] == line[i] && ++retreat[i] > 0x20) withdrew |= 1 << i;
  if (withdrew) *P16(0x61F4) = 3;  // ends the loop, as the player's retreat does
  static int16_t fight[12];
  for (int i = 0; i < 2; i++)
    fight[i] = X[i], fight[2 + i] = Y[i], fight[4 + i] = STATE[i], fight[6 + i] = WOUNDS[i], fight[8 + i] = retreat[i];
  fight[10] = (int16_t)fell, fight[11] = (int16_t)withdrew;
  web_duel_step(fight);
  if (fell || withdrew) return;

  int controls = web_duel_controls();
  step(BOTTOM, controls & 0xFF, bp);
  step(TOP, controls >> 8 & 0xFF, bp);

  const int16_t struck[2] = { STATE[BOTTOM], STATE[TOP] }, standing[2] = { WOUNDS[BOTTOM] < 4, WOUNDS[TOP] < 4 };
  bool lands[2] = { false, false };  // a blow on each
  for (int i = 0; i < 2; i++)
  {
    int o = 1 - i;
    const Blow *blow = NULL;
    for (int k = 0; k < 3; k++)
      if (struck[o] == blows[k].impact[0] || struck[o] == blows[k].impact[1]) blow = &blows[k];
    if (!blow || !standing[i]) continue;
    int guard = 99, pose = 0;
    if (button[i] == 2)
    {
      if (struck[i] == DUEL_GUARD_CENTRE) guard = 0, pose = 0x76;
      else if (struck[i] == DUEL_GUARD_LEFT) guard = -1, pose = 0x78;
      else if (struck[i] == DUEL_GUARD_RIGHT) guard = 1, pose = 0x7A;
    }
    if (guard - lane == blow->guard && !OVERSHOULDER[o])
    {
      STATE[i] = (int16_t)pose, hold[i] = 2;
      STATE[o] = blow->recoil, hold[o] = 4;
    }
    else lands[i] = near && lane >= blow->from && lane <= blow->to;
  }
  if (lands[BOTTOM] && lands[TOP]) lands[duel_random(2)] = false;
  for (int i = 0; i < 2; i++)
  {
    if (lands[i]) duel_wound(i);  // (twice, half of the time, if over the shoulder)
    for (int k = 0; k < 3; k++)
      if (standing[i] && (struck[1 - i] == blows[k].impact[0] || struck[1 - i] == blows[k].impact[1])) OVERSHOULDER[1 - i] = 0;
  }
}
