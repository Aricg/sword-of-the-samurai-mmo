// Exercise the same patched simulation as the browser, without the timer.
#include "battle.h"
#include <assert.h>
#include <stdio.h>
#include <string.h>

static int figures;
typedef struct { int x, y, sprite, viewers; } Figure;
static Figure drawn[BATTLE_RECORDS * 9];
void fieldwork_orders(BattleState *b) { figures = 0; }
void fieldwork_morale(BattleState *b) {}
void fieldwork_figure(int x, int y, int sprite, int viewers)
{
  assert(figures < BATTLE_RECORDS * 9);
  drawn[figures++] = (Figure){ x, y, sprite, viewers };
}

static BattleState b;
static const BattleKeys none;
static int cell(int x, int y) { return (y / 4 + 2) * BATTLE_MAP_W + x / 4 + 2; }

static void check_sprites(void)
{
  // Exercise every troop and volley row beyond both old map boundaries.
  const int bases[] = { 0, 16, 64, 48, 32, 80, 88, 0, 0, 24, 72, 56, 40 };
  b.units = b.records = 1;
  BattleUnit *u = &b.u[1];
  for (int flags = 1; flags <= 12; flags++)
  {
    if (!bases[flags]) continue;
    int number = flags <= 4;
    *u = (BattleUnit){ .id = 1, .flags = flags, .state = flags == 5 || flags == 6 ? 6 : 1,
      .men = 1, .x = 480 * 16, .y = 310 * 16, .spriteBase = battle_t16(0x16A0 + flags * 2) };
    for (int dir = 0; dir < 8; dir++)
      for (int edge = -0x1000; edge <= 0xfff; edge += 0x1fff)
      {
        u->facing = (int16_t)(dir * 0x2000 + edge);
        figures = 0;
        battle_setup_frame(&b);
        assert(figures == 1 + number && drawn[0].sprite == bases[flags] + dir);
        assert(drawn[0].x == 480 && drawn[0].y == 310);
        if (number) assert(drawn[1].sprite == 97);
      }
  }

  *u = (BattleUnit){ .id = 1, .flags = 1, .state = 1, .spriteBase = 16,
    .x = 480 * 16, .y = 310 * 16, .facing = -0x4000, .pendingTurn = 0x4000 };
  for (int n = 1; n <= 8; n++)
  {
    u->men = n * 6;
    figures = 0;
    battle_setup_frame(&b);
    assert(figures == n + 1 && drawn[0].sprite == 22 && drawn[n].sprite == 97);
    assert(drawn[n].x == 480 && drawn[n].y == (n == 1 || n == 3 ? 320 : 310));
  }
  u->state = 8; // only a turn to an attacker adds pendingTurn to the sprite heading
  figures = 0;
  battle_setup_frame(&b);
  assert(drawn[0].sprite == 16);
  u->flags = 9;
  u->state = 1;
  memset(b.terrain, -9, sizeof b.terrain);
  figures = 0;
  battle_setup_frame(&b);
  assert(!figures);

  // In a two-tab game each hidden rank and its local number are visible
  // only to its commander. On open ground the figures are shared.
  b.redRanks = 1;
  b.units = b.records = 2;
  *u = (BattleUnit){ .id = 1, .flags = 1, .state = 1, .men = 6, .x = 320 * 16, .y = 300 * 16, .unused32 = 1 };
  b.u[2] = (BattleUnit){ .id = 2, .flags = 9, .state = 1, .men = 6, .x = 320 * 16, .y = 100 * 16, .unused32 = 1 };
  for (int woods = 0; woods < 2; ++woods)
  {
    memset(b.terrain, woods ? -9 : 0, sizeof b.terrain);
    figures = 0;
    battle_setup_frame(&b);
    assert(figures == 4);
    assert(drawn[0].viewers == (woods ? 1 : 3));
    assert(drawn[1].viewers == 1 && drawn[1].sprite == 97);
    assert(drawn[2].viewers == (woods ? 2 : 3));
    assert(drawn[3].viewers == 2 && drawn[3].sprite == 97);
  }
}

// Others come to help both armies: their units march on from their own edge, and nobody's record or volley moves to somebody else.
static void check_reinforcements(void)
{
  memset(&b, 0, sizeof b);
  BattleParameters p = { 8, 2, 100, 100, 64, 64, 2, 0, 1 };
  battle_read_parameters(&b, &p);
  int seed = 7;
  do { battle_generate_terrain(&b, seed++); } while (!battle_choose_enemy_formation(&b));
  battle_place_armies(&b);
  b.running = b.redRanks = 1;
  int units = b.units, room = 0;
  for (int k = 0; k < 9; k++)
  {
    int first = b.units + 1, enemy = k & 1, came = battle_reinforce(&b, enemy, 40), men = 0;
    if (!came) break;
    room++;
    for (int i = first; i <= b.units; i++)
    {
      const BattleUnit *u = &b.u[i];
      men += u->men;
      assert(u->id == i && u->state == 5 && u->men > 0 && !(u->flags & 8) == !enemy);
      assert(enemy ? u->y < 20 * 16 && u->destY > u->y : u->y > 380 * 16 && u->destY < u->y);
    }
    assert(men == came);
    for (int i = 1; i <= b.units; i++)
    {
      int shoots = (b.u[i].flags & 7) == 3 || (b.u[i].flags & 7) == 4, volley = b.u[i].projectile;
      assert(shoots ? volley > b.units && volley <= b.records && b.u[volley].projectile == -1 : !volley);
      for (int o = 1; shoots && o < i; o++) assert(b.u[o].projectile != volley);
    }
  }
  assert(room >= 5 && b.units > units && b.records < BATTLE_RECORDS);
  for (int i = 0; i < 40; i++) battle_step(&b, &(BattleKeys){0});
  for (int i = units + 1; i <= b.units; i++) assert(!b.u[i].state || (b.u[i].y > 8 * 16 && b.u[i].y < 391 * 16));
}

int main(void)
{
  assert(BATTLE_MAP_W == 164 && BATTLE_MAP_H == 104);
  check_sprites();
  check_reinforcements();
  for (int type = 0; type < 10; type++)
    for (int rank = 1; rank <= 3; rank++)
    {
      memset(&b, 0, sizeof b);
      BattleParameters p = { type, rank, 100, 100, 64, 64, 1, 0, 1 };
      battle_read_parameters(&b, &p);
      int seed = 1000 + type * 3 + rank;
      do { battle_generate_terrain(&b, seed++); } while (!battle_choose_enemy_formation(&b));
      for (int choice = 0; choice < 6; choice++)
      {
        battle_place_armies(&b);
        figures = 0;
        battle_setup_frame(&b);
        assert(figures > 0 && b.records < 25);  // (what BATTLE.EXE's own records hold)
        for (int i = 1; i <= b.units; i++)
        {
          BattleUnit *u = &b.u[i];
          assert(u->state && u->x > 0 && u->x < 640 * 16);
          assert((u->flags & 8) ? u->y < 200 * 16 : u->y > 200 * 16);
          assert(u->wp2X >= 0 && u->wp2X <= 640 * 16 && u->wp2Y >= 0 && u->wp2Y <= 400 * 16);
        }
        battle_setup_key(&b, choice % 2 ? 0x4800 : 0x4B00);
      }
    }

  // March across both old boundaries. A second unit waits at the far edge.
  memset(&b, 0, sizeof b);
  b.running = b.sharedSound = 1;
  b.units = b.records = 2;
  b.u[1] = (BattleUnit){ .id = 1, .flags = 1, .state = 5, .men = 24, .morale = 65,
    .turnRate = 1024, .x = 310 * 16, .y = 190 * 16, .destX = 550 * 16, .destY = 350 * 16 };
  b.u[1].destFacing = battle_atan2(240, 160);
  b.u[2] = (BattleUnit){ .id = 2, .flags = 9, .state = 1, .men = 24, .morale = 65,
    .turnRate = 1024, .x = 622 * 16, .y = 350 * 16, .facing = -32768 };
  for (int i = 0; i < 500 && b.u[1].state == 5; i++) assert(!battle_step(&b, &none));
  assert(b.u[1].x == 550 * 16 && b.u[1].y == 350 * 16);
  assert(b.visible[cell(550, 350)] == 1 && b.visible[cell(622, 350)] == 2);
  b.u[1].state = 12;
  b.u[1].target = 2;
  for (int i = 0; i < 200 && b.u[1].state != 13; i++) assert(!battle_step(&b, &none));
  assert(b.u[1].state == 13);
  puts("Directional sprites, rank numbers, expanded deployment, march, visibility and melee passed.");
}
