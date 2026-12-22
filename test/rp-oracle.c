// The original campaign program (RP.EXE, recompiled in OpenSamurai/source/rp_core.c) as an oracle for the rules of
// scripts/campaign/rules.ts. It is never run as a game: its data segment is loaded, a roster written into it, and one of
// its functions called. Its windows are silenced in the private copy the Makefile makes (they return at once).
// Run by test/campaign-rules.test.ts:  rp-oracle GAMEDIR < commands
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "exe.h"
#include "shared.h"

static int quiet_window(int at), window_reply;
#include "rp_core.c"
// (rp_rt.h gives these names to the emulated library)
#undef memcpy
#undef exit

#define DSEG 0x41E2
#define PROGRAM 0x27CC
static int told[64], ntold, replies[0x200];
static int quiet_window(int at)
{
  // (the window's number is its first argument, above the far return address)
  const int window = M16(SS, (u16)(R.sp + 4));
  if (ntold < 64) told[ntold++] = window;
  window_reply = replies[window & 0x1ff];
  (void)at;
  return 1;
}

static void call(void (*f)(void), int n, const int *args)
{
  R.ds = R.ss = DSEG;
  R.sp = 0x9700;
  for (int i = n; i-- > 0;) PUSH(args[i]);
  PUSH(0);
  PUSH(0);
  f();
}
static u32 poll_time(void *c) { (void)c; return 0; }
static int poll_key(void *c) { (void)c; return 0; }
static u16 poll_read(void *c) { (void)c; return 0; }
static void poll_frame(void *c, u8 f) { (void)c; (void)f; }
static u16 poll_ticks(void *c) { (void)c; return 0; }
static void stop(void *c, int code) { (void)c; fprintf(stderr, "RP called exit(%d)\n", code); exit(3); }
static void fight(void *c, int code) { stop(c, 100 + code); }

int main(int argc, char **argv)
{
  static u8 pristine[0x10000];
  char path[1024];
  snprintf(path, sizeof path, "%s/RP.EXE", argc > 1 ? argv[1] : ".");
  ExeInfo info;
  if (!exe_load(path, PROGRAM, &info)) { fprintf(stderr, "cannot load %s\n", path); return 2; }
  static RpHost host = { poll_time, poll_key, poll_read, poll_frame, NULL, poll_ticks, stop, fight };
  host.gameDir = argv[1];
  u8 *ds = far_ptr(DSEG, 0);
  memset(ds + 0x3A48, 0, 0x5518);
  rp_attach(ds, DSEG, 0x1942, &host);
  *(u16 *)(ds + 0x8540) = 0, *(u16 *)(ds + 0x8542) = 0x1942;
  memcpy(pristine, ds, sizeof pristine);

  // w ADDR v...: words into the data segment. s ADDR v: one into the shared block. r ADDR n / b ADDR n: words or bytes
  // out of it. z: as loaded. a WINDOW CHOICE: what its player chooses (0 otherwise). c SEGOFF args...: a call, answered by AX and the windows it asked for.
  char line[4096];
  while (fgets(line, sizeof line, stdin))
  {
    char *p = line + 1;
    int v[300], n = 0;
    for (char *q; n < 300; p = q) { long x = strtol(p, &q, 0); if (q == p) break; v[n++] = (int)x; }
    if (*line == 'z') memcpy(ds, pristine, sizeof pristine), memset(shared.b, 0, sizeof shared.b), memset(replies, 0, sizeof replies);
    else if (*line == 'a') replies[v[0] & 0x1ff] = v[1];
    else if (*line == 'w') for (int i = 1; i < n; i++) *(u16 *)(ds + v[0] + 2 * (i - 1)) = (u16)v[i];
    else if (*line == 's') *(u16 *)(shared.b + v[0]) = (u16)v[1];
    else if (*line == 'r') { for (int i = 0; i < v[1]; i++) printf("%d ", *(int16_t *)(ds + v[0] + 2 * i)); puts(""); }
    else if (*line == 'b') { for (int i = 0; i < v[1]; i++) printf("%d ", (int8_t)ds[v[0] + i]); puts(""); }
    else if (*line == 't') { for (int i = 0; i < v[1]; i++) printf("%s%c", (char *)ds + *(u16 *)(ds + v[0] + 2 * i), i + 1 < v[1] ? '|' : '\n'); }
    else if (*line == 'c')
    {
      static const struct { int at; void (*f)(void); } calls[] = {
        { 0x106a01a8, a_106a_01a8 }, { 0x133f0006, a_133f_0006 }, { 0x133f063a, a_133f_063a }, { 0x133f09ca, a_133f_09ca },
        { 0x133f0af2, a_133f_0af2 }, { 0x133f0d3c, a_133f_0d3c }, { 0x133f1b40, a_133f_1b40 }, { 0x1568013e, a_1568_013e },
        { 0x15680c3a, a_1568_0c3a }, { 0x1b280000, a_1b28_0000 }, { 0x133f2268, a_133f_2268 }, { 0x177d16d0, a_177d_16d0 },
        { 0x156806fc, a_1568_06fc }, { 0x177d3132, a_177d_3132 }, { 0x119e148e, a_119e_148e }, { 0x119e0206, a_119e_0206 }, { 0x177d1b68, a_177d_1b68 }, { 0x177d24e8, a_177d_24e8 },
        { 0x133f1456, a_133f_1456 }, { 0x15680434, a_1568_0434 }, { 0x23f70000, a_23f7_0000 }, { 0x23f70c88, a_23f7_0c88 }, { 0x27060c0a, a_2706_0c0a },
        { 0x15681172, a_1568_1172 }, { 0x1eaa0d9c, a_1eaa_0d9c },
      };
      ntold = 0;
      for (size_t i = 0; i < sizeof calls / sizeof *calls; i++) if (calls[i].at == v[0]) call(calls[i].f, n - 1, v + 1);
      printf("%d", (int16_t)R.ax);
      for (int i = 0; i < ntold; i++) printf(" %d", told[i]);
      puts("");
    }
    fflush(stdout);
  }
  return 0;
}
