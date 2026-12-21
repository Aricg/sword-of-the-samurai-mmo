// A raid in Chrome: two players and an AI household between them, from the ride to the battle and back home.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Page } from "playwright-core";
import type { CampaignView } from "../src/campaign/world.ts";

const shots = "test/generated/shots";
mkdirSync(shots, { recursive: true });
const server = spawn(process.execPath, ["--import", "tsx", "scripts/dev.ts", "--port", "5198", "--campaign", "smoke", "--seed", "7", "--no-open"],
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
  const bunHouse = (await state(bun)).own!.household, free = (await state(aki)).households.find(h => !h.player)!.id;
  await aki.locator(`#campaign-gates [value="${free}"]`).click();
  await aki.locator("#campaign-departure [value=troops]").click();
  await choose(aki, "visit " + free);
  // (an AI may be out itself, or start a war of its own: the seed is one where neither happens)
  await aki.locator("#campaign-risk").getByText("A raid is a battle").waitFor();
  await aki.screenshot({ path: shots + "/raid-estate.png" });
  await choose(aki, "raid " + free);
  await aki.click('#campaign-speed [value="4"]');
  await bun.locator("#campaign-rising").waitFor();
  await aki.locator("#campaign-status").getByText("choosing their sides").waitFor();
  await bun.screenshot({ path: shots + "/raid-choose.png" });
  await bun.click("#campaign-stand-defense");
  for (const p of [aki, bun]) await p.locator("#begin").waitFor();
  assert.ok(await bun.locator("#begin").isEnabled(), "he leads the AI's men");
  for (const p of [aki, bun]) await p.click("#begin");
  await bun.locator("#battle-actions").waitFor();
  await aki.waitForTimeout(1500);
  await aki.screenshot({ path: shots + "/raid-battle.png" });
  await aki.keyboard.press("r");
  await aki.waitForFunction(() => (window.openSamurai as unknown as { encounter(): { phase: string } | undefined }).encounter()?.phase === "over");
  await aki.waitForTimeout(300);
  await aki.screenshot({ path: shots + "/raid-ended.png" });
  await aki.keyboard.press("Enter");
  await aki.locator("#campaign-messages").getByText("beat your men back").waitFor();
  await aki.screenshot({ path: shots + "/raid-over.png" });
  const { own, round, war, households } = await state(aki), me = households.find(h => h.id === own!.household)!;
  assert.deepEqual([round, war, me.host, bunHouse === me.id], [1, undefined, me.id, false]);
  assert.deepEqual(errors, []);
  console.log("The raid passed.");
} finally {
  await browser.close();
  server.kill();
}
process.exit(0);
