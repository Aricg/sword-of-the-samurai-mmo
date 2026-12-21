// An encounter on the road in Chrome: bullies before two players side by side, who clear the road together, and what is left of the season.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Page } from "playwright-core";
import { claim, createWorld } from "../scripts/campaign/world.ts";
import type { EncounterState } from "../src/campaign/protocol.ts";
import type { CampaignView } from "../src/campaign/world.ts";

const shots = "test/generated/shots", dir = mkdtempSync(join(tmpdir(), "opensamurai-"));
mkdirSync(shots, { recursive: true });
const world = createWorld("road", 7, "Omi"), keys: Record<string, string> = {};
["Aki", "Bun"].forEach((name, i) => {
  const household = "house-" + (i + 1), c = claim(world, name, household);
  assert.ok(typeof c !== "string");
  keys[name] = c.credential;
  // (open ground in the middle of Omi's south)
  Object.assign(world.characters[world.households[household].character], {
    swordsmanship: 70, honor: 60, travelMode: i ? "disguised" : "troops", walk: { cell: 290 + i, ...!i && { foe: "bullies" } },
  });
});
writeFileSync(join(dir, "road.json"), JSON.stringify(world));
const server = spawn(process.execPath, ["--import", "tsx", "scripts/dev.ts", "--port", "5208", "--no-open", "--campaign", "road"],
  { env: { ...process.env, OPENSAMURAI_CAMPAIGNS: dir, NO_COLOR: "1" }, stdio: ["ignore", "pipe", "inherit"] });
const url = await new Promise<string>((resolve, reject) => {
  let said = "";
  server.stdout.on("data", text => { const at = (said += text).match(/Local:\s+(\S+)/)?.[1]; if (at) resolve(at + "?campaign="); });
  server.once("exit", () => reject(new Error("The server stopped.\n" + said)));
});
const browser = await chromium.launch({ channel: "chrome", headless: true }), errors: string[] = [];
const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
context.setDefaultTimeout(15000);
context.on("weberror", e => errors.push(e.error().stack ?? e.error().message));
await context.addInitScript(([world, keys]) => {
  if (location.protocol === "about:") return;
  for (const [name, key] of Object.entries(keys)) localStorage.setItem("opensamurai.campaign." + world + "." + name.toLowerCase(), key);
}, ["road", keys] as const);
const state = (p: Page) => p.evaluate(() => (window.openSamurai as unknown as { campaign(): CampaignView }).campaign());
try {
  const [aki, bun] = await Promise.all(["Aki", "Bun"].map(async name => {
    const p = await context.newPage();
    await p.goto(url + name);
    await p.locator("#campaign-own").waitFor();
    return p;
  }));
  await aki.locator("#campaign-strangers").getByText("bullies").waitFor();
  assert.match(await aki.locator("#campaign-danger").innerText(), /lose 16 honor/);
  assert.match(await aki.locator("#campaign-fight").innerText(), /Honor \+4/);
  assert.ok(await bun.locator("#campaign-met").isHidden());
  await aki.screenshot({ path: shots + "/road-met.png" });
  await aki.locator("#campaign-fight").click();
  await bun.locator("#campaign-strangers").getByText("asks for your help").waitFor();
  assert.doesNotMatch(await bun.locator("#campaign-met").innerText(), /honor/i);
  await bun.screenshot({ path: shots + "/road-asked.png" });
  await bun.locator("#campaign-fight").click();
  for (const p of [aki, bun]) await p.locator("#fight-ready").waitFor();
  for (const p of [aki, bun]) await p.locator("#fight-ready").click();
  const phase = (p: Page, phase: string) => p.waitForFunction(phase => (window.openSamurai as unknown as { encounter(): EncounterState | undefined }).encounter()?.phase === phase, phase);
  await phase(aki, "fight");
  await aki.waitForTimeout(2500);
  await aki.screenshot({ path: shots + "/road-fight.png" });
  // Bun gives up, and Aki has to go on alone: the step begins again without him.
  bun.on("dialog", d => void d.accept());
  await bun.locator("#fight-resign").click();
  await aki.waitForFunction(() => {
    const e = (window.openSamurai as unknown as { encounter(): EncounterState | undefined }).encounter();
    return e?.phase === "gathering" && e.people.length === 1;
  });
  await aki.locator("#fight-ready").click();
  await phase(aki, "fight");
  aki.on("dialog", d => void d.accept());
  await aki.locator("#fight-resign").click();
  await phase(aki, "over");
  for (const p of [aki, bun]) await p.locator("#fight-end").click();
  for (const p of [aki, bun]) await p.locator("#campaign-messages").getByText("You ran away from the bullies").waitFor();
  const { own, encounter, round } = await state(aki);
  assert.deepEqual([own!.skills.honor, (await state(bun)).own!.skills.honor], [44, 60]);
  assert.deepEqual([own!.travelled, own!.met, encounter, round, own!.canWalk], [{ fights: 2 }, undefined, undefined, 0, true]);
  await aki.screenshot({ path: shots + "/road-after.png" });
  assert.deepEqual(errors, []);
  console.log("Two against the bullies, then one, then none");
} finally {
  await browser.close();
  server.kill();
}
