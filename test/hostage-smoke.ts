// A kidnapping in Chrome, and the tabs that tell a samurai of his family and of the hostages.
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
Object.assign(world.characters["house-1-1"], { at: "estate-2", family: [{ name: "Hana", kind: "wife", age: 300, held: "house-3" }] });
Object.assign(world.characters["house-2-1"], { family: [{ name: "Ine", kind: "wife", age: 300 }, { name: "Taro", kind: "son", age: 170, heir: true }] });
Object.assign(world.characters["house-4-1"], { family: [{ name: "Kiku", kind: "wife", age: 300, held: "house-1" }] });
store.save(world);
store.close();
const server = spawn(process.execPath, ["--import", "tsx", "scripts/dev.ts", "--port", "5214", "--campaign", "smoke", "--seed", "7", "--no-open"],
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
  const tab = (p: Page, name: string) => p.locator("#campaign-tab-" + name);
  assert.equal(await tab(aki, "hostages").textContent(), "Hostages · 2");
  await aki.locator("#campaign-risk").getByText("To take somebody out").waitFor();
  await aki.screenshot({ path: shots + "/hostages-orders.png", fullPage: true });
  await tab(aki, "family").click();
  await aki.locator("#campaign-family").getByText("Held by").waitFor();
  assert.ok(!await aki.locator("#campaign-actions").isVisible());
  await aki.screenshot({ path: shots + "/hostages-family.png", fullPage: true });
  // The keys of the orders do nothing while their numbers are out of sight, and the arrows turn the tabs.
  await aki.keyboard.press("1");
  await aki.keyboard.press("ArrowRight");
  await aki.locator("#campaign-hostages").getByText("Kiku").waitFor();
  assert.equal((await state(aki)).own!.order, undefined);
  await aki.screenshot({ path: shots + "/hostages-tab.png", fullPage: true });
  await aki.setViewportSize({ width: 390, height: 844 });
  await aki.screenshot({ path: shots + "/hostages-phone.png", fullPage: true });
  await aki.setViewportSize({ width: 1280, height: 900 });
  await tab(cho, "hostages").click();
  await cho.locator("#campaign-hostages").getByText("Hana").waitFor();
  await tab(cho, "orders").click();
  await tab(aki, "orders").click();
  await choose(aki, "kidnap house-2");
  await aki.click('#campaign-speed [value="4"]');
  await cho.locator("#campaign-status").getByText("Something is stirring").waitFor();
  assert.equal((await state(cho)).war!.aggressor, undefined);
  await aki.locator("#fight-ready").waitFor();
  await aki.screenshot({ path: shots + "/hostages-lobby.png" });
  await aki.click("#fight-ready");
  await aki.locator("#fight-resign").waitFor();
  await aki.waitForTimeout(1500);
  await aki.screenshot({ path: shots + "/hostages-fight.png" });
  await aki.click("#fight-resign");
  await aki.waitForFunction(() => (window.openSamurai as unknown as { encounter(): { phase: string } | undefined }).encounter()?.phase === "over");
  await aki.keyboard.press("Enter");
  await aki.locator("#campaign-messages").getByText("let go for land worth").waitFor();
  await aki.screenshot({ path: shots + "/hostages-over.png", fullPage: true });
  assert.ok(!await cho.locator("#campaign-messages").getByText("caught").count(), "nobody else is told");
  assert.deepEqual(errors, []);
  console.log("Hostages passed.");
} finally {
  await browser.close();
  server.kill();
}
process.exit(0);
