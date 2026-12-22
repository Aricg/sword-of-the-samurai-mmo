// The lord's murder in Chrome: a samurai who came to the castle in disguise strikes, gives himself up and dies for it.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Page } from "playwright-core";
import type { CampaignView } from "../src/campaign/world.ts";

const shots = "test/generated/shots";
mkdirSync(shots, { recursive: true });
const server = spawn(process.execPath, ["--import", "tsx", "scripts/dev.ts", "--port", "5197", "--campaign", "smoke", "--seed", "7", "--no-open"],
  { env: { ...process.env, OPENSAMURAI_CAMPAIGNS: mkdtempSync(join(tmpdir(), "opensamurai-")), NO_COLOR: "1" }, stdio: ["ignore", "pipe", "inherit"] });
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
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  context.setDefaultTimeout(15000);
  context.on("weberror", e => errors.push(e.error().stack ?? e.error().message));
  const [aki, bun, cho] = [await context.newPage(), await context.newPage(), await context.newPage()];
  for (const [p, name] of [[aki, "Aki"], [bun, "Bun"], [cho, "Chiyo"]] as const) {
    p.on("dialog", d => d.accept());
    await p.goto(url);
    await p.fill("#campaign-player", name);
    await p.locator("#campaign-open button").first().click();
    await p.locator("#campaign-own").waitFor();
    // (a picture may cover the map until it is clicked)
    await p.waitForTimeout(600);
    if (await p.locator("#campaign-gates button").first().isHidden()) await p.locator("#campaign-map").click();
    await p.locator("#campaign-gates button").first().waitFor();
  }
  const choose = (p: Page, value: string) => p.locator(`#campaign-actions [value="${value}"]:enabled`).click();
  const lord = (await state(aki)).lord.id;
  await aki.locator(`#campaign-gates [value="${lord}"]`).click();
  await aki.locator("#campaign-departure [value=disguised]").click();
  await choose(aki, "visit " + lord);
  await aki.locator(`#campaign-actions [value="assassinate ${lord}"]`).waitFor();
  await aki.screenshot({ path: shots + "/lord-murder-order.png" });
  await choose(aki, "assassinate " + lord);
  await aki.click('#campaign-speed [value="4"]');
  await aki.locator("#fight-ready").waitFor({ timeout: 30000 });
  await cho.locator("#campaign-status").getByText("Something is stirring").waitFor();
  console.log(await cho.locator("#campaign-status").textContent());
  await aki.click("#fight-ready");
  await aki.locator("#fight-resign").waitFor();
  await aki.click("#fight-resign");
  await cho.waitForFunction(() => !(window as any).openSamurai.campaign().war);
  console.log((await state(cho)).news.slice(-6).map(n => n.kind));
  assert.deepEqual(errors, []);
  console.log("ok");
} finally {
  await browser.close();
  server.kill();
}
process.exit(0);
