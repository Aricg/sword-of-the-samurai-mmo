// A player becomes lord in Chrome, on the last day of the old lord's reign, and the others rise with him: the castles, a fifth player who serves, and a walk to a rival lord.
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
world.round = 179;
Object.assign(world.characters["house-1-1"], { honor: 112, troops: 110, land: 120, generalship: 90, swordsmanship: 90 });
store.save(world);
store.close();
const server = spawn(process.execPath, ["--import", "tsx", "scripts/dev.ts", "--port", "5203", "--campaign", "smoke", "--seed", "7", "--no-open"],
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
  const aki = await enter("Aki", "house-1"), bun = await enter("Bun", "house-2");
  await aki.click('#campaign-speed [value="4"]');
  await aki.locator("#campaign-messages").getByText("You are lord of Omi Castle now").waitFor();
  await bun.locator("#campaign-messages").getByText("You are lord of").waitFor();
  await aki.locator("#campaign-about").getByText("among the lords").waitFor();
  assert.deepEqual([(await state(aki)).tier, await aki.locator("#campaign-gates button").count()], [2, 4]);
  await aki.click('#campaign-speed [value="1"]');
  await aki.screenshot({ path: shots + "/promotion-lord.png", fullPage: true });

  const chie = await enter("Chie", "house-3"), dai = await enter("Dai", "house-4"), emi = await enter("Emi", "house-5"), pages = [aki, bun, chie, dai, emi];
  const { lord, households } = await state(emi);
  assert.deepEqual([lord.id, households.length], ["house-1", 8]);
  await emi.screenshot({ path: shots + "/promotion-samurai.png", fullPage: true });

  const gate = (await state(bun)).lord.gate;
  const arrived = aki.locator('#campaign-actions [value="visit house-2"]:enabled'), stopped = aki.locator("#campaign-pass:visible");
  // (whoever stops him on the way is let be)
  for (let met = true; met;) {
    await aki.locator(`#campaign-gates [value=${gate}]`).click();
    if (await aki.locator("#campaign-departure").isVisible()) await aki.keyboard.press("3");
    await arrived.or(stopped).first().waitFor();
    met = await stopped.isVisible();
    if (met) {
      console.log("Met on the way: " + await aki.locator("#campaign-strangers").textContent());
      await stopped.click();
      await stopped.waitFor({ state: "hidden" });
    }
  }
  await choose(aki, "visit house-2");
  await bun.locator("#campaign-messages").getByText("entered your").waitFor();
  await aki.locator('#campaign-actions [value="raid house-2"]:enabled').waitFor();
  await aki.screenshot({ path: shots + "/promotion-visit.png", fullPage: true });
  await choose(aki, "raid house-2");
  await aki.click('#campaign-speed [value="4"]');
  for (const p of pages.slice(2)) await p.locator("#campaign-rising").waitFor();
  await emi.screenshot({ path: shots + "/promotion-raid.png", fullPage: true });
  for (const p of pages.slice(2)) await p.click("#campaign-stand-away");
  for (const p of [aki, bun]) await p.locator("#begin").waitFor();
  for (const p of [aki, bun]) await p.click("#begin");
  await aki.locator("#battle-actions").waitFor();
  await aki.waitForTimeout(1000);
  await aki.screenshot({ path: shots + "/promotion-battle.png" });
  await aki.setViewportSize({ width: 390, height: 844 });
  assert.deepEqual(errors, []);
  console.log("The promotion passed.");
} finally {
  await browser.close();
  server.kill();
}
process.exit(0);
