// Build RP in this translation unit so we can use its private map routines without changing the solo program.
#include <emscripten.h>
#include <stdio.h>
#include <string.h>
#include "game.h"
#include "exe.h"
#include "rp.h"
#include "rp_core.c"
#undef memcpy
#undef memmove

// `grid` has the starting rank's four estates and the castle of their lord, `castles` the three others that RP shows one rank later.
// `screen` has been painted without those, and `full` with them.
EM_JS(void, travel_art, (const u8 *grid, const u8 *castles, const u8 *gates, const u8 *screen, const u8 *full, const u8 *walk, const u8 *portraits, const u8 *palette), {
  Module.onTravel(HEAPU8.slice(grid, grid + 400), HEAPU8.slice(castles, castles + 400), HEAPU8.slice(gates, gates + 24),
    HEAPU8.slice(screen, screen + 64000), HEAPU8.slice(full, full + 64000), HEAPU8.slice(walk, walk + 32 * 18 * 14),
    HEAPU8.slice(portraits, portraits + 16 * 64 * 100), HEAPU8.slice(palette, palette + 768));
});

// A fresh host instance, like skirmish_icons. Only the finished province, its heads and the walker leave the host.
EMSCRIPTEN_KEEPALIVE int campaign_map(int province, int firstPortrait)
{
  static const GameHost game = { .gameDir = "/" };
  static const RpHost host = { .gameDir = "/" };
  ExeInfo info;
  if (province < 1 || province > 48 || !game_setup(&game) || !exe_load("/RP.EXE", 0x27cc, &info)) return 0;
  u8 *ds = far_ptr(0x41e2, 0);
  memset(ds + 0x3a48, 0, 0x5518);
  rp_attach(ds, 0x41e2, GAME_SHARED_SEG, &host);
  rp_set_arena(0x51e3, 0x9fff);
  g_sp = 0x9754;
  *P16(0x8542) = GAME_SHARED_SEG;
  *P16(0x8128) = 1; // rank
  *P8(0x874a) = 2;
  f_1000_04c4();
  u16 page = rp_drv(0, 1, 0, 0, 0, 0, 0, 0, 0);
  if (!page) return 0;
  rp_drv(23, 1, page, 0, 0, 0, 0, 0, 0);
  f_261b_000c(); // START.CAT, TVLICONS
  rp_drv(4, 1, 0, 0, 0, 0, 0, 0, 0);
  u8 *sheet = far_ptr(page, 0), walk[32][14][18];
  static u8 portraits[16][100][64], castles[400], screen[64000];
  for (int i = 0; i < 32; i++)
    for (int y = 0; y < 14; y++)
      memcpy(walk[i][y], sheet + (*P16(0x22be + 2*i) + y)*320 + *P16(0x227e + 2*i), 18);

  *P16(0x7cf2) = province;
  *P16(0x8128) = 2;
  f_261b_02cc(province);
  memcpy(castles, far_ptr(*P16(0x7f44), *P16(0x7f42)), 400);
  *P16(0x8128) = 1;
  f_261b_02cc(province); // RP.CAT, MAP1..48.DAT, filtered for our rank
  u8 *grid = far_ptr(*P16(0x7f44), *P16(0x7f42)), gates[8][3] = {0};
  // Keep the pixel origins of the actual stamps. A single estate can straddle four terrain cells.
  // Draw these eight last, without RP's solo roster labels. The browser labels them with the campaign families.
  u8 *p = far_ptr(*P16(0x8756), *P16(0x8754)), *out = p;
  while (*p != 0xff) {
    int type = p[0], count = p[1];
    if (type == 27 || type == 28) {
      for (int i = 0; i < count; i++) {
        u8 *stamp = p + 2 + i*3;
        int index = stamp[1] >> 1;
        if (index < 4) memcpy(gates[type == 27 ? index : 4 + index], stamp, 3);
      }
    } else {
      memmove(out, p, 2 + count*3);
      out += 2 + count*3;
    }
    p += 2 + count*3;
  }
  *out = 0xff;
  f_261b_0510(province);
  for (int i = 0; i < 8; i++) {
    if (i == 5) memcpy(screen, far_ptr(0xa000, 0), sizeof screen);
    int x = gates[i][0] + 256*(gates[i][1] & 1), y = gates[i][2];
    rp_drv(28, *P16(0x208), x, y, *P16(0x7f4c + 2*(i >= 4 ? 28 : 27)), 0, 0, 0, 0);
  }

  f_290b_0466(0x2348); // RP.CAT
  for (int i = 0; i < 16; i++) {
    snprintf((char *)DSP(0x6ef6), 16, "SAMH%d.PIC", (firstPortrait + i) & 15);
    f_290b_02ae(0x6ef6, 1);
    for (int y = 0; y < 100; y++) memcpy(portraits[i][y], sheet + y*320, 64);
  }
  f_290b_0498();
  travel_art(grid, castles, &gates[0][0], screen, far_ptr(0xa000, 0), &walk[0][0][0], &portraits[0][0][0], &asm_dac[0][0]);
  rp_close_files();
  return 1;
}

// One window's art: the picture RP shows beside its text, as RP.CAT has it, on page 1 (0xff where the picture does not reach).
EM_JS(void, window_art, (int window, const char *name, const u8 *page, const u8 *palette), {
  Module.onWindowArt(window, UTF8ToString(name), HEAPU8.slice(page, page + 64000), HEAPU8.slice(palette, palette + 768));
});

// Every window of this rank (1-3) that has a picture of its own (WINDEF +2C, above the four portraits), from a fresh host instance.
EMSCRIPTEN_KEEPALIVE int campaign_windows(int rank)
{
  static const GameHost game = { .gameDir = "/" };
  static const RpHost host = { .gameDir = "/" };
  ExeInfo info;
  if (rank < 1 || rank > 3 || !game_setup(&game) || !exe_load("/RP.EXE", 0x27cc, &info)) return 0;
  u8 *ds = far_ptr(0x41e2, 0);
  memset(ds + 0x3a48, 0, 0x5518);
  rp_attach(ds, 0x41e2, GAME_SHARED_SEG, &host);
  rp_set_arena(0x51e3, 0x9fff);
  g_sp = 0x9754;
  *P16(0x8542) = GAME_SHARED_SEG;
  *P16(0x8128) = rank;
  *P8(0x874a) = 2;
  f_1000_04c4();
  u16 page = rp_drv(0, 1, 0, 0, 0, 0, 0, 0, 0);
  if (!page) return 0;
  rp_drv(23, 1, page, 0, 0, 0, 0, 0, 0);
  rp_drv(4, 1, 0, 0, 0, 0, 0, 0, 0);
  f_1eaa_0006(); // START.CAT: WINPIC, then this rank's WINDEF and WINMSG
  u8 *sheet = far_ptr(page, 0);
  int shown = 0;
  f_290b_0466(0x2348); // RP.CAT
  for (int window = 0; window < 0x200; window++) {
    u16 off = *P16(0x8782 + 4*window), seg = *P16(0x8784 + 4*window);
    if (!seg && !off) continue;
    i16 picture = *(i16 *)far_ptr(seg, off + 0x2c);
    if (picture <= 4) continue;
    u16 noff = *P16(0x5c0e + 4*picture), nseg = *P16(0x5c10 + 4*picture);
    if (!nseg && !noff) continue;
    snprintf((char *)DSP(0x6ef6), 16, "%s.PIC", (const char *)far_ptr(nseg, noff));
    memset(sheet, 0xff, 64000);
    f_290b_02ae(0x6ef6, 1);
    window_art(window, (const char *)DSP(0x6ef6), sheet, &asm_dac[0][0]);
    shown++;
  }
  f_290b_0498();
  rp_close_files();
  return shown;
}
