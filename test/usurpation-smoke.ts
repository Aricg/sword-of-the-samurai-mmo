// The fight for the lord's castle in Chrome: a usurper and a player who defends the lord, from the ride to the battle, the castle and the duel.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Page } from "playwright-core";
// --person: he defends the lord himself.
import type { CampaignView } from "../src/campaign/world.ts";

const shots = "test/generated/shots", person = process.argv.includes("--person"), name = person ? "person" : "usurp";
mkdirSync(shots, { recursive: true });
const server = spawn(process.execPath, ["--import", "tsx", "scripts/dev.ts", "--port", person ? "5196" : "5197", "--campaign", "smoke", "--seed", "7", "--no-open"],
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
    // (a picture may cover the map until it is clicked)
    await p.waitForTimeout(600);
    if (await p.locator("#campaign-gates button").first().isHidden()) await p.locator("#campaign-map").click();
    await p.locator("#campaign-gates button").first().waitFor();
  }
  const choose = (p: Page, value: string) => p.locator(`#campaign-actions [value="${value}"]:enabled`).click();
  await aki.locator("#campaign-gates [value=lord]").click();
  await aki.locator("#campaign-departure [value=troops]").click();
  await choose(aki, "visit lord");
  await aki.screenshot({ path: shots + "/" + name + "-castle.png" });
  await choose(aki, "usurp");
  await aki.click('#campaign-speed [value="4"]');
  await bun.locator("#campaign-rising").waitFor();
  await aki.locator("#campaign-status").getByText("choosing their sides").waitFor();
  await bun.screenshot({ path: shots + "/" + name + "-choose.png" });
  await bun.click(person ? "#campaign-stand-person" : "#campaign-stand-defense");
  for (const p of [aki, bun]) await p.locator("#begin").waitFor();
  await aki.screenshot({ path: shots + "/" + name + "-deploy.png" });
  assert.ok(await aki.locator("#leave").isHidden(), "no way out of the campaign from its battle");
  for (const p of [aki, bun]) await p.click("#begin");
  await bun.locator("#battle-actions").waitFor();
  await aki.waitForTimeout(1500);
  await aki.screenshot({ path: shots + "/" + name + "-battle.png" });
  await bun.keyboard.press("r");
  for (const p of [aki, bun]) await p.locator("#fight-ready").waitFor({ timeout: 60000 });
  assert.ok(!/house-/i.test(await aki.locator("#fight-status").innerText()), "people have names");
  await aki.screenshot({ path: shots + "/" + name + "-melee-ready.png" });
  for (const p of [aki, bun]) await p.click("#fight-ready");
  await aki.locator("#fight-phase").getByText("Melee", { exact: true }).waitFor();
  await aki.waitForTimeout(800);
  await aki.screenshot({ path: shots + "/" + name + "-melee.png" });
  await bun.screenshot({ path: shots + "/" + name + "-guards.png" });
  if (person) {
    await bun.locator("#fight-status").getByText("from the lord").waitFor();
    await aki.locator("#fight-status").getByText("is in your way").waitFor();
  }
  await bun.click("#fight-resign");
  if (person) {
    // Without him the usurper tries again.
    await aki.locator("#fight-phase").getByText("Before the melee").waitFor();
    assert.equal(await aki.locator("#fight-top").isHidden(), true);
    await bun.locator("#campaign-status").getByText("in the castle, looking for the lord").waitFor();
    assert.deepEqual(errors, []);
    console.log("Defending the lord in person passed.");
    process.exitCode = 0;
    await browser.close();
    server.kill();
    process.exit(0);
  }
  await aki.locator("#fight-phase").getByText("Before the duel").waitFor();
  await aki.screenshot({ path: shots + "/" + name + "-duel-ready.png" });
  // Whoever has no part in the duel is back at home, and can plan.
  await bun.locator("#campaign-status").getByText("fighting a duel with the lord").waitFor();
  await bun.locator("#campaign-drill").press("End");
  await aki.click("#fight-ready");
  await aki.locator("#fight-phase").getByText("Duel", { exact: true }).waitFor();
  await aki.click("#fight-resign");
  await aki.locator("#fight-phase").getByText("Defeat").waitFor();
  await aki.keyboard.press("Enter");
  await aki.locator("#campaign-messages").getByText("You paid for it with your life").waitFor();
  await aki.screenshot({ path: shots + "/" + name + "-over.png" });
  const { own, round, over, war } = await state(aki);
  assert.deepEqual([!!own, round, over, war], [true, 1, false, undefined]);
  assert.deepEqual(errors, []);
  console.log("The fight for the castle passed.");
} finally {
  await browser.close();
  server.kill();
}
process.exit(0);
