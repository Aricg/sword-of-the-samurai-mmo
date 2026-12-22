// Places of our own for the play server's melees, on the ground of the original's village (ground 2: any way over open
// tiles). The village's builder (1000:CE7C) leaves its street empty, and once the map is drawn (1000:C7A8) the place is
// painted over it on the background page and its tiles closed. A forest: trunks stand where four cells meet, so that every
// cell's middle is open, as the hunters' ways need (1000:3740). The crowns are over whoever is behind a tree: each frame
// sends them as a roof (scripts/melee-screens.ts), with three pixels in four of those they cover left out.
#include <stdlib.h>
#include <string.h>

#include "asm2c.h"
#include "meleeexe.h"
#include "melee_versus.h"
#include "vga.h"
#include "melee_art.h"

enum { ROWS = 14, WIDE = 11, CELLS = 154, COLUMNS = 77, TILES = 98 * COLUMNS, CELL = 28, WIDTH = WIDE * CELL, HEIGHT = ROWS * CELL };
enum { BLACK = 3, GREEN = 2, BROWN = 6, DARK = 8 };  // the sheets' colour numbers, which the village's palette shows as such

int melee_place;
static bool drawing, laid, fresh;
static uint8_t art[HEIGHT][WIDTH];      // the place as painted
static uint8_t leaves[HEIGHT][WIDTH];   // where a crown is, 1 + its number
static struct { int foot; } crowns[255];
static int crownCount;

static uint8_t *ds(void) { return far_ptr(MELEE_DS, 0); }

// The place's own random numbers: only their seed is the melee's.
static uint32_t dice;
static int below(int n)
{
  dice ^= dice << 13, dice ^= dice >> 17, dice ^= dice << 5;
  return (int)(dice % (uint32_t)n);
}
static bool chance(int percent) { return below(100) < percent; }

static uint8_t pixel(int what, int variant, int x, int y)
{
  int w = arts[what].width, k = (variant * arts[what].height + y) * w + x;
  return art_pixels[arts[what].at + k / 2] >> (k & 1) * 4 & 15;
}
static void stamp(int what, int x0, int y0, int crown)
{
  int variant = below(arts[what].variants);
  for (int y = 0; y < arts[what].height; y++)
    for (int x = 0; x < arts[what].width; x++)
    {
      uint8_t c = pixel(what, variant, x, y);
      if (!c || x0 + x < 0 || x0 + x >= WIDTH || y0 + y < 0 || y0 + y >= HEIGHT) continue;
      art[y0 + y][x0 + x] = c;
      leaves[y0 + y][x0 + x] = (uint8_t)crown;  // (0 for what stands in front of an earlier crown)
    }
}

// ---- the paths

static bool path[ROWS][WIDE];
static bool is_path(int x, int y) { return x >= 0 && x < WIDE && y >= 0 && y < ROWS && path[y][x]; }
static void lay_path(int x)  // from below, winding upwards
{
  for (int y = ROWS - 1; y >= 0; y--)
  {
    path[y][x] = true;
    if (y == ROWS - 1 || !y || !chance(45)) continue;
    int way = below(2) ? 1 : -1;
    for (int k = 1 + below(2); k && x + way >= 1 && x + way <= WIDE - 2; k--) path[y][x += way] = true;
  }
}

static void lay_ground(int floor, uint8_t cover)
{
  for (int c = 0; c < CELLS; c++) stamp(path[c / WIDE][c % WIDE] ? ART_PATH : floor, c % WIDE * CELL, c / WIDE * CELL, 0);
  // What grows there goes over the path's edges, and rounds its corners.
  for (int c = 0; c < CELLS; c++)
  {
    int cx = c % WIDE, cy = c / WIDE;
    if (!path[cy][cx]) continue;
    for (int k = 0; k < 4; k++)
    {
      int sx = k & 1 ? 1 : -1, sy = k & 2 ? 1 : -1, beside = cx + sx, over = cy + sy;
      if (beside >= 0 && beside < WIDE && over >= 0 && over < ROWS && !is_path(beside, cy) && !is_path(cx, over))
        for (int y = 0; y < 11; y++)
          for (int x = 0; x < 11; x++)
            if ((11 - x) * (11 - x) + (11 - y) * (11 - y) > 110 + below(28))
              art[cy * CELL + (sy < 0 ? y : CELL - 1 - y)][cx * CELL + (sx < 0 ? x : CELL - 1 - x)] = chance(85) ? cover : DARK;
      // the four sides: up, right, down, left
      int nx = cx + (k == 1) - (k == 3), ny = cy + (k == 2) - (k == 0);
      if (nx < 0 || nx >= WIDE || ny < 0 || ny >= ROWS || path[ny][nx]) continue;
      static const uint8_t ragged[5] = { 0, 1, 1, 2, 3 };
      for (int t = 0; t < CELL; t++)
        for (int q = ragged[below(5)]; q-- > 0; )
        {
          int x = k == 1 ? CELL - 1 - q : k == 3 ? q : t, y = k == 0 ? q : k == 2 ? CELL - 1 - q : t;
          art[cy * CELL + y][cx * CELL + x] = cover;
        }
    }
  }
}

static void close(int x0, int y0, int w, int h)
{
  for (int y = y0; y < y0 + h; y++)
    for (int x = x0; x < x0 + w; x++) ds()[0x5B0 + y * COLUMNS + x] = 0;
}
static void wall_up(int c)  // a wall between this cell and the one above, for the hunters' ways
{
  ds()[0x9EFC + (ds()[0x3558] * 180 + c) * 7 + 1] = 1;
}

// ---- the forest

enum { NOTHING, SMALL, GREAT, STUMP, BOULDER, LOG };
static uint8_t corner[ROWS][WIDE];  // what stands on the upper left corner of a cell, of rows and columns from 1
static int at(int x, int y) { return x > 0 && x < WIDE && y > 0 && y < ROWS ? corner[y][x] : NOTHING; }

// May this stand here: nothing on the path, room between two trunks, and no trunk that a great crown would hide.
static bool fits(int what, int x, int y)
{
  if (at(x, y)) return false;
  for (int k = 0; k < 4; k++)
    if (path[y - (k >> 1)][x - (k & 1)]) return false;
  if (at(x, y + 1) == GREAT || (what == GREAT && at(x, y - 1))) return false;
  if (what == GREAT || what == BOULDER)
    for (int k = 0; k < 9; k++)
      if (at(x + k % 3 - 1, y + k / 3 - 1)) return false;
  return true;
}
static void scatter(int what, int number)
{
  uint8_t order[CELLS];
  int n = 0;
  for (int y = 1; y < ROWS; y++)
    for (int x = 1; x < WIDE; x++) order[n++] = (uint8_t)(y * WIDE + x);
  for (int k = n - 1; k > 0; k--)
  {
    int j = below(k + 1);
    uint8_t o = order[k];
    order[k] = order[j], order[j] = o;
  }
  for (int k = 0; k < n && number; k++)
  {
    int x = order[k] % WIDE, y = order[k] / WIDE;
    if (fits(what, x, y)) corner[y][x] = (uint8_t)what, number--;
  }
}
static int lay_log(void)  // across two cells' upper edges: the cell on the left, or -1
{
  int choices[CELLS], n = 0;
  for (int y = 2; y < ROWS - 1; y++)
    for (int x = 1; x < WIDE - 2; x++)
      if (!path[y][x] && !path[y][x + 1] && !path[y - 1][x] && !path[y - 1][x + 1]) choices[n++] = y * WIDE + x;
  if (!n) return -1;
  int c = choices[below(n)];
  for (int k = 0; k < 3; k++) corner[c / WIDE][c % WIDE + k] = LOG;
  return c;
}

static void lay_forest(void)
{
  memset(corner, 0, sizeof corner);
  lay_path(5);
  int log = lay_log();
  scatter(GREAT, 11);
  scatter(BOULDER, 3);
  scatter(STUMP, 3);
  scatter(SMALL, 44);

  lay_ground(ART_FLOOR, GREEN);
  for (int k = 0; k < 14; k++)
  {
    int x = below(WIDE), y = below(ROWS);
    if (!path[y][x]) stamp(ART_FERN, x * CELL, y * CELL, 0);
  }
  // From the back to the front.
  for (int y = 1; y < ROWS; y++)
    for (int x = 1; x < WIDE; x++)
    {
      int px = x * CELL, py = y * CELL, what = corner[y][x];
      bool great = what == GREAT;
      if (what == LOG && y * WIDE + x == log)
      {
        stamp(ART_LOG, px, py - 14, 0);
        close(x * 7 + 1, y * 7 - 1, 12, 2);
        for (int k = 0; k < 2; k++) wall_up(log + k);
      }
      if (what == STUMP || what == BOULDER)
      {
        stamp(what == STUMP ? ART_STUMP : ART_BOULDER, px - 14, py - 15, 0);
        if (what == STUMP) close(x * 7 - 1, y * 7 - 1, 2, 2);
        else close(x * 7 - 2, y * 7 - 2, 4, 4);
      }
      if (what != SMALL && !great) continue;
      int foot = py + (great ? 8 : 4), wood = great ? ART_GREAT_TRUNK : ART_TRUNK;
      int crown = chance(40) ? great ? ART_GREAT_CEDAR : ART_CEDAR : great ? ART_GREAT_CROWN : ART_CROWN;
      stamp(wood, px - arts[wood].width / 2, foot - arts[wood].height + 1, 0);
      crowns[crownCount++].foot = py;
      stamp(crown, px - arts[crown].width / 2 + 1, py - (great ? 28 : 15) - arts[crown].height / 2 + 2, crownCount);
      if (great) close(x * 7 - 2, y * 7 - 2, 4, 4);
      else close(x * 7 - 1, y * 7 - 1, 2, 2);
    }
}

// ---- the bamboo thicket: hedges along the cells' upper edges, which only paths and gaps lead through, clumps on their
// corners, and thin bamboo that anybody walks through. No row of cells is cut in two, and the paths join them all.

static void bamboo(int what, int x, int foot)
{
  crowns[crownCount++].foot = foot;
  stamp(what, x, foot + 5 - arts[what].height, crownCount);
}
static void lay_thicket(void)
{
  static bool hedge[ROWS][WIDE];
  memset(hedge, 0, sizeof hedge);
  lay_path(5);
  lay_path(below(2) ? 2 : 8);
  int across = 4 + below(6);
  for (int x = 0; x < WIDE; x++) path[across][x] = true;
  for (int x = 2; x < 9; x++) path[ROWS - 1][x] = true;
  lay_ground(ART_BAMBOO_FLOOR, BROWN);

  int fallen = (1 + below(across - 2)) * WIDE + below(WIDE - 1);
  if (!path[fallen / WIDE][fallen % WIDE] && !path[fallen / WIDE][fallen % WIDE + 1]) stamp(ART_BAMBOO_DOWN, fallen % WIDE * CELL, fallen / WIDE * CELL, 0);
  for (int c = 0; c < CELLS; c++)
    if (!path[c / WIDE][c % WIDE] && c != fallen && c != fallen + 1 && chance(25))
    {
      static const uint8_t low[3] = { ART_BAMBOO_SHOOTS, ART_BAMBOO_CUT, ART_FERN };
      stamp(low[below(3)], c % WIDE * CELL, c / WIDE * CELL, 0);
    }
  for (int y = 1; y < ROWS; y++)
    for (int x = 0; x < WIDE; x++) hedge[y][x] = !path[y][x] && !path[y - 1][x] && chance(55);
  // From the back to the front.
  for (int y = 0; y < ROWS; y++)
  {
    for (int x = 0; y && x < WIDE; x++)
    {
      if (hedge[y][x])
      {
        bamboo(ART_BAMBOO, x * CELL, y * CELL);
        close(x * 7, y * 7 - 1, 7, 2);
        wall_up(y * WIDE + x);
      }
      else if (x && !hedge[y][x - 1] && !path[y][x] && !path[y][x - 1] && !path[y - 1][x] && !path[y - 1][x - 1] && chance(60))
      {
        bamboo(ART_BAMBOO_CLUMP, x * CELL - arts[ART_BAMBOO_CLUMP].width / 2, y * CELL);
        close(x * 7 - 2, y * 7 - 1, 4, 2);
      }
    }
    for (int x = 0; x < WIDE; x++)
      if (!path[y][x] && chance(30) && crownCount < 240) bamboo(ART_BAMBOO_THIN, x * CELL, y * CELL + 15);
  }
}

// ---- pixels of the background page (4: the map without anybody on it)
static void put(int x, int y, uint8_t c)
{
  uint32_t a = (0x8000 + (uint32_t)y * 40 + (uint32_t)(x >> 3)) & 0xFFFF;
  uint8_t bit = (uint8_t)(0x80 >> (x & 7));
  for (int p = 0; p < 4; p++) vga.plane[p][a] = (uint8_t)(c >> p & 1 ? vga.plane[p][a] | bit : vga.plane[p][a] & ~bit);
}
static uint8_t colour(uint8_t attribute) { return vga.attr[attribute & vga.attr[0x12] & 15] & 0x3F; }

// The crowns for a frame: one roof as large as the map, clear (0xFF) where there are none, where somebody stands in front
// of the tree, and for three pixels in four of whoever is behind it.
int melee_places_leaves(const uint8_t *map, int16_t *rects, uint8_t *pixels, int room)
{
  if (!laid || room < WIDTH * HEIGHT) return 0;
  static const int16_t whole[8] = { 0, 0, WIDTH, HEIGHT, -1, 0, -1, 0 };
  memcpy(rects, whole, sizeof whole);
  uint8_t shown[16];
  for (int k = 0; k < 16; k++) shown[k] = colour((uint8_t)k);
  // The place in the palette's colours, and only its crowns: laid out again when either changes.
  static uint8_t place[HEIGHT][WIDTH], canopy[HEIGHT][WIDTH], used[16];
  if (fresh || memcmp(used, shown, sizeof used))
  {
    fresh = false;
    memcpy(used, shown, sizeof used);
    for (int y = 0; y < HEIGHT; y++)
      for (int x = 0; x < WIDTH; x++) place[y][x] = shown[art[y][x]], canopy[y][x] = leaves[y][x] ? place[y][x] : 0xFF;
  }
  for (int y = 0; y < HEIGHT; y++)
    for (int x = 0; x < WIDTH; x++)
    {
      uint64_t under, bare, crown;  // (eight at a time where nobody is: nearly everywhere)
      if (x + 8 <= WIDTH)
      {
        memcpy(&under, map + y * 320 + x, 8), memcpy(&bare, &place[y][x], 8), memcpy(&crown, &canopy[y][x], 8);
        if (under == bare || !~crown)
        {
          memcpy(pixels + y * WIDTH + x, &crown, 8);
          x += 7;
          continue;
        }
      }
      pixels[y * WIDTH + x] = map[y * 320 + x] != place[y][x] && !(x & 1 && y & 1) ? 0xFF : canopy[y][x];
    }
  const uint8_t *d = ds();
  for (int e = 0; e < 7; e++)
  {
    if (!d[0xAE6B + e]) continue;
    int ex = *(const uint16_t *)(d + 0x72D8 + 2 * e), ey = *(const uint16_t *)(d + 0x730C + 2 * e);
    for (int y = ey - 22 < 0 ? 0 : ey - 22; y < ey + 16 && y < HEIGHT; y++)
      for (int x = ex - 12 < 0 ? 0 : ex - 12; x < ex + 22 && x < WIDTH; x++)
        if (leaves[y][x] && ey >= crowns[leaves[y][x] - 1].foot && map[y * 320 + x] != shown[art[y][x]]) pixels[y * WIDTH + x] = 0xFF;
  }
  return 1;
}

static uint8_t arg(int k) { return *far_ptr(R.ss, (uint16_t)(R.sp + 2 + 2 * k)); }
static int skip(void)
{
  R.sp = (uint16_t)(R.sp + 2);
  return 1;
}

int melee_places_fn(uint32_t addr)
{
  if (!melee_place) return 0;
  switch (addr)
  {
  case 0x10000252:  // the mission's kind of ground is read: here it is the village's, whatever the mission
    ds()[0x3452 + ds()[0x3450]] = 2;
    return 0;
  case 0x1000CF68:  // the village's stream, its houses, its well and its crates and bushes
  case 0x1000D07E:
  case 0x1000D32C:
  case 0x1000D410:
    return skip();
  case 0x1000C7A8:  // the map is about to be drawn
    drawing = true;
    return 0;
  case 0x1000D620:  // and is, on the background page: before it is copied to the others
    if (!drawing || arg(0) != 4 || arg(1) != 2) return 0;
    drawing = false;
    dice = 0x9E3779B9u ^ (uint32_t)melee_call(0x170E, 30000, 0, 0, 0) * 2654435761u;
    if (!dice) dice = 1;
    memset(art, 0, sizeof art);
    memset(leaves, 0, sizeof leaves);
    memset(path, 0, sizeof path);
    crownCount = 0;
    if (melee_place == PLACE_BAMBOO) lay_thicket();
    else lay_forest();
    for (int y = 0; y < HEIGHT; y++)
      for (int x = 0; x < WIDTH; x++) put(x, y, art[y][x]);
    laid = fresh = true;
    return 0;
  }
  return 0;
}
