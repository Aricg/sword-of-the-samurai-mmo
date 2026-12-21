// In Chrome: an AI wants land or will carry off one of a player's family, and a captor offers a hostage back.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Page } from "playwright-core";
import type { CampaignView } from "../src/campaign/world.ts";

import { openStore } from "../scripts/campaign/save.ts";
import { createWorld } from "../scripts/campaign/world.ts";

const shots = "test/generated/shots";
mkdirSync(shots, { recursive: true });
const dir = mkdtempSync(join(tmpdir(), "opensamurai-")), store = openStore(join(dir, "smoke.json")), world = createWorld("smoke", 7, "Omi");
Object.assign(world.characters["house-1-1"], { land: 60, at: "estate-3", family: [{ name: "Ine", kind: "wife", age: 300 }] });
Object.assign(world.characters["house-2-1"], { at: "estate-1", after: { action: "kidnap", target: "house-1" } });
Object.assign(world.characters["house-3-1"], { land: 60, honor: 60, family: [{ name: "Taro", kind: "son", age: 170, heir: true, held: "house-1" }] });
store.save(world);
store.close();
const server = spawn(process.execPath, ["--import", "tsx", "scripts/dev.ts", "--port", "5216", "--campaign", "smoke", "--seed", "7", "--no-open"],
  { env: { ...process.env, OPENSAMURAI_CAMPAIGNS: dir, NO_COLOR: "1" }, stdio: ["ignore", "pipe", "inherit"] });
const url = await new Promise<string>((resolve, reject) => {
  let said = "";
  server.stdout.on("data", text => {
    const found = (said += text).match(/Local:\s+(\S+)/)?.[1];
    if (found) resolve(found + "?campaign");
  });
  server.once("exit", () => reject(new Error("The server stopped.\n" + said)));
});
const browser = await chromium.launch({ channel: "chrome", headless: true }), errors: string[] = [];
const state = (p: Page) => p.evaluate(() => (window.openSamurai as unknown as { campaign(): CampaignView }).campaign());
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  context.setDefaultTimeout(15000);
  context.on("weberror", e => errors.push(e.error().stack ?? e.error().message));
  const enter = async (name: string, household: string) => {
    const p = await context.newPage();
    await p.goto(url);
    await p.fill("#campaign-player", name);
    await p.locator(`#campaign-open [value="${household}"]`).click();
    await p.locator("#campaign-own").waitFor();
    return p;
  };
  const choose = (p: Page, value: string) => p.locator(`#campaign-actions [value="${value}"]:enabled`).click();
  const aki = await enter("Aki", "house-1"), cho = await enter("Chiyo", "house-3");
  for (const p of [aki, cho]) p.on("dialog", d => d.accept());
  await choose(aki, "ransom house-3");
  await aki.click('#campaign-speed [value="4"]');
  // (Aki's turn comes first, and whoever is after his family waits until it is over)
  await cho.locator("#campaign-bargain").getByText("offers you your heir Taro for land").waitFor();
  assert.ok(await aki.locator("#campaign-bargain").isHidden());
  await cho.screenshot({ path: shots + "/bargain-offer.png", fullPage: true });
  await cho.click("#campaign-agree");
  await cho.locator("#campaign-messages").getByText("Taro is home again").waitFor();
  await aki.locator("#campaign-messages").getByText("paid you for it with land").waitFor();
  await aki.locator("#campaign-bargain").getByText("wants land from you").waitFor();
  await cho.locator("#campaign-status").getByText("speaking with a visitor").waitFor();
  await aki.locator("#campaign-bargain").screenshot({ path: shots + "/bargain-threat.png" });
  const before = (await state(aki)).own!.skills.land;
  await aki.click("#campaign-agree");
  await aki.locator("#campaign-messages").getByText("he leaves your family alone").waitFor();
  assert.ok((await state(aki)).own!.skills.land < before);
  assert.equal((await state(aki)).own!.hostages.length, 0);
  assert.deepEqual(errors, []);
  console.log("A threat bought off, and a hostage given back for land.");
} finally {
  await browser.close();
  server.kill();
}
process.exit(0);
