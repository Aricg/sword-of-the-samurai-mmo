// An AI's samurai in MELEE.EXE. The program has guards but no rival for its player's part, so this one is new: he
// finds his way over the floor's tiles, fights whom he sees, and does what the mission asks. He presses the buttons a
// player would, and reads the program's memory only for what a player's screen shows: cells he does not know are
// closed to him, and the entities come as a list of those in sight.
#include "melee_ai.h"

#include <stdlib.h>
#include <string.h>

#include "asm2c.h"
#include "meleeexe.h"

enum { LEFT = 1, RIGHT = 2, UP = 4, DOWN = 8, ROWS = 98, COLUMNS = 77, TILES = ROWS * COLUMNS, CELLS = 154, FLOORS = 3 };
enum { OPEN, WALL, DOOR, OPENED };  // between two cells
enum { DOOR_COST = 10, FAR = 0xFFFF };
enum { PATIENCE = 90 * 60, LONGEST = 6 * 60 * 60 };  // ticks without anything new, or in all, before he gives the mission up

static const int8_t stepX[4] = { 0, 1, 0, -1 }, stepY[4] = { -1, 0, 1, 0 };  // half the program's directions
static const uint8_t button[4] = { UP, RIGHT, DOWN, LEFT };

typedef struct
{
  uint32_t random;
  uint16_t visited[FLOORS][CELLS];  // seconds, from 1: when he was last there
  uint8_t barred[FLOORS][CELLS];    // he could not get in
  bool retried[FLOORS];
  bool finished[FLOORS];            // nothing left to find
  int progress, newest;             // the last tick with something new, and how much there was then
  bool leaving;
  int began;                        // when he took the part
  int tile, since, goal;            // where he stands, since when, and the cell he is after
  int aside, asideUntil;            // a step out of somebody's way
  bool behind;                      // a friend stands where he means to go
  int lastFoe, lastFloor;           // the tile he last saw an enemy at, -1 for none
} Mind;
static Mind minds[2];

static uint8_t *ds(void) { return far_ptr(MELEE_DS, 0); }
static int word(int at) { return *(uint16_t *)(ds() + at); }
static int roll(Mind *m, int n)
{
  m->random ^= m->random << 13;
  m->random ^= m->random >> 17;
  m->random ^= m->random << 5;
  return (int)(m->random % (uint32_t)n);
}

static const uint8_t *cell_at(int c) { return ds() + 0x9EFC + (ds()[0x3558] * 180 + c) * 7; }
static int room(int c) { return cell_at(c)[3]; }
static bool castle(void) { return ds()[0x353A] == 1; }
static int cell_of(int tile) { return tile / COLUMNS / 7 * 11 + tile % COLUMNS / 7; }
static bool knows(const MeleeAiView *v, int c) { return v->seen ? v->seen[c] : !castle() || cell_at(c)[0]; }
static int beyond(int c, int way)  // the next cell, or -1
{
  int x = c % 11 + stepX[way], y = c / 11 + stepY[way];
  return x < 0 || x > 10 || y < 0 || y > 13 ? -1 : y * 11 + x;
}
static int edge(int c, int way)  // 1000:20F2
{
  int to = beyond(c, way);
  return to < 0 ? WALL : cell_at(way == 1 || way == 2 ? to : c)[1 + (way & 1)];
}
// The steps that lead to another floor: 1000:3E92 and 3EC8.
static int stairs(int tile)
{
  if (!castle()) return 0;
  int c = cell_of(tile), y = tile / COLUMNS % 7, floor = ds()[0x3558];
  return c == word(0x3544 + 2 * floor) && y > 3 ? 1 : c == word(0x354A + 2 * floor) && y < 3 ? -1 : 0;
}

// The way to every tile he knows of. A closed door is passed at its middle.
static uint16_t dist[TILES];
static uint8_t came[TILES];      // the direction of the step to it
static uint16_t before[TILES];
static int unknown;              // the nearest tile in a cell he does not know, -1 for none
static void survey(const MeleeAiView *v, const Mind *m)
{
  static uint16_t queue[TILES], doors[TILES][2];
  static uint8_t doorWay[TILES];
  const uint8_t *floor = ds() + 0x5B0;
  int level = ds()[0x3558] % FLOORS, head = 0, tail = 0, dh = 0, dt = 0, start = word(0x894E);
  memset(dist, 0xFF, sizeof dist);
  unknown = -1;
  if (start >= TILES) return;
  dist[start] = 0;
  before[start] = (uint16_t)start;
  queue[tail++] = (uint16_t)start;
  while (head < tail || dh < dt)
  {
    int t;
    if (head < tail && (dh == dt || dist[queue[head]] <= dist[doors[dh][0]] + DOOR_COST)) t = queue[head++];
    else
    {
      int from = doors[dh][0], way = doorWay[dh];
      t = doors[dh++][1];
      if (dist[t] != FAR) continue;
      dist[t] = (uint16_t)(dist[from] + DOOR_COST);
      came[t] = (uint8_t)way;
      before[t] = (uint16_t)from;
    }
    int c = cell_of(t);
    if (!knows(v, c))
    {
      if (unknown < 0 && !m->barred[level][c]) unknown = t;
      continue;
    }
    if (t != start && stairs(t)) continue;
    int x = t % COLUMNS, y = t / COLUMNS;
    for (int way = 0; way < 4; way++)
    {
      int nx = x + stepX[way], ny = y + stepY[way];
      if (nx < 0 || nx >= COLUMNS || ny < 0 || ny >= ROWS) continue;
      int to = ny * COLUMNS + nx;
      if (dist[to] != FAR) continue;
      if (floor[to] || (!knows(v, cell_of(to)) && edge(c, way) != WALL && edge(c, way) != DOOR))
      {
        dist[to] = (uint16_t)(dist[t] + 1);
        came[to] = (uint8_t)way;
        before[to] = (uint16_t)t;
        queue[tail++] = (uint16_t)to;
      }
      else if (castle() && edge(c, way) == DOOR && (way & 1 ? y : x) % 7 == 3)
      {
        // past the door's own thickness on both sides, to the first tile of the next room
        int next = beyond(c, way), k = to;
        while (cell_of(k) != next || (way & 1 ? k % COLUMNS : k / COLUMNS) % 7 < 2 || (way & 1 ? k % COLUMNS : k / COLUMNS) % 7 > 4)
        {
          k += stepX[way] + stepY[way] * COLUMNS;
          if (k < 0 || k >= TILES || (cell_of(k) != next && cell_of(k) != c)) { k = -1; break; }
        }
        if (k < 0 || dist[k] != FAR || (knows(v, next) && !floor[k])) continue;
        doors[dt][0] = (uint16_t)t;
        doors[dt][1] = (uint16_t)k;
        doorWay[dt++] = (uint8_t)way;
      }
    }
  }
}
static int first_step(int to)  // the button, or 0
{
  if (to < 0 || dist[to] == FAR || !dist[to]) return 0;
  while (dist[before[to]]) to = before[to];
  return button[came[to]];
}
static int nearest(bool (*fits)(const Mind *, int tile), const Mind *m)
{
  int best = -1;
  for (int t = 0; t < TILES; t++)
    if (dist[t] != FAR && (best < 0 || dist[t] < dist[best]) && fits(m, t)) best = t;
  return best;
}
static bool is_up(const Mind *m, int t) { (void)m; return stairs(t) > 0; }
static bool is_down(const Mind *m, int t) { (void)m; return stairs(t) < 0; }
static bool by_lord(const Mind *m, int t) { (void)m; return room(cell_of(t)) == ds()[0xAE73]; }
static bool by_target(const Mind *m, int t)  // 1000:67CE
{
  (void)m;
  const uint8_t *d = ds();
  int to = word(0x75A0 + 8 * d[0x346E + d[0x3450]]);
  return abs(t % COLUMNS - to % COLUMNS) < 4 && abs(t / COLUMNS - to / COLUMNS) < 4;
}
static int near_tile(int to)  // the reachable tile closest to one that may be somebody's
{
  if (dist[to] != FAR) return to;
  int best = -1, least = 99999;
  for (int t = 0; t < TILES; t++)
  {
    if (dist[t] == FAR) continue;
    int far = (abs(t % COLUMNS - to % COLUMNS) + abs(t / COLUMNS - to / COLUMNS)) * 64 + dist[t] / 16;
    if (far < least) least = far, best = t;
  }
  return best;
}
static int stalest(const Mind *m)  // the middle of the cell he has not been to for longest, of those near by
{
  int level = ds()[0x3558] % FLOORS, best = -1, least = 1 << 30;
  for (int c = 0; c < CELLS; c++)
  {
    int t = (c / 11 * 7 + 3) * COLUMNS + c % 11 * 7 + 3;
    if (dist[t] == FAR || m->barred[level][c]) continue;
    int cost = m->visited[level][c] * 40 + dist[t];
    if (cost < least) least = cost, best = t;
  }
  return best;
}

static bool open_line(int a, int b)
{
  int dx = b % COLUMNS - a % COLUMNS, dy = b / COLUMNS - a / COLUMNS, n = abs(dx) > abs(dy) ? abs(dx) : abs(dy);
  for (int k = 1; k < n; k++)
    if (!ds()[0x5B0 + a + dx * k / n + dy * k / n * COLUMNS]) return false;
  return true;
}
static int tile_of(int e) { return ds()[0x79EE + e] * COLUMNS + ds()[0x7776 + e]; }
static int across(int e) { return abs(ds()[0x7776 + e] - ds()[0x7776]); }
static int along(int e) { return abs(ds()[0x79EE + e] - ds()[0x79EE]); }
static int apart(int e) { return across(e) + along(e); }
static int towards(int e)  // 1000:8986, halved; -1 on the diagonal, where the facing stays as it is
{
  const uint8_t *d = ds();
  int x = across(e), y = along(e);
  return x == y ? -1 : x > y ? d[0x7776 + e] < d[0x7776] ? 3 : 1 : d[0x79EE + e] < d[0x79EE] ? 0 : 2;
}
static int reach(void) { return ds()[0x39C0 + (ds()[0x8B36] & 1)] + 2; }  // 1000:A65C: a blow lands nearer than this
static bool lined_up(int e) { return (across(e) < 2 || along(e) < 2) && open_line(tile_of(0), tile_of(e)); }
static bool bow(void) { return ds()[0x8B36] == 2; }

static bool friend_in_line(const MeleeAiView *v, int far)
{
  int way = ds()[0x7596] >> 1 & 3;
  for (int e = 1; e < 7; e++)
    if (v->friends >> e & 1 && (towards(e) == way || towards(e) < 0) && (across(e) < 3 || along(e) < 3) && apart(e) < far + 3) return true;
  return false;
}

bool melee_ai_strike(const MeleeAiView *v)
{
  const uint8_t *d = ds();
  for (int e = 1; e < 7; e++)
  {
    if (!(v->foes >> e & 1) || (towards(e) >= 0 && towards(e) != d[0x7596] >> 1) || !lined_up(e)) continue;
    if (bow() ? apart(e) < 45 && !friend_in_line(v, apart(e)) : apart(e) < reach() && !friend_in_line(v, apart(e))) return true;
  }
  // the mission's object, taken or burnt with the same button
  int what = d[0x346E + d[0x3450]];
  return v->mission && castle() && what && !d[0x34AA] && !d[0x85FE] && d[0x3558] == d[0x759D] &&
         knows(v, cell_of(word(0x75A0 + 8 * what))) && by_target(NULL, word(0x894E));
}

static bool free_way(const MeleeAiView *v, int way)
{
  const uint8_t *d = ds();
  int x = d[0x7776] + stepX[way], y = d[0x79EE] + stepY[way];
  if (x < 4 || x > COLUMNS - 5 || y < 4 || y > ROWS - 5 || !d[0x5B0 + y * COLUMNS + x] || stairs(y * COLUMNS + x)) return false;
  for (int e = 1; e < 7; e++)
    if ((v->foes | v->friends) >> e & 1 && abs(d[0x7776 + e] - x) < 3 && abs(d[0x79EE + e] - y) < 3) return false;
  return true;
}
static int back_off(const MeleeAiView *v, int from)  // the way that takes him farthest from these entities
{
  int best = -1, most = 0;
  for (int way = 0; way < 4; way++)
  {
    if (!free_way(v, way)) continue;
    int gain = 0;
    for (int e = 1; e < 7; e++)
    {
      if (!(from >> e & 1) || apart(e) > 16) continue;
      int x = ds()[0x7776] + stepX[way] - ds()[0x7776 + e], y = ds()[0x79EE] + stepY[way] - ds()[0x79EE + e];
      gain += (abs(x) + abs(y) - apart(e)) * (17 - apart(e));
    }
    if (gain > most) most = gain, best = way;
  }
  return best < 0 ? 0 : button[best];
}

static int fight(const MeleeAiView *v, int e)
{
  const uint8_t *d = ds();
  int way = towards(e), recovery = word(0x74);
  if (bow() && lined_up(e) && apart(e) < 40)
    return way >= 0 && way != d[0x7596] >> 1 ? button[way] : 0;  // he turns to him, and shoots
  if (!bow() && apart(e) <= reach() + 3 && (recovery > 6 || d[0x9B06])) return back_off(v, v->foes);
  if (!bow() && apart(e) < reach() && lined_up(e)) return way >= 0 && way != d[0x7596] >> 1 ? button[way] : 0;
  // Beside him, not in line: the shorter side first.
  if (apart(e) < 12 && across(e) >= 2 && along(e) >= 2)
  {
    int side = across(e) < along(e) ? d[0x7776 + e] < d[0x7776] ? 3 : 1 : d[0x79EE + e] < d[0x79EE] ? 0 : 2;
    if (free_way(v, side)) return button[side];
  }
  if (apart(e) < 12 && way >= 0 && free_way(v, way)) return button[way];
  return first_step(near_tile(tile_of(e)));
}

// Places he could not get to may only have had somebody in the way: they are tried once more.
static bool retry(Mind *m, int level)
{
  if (m->retried[level] || !memchr(m->barred[level], 1, CELLS)) return false;
  m->retried[level] = true;
  memset(m->barred[level], 0, CELLS);
  return true;
}

/** Where he goes when there is nobody to fight. */
static int errand(const MeleeAiView *v, Mind *m)
{
  const uint8_t *d = ds();
  int level = d[0x3558] % FLOORS, floors = d[0x3557], to = -1;
  bool indoors = castle(), intrusion = d[0x34AE + d[0x3450]];
  if (v->follow)  // (melee_ai_move lets him by)
    return apart(v->follow) > 7 ? near_tile(tile_of(v->follow)) : -1;
  if (!v->mission && m->lastFoe >= 0 && m->lastFloor == level)
  {
    to = near_tile(m->lastFoe);
    if (to >= 0 && dist[to] > 3) return to;
    m->lastFoe = -1;
  }
  bool out = m->leaving || (v->mission && indoors && intrusion && d[0x34AA]);
  if (out && indoors && intrusion && (v->mission || v->intruder))
  {
    if (level) return nearest(is_down, m);
    int door = d[0x9AF7];
    to = ROWS - 3;  // the last row before the door: there he pushes on
    while (to > ROWS - 8 && !d[0x5B0 + to * COLUMNS + door % 11 * 7 + 3]) to--;
    return to * COLUMNS + door % 11 * 7 + 3;
  }
  if (out && !indoors && v->mission)
  {
    for (int t = 0; t < TILES; t++)
    {
      int x = t % COLUMNS, y = t / COLUMNS;
      if (dist[t] != FAR && (x <= 3 || x >= COLUMNS - 4 || y <= 3 || y >= ROWS - 4) && (to < 0 || dist[t] < dist[to])) to = t;
    }
    if (to >= 0) return to;
  }
  if (v->mission && indoors && intrusion)
  {
    int what = d[0x346E + d[0x3450]];
    bool lord = d[0x48];
    if (lord && d[0x34AC] && d[0x3558] == d[0x7364] && (to = nearest(by_lord, m)) >= 0) return to;
    if (what && d[0x3558] == d[0x759D] && knows(v, cell_of(word(0x75A0 + 8 * what))) && (to = nearest(by_target, m)) >= 0) return to;
    // A lord lives upstairs, and what is worth a raid is kept there: the stairs, once found, come before the other rooms.
    if ((lord || what) && level + 1 < floors && !m->finished[level + 1] && (to = nearest(is_up, m)) >= 0) return to;
    if (unknown >= 0) return unknown;
    if (retry(m, level)) return -1;
    m->finished[level] = true;
    for (int k = level + 1; k < floors; k++)
      if (!m->finished[k] && (to = nearest(is_up, m)) >= 0) return to;
    for (int k = 0; k < level; k++)
      if (!m->finished[k] && (to = nearest(is_down, m)) >= 0) return to;
  }
  else if (unknown >= 0) return unknown;
  return stalest(m);
}

void melee_ai_start(int role, uint32_t seed, int ticks)
{
  Mind *m = &minds[role];
  memset(m, 0, sizeof *m);
  m->random = seed * 2654435761u | 1;
  m->lastFoe = -1;
  m->tile = -1;
  m->began = m->progress = ticks;
}

int melee_ai_move(const MeleeAiView *v)
{
  const uint8_t *d = ds();
  Mind *m = &minds[v->role];
  int here = word(0x894E), level = d[0x3558] % FLOORS, own = cell_of(here);
  if (here >= TILES) return 0;

  int known = 0;
  for (int c = 0; c < CELLS; c++)
  {
    known += knows(v, c);
    if (c == own || (room(c) && room(c) == room(own))) m->visited[level][c] = (uint16_t)(1 + v->ticks / 60);
  }
  int news = (level + 1) * 1000 + known + (d[0x7340] + d[0x9E18] + d[0x34AA]) * 10000;
  if (news > m->newest) m->newest = news, m->progress = v->ticks;
  if (v->ticks - m->progress > PATIENCE || v->ticks - m->began > LONGEST) m->leaving = true;

  survey(v, m);
  int foe = 0, least = 1 << 30;
  for (int e = 1; e < 7; e++)
  {
    if (!(v->foes >> e & 1)) continue;
    int near = near_tile(tile_of(e)), far = dist[near] + apart(e);
    // (nobody behind a wall he knows no way through)
    if (abs(near % COLUMNS - d[0x7776 + e]) + abs(near / COLUMNS - d[0x79EE + e]) > 6) continue;
    if (far < least) least = far, foe = e;
  }
  if (foe && !v->mission) m->lastFoe = tile_of(foe), m->lastFloor = level;

  if (here != m->tile) m->tile = here, m->since = v->ticks;
  if (v->ticks < m->asideUntil) return m->aside;

  // Those who are no danger yet do not keep him from his errand.
  bool hurry = m->leaving || (v->mission && castle() && d[0x34AA]);
  int press = 0, goal = v->follow ? -1 : errand(v, m);
  // A few steps from the door, the stairs or the lord, he does not stop to fight.
  bool dash = goal >= 0 && dist[goal] <= 12 && v->mission && castle() && (hurry || stairs(goal) || (d[0x34AC] && by_lord(m, goal)));
  if (foe && !dash && least < (hurry ? 14 : v->follow ? 40 : 60)) press = fight(v, foe);
  else if (v->follow && apart(v->follow) < 6) press = back_off(v, 1 << v->follow);
  else if (goal >= 0 || (v->follow && (goal = errand(v, m)) >= 0))
  {
    press = first_step(goal);
    if (!press && (dash || hurry || stairs(goal)))  // already there: out, or up the last step
      press = castle() ? stairs(here) < 0 ? UP : DOWN
        : here % COLUMNS <= 4 ? LEFT : here % COLUMNS >= COLUMNS - 5 ? RIGHT : here / COLUMNS <= 4 ? UP : DOWN;
  }
  m->behind = false;
  for (int e = 1; e < 7 && press && !foe && v->ticks - m->since > 30; e++)
    if (v->friends >> e & 1 && apart(e) < 6 && (towards(e) < 0 || button[towards(e)] == press)) m->behind = true;
  // Somebody or something is in the way: a step aside, and in the end another goal.
  if (press && v->ticks - m->since > (foe ? 60 : 100))
  {
    if (goal >= 0 && goal == m->goal && !m->behind && cell_of(goal) != own) m->barred[level][cell_of(goal)] = 1;
    m->goal = goal;
    m->since = v->ticks;
    int way = roll(m, 4);
    for (int k = 0; k < 4 && !free_way(v, way); k++) way = (way + 1) & 3;
    m->aside = button[way];
    m->asideUntil = v->ticks + 10 + roll(m, 20);
    return m->aside;
  }
  return press;
}

bool melee_ai_behind(int role) { return minds[role].behind; }
