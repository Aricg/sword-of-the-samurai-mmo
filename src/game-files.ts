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

/** Copies the files a folder picker gave (its top level only, as the game's folder is flat) into /game, over the
 * files of the same name, whatever their case; the saved games stay. Returns how many were copied. */
export async function importGameFiles(m: OpenSamuraiModule, files: FileList): Promise<number> {
  const existing = new Map(listGameFiles(m).map((n) => [n.toUpperCase(), n]));
  let count = 0;
  for (const file of Array.from(files)) {
    const parts = (file.webkitRelativePath || file.name).split("/");
    if (parts.length > 2) continue;  // (a subfolder's)
    const name = parts[parts.length - 1];
    if (name.startsWith(".")) continue;
    const old = existing.get(name.toUpperCase());
    if (old && old !== name) m.FS.unlink(`${gameDir}/${old}`);
    m.FS.writeFile(`${gameDir}/${name}`, new Uint8Array(await file.arrayBuffer()));
    count++;
  }
  await persistGameFiles(m);
  return count;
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
