# The reconstructed game (OpenSamurai/source, unchanged) and native/host.c to WebAssembly: an ES module the page
# imports, src/generated/opensamurai.mjs and .wasm. Needs Emscripten's emcc (brew install emscripten).
# Run from the repository's root: make -f native/Makefile -j8 (npm run wasm)
SOURCE := OpenSamurai/source
OBJ := build/obj
OUT := src/generated/opensamurai.mjs

GAME := $(wildcard $(SOURCE)/*.c)
OBJS := $(patsubst $(SOURCE)/%.c,$(OBJ)/%.o,$(GAME)) $(OBJ)/host.o $(OBJ)/compat.o $(OBJ)/fieldwork.o

CFLAGS := -std=gnu11 -O2 -Wall -Wfatal-errors -I $(SOURCE) -Wno-unused-function
# (see native/compat.c)
$(OBJ)/melee_core.o: CFLAGS += -DFUN_1fe7_0049=web_FUN_1fe7_0049

LDFLAGS := -O2 \
  -sASYNCIFY -sASYNCIFY_STACK_SIZE=262144 -sSTACK_SIZE=1048576 \
  -sMODULARIZE -sEXPORT_ES6 -sEXPORT_NAME=createOpenSamurai -sENVIRONMENT=web \
  -sINVOKE_RUN=0 -sEXIT_RUNTIME=0 -sALLOW_MEMORY_GROWTH -sINITIAL_MEMORY=64MB \
  -sFORCE_FILESYSTEM -lidbfs.js \
  -sEXPORTED_RUNTIME_METHODS=callMain,FS,IDBFS \
  -Wl,--fatal-warnings

$(OUT): $(OBJS)
	@mkdir -p $(dir $@)
	emcc $(LDFLAGS) -o $@ $(OBJS)

$(OBJ)/%.o: $(SOURCE)/%.c $(wildcard $(SOURCE)/*.h)
	@mkdir -p $(OBJ)
	emcc $(CFLAGS) -c $< -o $@

$(OBJ)/%.o: native/%.c $(wildcard $(SOURCE)/*.h)
	@mkdir -p $(OBJ)
	emcc $(CFLAGS) -c $< -o $@

clean:
	rm -rf build src/generated/opensamurai.mjs src/generated/opensamurai.wasm
.PHONY: clean
