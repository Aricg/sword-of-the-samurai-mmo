// Fights that others travel to, in Chrome: a raid whose defender comes to the gate with his men while the armies fight, and a fight on the road that a second samurai walks to.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Page } from "playwright-core";
import type { CampaignView, World } from "../src/campaign/world.ts";
import { canStep, gateAt, seatOf } from "../src/campaign/travel.ts";
import { provinceMaps } from "../scripts/campaign/map.ts";
import { campaignFile, openStore } from "../scripts/campaign/save.ts";
import { claim, createWorld, face, order, resolve } from "../scripts/campaign/world.ts";

const shots = "test/generated/shots", campaigns = mkdtempSync(join(tmpdir(), "opensamurai-")), four = ["house-1", "house-2", "house-3", "house-4"];
mkdirSync(shots, { recursive: true });
const [roads] = await provinceMaps("OpenSamurai-data", "Omi", 21);
const beside = (cell: number) => [-1, 1, -20, 20].map(d => cell + d).find(c => canStep(roads, c, cell) && !gateAt(roads, c))!;
/** Aki, Bun and Chie, with 60 of everything. */
function campaign(name: string, prepare: (world: World, head: (h: string) => World["characters"][string]) => void) {
  const world = createWorld(name, 21, "Omi"), keys: Record<string, string> = {};
  for (const [k, player] of ["Aki", "Bun", "Chie"].entries()) {
    const c = claim(world, player, four[k]);
    assert.ok(typeof c !== "string");
    keys[player] = c.credential;
  }
  const head = (h: string) => world.characters[world.households[h].character];
  for (const h of four) Object.assign(head(h), { honor: 60, troops: 60, swordsmanship: 60, generalship: 60, land: 60, temperament: 0, met: Object.keys(world.characters) });
  prepare(world, head);
  const store = openStore(campaignFile(name, campaigns));
  store.save(world);
  store.close();
  return { world: world.id, keys };
}
const browser = await chromium.launch({ channel: "chrome", headless: true }), errors: string[] = [];
const state = (p: Page) => p.evaluate(() => (window.openSamurai as unknown as { campaign(): CampaignView }).campaign());
const encounter = (p: Page, phase: string) => p.waitForFunction(phase => (window.openSamurai as unknown as { encounter(): { phase: string } | undefined }).encounter()?.phase === phase, phase, { timeout: 30000 });
async function play(name: string, { world, keys }: ReturnType<typeof campaign>, port: string, scene: (enter: (player: string) => Promise<Page>) => Promise<void>) {
  const server = spawn(process.execPath, ["--import", "tsx", "scripts/dev.ts", "--port", port, "--campaign", name, "--no-open"],
    { env: { ...process.env, OPENSAMURAI_CAMPAIGNS: campaigns, NO_COLOR: "1" }, stdio: ["ignore", "pipe", "inherit"] });
  try {
    const url = await new Promise<string>((resolve, reject) => {
      let said = "";
      server.stdout.on("data", text => { const at = (said += text).match(/Local:\s+(\S+)/)?.[1]; if (at) resolve(at + "?campaign"); });
      server.once("exit", () => reject(new Error("The server stopped.\n" + said)));
    });
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    context.setDefaultTimeout(15000);
    context.on("weberror", e => errors.push(e.error().stack ?? e.error().message));
    await context.addInitScript(([world, keys]) => { if (location.protocol === "http:") for (const [player, key] of Object.entries(keys)) localStorage.setItem("opensamurai.campaign." + world + "." + player.toLowerCase(), key); }, [world, keys] as const);
    await scene(async player => {
      const p = await context.newPage();
      p.on("dialog", d => d.accept());
      await p.goto(url + "=" + player);
      return p;
    });
    await context.close();
  } finally { server.kill(); }
}
try {
  const raid = campaign("raid", (world, head) => {
    Object.assign(head("house-1"), { at: head("house-4").at, travelMode: "troops" });
    Object.assign(head("house-2"), { travelMode: "troops", walk: { cell: beside(beside(seatOf(roads, "house-4"))) } });
    for (const h of four) order(world, h, h === "house-1" ? { action: "raid", target: "house-4" } : { action: "rest" });
    resolve(world);
  });
  await play("raid", raid, "5198", async enter => {
    const [aki, bun] = [await enter("Aki"), await enter("Bun")];
    await aki.locator("#begin").click();
    await encounter(aki, "fight");
    const mark = bun.locator("#campaign-gates .fight");
    await mark.waitFor();
    assert.ok(await bun.locator("#campaign-rising").isHidden(), "nobody asks him from afar");
    await bun.screenshot({ path: shots + "/fight-marked.png" });
    await mark.click();
    await bun.locator("#campaign-rising").waitFor();
    await bun.screenshot({ path: shots + "/fight-arrived.png" });
    assert.equal((await state(bun)).clock!.pace, 1);
    await bun.click("#campaign-stand-defense");
    await bun.locator("#battle-actions").waitFor();
    await bun.waitForTimeout(6000);
    await aki.screenshot({ path: shots + "/fight-reinforced-aki.png" });
    await bun.screenshot({ path: shots + "/fight-reinforced-bun.png" });
    await aki.keyboard.press("r");
    await encounter(aki, "over");
    await bun.keyboard.press("Enter");
    await bun.locator("#campaign-own").waitFor();
    await bun.screenshot({ path: shots + "/fight-over.png" });
  });
  const road = campaign("road", (world, head) => {
    Object.assign(head("house-1"), { travelMode: "alone", walk: { cell: 105, foe: "bandits" } });
    Object.assign(head("house-2"), { travelMode: "alone", walk: { cell: 107 } });
    assert.ok(face(world, "house-1", true, () => true));
  });
  await play("road", road, "5199", async enter => {
    const [aki, bun] = [await enter("Aki"), await enter("Bun")];
    await aki.locator("#fight-ready").click();
    await encounter(aki, "fight");
    // (the program needs a moment to begin)
    await aki.waitForTimeout(800);
    await aki.keyboard.down("ArrowUp");
    await aki.waitForTimeout(700);
    await aki.keyboard.up("ArrowUp");
    await bun.locator("#campaign-gates .fight").click();
    await bun.locator("#campaign-met").waitFor();
    await bun.screenshot({ path: shots + "/road-arrived.png" });
    await bun.click("#campaign-fight");
    await encounter(bun, "fight");
    await bun.waitForTimeout(700);
    await aki.screenshot({ path: shots + "/road-joined-aki.png" });
    await bun.screenshot({ path: shots + "/road-joined-bun.png" });
  });
  assert.deepEqual(errors, []);
  console.log("Two fights joined on the way.");
} finally { await browser.close(); }
process.exit(0);
