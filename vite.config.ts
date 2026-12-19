import { defineConfig } from "vite";
import { gameFolderPlugin } from "./scripts/game-folder-plugin.ts";
import { attachSkirmish } from "./scripts/skirmish-server.ts";

export default defineConfig({
  // (main.ts waits for the WebAssembly module at its top level)
  build: { target: "es2022" },
  worker: { format: "es" },
  plugins: [gameFolderPlugin(), {
    name: "opensamurai-skirmish",
    async configureServer(server) {
      if (server.httpServer) await attachSkirmish(server.httpServer);
    },
    async configurePreviewServer(server) {
      await attachSkirmish(server.httpServer);
    },
  }],
});
