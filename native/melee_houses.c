// Village houses that can be entered, in the play server's melees. The original lays each house as a solid roof:
// every wall shut, its tiles closed, and its cells a room nobody enters (1000:C856). Once the map is drawn (1000:C7A8),
// each house that has street beside it gets a doorway: its inner walls and the doorway's wall come down, its tiles
// open, and its cells are no room, as the street's. The roof is kept aside and an interior painted in its place on the
// background page. Each frame sends the roofs, for the screens of those who are not in that house (scripts/melee-
// screens.ts). The original's choice of a way (1000:3740) and of a cell to start in (1000:2A10, and 1000:512E for
// those who come later) are told about the houses; everything else follows the tiles, as it does in the street.
#include <stdlib.h>
#include <string.h>

#include "asm2c.h"
#include "meleeexe.h"
#include "melee_versus.h"
#include "vga.h"

enum { CELLS = 154, COLUMNS = 77, CELL = 28, MOST = 24 };
enum { STREET = 8, BRIDGE = 5, BUSH = 3 };

typedef struct
{
  int row, column, rows, columns, kind;
  int doors, inner[2], outer[2], way[2];  // the house's cell by the doorway, the street's, and the direction out
  int x, y, width, height;                // the roof's pixels, which reach a little past the cells
  uint8_t *roof;                          // its attributes, as drawn
} House;

static House houses[MOST];
static int count;
static uint8_t house[CELLS];  // 1 + the house's number, 0 in the street or a house without a doorway
static bool drawing;

static uint8_t *ds(void) { return far_ptr(MELEE_DS, 0); }
static bool village(void) { return ds()[0x353A] == 2; }
static int kind(int c) { return ds()[0x8B3E + c]; }
static int random_below(int n) { return n > 1 ? melee_call(0x170E, n, 0, 0, 0) : 0; }
static int beyond(int c, int way)  // the next cell (way 0 up, 2 right, 4 down, 6 left), or -1
{
  int x = c % 11 + (way == 2) - (way == 6), y = c / 11 + (way == 4) - (way == 0);
  return x < 0 || x > 10 || y < 0 || y > 13 ? -1 : y * 11 + x;
}
static uint8_t *record(int c) { return ds() + 0x9EFC + (ds()[0x3558] * 180 + c) * 7; }
static uint8_t *wall(int c, int way)  // 1000:20F2 and 215C: a wall belongs to the cell below it or right of it
{
  int owner = way == 2 || way == 4 ? beyond(c, way) : c;
  return owner < 0 ? NULL : record(owner) + 1 + (way >> 1 & 1);
}
static uint8_t *tile(int c, int x, int y) { return ds() + 0x5B0 + (c / 11 * 7 + y) * COLUMNS + c % 11 * 7 + x; }
static void lay_tiles(int c, int as)  // 1000:C856's template for the kind of ground
{
  const uint8_t *pattern = ds() + 0x420E + ds()[0x48E4 + as] * 49;
  for (int y = 0; y < 7; y++)
    for (int x = 0; x < 7; x++) *tile(c, x, y) = pattern[y * 7 + x];
}

int melee_house(int cell) { return cell >= 0 && cell < CELLS ? house[cell] : 0; }
int melee_house_of(int e) { return melee_house(ds()[0xAE64 + e]); }

// ---- pixels of the background page (4: the map without anybody on it)

// The attribute that shows each colour number once the melee has set its palette: the village's swaps black and cyan
// (1000:C7A8 draws while the attributes are still the plain ones).
static const uint8_t village_attr[16] = { 3, 1, 2, 0, 4, 5, 6, 7, 16, 17, 18, 19, 20, 21, 22, 23 };
static uint8_t ink[64];
static uint8_t get(uint32_t start, int x, int y)
{
  uint32_t a = (start + (uint32_t)y * 40 + (uint32_t)(x >> 3)) & 0xFFFF;
  uint8_t c = 0;
  for (int p = 0; p < 4; p++) c |= (uint8_t)((vga.plane[p][a] >> (7 - (x & 7)) & 1) << p);
  return c;
}
static uint8_t colour(uint8_t attribute) { return vga.attr[attribute & vga.attr[0x12] & 15] & 0x3F; }
static void put_raw(int x, int y, uint8_t c)
{
  if (x < 0 || x >= 320 || y < 0 || y >= 400) return;
  uint32_t a = (0x8000 + (uint32_t)y * 40 + (uint32_t)(x >> 3)) & 0xFFFF;
  uint8_t bit = (uint8_t)(0x80 >> (x & 7));
  for (int p = 0; p < 4; p++) vga.plane[p][a] = (uint8_t)(c >> p & 1 ? vga.plane[p][a] | bit : vga.plane[p][a] & ~bit);
}
static void put(int x, int y, int colourNumber) { put_raw(x, y, ink[colourNumber & 63]); }
static void inks(void)
{
  memset(ink, 0, sizeof ink);
  for (int k = 15; k >= 0; k--) ink[village_attr[k]] = (uint8_t)k;
}

// The village's own colour numbers (the map's palette).
enum { BLACK = 0, GREEN = 2, RED = 4, BROWN = 6, GREY = 7, DARK = 16, LIGHT_GREEN = 18, EMBER = 20, STRAW = 22 };

static void fill(int x0, int y0, int w, int h, int c)
{
  for (int y = y0; y < y0 + h; y++)
    for (int x = x0; x < x0 + w; x++) put(x, y, c);
}
// Boards for a thatched house, mats for a tiled one, a hearth in a large room, and walls of posts and plaster.
static void paint(const House *h)
{
  int x0 = h->column * CELL, y0 = h->row * CELL, w = h->columns * CELL, ht = h->rows * CELL;
  for (int y = 0; y < ht; y++)
    for (int x = 0; x < w; x++)
    {
      int c;
      if (h->kind == 2)  // boards, running across, their joints staggered
      {
        int board = y / 5, joint = (x + board * 11) % 23;
        c = y % 5 == 4 ? RED : joint == 0 ? RED : (x * 7 + y * 3) % 17 == 0 ? RED : BROWN;
      }
      else  // mats two by one, their black edges, and the straw in lines
      {
        int mx = x % CELL, my = y % CELL, along = (x / CELL + y / CELL) & 1;
        int seam = along ? mx == 13 || mx == 0 : my == 13 || my == 0;
        c = seam || mx == 0 || my == 0 ? DARK : (along ? my : mx) % 2 ? STRAW : BROWN;
      }
      put(x0 + x, y0 + y, c);
    }
  if (h->rows * h->columns >= 6)  // a sunken hearth: ash and embers
  {
    int cx = x0 + w / 2 - 5, cy = y0 + ht / 2 - 5;
    fill(cx, cy, 10, 10, BLACK);
    fill(cx + 1, cy + 1, 8, 8, DARK);
    fill(cx + 3, cy + 3, 4, 4, GREY);
    fill(cx + 4, cy + 4, 2, 2, EMBER);
    put(cx + 3, cy + 5, RED), put(cx + 6, cy + 4, RED);
  }
  // The outer walls, four pixels: a dark line outside, plaster, a shadow within, and posts at the corners and between
  // cells. A doorway is a gap between two posts, where the floor runs through.
  for (int k = 0; k < 4; k++)
    for (int i = 0; i < (k & 1 ? ht : w); i++)
    {
      int way = k * 2, at = (k & 1 ? y0 + i : x0 + i), cell = -1, gap = 0;
      for (int d = 0; d < h->doors; d++)
      {
        int c = h->inner[d], from = (k & 1 ? c / 11 : c % 11) * CELL;
        if (h->way[d] == way && at >= from + 7 && at < from + 21) cell = c, gap = at - from - 7;
      }
      for (int t = 0; t < 4; t++)
      {
        int x = k == 0 || k == 2 ? x0 + i : k == 1 ? x0 + w - 1 - t : x0 + t;
        int y = k == 1 || k == 3 ? y0 + i : k == 0 ? y0 + t : y0 + ht - 1 - t;
        bool post = i % CELL < 3 || i % CELL > CELL - 4;
        if (cell >= 0) { if (gap < 2 || gap > 11) put(x, y, BLACK); }
        else put(x, y, t == 0 ? BLACK : post ? RED : t == 3 ? DARK : GREY);
      }
    }
}

// The tiled roof has gray accents halfway along both sides, even on a solid
// wall. Restore those tiles to green, leaving the ridge and horizontal trim alone.
static void clear_tile_accents(House *h)
{
  for (int y = 16; y < h->height - 16; y++)
    for (int x = 2; x < 14; x++)
    {
      uint8_t *row = h->roof + y * h->width;
      if (row[x] == ink[DARK]) row[x] = ink[GREEN];
      if (row[h->width - x] == ink[DARK]) row[h->width - x] = ink[GREEN];
    }
}

// Shade the outer course and two pairs of short stripes over the opening.
// Tint only the tiles so the black lines continue through the accent.
static void tiled_doorway(House *h, int c, int way)
{
  int cx = c % 11 * CELL - h->x, cy = c / 11 * CELL - h->y;
  for (int g = 5; g < 23; g++)
    for (int t = 0; t <= 9; t++)
    {
      int end = g < 14 ? g - 5 : 22 - g;
      if (t >= 2 && end != 7 && !(end == 5 && t >= 4)) continue;
      int x = way == 6 ? 3 + t : way == 2 ? h->width - 2 - t : cx + g;
      int y = way == 0 ? cy - 1 + t : way == 4 ? h->height - 6 - t : cy + g;
      if (x < 0 || y < 0 || x >= h->width || y >= h->height) continue;
      uint8_t *tile = h->roof + y * h->width + x;
      if (*tile == ink[GREEN] || *tile == ink[LIGHT_GREEN]) *tile = ink[DARK];
    }
}

// A thin wooden sill with a shadow on either side, centered on the gap in the wall.
static void mark_doorway(House *h, int d)
{
  int c = h->inner[d], way = h->way[d], cx = c % 11 * CELL, cy = c / 11 * CELL;
  if (h->kind == 1)
  {
    tiled_doorway(h, c, way);
    return;
  }
  // On the left and bottom, align the wooden strip with the first pixel of
  // thatch, three pixels in from the edge of the cast shadow.
  int inset = way == 6 || way == 4 ? 2 : 1;
  for (int row = 0; row < 3; row++)
    for (int g = 0; g < 16; g++)
    {
      int x, y, t = inset + row;
      if (way == 4) x = cx + 6 + g, y = cy + CELL - 1 - t;
      else if (way == 0) x = cx + 6 + g, y = cy - 4 + t;
      else if (way == 6) x = cx + t, y = cy + 6 + g;
      else x = cx + CELL + 3 - t, y = cy + 6 + g;
      int rx = x - h->x, ry = y - h->y;
      if (rx < 0 || ry < 0 || rx >= h->width || ry >= h->height) continue;
      int end = g < 8 ? g : 15 - g;
      int shade = row == 1 ? (end >= 1 ? BROWN : BLACK) : (end >= 3 ? DARK : BLACK);
      h->roof[ry * h->width + rx] = ink[shade];
    }
}

// What the street looks like at a pixel, from a cell of plain street with no roof over its edges.
static void street_under(int x, int y, int *out)
{
  static int plain = -1;
  if (x < 0)  // (a new map)
  {
    plain = -1;
    for (int c = 0; c < CELLS && plain < 0; c++)
    {
      int below = beyond(c, 4), left = beyond(c, 6);
      if (kind(c) == STREET && (below < 0 || kind(below) >= 3) && (left < 0 || kind(left) >= 3)) plain = c;
    }
    return;
  }
  *out = plain < 0 ? -1 : get(0x8000, plain % 11 * CELL + x % CELL, plain / 11 * CELL + y % CELL);
}

// ---- the layout, once the original has drawn the map

static bool reached[CELLS];
static void reach_from(int start)  // the cells whose tiles can be walked to from the samurai's
{
  static uint16_t queue[98 * COLUMNS];
  static uint8_t been[98 * COLUMNS];
  memset(been, 0, sizeof been);
  memset(reached, 0, sizeof reached);
  if (start < 0 || start >= 98 * COLUMNS) return;
  int head = 0, tail = 0;
  queue[tail++] = (uint16_t)start;
  been[start] = 1;
  while (head < tail)
  {
    int t = queue[head++], x = t % COLUMNS, y = t / COLUMNS;
    reached[y / 7 * 11 + x / 7] = true;
    static const int dx[4] = { 1, -1, 0, 0 }, dy[4] = { 0, 0, 1, -1 };
    for (int k = 0; k < 4; k++)
    {
      int nx = x + dx[k], ny = y + dy[k], to = ny * COLUMNS + nx;
      if (nx < 0 || nx >= COLUMNS || ny < 0 || ny >= 98 || been[to] || !ds()[0x5B0 + to]) continue;
      been[to] = 1;
      queue[tail++] = (uint16_t)to;
    }
  }
}

static void forget(void)
{
  for (int k = 0; k < count; k++) free(houses[k].roof);
  count = 0;
  memset(house, 0, sizeof house);
}

static void open_houses(void)
{
  uint8_t *d = ds();
  forget();
  inks();
  street_under(-1, 0, NULL);
  reach_from(*(uint16_t *)(d + 0x894E));
  // The houses, as 1000:D0C8 laid them: rectangles of one kind of roof.
  static uint8_t taken[CELLS];
  memset(taken, 0, sizeof taken);
  for (int c = 0; c < CELLS && count < MOST; c++)
  {
    if (taken[c] || kind(c) < 1 || kind(c) > 2) continue;
    House h = { .row = c / 11, .column = c % 11, .rows = 1, .columns = 1, .kind = kind(c) };
    while (h.column + h.columns < 11 && kind(c + h.columns) == h.kind && !taken[c + h.columns]) h.columns++;
    for (bool whole = true; whole && h.row + h.rows < 14; )
    {
      for (int k = 0; k < h.columns; k++) whole &= kind(c + h.rows * 11 + k) == h.kind && !taken[c + h.rows * 11 + k];
      if (whole) h.rows++;
    }
    for (int y = 0; y < h.rows; y++)
      for (int x = 0; x < h.columns; x++) taken[c + y * 11 + x] = 1;
    // Its doorways: a wall with street beyond it, from which the rest of the map can be reached.
    int choices[4 * 3 * 2][2], n = 0;
    for (int y = 0; y < h.rows; y++)
      for (int x = 0; x < h.columns; x++)
        for (int way = 0; way < 8; way += 2)
        {
          int in = c + y * 11 + x, out = beyond(in, way), k = out < 0 ? -1 : kind(out);
          if (k != STREET && k != BRIDGE && k != BUSH) continue;
          if (!reached[out] || (way == 0 && y) || (way == 4 && y < h.rows - 1) || (way == 6 && x) || (way == 2 && x < h.columns - 1)) continue;
          choices[n][0] = in, choices[n++][1] = way;
        }
    if (!n) continue;
    int pick = random_below(n);
    h.inner[0] = choices[pick][0], h.way[0] = choices[pick][1], h.doors = 1;
    // And a second one, on the far side if there is street there, else on another side, else further along the same.
    int best = -1, score = 0;
    for (int k = 0; k < n; k++)
    {
      int way = choices[k][1], cell = choices[k][0];
      int sc = way == ((h.way[0] + 4) & 7) ? 3 : way != h.way[0] ? 2 : abs(cell - h.inner[0]) > 1 && abs(cell - h.inner[0]) < 11 ? 1 : 0;
      if (sc > score || (sc == score && sc && !random_below(2))) score = sc, best = k;
    }
    if (best >= 0) h.inner[1] = choices[best][0], h.way[1] = choices[best][1], h.doors = 2;
    for (int k = 0; k < h.doors; k++) h.outer[k] = beyond(h.inner[k], h.way[k]);
    houses[count++] = h;
  }

  for (int k = 0; k < count; k++)
  {
    House *h = &houses[k];
    // The roof as drawn: it stands three or four pixels up and to the right of its cells.
    h->x = h->column * CELL;
    h->y = h->row * CELL - 4 < 0 ? 0 : h->row * CELL - 4;
    h->width = (h->column + h->columns) * CELL + 4 > 320 ? 320 - h->x : h->columns * CELL + 4;
    h->height = (h->row + h->rows) * CELL - h->y;
    h->roof = malloc((size_t)(h->width * h->height));
    for (int y = 0; y < h->height; y++)
      for (int x = 0; x < h->width; x++) h->roof[y * h->width + x] = get(0x8000, h->x + x, h->y + y);
    if (h->kind == 1) clear_tile_accents(h);
    for (int d = 0; d < h->doors; d++) mark_doorway(h, d);
  }
  for (int k = 0; k < count; k++)
  {
    House *h = &houses[k];
    // The eaves over the street, where they are, are the street's again: the roof is drawn over them for those outside.
    for (int y = h->y; y < h->y + h->height; y++)
      for (int x = h->x; x < h->x + h->width; x++)
      {
        int cell = y / CELL * 11 + x / CELL, under;
        if (x < 308 && y < 392 && kind(cell) == STREET && (street_under(x, y, &under), under >= 0)) put_raw(x, y, (uint8_t)under);
      }
    for (int y = 0; y < h->rows; y++)
      for (int x = 0; x < h->columns; x++)
      {
        int c = (h->row + y) * 11 + h->column + x;
        house[c] = (uint8_t)(k + 1);
        record(c)[3] = 0;  // (no room: 1000:59C2 and 5382 keep out of rooms in a village)
        for (int way = 0; way < 8; way += 2)
        {
          int next = beyond(c, way);
          uint8_t *edge = wall(c, way);
          if (edge && next >= 0 && kind(next) == h->kind && house[next] == k + 1) *edge = 0;
        }
      }
    for (int d = 0; d < h->doors; d++) *wall(h->inner[d], h->way[d]) = 0;
  }
  // (a house at the map's edge: 1000:C856 put that wall in the next row's cell)
  for (int c = 0; c < CELLS; c++)
    for (int way = 0; way < 8 && house[c]; way += 2)
      if (beyond(c, way) < 0 && (way == 2 || way == 4)) melee_call(0x6468, c, way, 0, 0);
  // Within each house the ground is the street's, and so beyond a doorway; then every wall closes its tiles again,
  // and its corners (1000:6468).
  for (int k = 0; k < count; k++)
  {
    House *h = &houses[k];
    for (int y = 0; y < h->rows; y++)
      for (int x = 0; x < h->columns; x++) lay_tiles((h->row + y) * 11 + h->column + x, STREET);
    for (int d = 0; d < h->doors; d++) lay_tiles(h->outer[d], kind(h->outer[d]));
  }
  if (count)
    for (int c = 0; c < CELLS; c++)
      for (int way = 0; way < 8; way += 2)
      {
        uint8_t *edge = wall(c, way);
        if (edge && *edge == 1) melee_call(0x6468, c, way, 0, 0);
      }
  for (int k = 0; k < count; k++) paint(&houses[k]);
}

// ---- who sees whom

// Two entities see each other in the same house, or both in the street; else only across a doorway, one on each side.
bool melee_houses_see(int a, int b)
{
  if (!count) return true;
  const uint8_t *d = ds();
  int ca = d[0xAE64 + a], cb = d[0xAE64 + b], ha = melee_house(ca), hb = melee_house(cb);
  if (ha == hb) return true;
  for (int pass = 0; pass < 2; pass++)
  {
    int h = pass ? hb : ha;
    if (!h) continue;
    const House *o = &houses[h - 1];
    for (int k = 0; k < o->doors; k++)
      if ((ca == o->inner[k] && cb == o->outer[k]) || (cb == o->inner[k] && ca == o->outer[k])) return true;
  }
  return false;
}

// The roofs for a frame: each one's pixels as drawn, but clear (0xFF) where somebody outside that house is drawn over
// it (his sprite differs from the background there). The map is the frame's whole page of colour numbers.
int melee_houses_roofs(const uint8_t *map, int16_t *rects, uint8_t *pixels, int room)
{
  const uint8_t *d = ds();
  int used = 0, k;
  for (k = 0; k < count; k++)
  {
    const House *h = &houses[k];
    if (used + h->width * h->height > room) break;
    int16_t *r = rects + 8 * k;
    r[0] = (int16_t)h->x, r[1] = (int16_t)h->y, r[2] = (int16_t)h->width, r[3] = (int16_t)h->height;
    for (int d = 0; d < 2; d++) r[4 + 2 * d] = (int16_t)(d < h->doors ? h->inner[d] : -1), r[5 + 2 * d] = (int16_t)h->way[d];
    uint8_t *out = pixels + used;
    for (int i = 0; i < h->width * h->height; i++) out[i] = colour(h->roof[i]);
    for (int e = 0; e < 7; e++)
    {
      if (!d[0xAE6B + e] || melee_house_of(e) == k + 1) continue;
      int ex = *(const uint16_t *)(d + 0x72D8 + 2 * e), ey = *(const uint16_t *)(d + 0x730C + 2 * e);
      for (int y = ey - 22; y < ey + 16; y++)
        for (int x = ex - 12; x < ex + 22; x++)
        {
          int rx = x - h->x, ry = y - h->y;
          if (rx < 0 || ry < 0 || rx >= h->width || ry >= h->height) continue;
          if (map[y * 320 + x] != colour(get(0x8000, x, y))) out[ry * h->width + rx] = 0xFF;
        }
    }
    used += h->width * h->height;
  }
  return k;
}

// Who comes into a village where, if not in the street: some ronin and gamblers, and many ninja, wait indoors.
static int indoors(void)
{
  int mission = ds()[0x3450];
  return mission == 0x13 ? 50 : mission == 0x1B ? 0 : 25;
}
static int den(void)  // the gamblers' house: the largest
{
  int best = -1;
  for (int k = 0; k < count; k++)
    if (best < 0 || houses[k].rows * houses[k].columns > houses[best].rows * houses[best].columns) best = k;
  return best;
}
static bool occupied(int c)
{
  for (int e = 0; e < 7; e++)
    if (ds()[0xAE6B + e] && ds()[0xAE64 + e] == c) return true;
  return false;
}
static int someone_indoors(int only)  // a free cell of a house nobody of the samurai's is in, or -1
{
  int cells[CELLS], n = 0;
  for (int c = 0; c < CELLS; c++)
    if (house[c] && (only < 0 || house[c] == only + 1) && !occupied(c) && house[c] != melee_house_of(0)) cells[n++] = c;
  return n ? cells[random_below(n)] : -1;
}

static uint8_t arg(int k) { return *far_ptr(R.ss, (uint16_t)(R.sp + 2 + 2 * k)); }
static int answer(int ax)
{
  R.ax = (uint16_t)ax;
  R.sp = (uint16_t)(R.sp + 2);
  return 1;
}

// A samurai who walks into the wall beside a doorway is led along it to the gap, three tiles of the seven.
static bool doorway(int c, int way)
{
  int to = beyond(c, way);
  for (int k = 0; k < count; k++)
    for (int d = 0; d < houses[k].doors; d++)
    {
      const House *h = &houses[k];
      if ((h->inner[d] == c && h->way[d] == way) || (h->inner[d] == to && h->way[d] == ((way + 4) & 7))) return true;
    }
  return false;
}
static int to_doorway(int e, int way)  // the way along the wall, or -1
{
  const uint8_t *d = ds();
  int at = *(const uint16_t *)(d + 0x894E + 2 * e), x = at % COLUMNS, y = at / COLUMNS;
  int ahead = at + (way == 2) - (way == 6) + ((way == 4) - (way == 0)) * COLUMNS;
  if ((way & 1) || ahead < 0 || ahead >= 98 * COLUMNS || d[0x5B0 + ahead] || !doorway(d[0xAE64 + e], way)) return -1;
  int across = way == 0 || way == 4 ? x % 7 : y % 7;
  if (across >= 2 && across <= 4) return -1;
  return way == 0 || way == 4 ? across < 2 ? 2 : 6 : across < 2 ? 4 : 0;
}

int melee_houses_fn(uint32_t addr)
{
  switch (addr)
  {
  case 0x1000C7A8:  // the map is about to be drawn
    drawing = village();
    if (!drawing) forget();
    return 0;
  case 0x1000D620:  // and is, on the background page: before it is copied to the others
    if (drawing && arg(0) == 4 && arg(1) == 2)
    {
      drawing = false;
      open_houses();
    }
    return 0;
  case 0x10003740:  // may the hunters' way go from this cell to the next one
  {
    if (!count) return 0;
    int c = arg(0), way = arg(1) & 6, to = beyond(c, way);
    if (to < 0 || !house[to]) return 0;
    return answer(!*wall(c, way));
  }
  case 0x10007F78:  // the samurai's step
  {
    if (!count || arg(0)) return 0;
    int along = to_doorway(0, arg(1));
    if (along < 0) return 0;
    melee_call(0x81A2, 0, along, 0, 0);
    R.sp = (uint16_t)(R.sp + 2);
    return 1;
  }
  case 0x10002A10:  // no cell to start in: a house with a doorway may be one
    if (!count || !house[arg(0)]) return 0;
    return answer(random_below(100) >= indoors());
  case 0x1000512E:  // where the next one comes in
    if (!count) return 0;
    if (ds()[0x3450] == 0x1B ? random_below(2) : random_below(100) < indoors())
    {
      int c = someone_indoors(ds()[0x3450] == 0x1B ? den() : -1);
      if (c >= 0) return answer(c);
    }
    return 0;
  }
  return 0;
}
