// A murder in Chrome: one player creeps into an AI's house, a guest rouses the guards, and a third learns only how it ended.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Page } from "playwright-core";
import type { CampaignView } from "../src/campaign/world.ts";

const shots = "test/generated/shots";
mkdirSync(shots, { recursive: true });
const server = spawn(process.execPath, ["--import", "tsx", "scripts/dev.ts", "--port", "5194", "--campaign", "smoke", "--seed", "7", "--no-open"],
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
  const { own, households } = await state(aki), free = households.find(h => !h.player)!.id, killer = households.find(h => h.id === own!.household)!;
  await aki.locator(`#campaign-gates [value="${free}"]`).click();
  await aki.locator("#campaign-departure [value=disguised]").click();
  await choose(aki, "visit " + free);
  await bun.locator(`#campaign-gates [value="${free}"]`).click();
  await bun.locator("#campaign-departure [value=alone]").click();
  await choose(bun, "visit " + free);
  await aki.screenshot({ path: shots + "/murder-estate.png" });
  await choose(aki, "assassinate " + free);
  await aki.click('#campaign-speed [value="4"]');
  await bun.locator("#campaign-rising").getByText("has come to murder").waitFor();
  await bun.screenshot({ path: shots + "/murder-choose.png" });
  await bun.click("#campaign-stand-defense");
  await cho.locator("#campaign-status").getByText("Something is stirring").waitFor();
  const heard = await state(cho);
  assert.deepEqual([heard.war!.aggressor, heard.war!.leader, heard.war!.stands, heard.own!.fight], [undefined, undefined, {}, undefined]);
  await cho.screenshot({ path: shots + "/murder-onlooker.png" });
  for (const p of [aki, bun]) await p.locator("#fight-ready").waitFor();
  await aki.screenshot({ path: shots + "/murder-lobby.png" });
  for (const p of [aki, bun]) await p.click("#fight-ready");
  await aki.locator("#fight-resign").waitFor();
  await aki.keyboard.down("ArrowUp");
  await aki.waitForTimeout(2500);
  await aki.keyboard.up("ArrowUp");
  for (const [p, who] of [[aki, "intruder"], [bun, "guards"]] as const) await p.screenshot({ path: shots + "/murder-" + who + ".png" });
  await aki.click("#fight-resign");
  await aki.waitForFunction(() => (window.openSamurai as unknown as { encounter(): { phase: string } | undefined }).encounter()?.phase === "over");
  for (const p of [aki, bun]) await p.keyboard.press("Enter");
  await aki.locator("#campaign-messages").getByText("You were cut down at night").waitFor();
  await cho.locator("#campaign-messages").getByText(killer.name + " " + killer.character + " was cut down at night").waitFor();
  await cho.screenshot({ path: shots + "/murder-over.png" });
  const now = await state(aki);
  assert.deepEqual([now.round, now.war, now.households.find(h => h.id === killer.id)!.character !== killer.character], [1, undefined, true]);
  assert.deepEqual(errors, []);
  console.log("The murder passed.");
} finally {
  await browser.close();
  server.kill();
}
process.exit(0);
