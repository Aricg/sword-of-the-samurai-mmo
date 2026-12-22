// The browser's frontend for the reconstructed game (OpenSamurai/source): the GameHost of game.h, with the page
// (src/*.ts) doing the screen, the keyboard and the sound. It stands in for OpenSamurai/frontend/main.c, which is
// SDL's; the keyboard's handling follows that file's pump(), key_push() and key_collapse().
//
// The game runs its own loop and waits inside it (GameHost.sleepUntil). Built with Asyncify, those waits hand the
// browser its event loop back (emscripten_sleep), so the page draws and takes keys meanwhile.
//
// main(argc, argv): /game [/NT] [/CAREER] [/FIELDWORK] [/AA|/AI|/AT|/AN]
// /VERSUS=background [/WOUNDED=bits] [/AI0=skill,bias,seed] [/AI1=...] [/TURNED]: one duel between two fighters, the
// bottom one (0) and the top one (1), human unless /AI says so (native/duel_versus.c)
// /MELEE=mission [/PLACE=1-2] [/PLAY=0-2] [/LEVEL=0-3] [/ALONE] [/DEFENDED] [/LORD] [/BLUE] [/NATIVEGUARDS] [/NINJAS=role 0's,role 1's] [/SAMURAI0=seed] [/SAMURAI1=seed] (an AI's): one melee of two players (native/melee_versus.c)
// /CAREER: straight to Career Choices, without the title, its music and the credits (for development)
#include <emscripten.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <strings.h>
#include <time.h>

#include "asm2c.h"
#include "battleexe.h"
#include "duel_versus.h"
#include "game.h"
#include "melee_versus.h"
#include "meleeexe.h"
#include "shared.h"
#include "vga.h"

void fieldwork_trace(uint32_t addr);
extern int fieldwork_battle_type;
uint8_t *far_ptr(uint16_t seg, uint16_t off);

// The page's side (src/main.ts sets these on the module). Keep the original
// seven slot indices even when some guards have left the floor.
EM_JS(void, web_present, (const uint8_t *rgba, int floor, int scroll, int paused, int active, int visible,
                          const uint8_t *xs, const uint8_t *ys, const uint8_t *wounds), {
  const frame = HEAPU8.subarray(rgba, rgba + 256000);
  if (!active) return Module.onPresent(frame, null);
  const actors = [];
  for (let i = 0; i < 7; i++) {
    actors.push(active & (1 << i) ? {
      x: HEAPU16[(xs >> 1) + i], y: HEAPU16[(ys >> 1) + i],
      wounds: HEAPU8[wounds + i], visible: !!(visible & (1 << i))
    } : null);
  }
  Module.onPresent(frame, { floor, scroll, paused: !!paused, actors });
});
EM_JS(int, web_next_event, (void), { return Module.nextEvent(); });
EM_JS(void, web_audio, (const int16_t *samples, int n), { Module.onAudio(HEAP16.subarray(samples >> 1, (samples >> 1) + n)); });
EM_JS(void, web_quit, (int code), { Module.onQuit(code); });
// The player fell in a duel or melee (kind 1), or lost (2) or retreated from (3) a battle: the page asks whether to
// go on as if the fight was won (1) or not (0).
EM_JS(void, web_fell_ask, (int kind), {
  Module.fellAnswer = -1;
  if (!Module.onFell) { Module.fellAnswer = 0; return; }
  Promise.resolve(Module.onFell(kind)).then(c => { Module.fellAnswer = c ? 1 : 0; }, () => { Module.fellAnswer = 0; });
});
EM_JS(int, web_fell_answer, (void), { return Module.fellAnswer; });

// the BIOS's keyboard buffer: 15 keys (its ring of 16 words); a key typed into a full one is lost
static uint16_t keys[64];
static int keyHead, keyTail;
static void key_push(uint16_t k)
{
  if ((keyTail - keyHead + 64) % 64 >= 15) return;
  keys[keyTail] = k;
  keyTail = (keyTail + 1) % 64;
}
// RP's, DUEL's and MELEE's keyboard handlers, while hooked: a key repeated at the buffer's head kept once
static void key_collapse(void)
{
  if (keyHead == keyTail || !game_keyboard_hooked()) return;
  uint16_t k = keys[keyHead];
  for (int n = (keyHead + 1) % 64; n != keyTail && keys[n] == k; n = (n + 1) % 64) keyHead = n;
}
// The original subgames have distinct INT 9 vectors (game.c's duelKeys and meleeKeys).
static bool keyboard_at(const char vector[4])
{
  return game_keyboard_hooked() && memcmp(far_ptr(0, 0x24), vector, 4) == 0;
}

// In a duel, Space is the first joystick button (swing), either Shift or Backspace the second (parry), and
// Enter pauses (DUEL's own pause key is Space's BIOS key).
static uint8_t duel_button(uint8_t scan, bool extended)
{
  uint8_t button = scan == 0x39 && !extended ? 0x1C
                 : scan == 0x1C ? 0x39
                 : !extended && (scan == 0x0E || scan == 0x2A || scan == 0x36) ? 0x0E : 0;
  return button && keyboard_at("\x80\x00\xB2\x2D") ? button : 0;
}

static bool in_melee(void) { return keyboard_at("\xFA\x00\xB3\x37"); }

// In melee, swap Space and Enter after the fight's keyboard handler takes over.
// Space needs the attack scan code; Enter needs the pause BIOS key in both directions.
static uint8_t melee_button(uint8_t scan, bool extended)
{
  if ((scan == 0x1C || (scan == 0x39 && !extended)) && in_melee())
    return scan == 0x1C ? 0x39 : 0x1C;
  return 0;
}

// Keep physical key states so releasing one alias does not release the button while another is held.
static bool gameDown[2][128];
static void game_key_event(uint8_t scan, bool extended, bool pressed, uint8_t duel, uint8_t melee)
{
  if (!pressed && !gameDown[extended][scan & 0x7F]) return;
  gameDown[extended][scan & 0x7F] = pressed;
  if (duel == 0x0E)
    game_key(duel, false, gameDown[0][0x0E] || gameDown[0][0x2A] || gameDown[0][0x36]);
  else if (duel == 0x39)
    game_key(duel, false, gameDown[0][0x1C] || gameDown[1][0x1C]);
  else if (duel) game_key(duel, false, pressed);
  else if (melee) game_key(melee, false, pressed);
  else game_key(scan, extended, pressed);
  key_collapse();
}

// the page's key events, packed (src/keyboard.ts): bits 0-15 the BIOS's key (0: none), 16-23 the PC's scan code
// (0: none), 24 extended, 25 pressed, 26 a repeat; -1 when there are no more
static void pump(void)
{
  for (int e; (e = web_next_event()) >= 0;)
  {
    uint16_t bios = (uint16_t)(e & 0xFFFF);
    uint8_t scan = (uint8_t)(e >> 16 & 0xFF);
    bool extended = e >> 24 & 1, pressed = e >> 25 & 1, repeat = e >> 26 & 1;
    uint8_t duel = duel_button(scan, extended), melee = melee_button(scan, extended);
    if ((melee == 0x39 || duel == 0x39) && repeat) continue; // one pause or resume per press, even if Enter is held
    if (scan && !repeat) game_key_event(scan, extended, pressed, duel, melee);
    else if (scan) key_collapse();  // (a repeat: the keyboard sends the press again)
    if (pressed && duel) bios = duel == 0x1C ? 0x1C0D : duel == 0x0E ? 0x0E08 : 0x3920;
    if (pressed && melee) bios = melee == 0x1C ? 0x1C0D : 0x3920;
    if (pressed && bios) key_push(bios);
  }
}

// the clock, and handing the browser its turn: at each wait, and in a loop that only looks (at the clock or the
// keyboard) at least every so often, so that the page never freezes
static double lastYield;
static uint64_t now_us(void *ctx);
// The play server's clock (scripts/duel-worker.mjs), which stops while a fight is paused; else the browser's.
EM_JS(double, web_now, (void), { return Module.clock ? Module.clock.now() : performance.now(); });
// How long to sleep before looking at that clock again, 0 once it has reached `until` (both in milliseconds).
EM_JS(double, web_wait, (double until), { return Module.clock.wait(until); });
static void yield_if_due(double ms)
{
  double n = emscripten_get_now();
  if (n - lastYield < ms) return;
  emscripten_sleep(0);
  lastYield = emscripten_get_now();
  pump();
}
// The server's melee keeps its own time: its speed test and its count to the next guards depend on how long a pass
// of its loop takes, so each look at the clock costs what it did on the original machine (frontend/main.c's
// OPENSAMURAI_FAST), and the program waits whenever it gets ahead of the server's clock.
static uint64_t meleeNow, lookCost = 20;
static void melee_tick_read(void *ctx, int site)
{
  (void)ctx;
  lookCost = site == 0x072B ? 10 : 690;
}
static void melee_wait(double slack)
{
  double ms = web_wait((double)meleeNow / 1000.0);
  if (ms > slack)
    for (; ms > 0; ms = web_wait((double)meleeNow / 1000.0)) emscripten_sleep((unsigned)ms);
  yield_if_due(12);
}
// /CAREER: START goes straight to Career Choices when the shared block's word 31C is set, as RP sets it before it
// runs START again (a new game, Alt+N: start_core.c 1000:013C, 0154, 017B skip the title, its music and the
// credits). game_run() calls now() first just after game_setup() has made the shared block, before START runs:
// the word is set there
static bool careerPending;
static uint64_t now_us(void *ctx)
{
  (void)ctx;
  if (melee_versus)
  {
    meleeNow += lookCost;
    lookCost = 20;
    melee_wait(4);
    return meleeNow;
  }
  if (careerPending) shared_set_w(0x31C, 1), careerPending = false;
  yield_if_due(50);
  return (uint64_t)(web_now() * 1000.0);
}
static void sleep_until(void *ctx, uint64_t t)
{
  (void)ctx;
  if (melee_versus)
  {
    if (t > meleeNow) meleeNow = t;
    melee_wait(0);
    return;
  }
  if (duel_versus)
  {
    for (double ms; (ms = web_wait((double)t / 1000.0)) > 0;) emscripten_sleep((unsigned)ms);
    yield_if_due(12);
    return;
  }
  uint64_t n = (uint64_t)(emscripten_get_now() * 1000.0);
  if (t > n + 1000)
  {
    emscripten_sleep((unsigned)((t - n) / 1000));
    lastYield = emscripten_get_now();
  }
  else yield_if_due(12);
  pump();
}
static int key_waiting(void *ctx)
{
  (void)ctx;
  yield_if_due(16);
  pump();
  return keyHead != keyTail;
}
static uint16_t read_key(void *ctx)
{
  (void)ctx;
  if (keyHead == keyTail) return 0;
  uint16_t k = keys[keyHead];
  keyHead = (keyHead + 1) % 64;
  return k;
}

// Continue after death or defeat (a testing aid). RP hands every action game to 23BB:0222, which hibernates and
// exits; after it RP runs again and resumes there, then reads the results (shared+4C won, +4E fell or defeated,
// +62 ran away or retreated: BATTLE.EXE writes them at 1000:0446). On RP's first function entry after a duel or
// melee the player fell in, or a battle lost or retreated from, the page is asked; "continue" makes the result a
// win before RP reads it. A duel or melee is told by its keyboard handler, a battle by BATTLE.EXE's trace hook.
extern void (*rp_trace)(uint32_t addr);
enum { FIGHT_NONE, FIGHT_DUEL_OR_MELEE, FIGHT_BATTLE };
static bool fightArmed;
static int fightSeen;
bool fieldwork;
static void continue_battle_trace(uint32_t addr)
{
  if (fightArmed) fightSeen = FIGHT_BATTLE;
  if (fieldwork) fieldwork_trace(addr);
}
static void continue_trace(uint32_t addr)
{
  if (addr == 0x23BB0222)
  {
    fightArmed = true, fightSeen = FIGHT_NONE;
    return;
  }
  if (!fightArmed || !fightSeen) return;
  fightArmed = false;
  int kind = 0;  // 1 fell, 2 battle lost, 3 battle retreated
  if (fightSeen == FIGHT_DUEL_OR_MELEE) kind = shared_w(SH_DUEL_PLAYER_FELL) ? 1 : 0;
  else kind = shared_w(SH_DUEL_PLAYER_FELL) ? 2 : shared_w(SH_DUEL_RETREATED) ? 3 : 0;
  if (!kind) return;
  web_fell_ask(kind);
  int answer;
  while ((answer = web_fell_answer()) < 0) emscripten_sleep(30);
  lastYield = emscripten_get_now();
  if (!answer) return;
  shared_set_w(SH_DUEL_PLAYER_WON, 1);
  shared_set_w(SH_DUEL_PLAYER_FELL, 0);
  shared_set_w(SH_DUEL_RETREATED, 0);
}

// MELEE.EXE A2F2: don't give away enemies in unexplored cells (221C) or
// concealed ninja. The renderer handles viewport clipping separately.
bool melee_visible(const uint8_t *ds, int i)
{
  int floor = ds[0x3558], cell = ds[0xAE64 + i];
  if (!ds[0x9EFC + (floor * 180 + cell) * 7]) return false;
  if (!ds[0x9E24 + i] || ds[0x9B8D + i]) return true;
  if (ds[0x9D86 + i] >= 2 && ds[0x8B36 + i] == 4) return true;
  // 2696: special revealed cells on the top floor of a castle.
  return ds[0x353A] == 1 && floor == 2 && memchr(ds + 0x33CA, cell, ds[0x33CD]);
}

// The visible page and the battle icon sheet use the same VGA palette.
// MGRAPHIC skips index zero when drawing sprites, including interior holes.
const uint8_t *vga_page_rgba(const uint8_t *vram, bool transparent)
{
  static uint8_t rgba[64000 * 4];
  for (int k = 0; k < 64000; k++)
  {
    const uint8_t *c = asm_dac[vram[k]];
    rgba[4 * k] = (uint8_t)(c[0] << 2 | c[0] >> 4);
    rgba[4 * k + 1] = (uint8_t)(c[1] << 2 | c[1] >> 4);
    rgba[4 * k + 2] = (uint8_t)(c[2] << 2 | c[2] >> 4);
    rgba[4 * k + 3] = transparent && !vram[k] ? 0 : 0xFF;
  }
  return rgba;
}

// A fight for the play server: the 320x200 colour numbers and the palette (256 x 3, 0-63), which compress well.
EM_JS(void, web_duel_frame, (const uint8_t *pixels, const uint8_t *palette), {
  Module.onDuelFrame(HEAPU8.subarray(pixels, pixels + 64000), HEAPU8.subarray(palette, palette + 768));
});
static void present(void *ctx)
{
  (void)ctx;
  if (fightArmed && (in_melee() || keyboard_at("\x80\x00\xB2\x2D"))) fightSeen = FIGHT_DUEL_OR_MELEE;
  if (melee_versus)  // (it copies the whole map itself)
  {
    if (vga.planar && in_melee()) melee_versus_frame();
    pump();
    return;
  }
  static uint8_t planar[64000];
  const uint8_t *vram = far_ptr(0xA000, 0);
  if (vga.planar)
  {
    vga_render(planar, asm_dac);
    vram = planar;
  }
  if (duel_versus)
  {
    web_duel_frame(vram, asm_dac[0]);
    return;
  }
  const uint8_t *rgba = vga_page_rgba(vram, false);
  const uint8_t *ds = vga.planar && in_melee() ? far_ptr(MELEE_DS, 0) : NULL;
  if (ds && ds[0xAE6B] && !ds[0x8B32])
  {
    int active = 1, visible = 1; // slot zero is the player
    for (int i = 1; i < 7; i++)
    {
      if (!ds[0xAE6B + i] || !ds[0x734C + i] || ds[0x734C + i] == 4) continue;
      active |= 1 << i;
      if (melee_visible(ds, i)) visible |= 1 << i;
    }
    // Vertical scroll (0834), interpolated pixel positions (8824), wounds (A7CC).
    web_present(rgba, ds[0x3558], ds[0x50] | ds[0x51] << 8, !ds[0x57], active, visible,
                ds + 0x72D8, ds + 0x730C, ds + 0x9E18);
  }
  else web_present(rgba, 0, 0, 0, 0, 0, NULL, NULL, NULL);
  pump();
}

static void audio(void *ctx, const int16_t *samples, int n)
{
  (void)ctx;
  web_audio(samples, n);
}

int main(int argc, char **argv)
{
  if (argc < 2)
  {
    fprintf(stderr, "opensamurai: no game folder\n");
    web_quit(2);
    return 2;
  }
  time_t t = time(NULL);
  struct tm *tm = localtime(&t);
  GameHost host = { present, now_us, sleep_until, key_waiting, read_key,
                    { tm->tm_year + 1900, tm->tm_mon + 1, tm->tm_mday, tm->tm_hour, tm->tm_min, tm->tm_sec, 0 },
                    argv[1], false, NULL, 'A', audio, NULL, NULL, (uint64_t)t, NULL };
  for (int k = 2; k < argc; k++)
    if (!strcasecmp(argv[k], "/FIELDWORK")) fieldwork = true;
    else if (!strcasecmp(argv[k], "/NT")) host.noTitle = true;
    else if (!strcasecmp(argv[k], "/CAREER")) careerPending = true;
    else if (!strncasecmp(argv[k], "/SEED=", 6)) host.seed = strtoull(argv[k] + 6, NULL, 0); // repeat a run (?seed=N)
    else if (!strncasecmp(argv[k], "/VERSUS=", 8)) duel_versus = true, duel_versus_background = atoi(argv[k] + 8) % 3;
    else if (!strncasecmp(argv[k], "/WOUNDED=", 9)) duel_versus_wounded = melee_versus_wounded = atoi(argv[k] + 9) & 3;
    else if (!strcasecmp(argv[k], "/TURNED")) duel_versus_turned = true;
    else if (!strncasecmp(argv[k], "/AI0=", 5) || !strncasecmp(argv[k], "/AI1=", 5))
    {
      DuelVersusAi *ai = &duel_versus_ai[argv[k][3] - '0'];
      unsigned seed = 0;
      ai->on = sscanf(argv[k] + 5, "%d,%d,%u", &ai->skill, &ai->bias, &seed) == 3 && ai->skill >= 0 && ai->skill <= 7;
      ai->seed = seed;
      if (!ai->on) { web_quit(-1); return 1; }
    }
    else if (!strncasecmp(argv[k], "/MELEE=", 7)) melee_versus = true, melee_versus_mission = atoi(argv[k] + 7);
    else if (!strncasecmp(argv[k], "/PLACE=", 7)) melee_place = atoi(argv[k] + 7) % PLACES;
    else if (!strncasecmp(argv[k], "/LEVEL=", 7)) melee_versus_level = atoi(argv[k] + 7) & 3;
    else if (!strncasecmp(argv[k], "/PLAY=", 6)) melee_versus_play = atoi(argv[k] + 6) % 3;
    else if (!strncasecmp(argv[k], "/SAMURAI0=", 10) || !strncasecmp(argv[k], "/SAMURAI1=", 10))
    {
      int role = argv[k][8] - '0';
      melee_versus_ai |= 1 << role;
      melee_versus_ai_seed[role] = (uint32_t)strtoul(argv[k] + 10, NULL, 10);
    }
    else if (!strncasecmp(argv[k], "/NINJAS=", 8)) sscanf(argv[k] + 8, "%d,%d", &melee_versus_ninjas[0], &melee_versus_ninjas[1]);
    else if (!strcasecmp(argv[k], "/BLUE")) melee_versus_blue = true;
    else if (!strcasecmp(argv[k], "/LORD")) melee_versus_lord = true;
    else if (!strcasecmp(argv[k], "/ALONE")) melee_versus_alone = true;
    else if (!strcasecmp(argv[k], "/DEFENDED")) melee_versus_defended = true;
    else if (!strcasecmp(argv[k], "/NATIVEGUARDS")) melee_versus_native = true;
    else if (!strncasecmp(argv[k], "/BATTLETYPE=", 12)) fieldwork_battle_type = atoi(argv[k] + 12) % 10; // ?battletype=N
    else if (argv[k][0] == '/' && (argv[k][1] == 'A' || argv[k][1] == 'a') && argv[k][2])
      host.sound = (char)(argv[k][2] & ~0x20);
  if (!strchr("ITAN", host.sound)) host.sound = 'A';  // (no MT-32 here: Munt is not in the build)
  if (host.sound == 'N') host.audio = NULL;
  if (melee_versus) host.meleeTickRead = melee_tick_read;
  fprintf(stderr, "opensamurai: sound /A%c, random seed %llu\n", host.sound, (unsigned long long)host.seed);
  lastYield = emscripten_get_now();
  rp_trace = continue_trace;
  battle_trace = continue_battle_trace;
  int code = game_run(&host);
  web_quit(code);
  return code < 0 ? 1 : 0;
}
