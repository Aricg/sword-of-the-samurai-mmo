// Over the border in Chrome: to a neighbouring province by its painted name and Space, meeting another player there, and back by a click.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Page } from "playwright-core";
import type { CampaignView } from "../src/campaign/world.ts";
import { provinceMaps } from "../scripts/campaign/map.ts";
import { route } from "../src/campaign/travel.ts";

const shots = "test/generated/shots";
mkdirSync(shots, { recursive: true });
const server = spawn(process.execPath, ["--import", "tsx", "scripts/dev.ts", "--port", "5207", "--no-open", "--campaign", "travel", "--seed", "7", "--province", "Omi"],
  { env: { ...process.env, OPENSAMURAI_CAMPAIGNS: mkdtempSync(join(tmpdir(), "opensamurai-")), NO_COLOR: "1" }, stdio: ["ignore", "pipe", "inherit"] });
const url = await new Promise<string>((resolve, reject) => {
  let said = "";
  server.stdout.on("data", text => { const at = (said += text).match(/Local:\s+(\S+)/)?.[1]; if (at) resolve(at + "?campaign"); });
  server.once("exit", () => reject(new Error("The server stopped.\n" + said)));
});
const browser = await chromium.launch({ channel: "chrome", headless: true }), errors: string[] = [];
const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
context.setDefaultTimeout(15000);
context.on("weberror", e => errors.push(e.error().stack ?? e.error().message));
const state = (p: Page) => p.evaluate(() => (window.openSamurai as unknown as { campaign(): CampaignView }).campaign());
const inProvince = (p: Page, name: string) => p.waitForFunction(name => (window.openSamurai as unknown as { campaign(): CampaignView }).campaign().here === name, name);
async function enter(name: string) {
  const p = await context.newPage();
  await p.goto(url);
  await p.fill("#campaign-player", name);
  await p.locator("#campaign-open button").first().click();
  await p.locator("#campaign-own").waitFor();
  // The lord's welcome covers the map, and then everybody he introduces, a click each.
  await p.locator("#campaign-province.introduction").waitFor();
  const told: string[] = [], { households, own } = await state(p);
  while (await p.locator("#campaign-province.introduction").count()) {
    told.push(await p.locator("#campaign-location").innerText());
    if (told.length < 3) await p.screenshot({ path: shots + "/introduction-" + name + "-" + told.length + ".png" });
    await p.locator("#campaign-map").click();
  }
  assert.match(told[0], /introduced to my other samurai/);
  assert.equal(told.length, 1 + households.length);
  for (const h of households) assert.equal(told.filter(t => t.startsWith(h.id === own!.household ? "You have" : h.name + " " + h.character)).length, 1, h.name);
  await p.locator("#campaign-province:not(.illustrated)").waitFor();
  return p;
}
async function click(p: Page, x: number, y: number) {
  const box = (await p.locator("#campaign-map").boundingBox())!;
  await p.mouse.click(box.x + x * box.width / 320, box.y + y * box.height / 200);
}
const says = (p: Page, text: string) => p.locator("#campaign-directions").getByText(text).waitFor();
try {
  const map = (await provinceMaps("OpenSamurai-data", "Omi", 7))[0];
  const aki = await enter("Aki"), bun = await enter("Bun");
  // To the nearest of the arrows, for both of them.
  const homes = [await state(aki), await state(bun)].map(s => map.gates.find(g => g.household === s.own!.household)!.cell);
  const far = (cell: number) => Math.max(...homes.map(h => route(map, h, cell).length));
  const exit = [...map.exits!].sort((a, b) => far(a.cells[0]) - far(b.cells[0]))[0], { x, y, w, h } = exit.sign!;
  const prompt = aki.locator("#campaign-departure");
  await click(aki, x + w / 2, y + h / 2);
  await prompt.waitFor();
  assert.ok((await state(aki)).own!.estate!.home);
  assert.ok(await bun.locator("#campaign-departure").isHidden());
  await aki.screenshot({ path: shots + "/travel-choice.png" });
  await aki.setViewportSize({ width: 390, height: 844 });
  await aki.screenshot({ path: shots + "/travel-choice-narrow.png" });
  await aki.keyboard.press("Escape");
  assert.ok(await prompt.isHidden() && (await state(aki)).own!.estate!.home);
  await aki.setViewportSize({ width: 1280, height: 800 });
  await click(aki, x + w / 2, y + h / 2);
  await prompt.locator("[value=troops]").click();
  await says(aki, "Space or a click here to travel to " + exit.province);
  assert.equal((await state(aki)).households[0].travelMode, "troops");
  await aki.waitForTimeout(400);
  await aki.screenshot({ path: shots + "/travel-arrow.png" });
  await aki.keyboard.press("Space");
  await inProvince(aki, exit.province);
  await aki.locator("#campaign-title").getByText(exit.province + " Province").waitFor();
  await says(aki, "to travel to Omi");
  await aki.screenshot({ path: shots + "/travel-abroad.png" });
  await bun.locator("#campaign-households").getByText("in another province").waitFor();

  // Bun follows, and they meet.
  await click(bun, x + w / 2, y + h / 2);
  await bun.keyboard.press("2");
  await says(bun, "travel to " + exit.province);
  assert.equal((await state(bun)).households[1].travelMode, "disguised");
  await bun.keyboard.press("Space");
  await inProvince(bun, exit.province);
  for (const p of [aki, bun]) await p.locator("#campaign-location").getByText("You meet").waitFor();
  assert.ok((await state(aki)).own!.options.some(o => o.order.action === "challenge"));
  await aki.screenshot({ path: shots + "/travel-meeting.png" });

  // Time passes abroad. Neither household earns work from the trip.
  const away = await state(aki);
  await aki.click('#campaign-speed [value="4"]');
  await aki.waitForFunction(n => (window.openSamurai as unknown as { campaign(): CampaignView }).campaign().round > n, away.round);
  await aki.click('#campaign-speed [value="1"]');
  assert.deepEqual((await state(aki)).own!.estate!.progress, away.own!.estate!.progress);

  // A reload finds him there. He goes home by a click on the arrow he stands on.
  await aki.reload();
  await aki.locator("#campaign-title").getByText(exit.province + " Province").waitFor();
  await says(aki, "to travel to Omi");
  assert.equal((await state(aki)).households[0].travelMode, "troops");
  const at = (await state(aki)).households.find(h => h.cell !== undefined && h.player === "Aki")!.cell!;
  await click(aki, at % 20 * 16 + 8, Math.floor(at / 20) * 10 + 5);
  await inProvince(aki, "Omi");
  await says(aki, "travel to " + exit.province);
  await aki.waitForTimeout(300);
  await aki.screenshot({ path: shots + "/travel-home.png" });
  // Bun is brought home from abroad by one button, over the border and to his own gate. (Aki waits by the arrow, where the walk stops once.)
  await bun.locator("#campaign-actions [value=return]").click();
  await inProvince(bun, "Omi");
  await bun.locator("#campaign-location").getByText("You meet").waitFor();
  await bun.locator("#campaign-actions [value=return]").click();
  await says(bun, "Walking home");
  await bun.screenshot({ path: shots + "/travel-return.png" });
  await bun.waitForFunction(() => {
    const { own, households } = (window.openSamurai as unknown as { campaign(): CampaignView }).campaign(), mine = households.find(h => h.id === own!.household)!;
    return mine.cell === undefined && mine.host === mine.id;
  });
  assert.ok((await state(bun)).own!.estate!.home);
  assert.equal((await state(bun)).households[1].travelMode, undefined);
  // A fresh trip, including a short tap whose key is released before a mode is picked.
  await bun.keyboard.press("d");
  await bun.locator("#campaign-stay").click();
  assert.ok((await state(bun)).own!.estate!.home);
  await bun.keyboard.press("d");
  await bun.locator("#campaign-departure").waitFor();
  await bun.keyboard.press("ArrowDown");
  await bun.keyboard.press("ArrowDown");
  await bun.keyboard.press("Enter");
  await bun.waitForFunction(cell => (window.openSamurai as unknown as { campaign(): CampaignView }).campaign().households[1].cell === cell, homes[1]+1);
  assert.equal((await state(bun)).households[1].travelMode, "troops");
  await bun.keyboard.press("ArrowRight");
  await bun.waitForFunction(cell => (window.openSamurai as unknown as { campaign(): CampaignView }).campaign().households[1].cell === cell, homes[1]+2);
  await bun.waitForTimeout(350);
  await bun.locator("#campaign-province").screenshot({ path: shots + "/travel-march.png" });
  assert.deepEqual(errors, []);
  console.log("Omi to " + exit.province + " and back");
} finally {
  await browser.close();
  server.kill();
}
