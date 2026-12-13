import { defineConfig } from "vite";

// (main.ts waits for the WebAssembly module at its top level)
export default defineConfig({
  build: { target: "es2022" },
  worker: { format: "es" },
});
