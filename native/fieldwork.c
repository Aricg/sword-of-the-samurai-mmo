// Run the readable battle simulation between BATTLE.EXE's briefing and
// result routines. The larger grids live outside the 64 KB data segment.
#include "asm2c.h"
#include "battleexe_rt.h"
#include <emscripten.h>
#include <stdio.h>
#include <string.h>
#include "battle.h"
#include "battleexe.h"
#include "dsimage.h"
#include "exe.h"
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

// Standalone skirmish tabs skip the campaign. Use BATTLE's palette setup
// (1000:0CB6), graphics driver and PIC decoder on the player's local files.
EMSCRIPTEN_KEEPALIVE int skirmish_icons(void)
{
  ExeInfo exe;
  if (!exe_load("/MGRAPHIC.EXE", GAME_GRAPHICS_SEG, &exe)) return 0;
  battle_attach(far_ptr(BATTLE_DS, 0), GAME_SHARED_SEG, NULL);
  memcpy(g_ds, battle_tables, BATTLE_TABLES_SIZE);
  R = (Regs){ .ds = BATTLE_DS, .ss = BATTLE_DS, .sp = g_sp };
  PUSH(0x14ac); PUSH(3); PUSH(0x27cc); PUSH(0); ba_driver(15);
  R.sp += 4;
  PUSH(3); PUSH(0x27cc); PUSH(0); ba_driver(4);
  R.sp += 2;

  // The whole file fits above the decoder's work area in the data segment.
  FILE *f = fopen("/ICONS.PIC", "rb");
  if (!f) return 0;
  size_t n = fread(DSP(0x8000), 1, 0x7000, f);
  fclose(f);
  if (n < 24 || n == 0x7000 || *P16(0x8002) != 320 || *P16(0x8004) != 200) return 0;
  *P16(0x6470) = 0x8000;
  *P16(0x2216) = 0x8000 + n;
  ba_PicHeader();
  ba_LzwDecodeFar(0, 0xa000, 64000);
  web_battle_icons(vga_page_rgba(far_ptr(0xa000, 0), true));
  return 1;
}

// The original draw order, up to eight figures and a number per rank.
// Volley records contribute pixels but are never selectable units.
typedef struct { int16_t x, y, sprite; } Figure;
_Static_assert(sizeof(Figure) == 6, "browser figure layout");
static Figure figures[BATTLE_RECORDS * 9];
static Figure blueFigures[BATTLE_RECORDS * 9];
static int drawn, blueDrawn;

void fieldwork_figure(int x, int y, int sprite, int viewers)
{
  if ((viewers & 1) && drawn < BATTLE_RECORDS * 9)
    figures[drawn++] = (Figure){ x, y, sprite };
  if ((viewers & 2) && blueDrawn < BATTLE_RECORDS * 9)
    blueFigures[blueDrawn++] = (Figure){ x, y, sprite };
}

// Use the original record layout (battle.h), excluding volley records.
// Exchange only these arrays and the command buffer with the page.
EM_JS(void, web_battle, (int live, const int16_t *info, const BattleUnit *units, int count,
                         const int8_t *terrain, const uint8_t *visible, Order *out, int cells,
                         const Figure *sprites, int n, const Figure *blue, int m), {
  Module.onBattle(live, HEAP16.subarray(info >> 1, (info >> 1) + 14),
    HEAP16.subarray(units >> 1, (units >> 1) + count * 32),
    HEAP8.subarray(terrain, terrain + cells), HEAPU8.subarray(visible, visible + cells),
    HEAP16.subarray(out >> 1, (out >> 1) + count * 5),
    HEAP16.subarray(sprites >> 1, (sprites >> 1) + n * 3),
    HEAP16.subarray(blue >> 1, (blue >> 1) + m * 3));
});
EM_JS(void, web_end_battle, (void), { Module.onBattleEnd(); });

// A player commands each side in a skirmish. In single player the enemy AI commands blue.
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
  // Both sides can turn, charge or strafe. Human commanders can stop or march. The AI, which can have either side of a
  // battle of two commanders, can hold.
  int human = battle.redRanks || !enemy, ai = battle.redRanks || enemy;
  if (o.action != 3 && o.action != 12 && o.action != 15 && !(human && (o.action == 2 || o.action == 5)) && !(ai && o.action == 1)) return;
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

static int withdrawn; // two commanders: 1 red, 2 blue is leaving the field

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
    b->playerFormation, b->enemyFormation, b->playerMirror, b->enemyMirror, b->retreat | withdrawn, b->season
  };
  memset(orders, 0, sizeof orders);
  web_battle(b->running, info, b->u + 1, b->units, b->terrain, b->visible, orders + 1,
             sizeof b->terrain, figures, drawn, blueFigures, blueDrawn);
  drawn = blueDrawn = 0;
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
  memcpy(DSP(0x5E2A), b->u, 25 * sizeof *b->u);  // (as many as the program has)
  *P16(0x6688) = b->units;
  *P16(0x5E28) = b->records;
  *P16(0x6680) = b->playerHasUnits;
  *P16(0x6674) = b->enemyHasUnits;
  *P16(0x646E) = b->retreat;
  *P16(0x6686) = b->over;
  return 1;
}

// The skirmish server owns a separate WASM instance. It drives the same native
// battle one step at a time, without the DOS launcher, timer or keyboard.
static void two_commanders(int type, int rank, int red, int blue, int redGeneralship, int blueGeneralship)
{
  // Difficulty 2 gives neither army a bonus. Types 4, 5, 8 and 9 keep blue's own generalship.
  const BattleParameters p = {
    .battleType = type, .rank = rank, .playerSize = red, .enemySize = blue,
    .playerGeneralship = redGeneralship, .enemyGeneralship = blueGeneralship, .difficulty = 2, .soundMode = 1
  };
  memset(&battle, 0, sizeof battle);
  withdrawn = 0;
  shared_set_w(0x5A, p.battleType);
  battle_read_parameters(&battle, &p);
}

EMSCRIPTEN_KEEPALIVE void skirmish_start(uint32_t seed)
{
  two_commanders(8, 2, 100, 100, 64, 64);
  battle_generate_terrain(&battle, seed);
}

EMSCRIPTEN_KEEPALIVE void skirmish_deploy(int red, int redMirror, int blue, int blueMirror)
{
  if (battle.running || (unsigned)red >= 6 || (unsigned)blue >= 6) return;
  battle.playerFormation = red;
  battle.playerMirror = redMirror;
  battle.enemyFormation = blue;
  battle.enemyMirror = blueMirror;
  memset(battle.u, 0, sizeof battle.u);
  battle_place_armies(&battle);
  battle.redRanks = 0;
  for (int i = 1; i <= battle.units; ++i)
    if (!(battle.u[i].flags & 8)) ++battle.redRanks;
  for (int i = 1; i <= battle.units; ++i) battle.u[i].unused32 = (int16_t)(battle.u[i].flags & 8 ? i - battle.redRanks : i);
  battle_setup_frame(&battle);
  fieldwork_orders(&battle);
}

// A campaign's battle (scripts/campaign/battle.ts): sizes 1 to 128, armies by bit, 1 red and 2 blue. A castle is the
// defender's. Both armies find a formation for the ground, whoever leads them, so that the ground does not depend on
// it. The AI (ai) keeps its choice. A human starts from the first one of his role, as in the original.
EMSCRIPTEN_KEEPALIVE void encounter_start(uint32_t seed, int blueAttacks, int castle, int rank, int red, int blue,
  int redGeneralship, int blueGeneralship, int irregulars, int ai)
{
  two_commanders(blueAttacks ? castle ? 4 : 9 : castle ? 5 : 8, rank, red, blue, redGeneralship, blueGeneralship);
  for (int enemy = 0; enemy < 2; ++enemy)
    if (irregulars >> enemy & 1) battle_irregulars(&battle, enemy);
  int redFits, blueFits;
  do {
    battle_generate_terrain(&battle, seed++);
    redFits = battle_choose_formation(&battle, 0);
    blueFits = battle_choose_formation(&battle, 1);
  } while (!redFits || !blueFits);
  if (!(ai & 1)) battle.playerFormation -= battle.playerFormation % 3, battle.playerMirror = 0;
  if (!(ai & 2)) battle.enemyFormation -= battle.enemyFormation % 3, battle.enemyMirror = 0;
  skirmish_deploy(battle.playerFormation, battle.playerMirror, battle.enemyFormation, battle.enemyMirror);
}

EMSCRIPTEN_KEEPALIVE void skirmish_withdraw(int blue) { withdrawn |= blue ? 2 : 1; }

// Somebody marches onto the field of a battle under way with `size` more men, 1 to 128 as in encounter_start.
EMSCRIPTEN_KEEPALIVE int skirmish_reinforce(int blue, int size)
{
  return battle.running && !battle.over ? battle_reinforce(&battle, blue, size) : 0;
}

// Everybody alive, on the field or away from it: only the men who were cut down are losses (1000:04CA).
EMSCRIPTEN_KEEPALIVE int skirmish_men(int blue)
{
  int men = 0;
  for (int i = 1; i <= battle.units; ++i)
    if (!(battle.u[i].flags & 8) == !blue) men += battle.u[i].men;
  return men;
}

// 0 = live, 1 = red, 2 = blue, 3 = draw.
EMSCRIPTEN_KEEPALIVE int skirmish_step(void)
{
  static const BattleKeys none;
  battle.running = 1;
  for (int enemy = 0; enemy < 2; ++enemy)
    if (withdrawn >> enemy & 1) battle_withdraw(&battle, enemy);
  if (!battle_step(&battle, &none)) return 0;
  // The usual drawing pass precedes combat. Publish the survivors after
  // the final damage check so the loser doesn't keep a phantom last rank.
  battle_setup_frame(&battle);
  fieldwork_orders(&battle);
  return battle.playerHasUnits ? 1 : battle.enemyHasUnits ? 2 : 3;
}
