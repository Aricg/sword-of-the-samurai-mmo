// Two players in MELEE.EXE. The play server's melee (/MELEE) runs the original program, which knows one samurai,
// entity 0, and six others. Three ways to play:
//
// - Together and against each other, the second player is a second samurai. He lives in an enemy's slot; whenever
//   the program gives that slot its turn, the two samurai's records change places and the program runs its own
//   player's turn for him: his keys, bow and sword, doors, arrows and wounds are the original's. An enemy who is
//   after him takes his turn with the same exchange, so the AI needs no second target.
//   Against each other in a castle he is its owner, whom the first one is after. Or he defends its lord (/DEFENDED):
//   then the mission stays the first one's own, with its stairs, its lord and the duel it asks for. The program knows
//   one floor at a time, so the defender never takes the stairs, and falls back before an intruder who does.
// - Against the guards, the second player directs one alerted guard at a time. Only that guard's decisions are
//   replaced (where 1000:A8E2 would hunt, 1000:B11A, and whether to strike, 1000:A424).
#include <emscripten.h>
#include <stdlib.h>
#include <string.h>

#include "asm2c.h"
#include "cheats.h"
#include "dsimage.h"
#include "melee_ai.h"
#include "melee_versus.h"
#include "meleeexe.h"
#include "shared.h"
#include "vga.h"

bool melee_versus, melee_versus_native, melee_versus_alone, melee_versus_defended, melee_versus_blue, melee_versus_lord;
int melee_versus_play = PLAY_TOGETHER, melee_versus_mission = 0x1A, melee_versus_level = 1;
int melee_versus_wounded;
int melee_versus_ai;
int melee_versus_ninjas[2];
uint32_t melee_versus_ai_seed[2];

enum { LEFT = 1, RIGHT = 2, UP = 4, DOWN = 8, STRIKE = 16, ROWS = 98, COLUMNS = 77, CELLS = 154 };
enum { SECOND = 1 };  // the second samurai's slot
enum { DOWN_WAY = 4 };  // the program's direction to the bottom of the map

// The buttons down now, or tapped since the last time they were asked for: a role's directions or its strike.
EM_JS(int, web_melee_controls, (int role, int strike), { return Module.onMeleeControls(role, !!strike); });
// The guards' defender asked for another one since the last time.
EM_JS(int, web_melee_cycle, (void), { return Module.onMeleeCycle(); });
// The roles an AI goes on with from now on, for players who are gone: 1 role 0, 2 role 1.
EM_JS(int, web_melee_taken, (void), { return Module.onMeleeTaken ? Module.onMeleeTaken() : 0; });
// Somebody comes into the melee of a samurai alone: 1 at his side, 2 as the defender of the castle's lord, 3 to direct the guards; 4 more if he is
// wounded already. Told once, 0 otherwise.
EM_JS(int, web_melee_joined, (void), { return Module.onMeleeJoined ? Module.onMeleeJoined() : 0; });
// Each pass that a tick went by: see report() below.
EM_JS(void, web_melee_state, (const int16_t *s, int n), { Module.onMeleeState(HEAP16.slice(s >> 1, (s >> 1) + n)); });
// The end, from the shared block: won, fell, wounded, a duel asked for, escaped, ran away, fallen guards, all guards;
// then, of two enemies, who lost (0 or 1, or -1) and whether he fell; whether no enemy is left; the wounds of role 0 and of role 1's samurai.
EM_JS(void, web_melee_end, (const int16_t *s), { Module.onMeleeEnd(HEAP16.slice(s >> 1, (s >> 1) + 13)); });
// The whole map (320x400) and the palette, where each player's view of it starts, the cells each one knows (or null:
// all that is drawn), and who is where: never to be sent to the players as it is.
EM_JS(void, web_melee_frame, (const uint8_t *pixels, const uint8_t *palette, int floor, int paused, int first, int second,
                              const uint8_t *seen, int active, int visible, const uint8_t *xs, const uint8_t *ys,
                              const uint8_t *wounds, const uint8_t *ninjas, int houses, const int16_t *rects, const uint8_t *roofs,
                              int inside0, int inside1, int hired0, int hired1), {
  const actors = [];
  for (let i = 0; i < 7; i++)
    actors.push(active & (1 << i) ? {
      x: HEAPU16[(xs >> 1) + i], y: HEAPU16[(ys >> 1) + i],
      wounds: HEAPU8[wounds + i], visible: !!(visible & (1 << i)),
      ninja: !!HEAPU8[ninjas + i], hired: [!!(hired0 & (1 << i)), !!(hired1 & (1 << i))]
    } : null);
  const list = [];
  for (let k = 0, at = roofs; k < houses; k++) {
    const [x, y, width, height, cell0, way0, cell1, way1] = HEAP16.subarray((rects >> 1) + 8 * k, (rects >> 1) + 8 * k + 8);
    const doors = [[cell0, way0], [cell1, way1]].filter(([cell]) => cell >= 0).map(([cell, way]) => ({ cell, way }));
    list.push({ x, y, width, height, doors, pixels: HEAPU8.slice(at, at + width * height) });
    at += width * height;
  }
  Module.onMeleeFrame(HEAPU8.subarray(pixels, pixels + 128000), HEAPU8.subarray(palette, palette + 768),
    { floor, scroll: 0, paused: !!paused, actors, views: [first, second],
      seen: seen ? [HEAPU8.slice(seen, seen + 154), HEAPU8.slice(seen + 154, seen + 308)] : null,
      roofs: list, inside: [inside0 - 1, inside1 - 1] });
});

// Whether anybody looks at the screens: without them a test runs faster.
EM_JS(int, web_melee_watched, (void), { return !!Module.onMeleeFrame; });
static bool watched(void)
{
  static int is = -1;
  if (is < 0) is = web_melee_watched();
  return is;
}

// Whether the next screen would be shown: the program draws 70 a second, and copying each costs a slow host its frames.
EM_JS(int, web_melee_due, (void), { return Module.meleeFrameDue ? +Module.meleeFrameDue() : 1; });

static uint8_t *ds(void) { return far_ptr(MELEE_DS, 0); }
static uint16_t word(int at) { return *(uint16_t *)(ds() + at); }
static void set_word(int at, int v) { *(uint16_t *)(ds() + at) = (uint16_t)v; }
static uint8_t arg(int k) { return *far_ptr(R.ss, (uint16_t)(R.sp + 2 + 2 * k)); }
static int skip(void)
{
  R.sp = (uint16_t)(R.sp + 2);  // the near return
  return 1;
}
static int answer(int ax)
{
  R.ax = (uint16_t)ax;
  return skip();
}
// The routine itself, from its own hook: the next time it is entered it runs.
static int through;
static int call(int routine, int a, int b)
{
  through = routine;
  int ax = melee_call(routine, a, b, 0, 0);
  through = 0;
  return ax;
}

static bool castle(void) { return ds()[0x353A] == 1; }
static bool intrusion(void) { return ds()[0x34AE + ds()[0x3450]]; }  // 1000:7122: else the samurai defends the place
static uint8_t room(int cell) { return ds()[0x9EFF + (ds()[0x3558] * 180 + cell) * 7]; }

static uint16_t lastTick;
static int waited, ticks;

// ---- two samurai

static bool second;        // he stands, in his slot
static int lead;           // which player the program's own samurai is: the survivor, once one of two allies falls
static bool exchanged;     // the two records are in each other's place
static int turn = -1;      // whose turn it is, -1 for nobody's
static int loser = -1;     // of two enemies
static bool loserFell;
static bool seated;        // the lord of the castle sits until his player touches a key
static bool arrive;        // the second one follows to another floor
static bool revealing;     // the whole floor is shown, which nobody has seen by himself
static bool quiet;         // no look at whether the melee is over (1000:4712)
static int wounds[2];
static uint8_t seen[2][3][CELLS];

static bool allies(void) { return melee_versus_play == PLAY_TOGETHER; }
static bool enemies(void) { return melee_versus_play == PLAY_AGAINST; }
static bool defended(void) { return enemies() && melee_versus_defended && castle() && intrusion(); }
static bool rivals(void) { return enemies() && !defended(); }  // they are after each other, and the mission is put aside
static int role_at(int e) { return e ? 1 - (lead ^ exchanged) : lead ^ exchanged; }
static int slot_of(int role) { return role_at(0) == role ? 0 : second ? SECOND : -1; }
// Whose men the others are, of two enemies: the owner's. In the open they are nobody's.
static int master(void) { return !enemies() || !castle() ? -1 : intrusion() ? 1 : second ? 1 : -1; }

// What the program keeps of each entity: bytes, words, and words with his arrow's seven further on.
static const uint16_t records8[] = { 0x3568, 0x72D0, 0x734C, 0x7353, 0x735D, 0x757E, 0x7596, 0x772A, 0x774F, 0x7776,
  0x7786, 0x778E, 0x79EE, 0x7D80, 0x8134, 0x8560, 0x85FE, 0x8940, 0x8947, 0x89F6, 0x8B36, 0x8BD8, 0x8BE4, 0x9AF0,
  0x9B06, 0x9B8D, 0x9CE2, 0x9D86, 0x9D97, 0x9DD5, 0x9DDC, 0x9E18, 0x9E24, 0xADE4, 0xAE3E, 0xAE45, 0xAE4C, 0xAE5A,
  0xAE64, 0xAE6B, 0xAEAC, 0xAEFC };
static const uint16_t records16[] = { 0x58, 0x66, 0x74, 0x82, 0x90, 0x9E, 0xAC, 0xBA, 0xC8, 0xD6, 0x7758, 0x7768, 0x894E,
  0x9B96, 0x9BA4 };
static const uint16_t arrows16[] = { 0x72D8, 0x730C, 0x8592, 0x85CA, 0x9B14, 0x9DA0, 0x9DE4, 0x9EC8, 0xAE08, 0xAE74, 0xAEB4 };
// And of its player alone: his last direction, where he was lately, which enemies he sees.
static const struct { uint16_t at, n; } own[] = { { 0x3980, 1 }, { 0x9B74, 2 }, { 0x357A, 17 }, { 0x9D90, 7 } };
static uint8_t others[1 + 2 + 17 + 7];

#define COUNT(a) (int)(sizeof(a) / sizeof *(a))
static void swap(int a, int b, int n)
{
  uint8_t *d = ds();
  for (int k = 0; k < n; k++)
  {
    uint8_t t = d[a + k];
    d[a + k] = d[b + k];
    d[b + k] = t;
  }
}
static void swap_records(int e)  // entity 0's and another's
{
  for (int k = 0; k < COUNT(records8); k++) swap(records8[k], records8[k] + e, 1);
  for (int k = 0; k < COUNT(records16); k++) swap(records16[k], records16[k] + 2 * e, 2);
  for (int k = 0; k < COUNT(arrows16); k++)
    swap(arrows16[k], arrows16[k] + 2 * e, 2), swap(arrows16[k] + 14, arrows16[k] + 14 + 2 * e, 2);
}
static void copy_records(int to, int from)
{
  uint8_t *d = ds();
  for (int k = 0; k < COUNT(records8); k++) d[records8[k] + to] = d[records8[k] + from];
  for (int k = 0; k < COUNT(records16); k++) set_word(records16[k] + 2 * to, word(records16[k] + 2 * from));
  for (int k = 0; k < COUNT(arrows16); k++) set_word(arrows16[k] + 2 * to, word(arrows16[k] + 2 * from));
}
static void exchange(void)
{
  swap_records(SECOND);
  uint8_t *d = ds(), *o = others;
  for (int k = 0; k < COUNT(own); k++)
    for (int i = 0; i < own[k].n; i++, o++)
    {
      uint8_t t = d[own[k].at + i];
      d[own[k].at + i] = *o;
      *o = t;
    }
  exchanged = !exchanged;
}

// The enemies find the player by a map of the way to him (1000:C722), which the program keeps up to date as he
// moves. The second samurai's is made the same way, aside.
static uint16_t ways[CELLS];
static int waysTo = -1, waysAge;
static uint8_t *way_map(void) { return ds() + 0x914C + ds()[0x7D88] * 0x134; }
static void ways_to(int cell, uint16_t *found)
{
  static uint8_t kept[0x10000];
  uint8_t *d = ds();
  memcpy(kept, d, sizeof kept);
  call(0xC722, 0, cell);
  memcpy(found, way_map(), CELLS * sizeof *found);
  memcpy(d, kept, sizeof kept);
}
static void find_ways(int elapsed)
{
  const uint8_t *d = ds();
  int to = d[0x3558] << 8 | d[0xAE64 + SECOND];
  waysAge += elapsed;
  if (to == waysTo && waysAge < 120) return;
  waysTo = to;
  waysAge = 0;
  ways_to(d[0xAE64 + SECOND], ways);
}
static void trade_ways_for(uint16_t *other)
{
  uint16_t t[CELLS];
  memcpy(t, way_map(), sizeof t);
  memcpy(way_map(), other, sizeof t);
  memcpy(other, t, sizeof t);
}
static void trade_ways(void) { trade_ways_for(ways); }
static int distance(int a, int b)
{
  const uint8_t *d = ds();
  return abs(d[0x7776 + a] - d[0x7776 + b]) + abs(d[0x79EE + a] - d[0x79EE + b]);
}

static int view_of(int e)  // 1000:0870, with the map's last row at the bottom
{
  int y = word(0x730C + 2 * e) - 100;
  return y < 0 ? 0 : y > 192 ? 192 : y & ~1;
}
static bool anyone_sees(int e, int above, int below)  // 1000:B706 and B6CC, for two screens
{
  int y = word(0x730C + 2 * e);
  for (int k = 0; k <= SECOND; k += SECOND)
    if (y + above > view_of(k) && y + below < view_of(k) + 200) return true;
  return false;
}

static void put(int e, int tile)
{
  uint8_t *d = ds();
  d[0xAEFC + e] = 0;
  set_word(0x894E + 2 * e, tile);
  d[0xAE64 + e] = (uint8_t)(tile / COLUMNS / 7 * 11 + tile % COLUMNS / 7);
  d[0xADE4 + e] = d[0xAE64 + e];
  melee_call(0x87E8, e, 0, 0, 0);
  melee_call(0x8824, e, 0, 0, 0);
}
// The tiles that can be walked to from this one, nearest first.
static int around(uint16_t *tiles, int from)
{
  static const int8_t steps[4] = { 1, -1, -COLUMNS, COLUMNS };
  static uint8_t been[ROWS * COLUMNS];
  memset(been, 0, sizeof been);
  int n = 0;
  tiles[n++] = (uint16_t)from;
  been[tiles[0]] = 1;
  for (int k = 0; k < n; k++)
    for (int s = 0; s < 4; s++)
    {
      int to = tiles[k] + steps[s];
      if (to < 0 || to >= ROWS * COLUMNS || been[to] || !ds()[0x5B0 + to]) continue;
      been[to] = 1;
      tiles[n++] = (uint16_t)to;
    }
  return n;
}
static bool free_tile(int self, int tile, int apart)
{
  const uint8_t *d = ds();
  int x = tile % COLUMNS, y = tile / COLUMNS;
  if (x < 4 || x > COLUMNS - 5 || y < 4 || y > ROWS - 4) return false;
  for (int e = 0; e < 7; e++)
    if (e != self && d[0xAE6B + e] && abs(d[0x7776 + e] - x) < apart && abs(d[0x79EE + e] - y) < apart) return false;
  return true;
}
static void put_near(int e, int tile)
{
  static uint16_t tiles[ROWS * COLUMNS];
  int n = around(tiles, tile), k = 1;
  while (k < n - 1 && !free_tile(e, tiles[k], 5)) k++;
  put(e, tiles[k]);
}
static void put_beside(void) { put_near(SECOND, word(0x894E)); }
static void put_far(void)
{
  static uint16_t tiles[ROWS * COLUMNS];
  int n = around(tiles, word(0x894E)), k = n - 1 - n / 4 * melee_call(0x170E, 100, 0, 0, 0) / 100;
  while (k > 1 && !free_tile(SECOND, tiles[k], 8)) k--;
  put(SECOND, tiles[k]);
}

static int middle(int cell) { return (cell / 11 * 7 + 3) * COLUMNS + cell % 11 * 7 + 3; }
// The defender stands where the intruder has to pass: by the lord, at the next stairs up, or if he comes down from
// there at the way out (1000:3E92 and 3EC8 have the stairs' cells).
static void put_in_way(void)
{
  const uint8_t *d = ds();
  int floor = d[0x3558], up = word(0x3544 + 2 * floor), down = floor ? word(0x354A + 2 * floor) : d[0x9AF7];
  put_near(SECOND, floor == d[0x7364] ? word(0x9B72) : middle(up == d[0xAE64] ? down : up));
}

static void begin(void)
{
  uint8_t *d = ds();
  copy_records(SECOND, 0);
  uint8_t *o = others;
  for (int k = 0; k < COUNT(own); k++) memcpy(o, d + own[k].at, own[k].n), o += own[k].n;
  d[0x757E + SECOND] = 0;
  second = true;
  if (allies()) put_beside();
  else if (!castle()) put_far();
  else if (defended()) put_in_way();
  else if (intrusion())  // the lord in his room, as 1000:6DE8 and 7004 place him
  {
    put(SECOND, word(0x9B72));
    melee_call(0xBE2E, 3, d[0x3558], word(0x9B72), 2);
    seated = true;
  }
  else  // the intruder at the door, or at the stairs, as 1000:3D90
  {
    int cell = d[0x3558] ? d[0x354A + 2 * d[0x3558]] : d[0x9AF7];
    put(SECOND, middle(cell));
  }
}
static void stand_up(void)
{
  uint8_t *d = ds();
  int x = word(0x9B72) % COLUMNS * 4, y = word(0x9B72) / COLUMNS * 4;
  seated = false;
  melee_call(0xBEAE, 3, 0, 0, 0);
  // what was under him, as 1000:2B38 has a room drawn again
  set_word(0x8BEC, x > 24 ? x - 24 : 0);
  set_word(0x8D22, x + 40);
  set_word(0x9AEC, y > 24 ? y - 24 : 0);
  set_word(0x9AEE, y + 40);
  d[0x355B] = 1;
}

static void see(int cell)
{
  const uint8_t *d = ds();
  uint8_t *mine = seen[role_at(0)][d[0x3558] % 3], r = room(cell);
  if (revealing || cell >= CELLS || mine[cell]) return;
  if (!r) mine[cell] = 1;
  else
    for (int c = 0; c < CELLS; c++) mine[c] |= room(c) == r;
}

// The samurai's sprites are purple: each player's is painted in his own colour, where the drawing changed the map.
static uint32_t page(int n) { return n == 2 ? 0x4000 : n == 4 ? 0x8000 : 0; }
static void draw_samurai(int e)
{
  enum { SIZE = 56, BEFORE = 24, BYTES = SIZE / 8 + 1 };
  static uint8_t before[SIZE][BYTES][4];
  if (!watched())
  {
    call(0x929C, arg(0), e);
    return;
  }
  int left = word(0x72D8 + 2 * e) - BEFORE, top = word(0x730C + 2 * e) - BEFORE, first = left >> 3;
  uint32_t start = page(2);
  // (eight pixels at a time, a bit of each plane)
  for (int y = 0; y < SIZE; y++)
    for (int b = 0; b < BYTES; b++)
    {
      uint32_t a = (start + (uint32_t)(top + y) * 40 + (uint32_t)(first + b)) & 0xFFFF;
      for (int p = 0; p < 4; p++) before[y][b][p] = vga.plane[p][a];
    }
  call(0x929C, arg(0), e);
  bool dark = (role_at(e) == 1) != melee_versus_blue;  // colour 1 for 5, else 4
  for (int y = 0; y < SIZE; y++)
    for (int b = 0; b < BYTES; b++)
    {
      if (first + b < 0 || first + b >= 40 || top + y < 0 || top + y >= 400) continue;
      uint32_t a = (start + (uint32_t)(top + y) * 40 + (uint32_t)(first + b)) & 0xFFFF;
      uint8_t purple = 0;
      for (int p = 0; p < 4; p++) purple |= before[y][b][p] ^ vga.plane[p][a];
      purple &= vga.plane[0][a] & (uint8_t)~vga.plane[1][a] & vga.plane[2][a];
      if (!b) purple &= (uint8_t)(0xFF >> (left & 7));
      if (b == BYTES - 1) purple &= (uint8_t)~(0xFF >> (left & 7));
      vga.plane[dark ? 2 : 0][a] &= (uint8_t)~purple;
    }
}
// The whole map, 320x400, in the palette's colours: eight pixels of the four planes at a time.
static void copy_map(uint8_t *map)
{
  static uint64_t spread[256];  // a byte's bits, the highest first, a byte each
  uint8_t colours[16];
  uint32_t start = page(2);
  if (!spread[1])
    for (int v = 0; v < 256; v++)
      for (int k = 0; k < 8; k++) spread[v] |= (uint64_t)(v >> (7 - k) & 1) << 8 * k;
  for (int c = 0; c < 16; c++) colours[c] = vga.attr[c & vga.attr[0x12]] & 0x3F;
  for (uint32_t at = 0; at < 40 * 400; at++)
  {
    uint32_t a = (start + at) & 0xFFFF;
    uint64_t eight = spread[vga.plane[0][a]] | spread[vga.plane[1][a]] << 1 | spread[vga.plane[2][a]] << 2 | spread[vga.plane[3][a]] << 3;
    for (int k = 0; k < 8; k++) *map++ = colours[eight >> 8 * k & 15];
  }
}

// The program draws through its graphics driver, which works on the VGA's registers byte by byte: most of a melee's time, if
// the VGA has to be played as well. These two do the same straight to the planes. They leave it to the program (false) where
// the driver is another one, and leave the registers as the driver does.
static bool own_driver(int slot) { return vga.planar && *(const uint16_t *)(ds() + 0x46CC + 5 * slot + 3) != 0x19BD; }
// The driver's writes to the VGA's ports also tell the timer chip how late it is (pit.c: lastT), which decides when its next
// interrupt comes: without one, the game's clock goes differently.
static void driver_ports(void)
{
  asm_port_out(0x3C4, 2);
  asm_port_out(0x3CE, 8);
}
static int view_height(void) { return ds()[0x35D4 + ds()[0x4C]] + 200; }  // of the shown page, page 0
static bool shown_only(int to) { return !to && ds()[0x4C] != 2; }          // to page 0: only the part in view

// 1000:902E copies a part of a page to another.
static bool copy_part(void)
{
  const int16_t *a = (const int16_t *)far_ptr(R.ss, (uint16_t)(R.sp + 2));
  int from = a[0], to = a[5];
  if ((from != 0 && from != 2 && from != 4) || (to != 0 && to != 2 && to != 4) || !own_driver(18)) return false;
  int x = a[1] < 0 ? 0 : a[1] > 319 ? 319 : a[1], y = a[2] < 0 ? 0 : a[2] > 399 ? 399 : a[2];
  int w = a[3] > 320 - x ? 320 - x : a[3], h = a[4] > 399 - y ? 399 - y : a[4];
  set_word(0x35B0, from);
  set_word(0x35C2, to);
  set_word(0x8B34, word(0x8B34) + 1);
  if (shown_only(to))
  {
    int top = word(0x50), bottom = top + view_height();
    y = a[2] < top ? top : a[2];
    h = a[4] > bottom - y ? bottom - y : a[4];
    if (a[2] + a[4] <= top) return true;
  }
  if (w <= 0 || h <= 0) return true;
  int first = x >> 3, last = (x + w - 1) >> 3;
  uint8_t left = (uint8_t)(0xFF >> (x & 7)), right = (uint8_t)(0xFF80 >> ((x + w - 1) & 7));
  if (first == last) left &= right;
  for (int p = 0; p < 4; p++)
    for (int row = y; row < y + h; row++)
    {
      const uint8_t *source = vga.plane[p] + page(from) + row * 40;
      uint8_t *target = vga.plane[p] + page(to) + row * 40;
      target[first] = (uint8_t)((target[first] & ~left) | (source[first] & left));
      if (first == last) continue;
      memmove(target + first + 1, source + first + 1, (size_t)(last - first - 1));
      target[last] = (uint8_t)((target[last] & ~right) | (source[last] & right));
    }
  // (all planes written, the first one read)
  driver_ports();
  vga.seq[2] = 0x0F;
  vga.gc[4] = 0;
  if (last > first + 1) vga.gc[8] = 0xFF;
  *far_ptr(0x4887, 0x1C76) = 0x0F;
  *far_ptr(0x4887, 0x1C78) = 0;
  return true;
}

// 1000:8DDE draws a sprite on a page, all but its colour 0. A sprite: its width and height, then for each row how many bytes
// it has, how many are left out before them, and the bytes, of eight pixels in four planes.
static bool draw_sprite(void)
{
  const int16_t *a = (const int16_t *)far_ptr(R.ss, (uint16_t)(R.sp + 2));
  int to = a[0], y = a[3];
  if ((to != 0 && to != 2 && to != 4) || !own_driver(7)) return false;
  bool part = shown_only(to);
  int top = part ? word(0x50) : 0, lowest = part ? view_height() - 1 : 399;
  set_word(0x358C, to);
  set_word(0x358C + 4, top);
  set_word(0x358C + 8, lowest);
  y -= part ? top : 0;
  int x = a[2], furthest = (int16_t)word(0x358C + 6), aside = (int16_t)word(0x358C + 2);
  const uint8_t *sprite = far_ptr(word(0x8DC2 + 2 * (uint16_t)a[1]), 0);
  int w = *(const uint16_t *)sprite, h = *(const uint16_t *)(sprite + 2);
  int first = x < 0 ? 0 : x, last = x + w - 1 > furthest ? furthest : x + w - 1;
  if (first > last || y > lowest || y + h <= 0) return true;
  uint8_t clip[42] = { 0 };  // the pixels of a row that may change
  for (int k = first + aside; k <= last + aside; k++)
    if (k >= 0 && k < 320) clip[k >> 3] |= (uint8_t)(0x80 >> (k & 7));
  const uint8_t *data = sprite + 4;
  for (int row = 0; row < h && y + row <= lowest; row++)
  {
    int n = *(const uint16_t *)data, start = *(const uint16_t *)(data + 2);
    data += 4;
    if (y + row >= 0)
    {
      uint32_t line = page(to) + (uint32_t)(top + y + row) * 40;
      for (int k = 0; k < n; k++)
      {
        const uint8_t *four = data + 4 * k;
        uint8_t solid = four[0] | four[1] | four[2] | four[3];
        if (!solid) continue;
        int at = x + aside + 8 * (start + k), off = at & 7;
        at >>= 3;
        for (int half = 0; half < 2; half++)  // (the two bytes of the page it lies across)
        {
          if (at + half < 0 || at + half >= 40) continue;
          uint8_t mask = (uint8_t)(half ? solid << (8 - off) : solid >> off) & clip[at + half];
          if (!mask) continue;
          for (int p = 0; p < 4; p++)
          {
            uint8_t *target = &vga.plane[p][(line + (uint32_t)(at + half)) & 0xFFFF];
            *target = (uint8_t)((*target & ~mask) | ((half ? four[p] << (8 - off) : four[p] >> off) & mask));
          }
        }
      }
    }
    data += 4 * n;
  }
  driver_ports();
  vga.seq[2] = 0x0F;
  vga.gc[8] = 0xFF;
  *far_ptr(0x4887, 0x1C72) = 0xFF;
  *far_ptr(0x4887, 0x1C76) = 0x0F;
  return true;
}

// One entity's turn (1000:1230).
static void take_turn(int e)
{
  if (e == SECOND)
  {
    exchange();
    turn = role_at(0);
    if (seated && ds()[0x9E18] > (melee_versus_wounded >> 1 & 1)) stand_up();  // struck, not wounded before
    call(0x1230, 0, 0);
    exchange();
  }
  else if (!e)
  {
    turn = lead;
    call(0x1230, 0, 0);
  }
  else
  {
    bool after = master() < 0 ? distance(e, SECOND) < distance(e, 0) : master() != role_at(SECOND);
    if (after) exchange(), trade_ways();
    call(0x1230, e, 0);
    if (after) trade_ways(), exchange();
  }
  turn = -1;
}

// 1000:AAAE, a samurai is dead.
static void die(void)
{
  uint8_t *d = ds();
  wounds[role_at(0)] = 2;
  if (enemies() && !(defended() && role_at(0) == 1))
  {
    if (loser < 0) loser = role_at(0), loserFell = true;
    call(0xAAAE, 0, 0);
    melee_call(0xA864, 0, 0, 0, 0);
    return;
  }
  quiet = true;
  call(0xAAAE, 0, 0);
  quiet = false;
  d[0x34A8] = 0;
  d[0x85FE] = 0;  // (whom he carried lies on the floor, and the next guard in his slot carries nobody)
  second = false;
  if (exchanged) return;
  // the program goes on with the one who is left
  exchange();
  exchanged = false;
  lead = 1 - lead;
}

static int samurai_fn(uint32_t addr)
{
  uint8_t *d = ds();
  int e;
  switch (addr)
  {
  case 0x10002462:  // the castle is laid out: the lord is at home
    if (enemies() && castle() && intrusion()) d[0x48] = 1;
    break;
  case 0x10006DE8:  // ... on the floor of the door, so that both players share it
    if (rivals())
    {
      uint8_t mission = d[0x3450], floor = d[0x759D];
      d[0x3450] = 7;  // (not one with a place of its own for him)
      d[0x759D] = 0;
      call(0x6DE8, 0, 0);
      d[0x3450] = mission;
      d[0x759D] = floor;
      return skip();
    }
    break;
  case 0x1000C7A8:  // the map is about to be drawn: the owner knows his castle, the intruder's screen hides it
    if (enemies() && castle())
      for (int c = 0; c < CELLS; c++) d[0x9EFC + (d[0x3558] * 180 + c) * 7] = 1;
    break;
  case 0x100044A4:
    if (!second && !ticks && loser < 0)
    {
      begin();
      d[0x9E18] = melee_versus_wounded & 1;
      d[0x9E18 + SECOND] = melee_versus_wounded >> 1 & 1;
    }
    else if (arrive && defended()) put_in_way();
    else if (arrive) put_beside();
    arrive = false;
    break;
  case 0x100045CA:
    if (enemies() && melee_versus_alone) return skip();
    break;
  case 0x10004DEE:  // more of them
    if (enemies() && melee_versus_alone) return skip();
    break;
  case 0x10003DAC:
  case 0x10003DE0:  // the stairs
    if (rivals() || (defended() && exchanged)) return skip();
    break;
  case 0x10008040:  // the edge of the map: two enemies in the open fight it out
    if (enemies() && !castle() && !arg(0)) return skip();
    break;
  case 0x10007004:  // the lord at home: shown
    if (rivals()) return skip();
    break;
  case 0x1000D858:  // and met for a duel
    if (rivals() || (defended() && exchanged)) return skip();
    break;
  case 0x10006006:  // a door, or the way out of the castle
    if (defended() && exchanged && arg(0) / 11 == 13 && arg(1) == DOWN_WAY) return skip();
    break;
  case 0x10004712:
    if (quiet || rivals()) return skip();
    break;
  case 0x1000A864:  // the end, of a player's doing: he left
    if (rivals() && loser < 0 && turn >= 0) loser = turn;
    break;
  case 0x10002DC6:
    if (!arg(0)) see(arg(1));
    break;
  case 0x10009F8A:  // after the program looked whom its player sees
    if (second && allies()) d[0x9D90 + SECOND] = 0;
    break;
  }
  if (!second)
  {
    if ((addr == 0x1000929C && !arg(1)) || (addr == 0x1000AAAE && !arg(0)))
    {
      if (addr == 0x1000929C) draw_samurai(0);
      else if (allies()) wounds[lead] = 2;
      if (addr == 0x1000929C) return skip();
    }
    return cheats_melee_fn(addr);
  }
  switch (addr)
  {
  case 0x10001230: take_turn(arg(0)); return skip();
  case 0x10006BC2:  // the mission's end: the program asks only whether its own samurai carries the hostage out
  {
    uint8_t own = d[0x85FE];
    if (!allies() || own || !d[0x85FE + SECOND]) break;
    d[0x85FE] = d[0x85FE + SECOND];
    call(0x6BC2, 0, 0);
    d[0x85FE] = own;
    return skip();
  }
  case 0x10000A62:  // an arrow in flight
    if (arg(0) != SECOND) break;
    exchange();
    call(0x0A62, 0, 0);
    exchange();
    return skip();
  case 0x1000AAAE:
    if (arg(0)) break;
    die();
    return skip();
  case 0x1000929C:
    if (arg(1) > SECOND) break;
    draw_samurai(arg(1));
    return skip();
  case 0x1000A2F2:
    if (seated && role_at(arg(0)) == 1 && arg(0) <= SECOND) return answer(0);
    break;
  case 0x10009486:  // the first of his sprites, as the player's
    if (arg(0) != SECOND || word(0xBA + 2 * SECOND) & 8) break;
    return answer(d[0x8B36 + SECOND] ? 0x2D : 1);
  case 0x10000834:  // the program's screen follows its own samurai
    if (exchanged) return skip();
    break;
  case 0x1000B706: return answer(!arg(0) || anyone_sees(arg(0), 0, 8));
  case 0x1000B6CC: return answer(!arg(0) || anyone_sees(arg(0), 0x18, 0));
  case 0x1000C722:
    if (exchanged && !arg(0)) return skip();
    break;
  case 0x10001938:  // a blow at either samurai counts the same
    if (arg(0) != SECOND) break;
    R.dx = 0;
    return answer(3);
  case 0x1000A6FC:  // nobody strikes his own men, or they him
  case 0x10000D04:
  {
    int a = arg(0), b = arg(1), m = master();
    bool ours = m >= 0 && (a <= SECOND ? role_at(a) == m : true) && (b <= SECOND ? role_at(b) == m : true);
    if (ours) return answer(0);
    break;
  }
  case 0x1000AA12:
    if (arg(0) == SECOND && arg(1)) return skip();
    break;
  case 0x10001CA2:
  case 0x10001CE4:  // fear
  case 0x1000734A:
  case 0x1000475E:
  case 0x100048AA:  // somebody else in his slot
    if (arg(0) == SECOND) return skip();
    break;
  case 0x10004DC0:
    e = 0;
    for (int k = 1; k < 7; k++) e += k != SECOND && d[0xAE6B + k];
    return answer(e);
  case 0x10004CA6:  // another floor
    for (int k = 1; k < 7; k++)
      if (k != SECOND) d[0xAE6B + k] = 0;
    d[0x757E + SECOND] = 0;
    arrive = true;
    return skip();
  case 0x1000BA90:  // whom the player sees is alarmed, and whom he does not see forgets: but not if the other one does
  {
    // (a defender who has not found the intruder does not set the guards on him)
    if (defended() && exchanged && !d[0x9D90 + SECOND] && !(room(d[0xAE64]) && room(d[0xAE64]) == room(d[0xAE64 + SECOND]))) return skip();
    uint8_t present[7];
    memcpy(present, d + 0xAE6B, 7);
    d[0xAE6B + SECOND] = 0;
    for (int k = 1; k < 7; k++)
      if (others[sizeof others - 7 + k] || (room(d[0xAE64 + k]) && room(d[0xAE64 + k]) == room(d[0xAE64 + SECOND])))
        if (!d[0x9D90 + k]) d[0xAE6B + k] = 0;
    call(0xBA90, 0, 0);
    memcpy(d + 0xAE6B, present, 7);
    return skip();
  }
  }
  return cheats_melee_fn(addr);
}

// ---- hired ninja

// Up to three of the program's own ninja fight for a samurai, in enemies' slots. The program's enemies only know entity
// 0 as their target: for a ninja's turn his quarry (or, with nobody to fight, the samurai he follows) takes that place,
// and for the turn of an enemy who has a ninja nearer than any samurai, that ninja does.
enum { HIRED_LAST = 5, NINJA_CLASS = 2, KEEP_NEAR = 8, SEES = 20 };
static int hired[7];        // 1 + the role he serves, 0 for everybody else
static int hiredWounds[7];
static bool hiredPlaced;    // they stand on this floor
static int guise;           // whose place entity 0 has for this turn, 0 for his own
static bool resting;        // he stays where he is
static bool mourning;       // one of them dies: no enemy is afraid
static uint16_t hiredWays[7][CELLS];
static int hiredTo[7], hiredSince[7];

// The one the mission is about: the tax collector, the lord, the hostage.
static bool sought(int e)
{
  const uint8_t *d = ds();
  uint8_t mission = d[0x3450];
  return e == 6 && (mission == 6 || d[0x34CA + mission] || d[0x351E + mission]);
}
static int real(int e) { return !guise ? e : !e ? guise : e == guise ? 0 : e; }
static bool samurai(int e) { return !e || (second && e == SECOND); }
static bool hostile(int a, int b)  // by their own slots
{
  int side[2];
  for (int k = 0; k < 2; k++)
  {
    int e = k ? b : a;
    side[k] = hired[e] ? enemies() ? hired[e] - 1 : 0 : samurai(e) ? enemies() ? role_at(e) : 0 : master() < 0 ? 2 : master();
  }
  return side[0] != side[1];
}
static bool sight(int a, int b)
{
  const uint8_t *d = ds();
  if (d[0xAE64 + a] == d[0xAE64 + b]) return true;  // (in one cell, as the program has it, whatever stands between them)
  if (distance(a, b) > SEES) return false;  // (who sees somebody goes straight for him, and farther off there is always something in between)
  int x = d[0x7776 + a], y = d[0x79EE + a], dx = d[0x7776 + b] - x, dy = d[0x79EE + b] - y;
  int n = abs(dx) > abs(dy) ? abs(dx) : abs(dy);
  for (int k = 1; k < n; k++)
    if (!d[0x5B0 + (y + dy * k / n) * COLUMNS + x + dx * k / n]) return false;
  return true;
}
// Ninja are never hit by what is thrown at them (1000:0D04): they go for each other with the sword.
static bool meets(int a, int b)
{
  return sight(a, b) && !(ds()[0x9E24 + a] && ds()[0x9E24 + b] && distance(a, b) > 12);
}
static int leader_of(int n)
{
  int slot = slot_of(hired[n] - 1);
  return slot < 0 ? 0 : slot;
}

static void hire(void)
{
  int e = HIRED_LAST;
  for (int role = 0; role < 2; role++)
    for (int k = 0; k < melee_versus_ninjas[role] && e > 2 && !(role && melee_versus_play == PLAY_GUARDS); k++) hired[e--] = role + 1;
}
static void place_hired(void)
{
  uint8_t *d = ds();
  if (hiredPlaced) return;
  hiredPlaced = true;
  for (int e = 1; e < 7; e++)
  {
    if (!hired[e]) continue;
    int at = leader_of(e);
    copy_records(e, at);
    static const uint16_t none[] = { 0x3568, 0x72D0, 0x735D, 0x757E, 0x774F, 0x8134, 0x85FE, 0x8947, 0x8B36, 0x9AF0, 0x9B06, 0x9CE2,
      0x9D86, 0x9D97, 0x9DDC, 0xAE3E, 0xAE45, 0xAEAC, 0xAEFC, 0x9D90 };
    for (int k = 0; k < COUNT(none); k++) d[none[k] + e] = 0;
    for (int timer = 0x58; timer <= 0xD6; timer += 14) set_word(timer + 2 * e, 0);
    d[0xAE6B + e] = d[0x9E24 + e] = d[0x9B8D + e] = d[0x9DD5 + e] = 1;
    d[0x734C + e] = 2;
    d[0x7353 + e] = NINJA_CLASS;
    d[0xAE4C + e] = e & 1;
    d[0x9E18 + e] = (uint8_t)hiredWounds[e];
    hiredTo[e] = -1;
    put_near(e, word(0x894E + 2 * at));
  }
}
static void leave_floor(void)
{
  uint8_t *d = ds();
  for (int e = 1; e < 7; e++)
    if (hired[e]) hiredWounds[e] = d[0x9E18 + e], d[0xAE6B + e] = 0;  // (the floor is remembered without them)
  hiredPlaced = false;
}

/** Whom a ninja goes for: the nearest enemy he or the alarm has found, not far from his samurai. 0 is an answer: -1 is nobody. */
static int quarry(int n, int leader)
{
  const uint8_t *d = ds();
  int best = -1, least = 1 << 30;
  for (int e = 0; e < 7; e++)
  {
    uint8_t state = d[0x734C + e];
    if (e == n || !d[0xAE6B + e] || !hostile(n, e) || d[0x9E18 + e] > 1 || sought(e)) continue;
    if (!samurai(e) && (!state || state == 4 || d[0x735D + e])) continue;
    int far = distance(n, e);
    bool seen = sight(n, e);
    if (d[0x9E24 + e] && !d[0x9B8D + e] && far > SEES) continue;  // concealed
    if (castle() ? !seen && !(d[0x3434] && far < 25) : distance(leader, e) > 50) continue;
    if (!seen) far += 15;
    if (far < least) least = far, best = e;
  }
  return best;
}

// Entity 0 is `e` until the next call with the same one. The program aims where its player lately was.
static void pose(int e)
{
  static uint8_t before[17];
  uint8_t *d = ds();
  if (!e) return;
  swap_records(e);
  if (guise)
  {
    guise = 0;
    memcpy(d + 0x357A, before, sizeof before);
    return;
  }
  guise = e;
  memcpy(before, d + 0x357A, sizeof before);
  for (int k = 0; k < 8; k++) set_word(0x357A + 2 * k, word(0x894E));
}

static void ninja_turn(int n)
{
  uint8_t *d = ds();
  if (d[0x9E18 + n] > 1 || !d[0x734C + n])
  {
    uint8_t felled = d[0x7340];
    mourning = true;
    call(0x1230, n, 0);
    mourning = false;
    d[0x7340] = felled;
    // Guard reinforcements reuse the slot without resetting its ninja flag.
    if (!d[0xAE6B + n]) hired[n] = d[0x9E24 + n] = 0;
    return;
  }
  int leader = leader_of(n), foe = quarry(n, leader), to = foe < 0 ? leader : foe;
  bool sees = foe >= 0 && meets(n, foe);
  resting = foe < 0 && (distance(n, leader) <= KEEP_NEAR || d[0xAE64 + n] == d[0xAE64 + leader]);
  int cell = d[0xAE64 + to], age = ticks - hiredSince[n];
  if (!sees && !resting && (hiredTo[n] < 0 || age > 120 || (cell != hiredTo[n] && age > 10)))
  {
    ways_to(cell, hiredWays[n]);
    hiredTo[n] = cell;
    hiredSince[n] = ticks;
  }
  int wounds = d[0x9E18 + to];
  uint8_t reached = d[0x9E20];
  d[0x734C + n] = 2;
  d[0x9D90 + n] = sees;
  d[0x72D0 + n] = 1;  // (he does not stop at corpses)
  d[0x9E20] = 0xFF;   // (nor where somebody was)
  set_word(0x66 + 2 * n, 0);
  if (foe < 0) d[0xAE3E + n] = d[0x9CE2 + n] = 0;
  pose(to);
  trade_ways_for(hiredWays[n]);
  call(0x1230, n, 0);
  trade_ways_for(hiredWays[n]);
  pose(to);
  resting = false;
  d[0x9E20] = reached;
  d[0x734C + n] = 2;
  d[0x72D0 + n] = d[0x774F + n] = 0;
  d[0x9B8D + n] = d[0x9DD5 + n] = 1;  // his own side sees him, and is not alarmed by him
  if (!samurai(to) && d[0x9E18 + to] > wounds && d[0x734C + to] == 1) d[0x734C + to] = 2;
}

// An enemy with a ninja in sight who is nearer than the samurai he is after.
static bool turn_on_ninja(int e)
{
  uint8_t *d = ds();
  if (!e || samurai(e) || !d[0xAE6B + e] || d[0x734C + e] != 2 || d[0x9E18 + e] > 1 || d[0x735D + e] || sought(e)) return false;
  int best = 0, least = 1 << 30;
  for (int k = 0; k < 7; k++)
    if (samurai(k) && hostile(e, k) && distance(e, k) < least) least = distance(e, k);
  for (int k = 1; k < 7; k++)
    if (hired[k] && d[0xAE6B + k] && d[0x9E18 + k] < 2 && hostile(e, k) && distance(e, k) < least && meets(e, k))
      least = distance(e, k), best = k;
  if (!best) return false;
  uint8_t saw = d[0x9D90 + e];
  d[0x9D90 + e] = 1;
  set_word(0x66 + 2 * e, 0);
  pose(best);
  call(0x1230, e, 0);
  pose(best);
  d[0x9D90 + e] = saw;
  return true;
}

// 1 when the function is skipped, 0 when the original runs, -1 when it is not about them.
static int ninja_fn(uint32_t addr)
{
  uint8_t *d = ds();
  int a, b, n = 0;
  if (!melee_versus_ninjas[0] && !melee_versus_ninjas[1]) return -1;
  switch (addr)
  {
  case 0x10001230:
    if (hired[arg(0)]) ninja_turn(arg(0));
    else if (!turn_on_ninja(arg(0))) break;
    return skip();
  case 0x100071FC: leave_floor(); break;
  case 0x100045CA:
  case 0x10007238:  // the floor's guards: not in their slots
    for (int e = 1; e < 7; e++)
      if (hired[e]) d[0xAE6B + e] = 1;
    break;
  case 0x1000734A:
  case 0x1000475E:
  case 0x100048AA:
  case 0x10008014:  // off the map
    if (hired[arg(0)]) return skip();
    break;
  case 0x10003320:  // the hunters' ways go around whoever stands there: not around ninja, who stand by the samurai
    if (arg(1) != 100) break;
    for (int e = 1; e < 7; e++)
      if (d[0xAE6B + e] && d[0xAE64 + e] == arg(0)) n |= hired[e] ? 1 : 2;
    if (n == 1) return skip();
    break;
  case 0x10001CA2:
  case 0x10001CE4:  // fear
    if (mourning || hired[arg(0)]) return skip();
    break;
  case 0x10004DC0:
    for (int e = 1; e < 7; e++) n += !hired[e] && !samurai(e) && d[0xAE6B + e];
    return answer(n);
  case 0x10001F1E:  // may these two pass each other?
    a = real(arg(0)), b = real(arg(1));
    if (!(hired[a] || hired[b]) || hostile(a, b)) break;
    // After passing head-on they may both turn to follow the samurai while
    // still inside each other's collision box. Let the one ahead walk out.
    if (samurai(a) || samurai(b) || abs(d[0x7596 + arg(0)] - d[0x7596 + arg(1)]) == 4) return answer(1);
    if (hired[a] && hired[b])
    {
      int x = d[0x7776 + arg(0)] - d[0x7776 + arg(1)], y = d[0x79EE + arg(0)] - d[0x79EE + arg(1)];
      if (abs(x) <= 2 && abs(y) <= 2)
      {
        int facing = d[0x7596 + arg(0)];
        int ahead = facing == 0 ? -y : facing == 2 ? x : facing == 4 ? y : -x;
        if (ahead > 0 || (!ahead && a < b)) return answer(1);
      }
    }
    break;
  case 0x1000A6FC:
  case 0x10000D04:
    a = real(arg(0)), b = real(arg(1));
    if (!guise && !hired[a] && !hired[b]) break;
    return hostile(a, b) ? cheats_melee_fn(addr) : answer(0);
  case 0x10001938:  // samurai and ninja take blows alike, others as they do from behind
    a = real(arg(0));
    if (!guise && !hired[a]) break;
    R.dx = 0;
    return answer(samurai(a) || hired[a] ? 3 : 0);
  case 0x1000B706:  // (they fight on where no samurai looks)
    if (guise || hired[arg(0)]) return answer(1);
    break;
  case 0x1000B11A:
    if (resting && hired[arg(0)]) return skip();
    break;
  }
  return -1;
}

// ---- a samurai against the guards

// The guard under control (1-6, 0 none). The number of the assignment goes with his controls, so that a key meant
// for one guard never moves the next, in the same slot or another.
static int guard, assignment;
static uint16_t lostFor, restFor;

static void drop(void)
{
  if (!guard) return;
  guard = 0;
  assignment++;
  restFor = 30;  // half a second to see what became of him
}
static void assign(int e)
{
  guard = e;
  assignment++;
  lostFor = 0;
}

// Present, hunting and standing, and not the one the mission is about (the tax collector, the lord, the hostage).
static bool hunting(int e)
{
  const uint8_t *d = ds();
  return e && d[0xAE6B + e] && d[0x734C + e] == 2 && d[0x9E18 + e] < 2 && !d[0x735D + e] && !hired[e] && !sought(e);
}
static bool knows(int e)
{
  const uint8_t *d = ds();
  uint8_t here = room(d[0xAE64]);
  return d[0x3434] || d[0x9D90 + e] || (here && here == room(d[0xAE64 + e]));
}
static bool in_view(int e)
{
  uint16_t y = word(0x730C + 2 * e), scroll = word(0x50);
  return y > scroll && y + 8 < scroll + 200 && melee_visible(ds(), e) && melee_houses_see(0, e);
}
static bool eligible(int e) { return hunting(e) && in_view(e) && knows(e); }

static void choose(int elapsed)
{
  // He keeps his guard out of sight for a second: a step behind a corner does not take the guard away.
  if (guard && !hunting(guard)) drop();
  lostFor = (uint16_t)(guard && !in_view(guard) ? lostFor + elapsed : 0);
  if (lostFor > 60) drop();
  restFor = (uint16_t)(restFor > elapsed ? restFor - elapsed : 0);
  if (web_melee_cycle() && guard)
    for (int k = 1; k < 6; k++)
    {
      int e = (guard - 1 + k) % 6 + 1;
      if (!eligible(e)) continue;
      assign(e);
      break;
    }
  if (guard || restFor) return;
  int best = 0;
  for (int e = 1; e < 7; e++)
    if (eligible(e) && (!best || distance(0, e) < distance(0, best))) best = e;
  if (best) assign(best);
}

// The program's directions, clockwise from 0, up: odd ones are the diagonals, 8 is none.
static int direction(int controls)
{
  static const uint8_t way[9] = { 7, 0, 1, 6, 8, 2, 5, 4, 3 };
  int x = !!(controls & RIGHT) - !!(controls & LEFT), y = !!(controls & DOWN) - !!(controls & UP);
  return way[y * 3 + x + 4];
}
static bool blocked(int e, int way) { return melee_call(0x5950, e, way, 0, 0); }  // somebody or a wall

// In place of 1000:B11A for the guard, as often as the original decides: when he is done with a step.
static void decide(int e)
{
  uint8_t *d = ds();
  d[0x774F + e] = 0;  // (the hunters' destination, for when he is the AI's again)
  melee_call(0xB91E, e, d[0xAE64 + e], 0, 0);  // corpses in sight, a ninja's weapon for the distance
  if (d[0x9B06 + e]) return;  // he stands while he strikes, as they all do
  int way = direction(web_melee_controls(1, 0));
  if (way < 8)
  {
    if (way & 1 && blocked(e, way))  // along the wall, or past whoever is in the way
    {
      if (!blocked(e, way - 1)) way = way - 1;
      else if (!blocked(e, (way + 1) & 6)) way = (way + 1) & 6;
      else way &= 6;
    }
    d[0x7596 + e] = (uint8_t)(way & 6);
    uint8_t x = d[0x7776 + e], y = d[0x79EE + e];
    // 1000:81A2 faces that way and starts the step if nothing blocks it; 1000:7F78 also opens a door.
    if (castle())
    {
      // (a guard who takes the stairs is gone for good)
      if (!(melee_call(0x841E, e, 0, 0, 0) && melee_call(0x83CE, e, 0, 0, 0) == way))
        melee_call(way & 1 ? 0x81A2 : 0x7F78, e, way, 0, 0);
    }
    // (so is one who leaves the map: 1000:7F28's edges)
    else if (!((way == 7 || way <= 1) && y <= 3) && !(way >= 1 && way <= 3 && x >= 0x4A) &&
             !(way >= 3 && way <= 5 && y >= 0x5F) && !(way >= 5 && way <= 7 && x <= 3))
      melee_call(0x81A2, e, way, 0, 0);
  }
  // Near the samurai he faces him, whichever way he steps: 1000:B1C0's rule, and 1000:7496's for the samurai.
  if (melee_call(0x7788, 0, e, 0, 0)) d[0x7596 + e] = (uint8_t)(melee_call(0x8986, e, 0, 0, 0) & 6);
}

static int guards_fn(uint32_t addr)
{
  uint8_t *d = ds();
  switch (addr)
  {
  case 0x100044A4:  // the floor is ready: the first time, the samurai has the wound he came with
    if (!ticks) d[0x9E18] = melee_versus_wounded & 1;
    break;
  case 0x10003E14: drop(); break;  // another floor: other guards in the same slots
  case 0x1000AA24:                 // a new guard in the slot
  case 0x1000AAAE:                 // the old one is gone
    if (guard && arg(0) == guard) drop();
    break;
  case 0x1000AA12:
    if (!guard || arg(0) != guard) break;
    if (arg(1) == 1) return skip();  // bumping into an unaware guard does not calm this one
    if (arg(1) != 2) drop();         // dead or running away
    break;
  case 0x1000159E:
    if (guard && arg(0) == guard) d[0xAE3E + guard] = 0;  // (the AI's charge at a back: 1000:1D36)
    break;
  case 0x1000B11A:
    if (!guard || arg(0) != guard) break;
    decide(guard);
    return skip();
  case 0x1000A424:  // ready to strike: his recovery is over
    if (!guard || arg(0) != guard) break;
    d[0x9CE2 + guard] = hunting(guard) && web_melee_controls(1, 1);
    set_word(0x66 + 2 * guard, 0);  // (the seconds of surprise at a samurai who was out of sight: 1000:BB46)
    break;
  }
  return cheats_melee_fn(addr);
}

// ---- both

// A role's buttons, from its player or its AI (native/melee_ai.c), who is told what that player's screen shows. Only
// called on the role's own turn, when he is entity 0.
static int controls(int role, int strike)
{
  if (!(melee_versus_ai >> role & 1)) return web_melee_controls(role, strike);
  const uint8_t *d = ds();
  bool against = enemies(), hide = against && castle() && role != (intrusion() ? 1 : 0);
  bool mine = against && master() == role;  // the guards
  MeleeAiView v = { .role = role, .ticks = ticks, .seen = hide ? seen[role][d[0x3558] % 3] : NULL,
                    .mission = !against || (defended() && role == 0), .intruder = hide };
  for (int e = 1; e < 7; e++)
  {
    bool other = second && e == SECOND;
    if (!d[0xAE6B + e] || !d[0x734C + e] || d[0x9E18 + e] >= 2 || (!other && d[0x734C + e] == 4)) continue;
    if (!melee_visible(d, e) || !melee_houses_see(0, e) || (hide && !v.seen[d[0xAE64 + e]])) continue;
    int y = word(0x730C + 2 * e) - view_of(0);
    if (y < 0 || y >= 200) continue;
    if (hired[e] ? !against || hired[e] == role + 1 : other ? !against : mine) v.friends |= (uint8_t)(1 << e);
    // (not the one the mission is about)
    else if (other || !sought(e)) v.foes |= (uint8_t)(1 << e);
  }
  // Two allies: a human leads, or one of two AIs: whoever is in front, where they cannot pass each other.
  static int leads;
  if (melee_versus_ai != 3) leads = melee_versus_ai & 1;
  else if (role == leads && melee_ai_behind(role)) leads = 1 - leads;
  if (second && !against && role != leads) v.follow = SECOND;
  if (strike) return melee_ai_strike(&v) ? STRIKE : 0;
  if (seated && role == 1)  // the lord sits until he hears the alarm or sees the intruder come, or tires of it
  {
    bool near = v.foes >> SECOND & 1 && distance(0, SECOND) < 30;
    if (!d[0x3434] && !near && ticks < 20 * 60) return 0;
  }
  return melee_ai_move(&v);
}

static void take_over(void)
{
  int taken = web_melee_taken() & ~melee_versus_ai;
  if (melee_versus_play == PLAY_GUARDS && taken & 2)  // the guards are the original's again
  {
    drop();
    melee_versus_native = true;
    taken = taken & ~2;
  }
  for (int role = 0; role < 2; role++)
    if (taken >> role & 1) melee_ai_start(role, (uint32_t)(ticks * 2 + role), ticks);
  melee_versus_ai |= taken;
}

// The slot of the second samurai is free: a guard who has it goes on in another one, if there is one nobody has.
static void vacate(void)
{
  uint8_t *d = ds();
  if (!d[0xAE6B + SECOND]) return;
  for (int e = 2; e < 6; e++)
  {
    if (d[0xAE6B + e] || hired[e]) continue;
    copy_records(e, SECOND);
    d[0x9D90 + e] = d[0x9D90 + SECOND];
    break;
  }
  d[0xAE6B + SECOND] = 0;
}
// From outside: at the castle's door, or by the stairs he came up on a higher floor. In the open at the bottom of the screen of
// the one who fights there already, as near to him as can be.
static void put_at_edge(void)
{
  static uint16_t tiles[ROWS * COLUMNS];
  const uint8_t *d = ds();
  if (castle())
  {
    int floor = d[0x3558];
    put_near(SECOND, middle(floor ? d[0x354A + 2 * floor] : d[0x9AF7]));
    return;
  }
  int n = around(tiles, word(0x894E)), lowest = (view_of(0) + 192) / 4, x = d[0x7776], best = 1 << 20, at = 0;
  for (int k = 1; k < n; k++)
  {
    int row = tiles[k] / COLUMNS, worth = 4 * (lowest - row) + abs(tiles[k] % COLUMNS - x);
    if (row > lowest || worth >= best || !free_tile(SECOND, tiles[k], 5)) continue;
    best = worth;
    at = k;
  }
  put(SECOND, tiles[at]);
}
static void join(void)
{
  int how = melee_versus_play == PLAY_GUARDS && melee_versus_native ? web_melee_joined() : 0, as = how & 3;
  uint8_t *d = ds();
  if (!as || d[0x9E18] > 1) return;
  if (as == 3)
  {
    melee_versus_native = false;
    return;
  }
  bool defends = as == 2 && castle() && intrusion();
  melee_versus_play = defends ? PLAY_AGAINST : PLAY_TOGETHER;
  melee_versus_defended = defends;
  if (defends)
  {
    // He knows the castle, and the intruder's screen hides from now on what he has not seen himself. The rest of this floor is drawn for both.
    uint8_t present[7], sees[7], rooms[6];
    for (int c = 0; c < 3 * CELLS; c++) seen[0][c / CELLS][c % CELLS] = d[0x9EFC + (c / CELLS * 180 + c % CELLS) * 7] & 1;
    memcpy(present, d + 0xAE6B, sizeof present);
    memcpy(sees, d + 0x9D90, sizeof sees);
    memset(d + 0xAE6B, 0, sizeof present);
    memcpy(rooms, d + 0x3438, sizeof rooms);  // (how many he has seen of each floor, which can be the end of it)
    revealing = quiet = true;
    for (int c = 0; c < CELLS; c++) call(0x2DC6, 0, c);
    revealing = quiet = false;
    memcpy(d + 0x3438, rooms, sizeof rooms);
    memcpy(d + 0xAE6B, present, sizeof present);
    memcpy(d + 0x9D90, sees, sizeof sees);
  }
  vacate();
  copy_records(SECOND, 0);
  uint8_t *o = others;
  for (int k = 0; k < COUNT(own); k++) memcpy(o, d + own[k].at, own[k].n), o += own[k].n;
  // (none of what the other one is doing, or has in his hands)
  static const uint16_t none[] = { 0x3568, 0x72D0, 0x735D, 0x757E, 0x774F, 0x8134, 0x85FE, 0x8947, 0x9AF0, 0x9B06, 0x9CE2,
    0x9D86, 0x9D97, 0x9DDC, 0xAE3E, 0xAE45, 0xAEAC, 0xAEFC, 0x9D90 };
  for (int k = 0; k < COUNT(none); k++) d[none[k] + SECOND] = 0;
  for (int timer = 0x58; timer <= 0xD6; timer += 14) set_word(timer + 2 * SECOND, 0);
  memset(others + sizeof others - 7, 0, 7);
  d[0xAE6B + SECOND] = 1;
  d[0x7596 + SECOND] = 0;  // (he looks up, into the field)
  d[0x9E18 + SECOND] = how >> 2 & 1;
  wounds[1] = how >> 2 & 1;
  second = true;
  seated = false;
  put_at_edge();
}

static void report(void)
{
  enum { HEAD = 16, EACH = 8 };
  static int16_t s[HEAD + 7 * EACH];
  const uint8_t *d = ds();
  int choices = 0;
  if (melee_versus_play == PLAY_GUARDS)
  {
    wounds[0] = d[0x9E18];
    wounds[1] = guard ? d[0x9E18 + guard] : 0;
    for (int e = 1; e < 7; e++) choices += eligible(e);
  }
  else
    for (int role = 0; role < 2; role++)
      if (slot_of(role) >= 0) wounds[role] = d[0x9E18 + slot_of(role)];
  const int16_t head[HEAD] = { (int16_t)wounds[0], (int16_t)wounds[1], d[0x7340], (int16_t)guard, (int16_t)assignment,
                               (int16_t)choices, d[0x3434], d[0x3558], d[0x34AA], (int16_t)(ticks / 60),
                               (int16_t)(waited / 60), d[0x342A], (int16_t)word(0x50), (int16_t)slot_of(0),
                               (int16_t)slot_of(1), seated };
  memcpy(s, head, sizeof head);
  for (int e = 0; e < 7; e++)
  {
    const int16_t each[EACH] = { d[0xAE6B + e] ? d[0x734C + e] : 0, (int16_t)word(0x72D8 + 2 * e),
                                 (int16_t)word(0x730C + 2 * e), d[0x7596 + e], d[0x9E18 + e],
                                 (int16_t)word(0x74 + 2 * e), d[0x9B06 + e], d[0x8B36 + e] };
    memcpy(s + HEAD + e * EACH, each, sizeof each);
  }
  web_melee_state(s, HEAD + 7 * EACH);
}

void melee_versus_frame(void)
{
  static uint8_t map[320 * 400], known[2][CELLS];
  const uint8_t *d = ds();
  if (!ticks || d[0x8B32] || !watched() || !web_melee_due()) return;
  copy_map(map);
  int active = 1, visible = 1;
  for (int e = 1; e < 7; e++)
  {
    if (!d[0xAE6B + e] || !d[0x734C + e] || d[0x734C + e] == 4) continue;
    active |= 1 << e;
    if (melee_visible(d, e)) visible |= 1 << e;
  }
  int views[2], friends[2] = { 0, 0 };
  for (int e = 1; e < 7; e++)
    for (int role = 0; role < 2; role++)
      if (hired[e] && active >> e & 1 && (allies() || hired[e] == role + 1)) friends[role] |= 1 << e;
  for (int role = 0; role < 2; role++)
  {
    int e = melee_versus_play == PLAY_GUARDS ? 0 : slot_of(role);
    views[role] = view_of(e < 0 ? 0 : e);
  }
  bool hide = enemies() && castle();
  int owner = intrusion() ? 1 : 0;
  if (hide)
    for (int role = 0; role < 2; role++)
      for (int c = 0; c < CELLS; c++) known[role][c] = role == owner || seen[role][d[0x3558] % 3][c];
  // The roofs of the houses, and the one each player is in (his own opens to him): the directed guard's for role 1.
  static int16_t rects[8 * 24];
  static uint8_t roofs[320 * 400];
  int houses = melee_place ? melee_places_leaves(map, rects, roofs, sizeof roofs) : melee_houses_roofs(map, rects, roofs, sizeof roofs), inside[2];
  for (int role = 0; role < 2; role++)
  {
    int e = melee_versus_play == PLAY_GUARDS ? role ? guard : 0 : slot_of(role);
    inside[role] = e < 0 || (role && melee_versus_play == PLAY_GUARDS && !guard) ? 0 : melee_house_of(e);
  }
  web_melee_frame(map, asm_dac[0], d[0x3558], !d[0x57], views[0], views[1], hide ? known[0] : NULL, active, visible,
                  d + 0x72D8, d + 0x730C, d + 0x9E18, d + 0x9E24, houses, rects, roofs, inside[0], inside[1], friends[0], friends[1]);
}

// Nobody left to fight, where that is the end of it (1000:4712).
static bool cleared(void)
{
  const uint8_t *d = ds();
  for (int e = 1; e < 7; e++)
    if (d[0xAE6B + e] && !(second && e == SECOND) && !hired[e]) return false;
  return (!castle() || !intrusion() || d[0x3450] == 0x15) && word(0x3438 + 2 * d[0x3558]) >= word(0x343E + 2 * d[0x3558]);
}

void melee_versus_setup(void)
{
  shared_set_w(0x3A, (uint16_t)melee_versus_mission);
  shared_set_w(0x36, (uint16_t)melee_versus_level);
  shared_set_w(0x3C, melee_versus_mission == 5 ? 5 : 0);
  shared_set_w(0x60, melee_versus_lord || melee_versus_mission == 5 || melee_versus_mission == 0x16);  // the lord, the pirates' leader
  shared_set_w(0x68, 0x40);  // both swordsmanships, as RP's 1000:02AD
  shared_set_w(0x6A, 0x40);
  shared_set_w(0x28, 0);
  shared_set_w(0x2E, 1);
  for (int role = 0; role < 2; role++) melee_ai_start(role, melee_versus_ai_seed[role], 0);
  hire();
}

// A samurai draws his sword, faces round and stands ready for whoever he sees close by: not for his own side, be it the
// other player, hired ninja or the owner's guards.
static int among_friends(int routine)
{
  uint8_t *d = ds(), saw[7];
  memcpy(saw, d + 0x9D90, sizeof saw);
  for (int e = 1; e < 7; e++)
    if (d[0xAE6B + e] && !hostile(0, e)) d[0x9D90 + e] = 0;
  int ax = call(routine, 0, 0);
  memcpy(d + 0x9D90, saw, sizeof saw);
  return answer(ax);
}

// The routines that anything here or in cheats.c asks about: the program enters thousands a second, nearly all of them others.
static bool hooked(uint32_t addr)
{
  static const uint32_t all[] = {
#include "../build/melee_hooks.h"
  };
  static uint8_t bits[0x2000];
  static bool ready;
  if (!ready)
    for (size_t k = 0; k < sizeof all / sizeof *all; k++) bits[(uint16_t)all[k] >> 3] |= (uint8_t)(1 << (all[k] & 7));
  ready = true;
  return bits[(uint16_t)addr >> 3] >> (addr & 7) & 1;
}

int melee_versus_fn(uint32_t addr)
{
  if (!hooked(addr)) return 0;
  uint8_t *d = ds();
  if (through && addr == 0x10000000u + (uint32_t)through)
  {
    through = 0;
    return 0;
  }
  if (melee_places_fn(addr) || melee_houses_fn(addr)) return 1;
  switch (addr)
  {
  case 0x10008DDE: return draw_sprite() ? skip() : 0;
  case 0x1000902E: return copy_part() ? skip() : 0;
  case 0x10009F8A:  // the samurai's direction is read
  {
    int c = controls(role_at(0), 0);
    if (c && seated && exchanged) stand_up();
    d[0x398C] = (uint8_t)(c & RIGHT ? 127 : c & LEFT ? -127 : 0);
    d[0x398D] = (uint8_t)(c & DOWN ? 127 : c & UP ? -127 : 0);
    break;
  }
  case 0x10009F4E:  // and his button
    d[0x398E] = 0;
    d[0x398F] = controls(role_at(0), 1) != 0;
    if (d[0x398F] && seated && exchanged) stand_up();
    break;
  case 0x10007496:
  case 0x100079F0: return among_friends((int)(addr & 0xFFFF));
  case 0x10003BB8:  // once a pass
  {
    int elapsed = (uint16_t)(word(0x53) - lastTick);
    if (!elapsed) break;
    lastTick = word(0x53);
    if (elapsed > 60) elapsed = 1;  // (the first)
    if (!ticks && enemies() && !intrusion()) d[0xAE6B + 6] = 0;  // the intruder is the other player
    ticks += elapsed;
    join();
    take_over();
    if (melee_versus_play == PLAY_GUARDS)
    {
      if (!melee_versus_native) choose(elapsed);
      if (!guard) waited += elapsed;
    }
    else if (second) find_ways(elapsed);
    report();
    break;
  }
  case 0x1000D87E:  // the loop is over and the results are in the shared block: no wait for the disk with RP.EXE
  {
    static const uint8_t from[8] = { 0x4C, 0x4E, 0x54, 0x2A, 0x52, 0x62, 0x56, 0x78 };
    static int16_t end[13];
    for (int k = 0; k < 8; k++) end[k] = (int16_t)shared_w(from[k]);
    end[8] = (int16_t)loser;
    end[9] = loserFell;
    end[10] = cleared();
    for (int role = 0; role < 2; role++)
    {
      int e = melee_versus_play == PLAY_GUARDS ? role ? -1 : 0 : slot_of(role);
      // (one who fell has left his slot, or has it taken by the next guard)
      end[11 + role] = (int16_t)(e < 0 ? melee_versus_play == PLAY_GUARDS ? 0 : 2 : wounds[role] > 1 ? 2 : d[0x9E18 + e]);
    }
    web_melee_end(end);
    *(uint16_t *)(d + 0x4A) = 1;  // its exit code: back to the launcher (it leaves -1, which is a failure here)
    return skip();
  }
  }
  int done = ninja_fn(addr);
  if (done >= 0) return done;
  done = melee_versus_play == PLAY_GUARDS ? guards_fn(addr) : samurai_fn(addr);
  if (addr == 0x100044A4) place_hired();  // (once the samurai stand)
  return done;
}
