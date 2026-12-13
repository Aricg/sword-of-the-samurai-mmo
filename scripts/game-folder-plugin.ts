// The dev server's game folder: its files served at /__game/, which the page (src/game-files.ts,
// loadDevGameFolder) copies into /game at each load, instead of the folder picker. The folder: OPENSAMURAI_GAME
// (npm run dev -- --game DIR sets it; "none" for none, to try the picker), else this repository's OpenSamurai-data.
// Dev server only; the top level's regular files only, read afresh at each request.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";

const defaultDir = resolve(dirname(fileURLToPath(import.meta.url)), "../OpenSamurai-data");

export function gameFolderPlugin(dir = process.env.OPENSAMURAI_GAME): Plugin {
  const root = dir === "none" ? null : dir ? resolve(dir) : existsSync(defaultDir) ? defaultDir : null;
  const files = () => readdirSync(root!).filter((n) => !n.startsWith(".") && statSync(resolve(root!, n)).isFile());
  return {
    name: "opensamurai-game-folder",
    apply: "serve",
    configureServer(server) {
      if (!root) return;
      if (!files().some((n) => n.toUpperCase() === "START.EXE"))
        server.config.logger.warn(`opensamurai: no START.EXE in ${root}`);
      server.config.logger.info(`opensamurai: the game's files from ${root}`);
      server.middlewares.use("/__game/", (req, res) => {
        const name = decodeURIComponent((req.url ?? "/").slice(1).split("?")[0]);
        if (name === "index.json") {
          res.setHeader("Content-Type", "application/json");
          res.setHeader("Cache-Control", "no-store");
          res.end(JSON.stringify({ dir: root, files: files() }));
        } else if (files().includes(name)) {
          res.setHeader("Content-Type", "application/octet-stream");
          res.setHeader("Cache-Control", "no-store");
          res.end(readFileSync(resolve(root, name)));
        } else {
          res.statusCode = 404;
          res.end();
        }
      });
    },
  };
}
