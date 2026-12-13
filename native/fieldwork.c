// A browser adapter at BATTLE.EXE's existing trace points. Only the current
// invocation owns these views. The simulation, drawing and result stay in DOS.
#include <emscripten.h>
#include <string.h>
#include "battle.h"
#include "battleexe.h"
#include "dsimage.h"

_Static_assert(sizeof(BattleUnit) == 64, "BATTLE.EXE unit layout");
typedef struct { int16_t action, x, y, target, morale; } Order;
_Static_assert(sizeof(Order) == 10, "browser order layout");
static Order orders[BATTLE_RECORDS];

// Use the original record layout (battle.h), excluding volley records.
// Exchange only these arrays and the command buffer with the page.
EM_JS(void, web_battle, (int live, const int16_t *info, const BattleUnit *units, int count,
                         const int8_t *terrain, const uint8_t *visible, Order *out), {
  Module.onBattle(live, HEAP16.subarray(info >> 1, (info >> 1) + 14),
    HEAP16.subarray(units >> 1, (units >> 1) + count * 32),
    HEAP8.subarray(terrain, terrain + 4536), HEAPU8.subarray(visible, visible + 4536),
    HEAP16.subarray(out >> 1, (out >> 1) + count * 5));
});
EM_JS(void, web_end_battle, (void), { Module.onBattleEnd(); });

// The page orders red for the player and blue for the enemy AI (src/battle/enemy.ts).
// Never interrupt melee, turning to an attacker, falling back or a rout.
static int commandable(const BattleUnit *u)
{
  return u->men > 0 &&
    (u->state == 1 || u->state == 2 || u->state == 3 || u->state == 4 ||
     u->state == 5 || u->state == 12 || u->state == 14);
}

static void issue(BattleUnit *units, int count, int i)
{
  Order o = orders[i];
  BattleUnit *u = &units[i];
  if (!o.action || !commandable(u)) return;
  int enemy = u->flags & 8;
  // Red (the player): stop, turn, march, charge. Blue (the AI): hold, turn, charge, march keeping its facing.
  if (enemy ? o.action != 1 && o.action != 3 && o.action != 12 && o.action != 15
            : o.action != 2 && o.action != 3 && o.action != 5 && o.action != 12) return;
  if (o.action == 1) // hold: the defender's stance from battle_setup.c, facing unchanged
  {
    u->state = 1;
    u->target = u->counter = u->blocker = u->pendingTurn = 0;
    u->reactMen = (int16_t)(u->men - (u->men >> 4));
    u->destX = u->x;
    u->destY = u->y;
    u->destFacing = u->facing;
    return;
  }
  if (o.action == 15) // march without turning (sideways or backwards at the native slow pace)
  {
    u->state = 5;
    u->target = u->counter = u->blocker = u->pendingTurn = 0;
    u->reactMen = u->men;
    u->destX = o.x;
    u->destY = o.y;
    u->destFacing = u->facing;
    return;
  }
  if (o.action == 12)
  {
    if (o.target < 1 || o.target > count) return;
    BattleUnit *t = &units[o.target];
    if ((t->flags & 8) == enemy || !t->state || !memchr(DSP(0x68A2), o.target, BATTLE_MAP_W * BATTLE_MAP_H)) return;
    o.x = t->x;
    o.y = t->y;
    // A march lets ranged units acquire and shoot. A charge would force melee.
    if ((u->flags & 7) >= 3) o.action = 5;
  }
  else if (o.action == 3) // finish reforming with a turn in place
  {
    o.action = 5;
    o.x = u->x;
    o.y = u->y;
  }
  else if (o.action != 2 && o.action != 5) return;

  if (o.action == 2) o.x = u->x, o.y = u->y;
  u->state = o.action;
  u->target = o.action == 12 ? o.target : 0;
  u->counter = u->blocker = u->pendingTurn = 0;
  u->reactMen = u->men;
  u->destX = o.x;
  u->destY = o.y;
  u->destFacing = o.x == u->x && o.y == u->y ? u->facing : battle_atan2(o.x - u->x, o.y - u->y);
  if (orders[i].action == 3) u->destFacing = orders[i].target;
  if (*P16(0x169A) == 0x5E2A + 64 * i) *P16(0x169A) = 0;
}

// Testing only (?battletype=N, native/host.c): the battle type BATTLE.EXE reads
// from the shared block (battle_setup.c: 4, 7 and 9 the player defends, the rest
// the enemy; 0, 4, 5 and 6 castles). The campaign's value returns at the result.
int fieldwork_battle_type = -1;

void fieldwork_trace(uint32_t addr)
{
  static int setup = -1, pendingMorale, savedType = -1;
  if (fieldwork_battle_type >= 0 && savedType == -1) // the program's first call, before it reads its parameters
  {
    savedType = shared_w(0x5A);
    shared_set_w(0x5A, (uint16_t)fieldwork_battle_type);
  }
  if (addr == 0x1000708E || addr == 0x1000486A) // exit or result
  {
    if (setup != -1) web_end_battle();
    setup = -1;
    pendingMorale = 0;
    if (savedType != -1) shared_set_w(0x5A, (uint16_t)savedType);
    savedType = -1;
    return;
  }
  if (addr != 0x10003D68 && addr != 0x100024EE && addr != 0x10002424) return;
  int count = *P16(0x6688);
  if (count < 1 || count >= BATTLE_RECORDS) return;
  BattleUnit *units = (BattleUnit *)DSP(0x5E2A);

  if (addr == 0x10002424) // first rout check, after base morale and situational modifiers
  {
    if (!pendingMorale) return;
    pendingMorale = 0;
    if (*P16(0x646E)) return; // the native retreat order overrides morale
    for (int i = 1; i <= count; ++i)
      if (units[i].state) units[i].effMorale += orders[i].morale;
    return;
  }

  int live = addr == 0x100024EE; // immediately after the drawing pass
  int formation = *P16(0x669E), mirror = *P16(0x5E26);
  if (!live && setup == formation * 2 + mirror) return; // formation screen busy loop
  setup = formation * 2 + mirror;
  int16_t info[] = {
    shared_i(0x5A), *P16(0x667C) + 1, 2 - *PS16(0x66A0), *P16(0x6698),
    *P16(0x668A), *P16(0x5E24), *P16(0x6678), *P16(0x667A),
    formation, *P16(0x646C), mirror, *P16(0x6696), *P16(0x646E), *P16(0x2CB6)
  };
  memset(orders, 0, sizeof orders);
  web_battle(live, info, units + 1, count, PS8(0x4A60), P8(0x68A2), orders + 1);
  if (!live || *P16(0x646E) || *P16(0x6686)) return;
  for (int i = 1; i <= count; ++i) issue(units, count, i);
  pendingMorale = 1;
}
