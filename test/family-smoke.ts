// Two samurai in Chrome who ask for the same bride in the lord's castle, and one who leaves the house to his heir.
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
world.round = 60;
Object.assign(world.characters["house-1-1"], { honor: 90, troops: 90, land: 110, age: 270, at: "castle" });
Object.assign(world.characters["house-2-1"], { honor: 40, land: 60, troops: 20, age: 270, at: "castle" });
Object.assign(world.characters["house-3-1"], { age: 270, family: [{ name: "Hana", kind: "wife", age: 400 }, { name: "Taro", kind: "son", age: 190, heir: true }, { name: "Kiku", kind: "daughter", age: 130 }] });
world.brides = [{ court: "lord", honor: 84, dowry: 21, until: 64, suitors: [] }];
store.save(world);
store.close();
const server = spawn(process.execPath, ["--import", "tsx", "scripts/dev.ts", "--port", "5204", "--campaign", "smoke", "--seed", "7", "--no-open"],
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
  const aki = await enter("Aki", "house-1"), bun = await enter("Bun", "house-2"), chie = await enter("Chie", "house-3"), dai = await enter("Dai", "house-4");
  await aki.click("#campaign-tab-family");
  await aki.locator("#campaign-family").getByText("You are unmarried").waitFor();
  await aki.keyboard.press("ArrowLeft");
  await choose(aki, "court");
  await aki.screenshot({ path: shots + "/family-bride.png", fullPage: true });
  await choose(bun, "court");
  await chie.click("#campaign-tab-family");
  await chie.locator("#campaign-family").getByText("your heir, 19 years").waitFor();
  await chie.screenshot({ path: shots + "/family-heir.png", fullPage: true });
  await chie.click("#campaign-tab-orders");
  await choose(chie, "retire");
  await aki.click('#campaign-speed [value="4"]');
  await aki.click("#campaign-tab-family");
  await aki.locator("#campaign-family").getByText("your wife").waitFor();
  await aki.locator("#campaign-messages").getByText("You married the bride").waitFor();
  await bun.locator("#campaign-messages").getByText("and not to you").waitFor();
  await chie.locator("#campaign-messages").getByText("left the house to your heir, Taro").waitFor();
  await chie.locator("#campaign-name").getByText("Taro").waitFor();
  assert.deepEqual((await state(chie)).own!.family, []);
  await aki.screenshot({ path: shots + "/family-wed.png", fullPage: true });
  await aki.setViewportSize({ width: 390, height: 844 });
  await aki.screenshot({ path: shots + "/family-phone.png", fullPage: true });
  assert.deepEqual(errors, []);
  console.log("Families passed.");
} finally {
  await browser.close();
  server.kill();
}
process.exit(0);
