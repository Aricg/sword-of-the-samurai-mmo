import { defineConfig } from "vite";
import { gameFolderPlugin } from "./scripts/game-folder-plugin.ts";

export default defineConfig({
  // (main.ts waits for the WebAssembly module at its top level)
  build: { target: "es2022" },
  worker: { format: "es" },
  plugins: [gameFolderPlugin()],
});
