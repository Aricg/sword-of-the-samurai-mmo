// Fixes for WebAssembly, where a call must match its callee's signature exactly (a native build forgives these).
// OpenSamurai/source stays unchanged: the Makefile compiles the affected files with a -D that points them here.
#include <stdint.h>

// melee_core.c calls MELEE's FUN_1fe7_0049 with four arguments through melee_rt.h's unprototyped declaration;
// melee_rt.c defines it with none (it returns 0). wasm-ld would make that call a trap.
uint16_t FUN_1fe7_0049(void);
uint16_t web_FUN_1fe7_0049(int a, int b, int c, int d)
{
  (void)a, (void)b, (void)c, (void)d;
  return FUN_1fe7_0049();
}
