// Share the compiled browser build across isolated, host-side instances.
import { readFile } from "node:fs/promises";
import createOpenSamurai, { type OpenSamuraiOptions } from "../src/generated/opensamurai.mjs";

let compiled: Promise<WebAssembly.Module> | undefined;
export async function hostModule(callbacks: Partial<Pick<OpenSamuraiOptions, "onTravel" | "onBattle" | "onBattleIcons" | "onWindowArt">>) {
  const wasm = await (compiled ??= readFile(new URL("../src/generated/opensamurai.wasm", import.meta.url)).then(bytes => WebAssembly.compile(bytes)));
  return createOpenSamurai({
    noInitialRun: true,
    instantiateWasm(imports, done) { done(new WebAssembly.Instance(wasm, imports), wasm); },
    ...callbacks,
  });
}
