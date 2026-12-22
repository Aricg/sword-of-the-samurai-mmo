// The fifth player in Chrome: the neighbouring lord he serves, and a visitor who insults him below the castle.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Page } from "playwright-core";
import type { CampaignView } from "../src/campaign/world.ts";

const shots = "test/generated/shots";
mkdirSync(shots, { recursive: true });
const server = spawn(process.execPath, ["--import", "tsx", "scripts/dev.ts", "--port", "5201", "--campaign", "smoke", "--seed", "7", "--no-open"],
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
  const pages: Page[] = [];
  for (const name of ["Aki", "Bun", "Chie", "Dai", "Emi"]) {
    const p = await context.newPage();
    pages.push(p);
    await p.goto(url);
    await p.fill("#campaign-player", name);
    if (name === "Emi") {
      assert.equal(await p.locator("#campaign-gates button").count(), 6, "she sees where she would live");
      assert.equal(await pages[0].locator("#campaign-gates button").count(), 5);
      await p.screenshot({ path: shots + "/neighbour-claim.png" });
    }
    await p.locator("#campaign-open button").first().click();
    await p.locator("#campaign-own").waitFor();
  }
  const [aki, , , , emi] = pages;
  /** Turns away the pictures that cover the map and its gates. */
  const uncover = async (p: Page) => {
    while (await p.locator("#campaign-province.illustrated").count()) await p.locator("#campaign-map").click();
  };
  const choose = (p: Page, value: string) => p.locator(`#campaign-actions [value="${value}"]:enabled`).click();
  const round = (n: number) => Promise.all(pages.map(p => p.waitForFunction(n => (window.openSamurai as unknown as { campaign(): CampaignView }).campaign().round === n, n)));
  const home = (await state(emi)).own!.household;
  assert.deepEqual([home, (await state(emi)).lord.id], ["house-5", "lord-2"]);
  await uncover(aki);
  await aki.locator("#campaign-gates [value=lord-2]").click();
  await aki.locator("#campaign-departure [value=alone]").click();
  await aki.locator(`#campaign-actions [value="visit ${home}"]:enabled`).waitFor();
  assert.equal(await aki.locator('#campaign-actions [value^="visit "]').count(), 4);
  await aki.screenshot({ path: shots + "/neighbour-gate.png", fullPage: true });
  await choose(aki, "visit " + home);
  await emi.locator("#campaign-messages").getByText("entered your estate").waitFor();
  await choose(aki, "challenge " + home);
  await aki.click('#campaign-speed [value="4"]');
  await emi.locator("#campaign-insult").waitFor();
  assert.equal(await emi.locator("#campaign-sliders input:enabled").count(), 3);
  await emi.locator("#campaign-about").getByText("at home").waitFor();
  await emi.screenshot({ path: shots + "/neighbour-insult.png", fullPage: true });
  await emi.click("#campaign-accept");
  for (const p of [aki, emi]) await p.locator("#fight-ready").waitFor();
  for (const p of [aki, emi]) await p.click("#fight-ready");
  await emi.locator("#fight-phase").getByText("Duel", { exact: true }).waitFor();
  emi.once("dialog", d => d.accept());
  await emi.click("#fight-resign");
  await aki.locator("#fight-phase").getByText("Victory").waitFor();
  for (const p of [aki, emi]) await p.locator("#campaign-own").waitFor();
  await round(1);
  await emi.locator("#campaign-messages").getByText("surrendered").waitFor();
  await emi.setViewportSize({ width: 390, height: 844 });
  await emi.screenshot({ path: shots + "/neighbour-narrow.png", fullPage: true });
  assert.deepEqual(errors, []);
  console.log("The neighbours passed.");
} finally {
  await browser.close();
  server.kill();
}
process.exit(0);
