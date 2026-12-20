// The fight for the lord's castle in Chrome: a usurper and a player who defends the lord, from the ride to the battle, the castle and the duel.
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
  const [aki, bun] = [await context.newPage(), await context.newPage()];
  for (const [p, name] of [[aki, "Aki"], [bun, "Bun"]] as const) {
    p.on("dialog", d => d.accept());
    await p.goto(url);
    await p.fill("#campaign-player", name);
    await p.locator("#campaign-open button").first().click();
    await p.locator("#campaign-own").waitFor();
  }
  const choose = (p: Page, value: string) => p.locator(`#campaign-actions [value="${value}"]:enabled`).click();
  await choose(aki, "visit lord");
  await choose(bun, "rest");
  await aki.locator("#campaign-risk").getByText("To take his place").waitFor();
  await aki.screenshot({ path: shots + "/usurp-castle.png" });
  await choose(aki, "usurp");
  await choose(bun, "rest");
  await bun.locator("#campaign-rising").waitFor();
  await aki.locator("#campaign-status").getByText("choosing their sides").waitFor();
  await bun.screenshot({ path: shots + "/usurp-choose.png" });
  await bun.click("#campaign-stand-defense");
  for (const p of [aki, bun]) await p.locator("#begin").waitFor();
  await aki.screenshot({ path: shots + "/usurp-deploy.png" });
  assert.ok(await aki.locator("#leave").isHidden(), "no way out of the campaign from its battle");
  for (const p of [aki, bun]) await p.click("#begin");
  await bun.locator("#battle-actions").waitFor();
  await aki.waitForTimeout(1500);
  await aki.screenshot({ path: shots + "/usurp-battle.png" });
  await bun.keyboard.press("r");
  for (const p of [aki, bun]) await p.locator("#fight-ready").waitFor({ timeout: 60000 });
  assert.ok(!/house-/i.test(await aki.locator("#fight-status").innerText()), "people have names");
  await aki.screenshot({ path: shots + "/usurp-melee-ready.png" });
  for (const p of [aki, bun]) await p.click("#fight-ready");
  await aki.locator("#fight-phase").getByText("Melee", { exact: true }).waitFor();
  await aki.waitForTimeout(800);
  await aki.screenshot({ path: shots + "/usurp-melee.png" });
  await bun.screenshot({ path: shots + "/usurp-guards.png" });
  await bun.click("#fight-resign");
  await aki.locator("#fight-phase").getByText("Before the duel").waitFor();
  await aki.screenshot({ path: shots + "/usurp-duel-ready.png" });
  // Whoever has no part in the duel is back at home, and can plan.
  await bun.locator("#campaign-status").getByText("fighting a duel with the lord").waitFor();
  await choose(bun, "give");
  await aki.click("#fight-ready");
  await aki.locator("#fight-phase").getByText("Duel", { exact: true }).waitFor();
  await aki.click("#fight-resign");
  await aki.locator("#fight-phase").getByText("Defeat").waitFor();
  await aki.keyboard.press("Enter");
  await aki.locator("#campaign-messages").getByText("You paid for it with your life").waitFor();
  await aki.screenshot({ path: shots + "/usurp-over.png" });
  const { own, round, over, usurpation } = await state(aki);
  assert.deepEqual([!!own, round, over, usurpation], [true, 2, false, undefined]);
  assert.deepEqual(errors, []);
  console.log("The fight for the castle passed.");
} finally {
  await browser.close();
  server.kill();
}
process.exit(0);
