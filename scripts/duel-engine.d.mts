export type DuelGame = { files: { name: string; data: Uint8Array }[]; wasm: WebAssembly.Module };
/** background: 0 the village, 1 outside, 2 inside; wounded: 1 the bottom fighter, 2 the top one. */
export type DuelSetup = { background?: number; wounded?: number; seed?: number };
export function loadDuel(gameDir: string): DuelGame;
export function runDuel(game: DuelGame, setup: DuelSetup, host: {
  clock: { now(): number; wait(until: number): number };
  controls(): number;
  step(fight: Int16Array): void;
  frame(pixels: Uint8Array, palette: Uint8Array): void;
}): Promise<void>;
