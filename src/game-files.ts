// The game's folder in the browser: /game in the module's file system, kept in IndexedDB (IDBFS) so that the
// player's copy of the game and the saved games (which the game writes beside them, as on DOS) stay between visits.
import type { OpenSamuraiModule } from "./generated/opensamurai.mjs";

export const gameDir = "/game";

const syncfs = (m: OpenSamuraiModule, populate: boolean) =>
  new Promise<void>((resolve, reject) => m.FS.syncfs(populate, (err) => (err ? reject(err) : resolve())));

/** Mounts /game and loads what IndexedDB holds. */
export async function mountGameFiles(m: OpenSamuraiModule): Promise<void> {
  m.FS.mkdir(gameDir);
  m.FS.mount(m.IDBFS, { autoPersist: false }, gameDir);
  await syncfs(m, true);
}

/** The files in /game (their names as stored). */
export function listGameFiles(m: OpenSamuraiModule): string[] {
  return m.FS.readdir(gameDir).filter((n) => n !== "." && n !== ".." && m.FS.isFile(m.FS.stat(`${gameDir}/${n}`).mode));
}

/** Whether the game's start-up program is there (the game looks its files up whatever their case). */
export function hasGame(m: OpenSamuraiModule): boolean {
  return listGameFiles(m).some((n) => n.toUpperCase() === "START.EXE");
}

/** A file for /game: its name and how to read it. */
export interface GameFile {
  name: string;
  read(): Promise<ArrayBuffer>;
}

/** The files a folder picker gave: its top level only, as the game's folder is flat. */
export function pickedFiles(files: FileList): GameFile[] {
  return Array.from(files)
    .filter((f) => (f.webkitRelativePath || f.name).split("/").length <= 2 && !f.name.startsWith("."))
    .map((f) => ({ name: f.name, read: () => f.arrayBuffer() }));
}

/** The dev server's game folder (scripts/game-folder-plugin.ts), or null when it has none (a build, --no-game). */
export async function devGameFolder(): Promise<{ dir: string; files: GameFile[] } | null> {
  if (!import.meta.env.DEV) return null;
  const res = await fetch("/__game/index.json", { cache: "no-store" }).catch(() => null);
  // (without the folder, Vite's fallback answers with index.html)
  if (!res?.ok || !res.headers.get("Content-Type")?.includes("application/json")) return null;
  const index = (await res.json()) as { dir: string; files: string[] };
  return {
    dir: index.dir,
    files: index.files.map((name) => ({
      name,
      read: async () => {
        const r = await fetch(`/__game/${encodeURIComponent(name)}`, { cache: "no-store" });
        if (!r.ok) throw new Error(`opensamurai: ${name}: ${r.status}`);
        return r.arrayBuffer();
      },
    })),
  };
}

/** Copies files into /game, over the files of the same name whatever their case; the saved games stay. Returns
 * how many were copied. */
export async function importGameFiles(m: OpenSamuraiModule, files: GameFile[]): Promise<number> {
  const existing = new Map(listGameFiles(m).map((n) => [n.toUpperCase(), n]));
  const data = await Promise.all(files.map((f) => f.read()));
  files.forEach((f, k) => {
    const old = existing.get(f.name.toUpperCase());
    if (old && old !== f.name) m.FS.unlink(`${gameDir}/${old}`);
    m.FS.writeFile(`${gameDir}/${f.name}`, new Uint8Array(data[k]));
  });
  await persistGameFiles(m);
  return files.length;
}

let syncing: Promise<void> | null = null, again = false;
/** Writes /game to IndexedDB (one sync at a time; a call during one makes another follow it). */
export function persistGameFiles(m: OpenSamuraiModule): Promise<void> {
  if (syncing) {
    again = true;
    return syncing;
  }
  syncing = syncfs(m, false).finally(() => {
    syncing = null;
    if (again) (again = false), void persistGameFiles(m);
  });
  return syncing;
}
