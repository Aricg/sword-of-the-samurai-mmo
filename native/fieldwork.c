// Run the readable battle simulation between BATTLE.EXE's briefing and
// result routines. The larger grids live outside the 64 KB data segment.
#include "asm2c.h"
#include "battleexe_rt.h"
#include <emscripten.h>
#include <string.h>
#include "battle.h"
#include "battleexe.h"
#include "dsimage.h"
#include "game.h"

_Static_assert(sizeof(BattleUnit) == 64, "BATTLE.EXE unit layout");
typedef struct { int16_t action, x, y, target, morale; } Order;
_Static_assert(sizeof(Order) == 10, "browser order layout");
static Order orders[BATTLE_RECORDS];
static BattleState battle;

// BATTLE.EXE 1000:48EA has just decoded the player's ICONS.PIC on MGRAPHIC
// page 1. Read the same page as driver slot 2 (19BD:0774) before it is reused.
const uint8_t *vga_page_rgba(const uint8_t *vram, bool transparent);
EM_JS(void, web_battle_icons, (const uint8_t *rgba), {
  Module.onBattleIcons(new Uint8ClampedArray(HEAPU8.buffer, rgba, 320 * 200 * 4));
});

// The original draw order, up to eight figures and a number per rank.
// Volley records contribute pixels but are never selectable units.
typedef struct { int16_t x, y, sprite; } Figure;
_Static_assert(sizeof(Figure) == 6, "browser figure layout");
static Figure figures[BATTLE_RECORDS * 9];
static int drawn;

void fieldwork_figure(int x, int y, int sprite)
{
  if (drawn < BATTLE_RECORDS * 9)
    figures[drawn++] = (Figure){ x, y, sprite };
}

// Use the original record layout (battle.h), excluding volley records.
// Exchange only these arrays and the command buffer with the page.
EM_JS(void, web_battle, (int live, const int16_t *info, const BattleUnit *units, int count,
                         const int8_t *terrain, const uint8_t *visible, Order *out, int cells,
                         const Figure *sprites, int n), {
  Module.onBattle(live, HEAP16.subarray(info >> 1, (info >> 1) + 14),
    HEAP16.subarray(units >> 1, (units >> 1) + count * 32),
    HEAP8.subarray(terrain, terrain + cells), HEAPU8.subarray(visible, visible + cells),
    HEAP16.subarray(out >> 1, (out >> 1) + count * 5),
    HEAP16.subarray(sprites >> 1, (sprites >> 1) + n * 3));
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
  // Both sides can turn, charge or strafe. Red can also stop or march, blue can hold.
  if (enemy ? o.action != 1 && o.action != 3 && o.action != 12 && o.action != 15
            : o.action != 2 && o.action != 3 && o.action != 5 && o.action != 12 && o.action != 15) return;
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
  if (o.action == 15) o.action = 5; // march without turning (1000:3B21)
  else if (o.action == 12)
  {
    if (o.target < 1 || o.target > count) return;
    BattleUnit *t = &units[o.target];
    if ((t->flags & 8) == enemy || !t->state || !memchr(battle.visible, o.target, BATTLE_MAP_W * BATTLE_MAP_H)) return;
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
  if (orders[i].action == 3) u->destFacing = orders[i].target;
  else if (orders[i].action == 15 || (o.x == u->x && o.y == u->y)) u->destFacing = u->facing;
  else u->destFacing = battle_atan2(o.x - u->x, o.y - u->y);
  if (battle.selected == i) battle.selected = 0;
}

// Testing only (?battletype=N, native/host.c): the battle type BATTLE.EXE reads
// from the shared block (battle_setup.c: 4, 7 and 9 the player defends, the rest
// the enemy; 0, 4, 5 and 6 castles). The campaign's value returns at the result.
int fieldwork_battle_type = -1;

static int savedType = -1;
extern bool fieldwork;

void fieldwork_trace(uint32_t addr)
{
  if (addr == 0x1000708E) // leave the last battlefield visible through the result jingle
  {
    web_end_battle();
    if (savedType != -1) shared_set_w(0x5A, (uint16_t)savedType);
    savedType = -1;
  }
  else if (addr == 0x100001FE && fieldwork_battle_type >= 0)
  {
    savedType = shared_w(0x5A);
    shared_set_w(0x5A, (uint16_t)fieldwork_battle_type);
  }
}

void fieldwork_orders(BattleState *b)
{
  int16_t info[] = {
    shared_i(0x5A), b->rank + 1, 2 - b->difficultyBonus, b->castle,
    b->playerSize, b->enemySize, b->generalship[0], b->generalship[1],
    b->playerFormation, b->enemyFormation, b->playerMirror, b->enemyMirror, b->retreat, b->season
  };
  memset(orders, 0, sizeof orders);
  web_battle(b->running, info, b->u + 1, b->units, b->terrain, b->visible, orders + 1,
             sizeof b->terrain, figures, drawn);
  drawn = 0;
  if (b->running && !b->retreat)
    for (int i = 1; i <= b->units; ++i) issue(b->u, b->units, i);
}

void fieldwork_morale(BattleState *b)
{
  if (b->retreat) return;
  for (int i = 1; i <= b->units; ++i)
    if (b->u[i].state) b->u[i].effMorale += orders[i].morale;
}

int fieldwork_run(uint16_t (*key)(void))
{
  if (!fieldwork) return 0;
  uint16_t page = asm_rd16(GAME_GRAPHICS_SEG, 0x1138 + 2);
  web_battle_icons(vga_page_rgba(far_ptr(page, 0), true));
  BattleState *b = &battle;
  memset(b, 0, sizeof *b);
  drawn = 0;
  BattleParameters p = {
    .battleType = shared_i(0x5A), .rank = shared_i(0x38),
    .playerSize = shared_i(0x64), .enemySize = shared_i(0x66),
    .playerGeneralship = shared_i(0x6C), .enemyGeneralship = shared_i(0x6E),
    .difficulty = shared_i(0x36), .cga = !shared_w(0x22), .soundMode = shared_i(0x310)
  };
  battle_read_parameters(b, &p);
  do {
    ba_bios_ticks();
    battle_generate_terrain(b, ((uint32_t)R.dx << 16) | R.ax);
  } while (!battle_choose_enemy_formation(b));

  for (;;)
  {
    battle_place_armies(b);
    battle_setup_frame(b);
    fieldwork_orders(b);
    uint16_t k;
    do { ba_frames(); k = key(); } while (!k);
    if (battle_setup_key(b, k)) break;
  }

  // Keep the original timer and keyboard (including Space to pause).
  b->running = 1;
  BattleKeys keys = {0};
  for (;;)
  {
    uint16_t start = ba_frames();
    if (battle_step(b, &keys)) break;
    keys.count = 0;
    while ((uint16_t)(ba_frames() - start) < 17)
    {
      uint16_t k = key();
      if (k && keys.count < 64)
      {
        keys.k[keys.count].pass = 0;
        keys.k[keys.count++].key = k;
      }
    }
  }

  // 1000:486A and 0446 count surviving men by side and convert them back
  // to campaign strength. Leave the original pre-battle totals in place.
  memcpy(DSP(0x5E2A), b->u, sizeof b->u);
  *P16(0x6688) = b->units;
  *P16(0x5E28) = b->records;
  *P16(0x6680) = b->playerHasUnits;
  *P16(0x6674) = b->enemyHasUnits;
  *P16(0x646E) = b->retreat;
  *P16(0x6686) = b->over;
  return 1;
}
