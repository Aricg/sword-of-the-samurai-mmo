// A campaign's file on the host: campaigns/NAME.json, apart from the game's folder and the browser's saves. It is replaced
// as a whole, so that a host that stops halfway leaves the world as it was before or after, never in between.
import { closeSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync, writeSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Action, Challenge, News, War, World } from "../../src/campaign/world.ts";

export type Store = { load(): World | undefined; save(world: World): void; close(): void };

export function campaignFile(name: string, dir = process.env.OPENSAMURAI_CAMPAIGNS || "campaigns") {
  if (!/^[\w-]{1,40}$/.test(name)) throw new Error("A campaign's name has letters, digits, - and _ only.");
  return join(dir, name + ".json");
}

const running = (pid: number) => {
  try { return process.kill(pid, 0); }
  catch (why) { return (why as NodeJS.ErrnoException).code === "EPERM"; }
};
/** Two hosts with the same file would undo each other's rounds. */
function lock(path: string) {
  try { writeFileSync(path, String(process.pid), { flag: "wx" }); }
  catch (why) {
    if ((why as NodeJS.ErrnoException).code !== "EEXIST") throw why;
    const pid = Number(readFileSync(path, "utf8"));
    if (pid && pid !== process.pid && running(pid)) throw new Error("This campaign is already running (process " + pid + "). Stop that server first.");
    writeFileSync(path, String(process.pid));
  }
}

/** Version 1 had neither challenges nor anywhere to ride to. */
function fromFirst(world: World): World {
  const orders = Object.entries(world.orders as unknown as Record<string, Action>).map(([household, action]) => [household, { action }]);
  const news = world.news.map(n => ({ ...n, who: world.characters[world.households[n.household].character].name }));
  return { ...world, version: 2 as never, orders: Object.fromEntries(orders), news, challenges: 0, settled: [] };
}

/** Version 2 had no fight of more than one step. */
const fromSecond = (world: World): World => ({ ...world, version: 3 as never, settled: world.settled.map(s => ({ ...s, step: 0 })) });

/** Version 3 had wars on the lord only, and an AI that set out to insult and to nothing else. */
function fromThird(world: World): World {
  const { usurpation, ...rest } = world as World & { usurpation?: Record<string, unknown> };
  for (const c of Object.values(rest.characters)) if (typeof c.after === "string") c.after = { action: "challenge", target: c.after };
  const news = rest.news.map((n): News => n.kind === "covered" && "usurpation" in n ? { round: n.round, household: n.household, who: n.who, private: n.private, kind: "covered", war: true } : n);
  if (!usurpation) return { ...rest, version: 4 as never, news };
  const { usurper, commander, ...war } = usurpation;
  return { ...rest, version: 4 as never, news, war: { ...war, aggressor: usurper, target: "lord", ...commander ? { commanders: [usurper, commander] } : {} } } as never;
}

/** Version 4 had no murders. */
const fromFourth = (world: World): World => ({ ...world, version: 5 as never, ...warOf(world) && { war: { ...warOf(world), kind: warOf(world)!.target === "lord" ? "usurpation" : "raid" } } });
/** Up to version 5 there was one challenge or war at a time. */
type Single = { challenge?: Omit<Challenge, "kind">; war?: War };
const warOf = (world: World) => (world as Single).war;
/** Version 6 had one lord. */
const fromSixth = (world: World): World => ({ ...world, version: 7 as never });
/** Version 7 ended with the first lord who fell. Only neighbours' estates said where they are entered. */
const fromSeventh = (world: World): World => ({ ...world, version: 8 as never, tier: 1,
  holdings: Object.fromEntries(Object.entries(world.holdings).map(([id, h]) => [id, { ...h, gate: h.gate ?? h.household }])) });
/** Version 8 knew of no families. */
const fromEighth = (world: World): World => ({ ...world, version: 9, brides: [],
  characters: Object.fromEntries(Object.entries(world.characters).map(([id, c]) => [id, { ...c, family: [] }])) });
function fromFifth(world: World): World {
  const { challenge, war, ...rest } = world as World & Single;
  return { ...rest, version: 6 as never, affairs: challenge ? [{ kind: "challenge", ...challenge }] : war ? [war] : [] };
}

export function openStore(file: string): Store {
  mkdirSync(dirname(file), { recursive: true });
  lock(file + ".lock");
  return {
    load() {
      let text: string;
      try { text = readFileSync(file, "utf8"); }
      catch (why) {
        if ((why as NodeJS.ErrnoException).code === "ENOENT") return undefined;
        throw why;
      }
      let world: World;
      try { world = JSON.parse(text); }
      catch { throw new Error(file + " is damaged. It was left as it is."); }
      if ((world as { version?: number } | null)?.version === 1) world = fromFirst(world);
      if ((world as { version?: number } | null)?.version === 2) world = fromSecond(world);
      if ((world as { version?: number } | null)?.version === 3) world = fromThird(world);
      if ((world as { version?: number } | null)?.version === 4) world = fromFourth(world);
      if ((world as { version?: number } | null)?.version === 5) world = fromFifth(world);
      if ((world as { version?: number } | null)?.version === 6) world = fromSixth(world);
      if ((world as { version?: number } | null)?.version === 7) world = fromSeventh(world);
      if ((world as { version?: number } | null)?.version === 8) world = fromEighth(world);
      if (world?.version !== 9) throw new Error(file + " is from another version of the game. It was left as it is.");
      return world;
    },
    save(world) {
      const next = file + ".new", fd = openSync(next, "w", 0o600);
      try {
        writeSync(fd, JSON.stringify(world));
        fsyncSync(fd);
      } finally { closeSync(fd); }
      renameSync(next, file);
    },
    close() { rmSync(file + ".lock", { force: true }); },
  };
}
