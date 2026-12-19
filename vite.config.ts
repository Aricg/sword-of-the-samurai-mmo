import { defineConfig } from "vite";
import { gameFolderPlugin } from "./scripts/game-folder-plugin.ts";
import { attachPlay } from "./scripts/play-server.ts";

export default defineConfig({
  // (main.ts waits for the WebAssembly module at its top level)
  build: { target: "es2022" },
  worker: { format: "es" },
  plugins: [gameFolderPlugin(), {
    name: "opensamurai-play",
    async configureServer(server) {
      if (server.httpServer) await attachPlay(server.httpServer);
    },
    async configurePreviewServer(server) {
      await attachPlay(server.httpServer);
    },
  }],
});
