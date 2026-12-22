# The reconstructed game (OpenSamurai/source, unchanged) and native/host.c to WebAssembly: an ES module the page
# imports, src/generated/opensamurai.mjs and .wasm. Needs Emscripten's emcc (brew install emscripten).
# Run from the repository's root: make -f native/Makefile -j8 (npm run wasm)
SOURCE := OpenSamurai/source
OBJ := build/obj
OUT := src/generated/opensamurai.mjs

GAME := $(wildcard $(SOURCE)/*.c)
OBJS := $(patsubst $(SOURCE)/%.c,$(OBJ)/%.o,$(GAME)) $(OBJ)/host.o $(OBJ)/compat.o $(OBJ)/fieldwork.o $(OBJ)/duel_versus.o $(OBJ)/melee_versus.o $(OBJ)/melee_ai.o $(OBJ)/melee_houses.o $(OBJ)/melee_places.o

CFLAGS := -std=gnu11 -O2 -Wall -Wfatal-errors -I $(SOURCE) -Wno-unused-function
# (see native/compat.c)
$(OBJ)/melee_core.o: CFLAGS += -DFUN_1fe7_0049=web_FUN_1fe7_0049

LDFLAGS := -O2 \
  -sASYNCIFY -sASYNCIFY_STACK_SIZE=262144 -sSTACK_SIZE=1048576 \
  -sMODULARIZE -sEXPORT_ES6 -sEXPORT_NAME=createOpenSamurai -sENVIRONMENT=web,worker \
  -sINVOKE_RUN=0 -sEXIT_RUNTIME=0 -sALLOW_MEMORY_GROWTH -sINITIAL_MEMORY=64MB \
  -sFORCE_FILESYSTEM -lidbfs.js \
  -sEXPORTED_RUNTIME_METHODS=callMain,FS,IDBFS \
  -Wl,--fatal-warnings

$(OUT): $(OBJS)
	@mkdir -p $(dir $@)
	emcc $(LDFLAGS) -o $@ $(OBJS)

# Patch private build copies only. The DOS loop remains available for &classic.
BATTLE := build/battle
BATTLE_FILES := battle.h battle.c battle_setup.c battleexe_core.c
$(BATTLE)/.ready: native/battle.patch $(addprefix $(SOURCE)/,$(BATTLE_FILES))
	@mkdir -p $(BATTLE)
	cp $(addprefix $(SOURCE)/,$(BATTLE_FILES)) $(BATTLE)/
	patch -d $(BATTLE) -p0 -F0 < native/battle.patch
	touch $@

$(OBJ)/battle.o $(OBJ)/battle_setup.o $(OBJ)/battleexe_core.o: $(OBJ)/%.o: $(BATTLE)/.ready $(wildcard $(SOURCE)/*.h)
	@mkdir -p $(OBJ)
	emcc $(CFLAGS) -c $(BATTLE)/$*.c -o $@

DUEL := build/duel
DUEL_FILES := duelexe_core.c game.c
$(DUEL)/.ready: native/duel.patch $(addprefix $(SOURCE)/,$(DUEL_FILES))
	@mkdir -p $(DUEL)
	cp $(addprefix $(SOURCE)/,$(DUEL_FILES)) $(DUEL)/
	patch -d $(DUEL) -p0 -F0 < native/duel.patch
	touch $@

$(OBJ)/duelexe_core.o $(OBJ)/game.o: $(OBJ)/%.o: $(DUEL)/.ready native/duel_versus.h native/melee_versus.h $(wildcard $(SOURCE)/*.h)
	@mkdir -p $(OBJ)
	emcc $(CFLAGS) -I native -c $(DUEL)/$*.c -o $@
$(OBJ)/host.o $(OBJ)/duel_versus.o: native/duel_versus.h

MELEE := build/melee
$(MELEE)/.ready: native/melee.patch $(SOURCE)/meleeexe_core.c
	@mkdir -p $(MELEE)
	cp $(SOURCE)/meleeexe_core.c $(MELEE)/
	patch -d $(MELEE) -p0 -F0 < native/melee.patch
	touch $@

$(OBJ)/meleeexe_core.o: $(MELEE)/.ready native/melee_versus.h $(wildcard $(SOURCE)/*.h)
	@mkdir -p $(OBJ)
	emcc $(CFLAGS) -I native -c $(MELEE)/meleeexe_core.c -o $@
$(OBJ)/host.o $(OBJ)/melee_versus.o $(OBJ)/melee_houses.o $(OBJ)/melee_places.o: native/melee_versus.h
$(OBJ)/melee_places.o: native/melee_art.h
# Every routine of the program that a hook names, for melee_versus.c's hooked()
HOOKS := $(wildcard native/melee_*.c) $(SOURCE)/cheats.c
build/melee_hooks.h: $(HOOKS)
	@mkdir -p build
	grep -ohE '0x1000[0-9A-Fa-f]{4}' $(HOOKS) | sort -u | sed 's/$$/,/' > $@
$(OBJ)/melee_versus.o: build/melee_hooks.h
$(OBJ)/melee_ai.o $(OBJ)/melee_versus.o: native/melee_ai.h

# Travel uses RP’s own private drawing and catalog routines.
$(OBJ)/rp_core.o: native/travel.c $(SOURCE)/rp_core.c $(wildcard $(SOURCE)/*.h)
	@mkdir -p $(OBJ)
	emcc $(CFLAGS) -c $< -o $@

$(OBJ)/fieldwork.o: $(BATTLE)/.ready
$(OBJ)/fieldwork.o: CFLAGS := -I $(BATTLE) $(CFLAGS)

$(OBJ)/%.o: $(SOURCE)/%.c $(wildcard $(SOURCE)/*.h)
	@mkdir -p $(OBJ)
	emcc $(CFLAGS) -c $< -o $@

$(OBJ)/%.o: native/%.c $(wildcard $(SOURCE)/*.h)
	@mkdir -p $(OBJ)
	emcc $(CFLAGS) -c $< -o $@

clean:
	rm -rf build src/generated/opensamurai.mjs src/generated/opensamurai.wasm
.PHONY: clean

.PHONY: test-field
test-field: $(BATTLE)/.ready
	$(CC) -std=gnu11 -I $(BATTLE) test/battle-field.c $(BATTLE)/battle.c $(BATTLE)/battle_setup.c \
	  $(SOURCE)/battle_math.c $(SOURCE)/battle_tables.c -o $(BATTLE)/test-field
	$(BATTLE)/test-field

# The original campaign program as an oracle (test/campaign-rules.test.ts). Only its windows and the redrawing of its travel map are silenced, or given an answer, in a private copy.
RP := build/rp
$(RP)/oracle: test/rp-oracle.c $(SOURCE)/rp_core.c
	@mkdir -p $(RP)
	sed -E -e '/^static void a_1cec_(0002|014e|01f6|02b8)\(void\)$$/{n;s/\{/{ if (quiet_window(0)) { R.ax = window_reply; R.sp += 4; return; }/;}' \
	  -e '/^static void a_(1eaa_17f6|2706_105a)\(void\)$$/{n;s/\{/{ R.sp += 4; return;/;}' $(SOURCE)/rp_core.c > $(RP)/rp_core.c
	$(CC) -std=gnu11 -O1 -w -I $(RP) -I $(SOURCE) test/rp-oracle.c $(filter-out $(SOURCE)/rp_core.c,$(wildcard $(SOURCE)/*.c)) -lm -o $@
