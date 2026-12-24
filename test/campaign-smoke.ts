// The campaign's page in Chrome: three players and the AI, its household taken over by a fourth, and a host that restarts.
// --lan: the same with scripts/lan.ts as the host and a browser profile for each player.
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type BrowserContext, type Page } from "playwright-core";
import type { EncounterState } from "../src/campaign/protocol.ts";
import type { CampaignView } from "../src/campaign/world.ts";

const shots = "test/generated/shots", lan = process.argv.includes("--lan"), port = lan ? "5196" : "5195";
mkdirSync(shots, { recursive: true });
const campaigns = mkdtempSync(join(tmpdir(), "opensamurai-"));
let server: ChildProcess;
/** The page's address once it listens. */
function start(): Promise<string> {
  server = spawn(process.execPath, ["--import", "tsx", lan ? "scripts/lan.ts" : "scripts/dev.ts", "--port", port, "--campaign", "smoke", "--seed", "7", ...(lan ? ["--host", "127.0.0.1"] : ["--no-open"])],
    { env: { ...process.env, OPENSAMURAI_CAMPAIGNS: campaigns, NO_COLOR: "1" }, stdio: ["ignore", "pipe", "inherit"] });
  let said = "";
  return new Promise((resolve, reject) => {
    server.stdout!.on("data", text => {
      const url = (said += text).match(lan ? /Campaign: (\S+)/ : /Local:\s+(\S+)/)?.[1];
      if (url) resolve(lan ? url : url + "?campaign");
    });
    server.once("exit", () => reject(new Error("The server stopped.\n" + said)));
  });
}
const stop = () => new Promise<unknown>(resolve => {
  if (server.exitCode !== null || server.signalCode !== null) return resolve(undefined);
  server.removeAllListeners("exit");
  server.once("exit", resolve);
  server.kill();
});
const browser = await chromium.launch({ channel: "chrome", headless: true }), errors: string[] = [];
let shared: BrowserContext | undefined;
async function profile() {
  if (!lan && shared) return shared;
  const c = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  c.setDefaultTimeout(16000); // Even at 4× a season takes twelve seconds.
  c.on("weberror", e => errors.push(e.error().stack ?? e.error().message));
  return shared = c;
}
const state = (p: Page) => p.evaluate(() => (window.openSamurai as unknown as { campaign(): CampaignView }).campaign());
const round = (p: Page, n: number) => p.waitForFunction(n => (window.openSamurai as unknown as { campaign(): CampaignView | undefined }).campaign()?.round === n, n);
async function join1(url: string, name: string) {
  const p = await (await profile()).newPage();
  await p.goto(url);
  await p.fill("#campaign-player", name);
  if (name === "Aki") await p.screenshot({ path: shots + "/campaign-claim.png" });
  await p.locator("#campaign-open button").first().click();
  await p.locator("#campaign-own").waitFor();
  return p;
}
try {
  const url = await start();
  const players: Page[] = [];
  for (const name of ["Aki", "Bun", "Chie"]) players.push(await join1(url, name));
  const [aki, bun, chie] = players;
  assert.equal(new Set(await Promise.all(players.map(async p => (await state(p)).own!.household))).size, 3);
  const speed = async (value: number) => {
    await aki.locator(`#campaign-speed [value="${value}"]`).click();
    await bun.locator(`#campaign-speed [value="${value}"][aria-pressed=true]`).waitFor();
  };
  await speed(0);
  const slider = aki.locator("#campaign-kenjutsu");
  const sword = (await state(aki)).own!.skills.swordsmanship;
  await slider.press("End");
  await aki.waitForFunction(() => (window.openSamurai as unknown as { campaign(): CampaignView }).campaign().own?.estate?.effort.kenjutsu === 100);
  assert.equal((await state(aki)).households[0].cell, undefined);
  await bun.locator("#campaign-drill").click();
  await bun.locator("#campaign-balance").click();
  await aki.screenshot({ path: shots + "/campaign-paused.png" });
  // Some of the first season elapsed before the pause. Check the partial gain shown beside the slider.
  const gain = Number.parseInt(await aki.locator(".estate-task:has(#campaign-kenjutsu) small").innerText(), 10);
  assert.ok(gain > 0 && gain <= 4);
  await speed(4);
  await Promise.all(players.map(p => round(p, 1)));
  await aki.locator("#campaign-messages").getByText("You practiced kenjutsu").waitFor();
  assert.equal((await state(aki)).own!.skills.swordsmanship, sword + gain);
  await speed(0);

  const dai = await join1(url, "Dai");
  assert.equal((await state(dai)).round, 1);
  const land = (await state(aki)).own!.skills.land;
  await aki.locator("#campaign-actions [value=rents]").click();
  await aki.locator("#campaign-actions [value=give]:disabled").waitFor();
  assert.ok((await state(aki)).own!.skills.land > land);
  await bun.reload();
  await bun.locator("#campaign-name").waitFor();
  const before = (await state(aki)).own;

  await stop();
  await aki.locator("#campaign-status").getByText("Reconnecting").waitFor();
  await start();
  // (until he has his household back he is shown what any spectator is)
  await aki.waitForFunction(id => (window.openSamurai as unknown as { campaign(): CampaignView | undefined } | undefined)?.campaign()?.own?.household === id, before!.household);
  await aki.locator("#campaign-status").getByText("Campaign paused").waitFor();
  assert.deepEqual((await state(aki)).own, before);
  for (const p of [bun, chie, dai]) await p.locator("#campaign-own").waitFor();
  await speed(1);

  // Aki walks to Bun and insults him: first he pretends not to hear, then he demands a duel.
  const all = [aki, bun, chie, dai], target = (await state(bun)).own!.household;
  /** Turns away the pictures that cover the map and its gates. */
  const uncover = async (p: Page) => {
    while (await p.locator("#campaign-province.illustrated").count()) await p.locator("#campaign-map").click();
  };
  const choose = async (p: Page, value: string) => {
    await p.locator(`#campaign-actions [value="${value}"]:enabled`).click();
  };
  const challenge = async () => {
    await choose(aki, "challenge " + target);
    await aki.locator("#campaign-status").getByText("Order set").waitFor();
    await speed(4);
    await bun.locator("#campaign-insult").waitFor();
    await speed(1);
  };
  const fight = (p: Page) => p.evaluate(() => (window.openSamurai as unknown as { encounter(): EncounterState }).encounter());
  await aki.locator(`#campaign-gates [value="${target}"]`).click();
  await aki.locator("#campaign-departure [value=alone]").click();
  await choose(aki, "visit " + target);
  await aki.locator("#campaign-production").getByText("No production").waitFor();
  await aki.screenshot({ path: shots + "/campaign-visit.png" });
  await challenge();
  await bun.locator("#campaign-insult").waitFor();
  await chie.locator("#campaign-elsewhere").getByText("has been insulted by").waitFor();
  await bun.screenshot({ path: shots + "/campaign-insult.png" });
  assert.ok(await aki.locator("#campaign-insult").isHidden());
  await bun.click("#campaign-refuse");
  await Promise.all(all.map(p => round(p, 2)));
  await chie.locator("#campaign-messages").getByText("pretended not to hear").waitFor();
  // The picture of the refusal covers the gates until he turns it away.
  await aki.locator("#campaign-province.illustrated").waitFor();
  await uncover(aki);
  await aki.locator(`#campaign-gates [value="${target}"]`).click();
  await aki.locator("#campaign-departure [value=disguised]").click();
  await aki.locator(`#campaign-actions [value="visit ${target}"]:enabled`).waitFor();
  await aki.keyboard.press("Enter");
  await challenge();
  await bun.click("#campaign-accept");
  for (const p of [aki, bun]) await p.locator("#fight-ready").waitFor();
  await aki.screenshot({ path: shots + "/campaign-duel-ready.png" });
  await chie.locator("#campaign-recruit").press("End");
  await aki.keyboard.press("Enter");
  await bun.click("#fight-ready");
  await aki.locator("#fight-phase").getByText("Duel", { exact: true }).waitFor();
  await aki.waitForTimeout(800);
  const still = await aki.evaluate(() => (document.getElementById("screen") as HTMLCanvasElement).toDataURL());
  await aki.keyboard.down("ArrowUp");
  await aki.waitForFunction(old => (document.getElementById("screen") as HTMLCanvasElement).toDataURL() !== old, still);
  await aki.keyboard.up("ArrowUp");
  // A reload in the middle of it brings him back to it.
  await bun.reload();
  await bun.locator("#fight-phase").getByText("Paused").waitFor();
  await bun.keyboard.press("Enter");
  await aki.locator("#fight-phase").getByText("Duel", { exact: true }).waitFor();
  await aki.screenshot({ path: shots + "/campaign-duel.png" });
  const { honor } = (await state(bun)).own!.skills;
  bun.once("dialog", d => d.accept());
  await bun.click("#fight-resign");
  await aki.locator("#fight-phase").getByText("Victory").waitFor();
  await bun.locator("#fight-phase").getByText("Defeat").waitFor();
  assert.equal((await fight(bun)).result!.winner, (await state(aki)).own!.household);
  await aki.screenshot({ path: shots + "/campaign-duel-over.png" });
  // Both are taken home, where the map shows how it ended.
  for (const p of [aki, bun]) await p.locator("#campaign-own").waitFor();
  for (const p of [aki, bun]) await p.locator("#campaign-province.illustrated").waitFor();
  await Promise.all(all.map(p => round(p, 3)));
  assert.equal((await state(bun)).own!.skills.honor, Math.max(1, honor - 32));
  assert.equal((await state(chie)).own!.estate!.effort.recruit, 100, "she adjusted effort during the duel");
  await aki.locator("#campaign-messages").getByText("surrendered").waitFor();
  await aki.waitForTimeout(2500);
  assert.ok(await aki.locator("#campaign-own").isVisible() && await aki.locator("#screen").isHidden());

  await dai.setViewportSize({ width: 390, height: 844 });
  await dai.screenshot({ path: shots + "/campaign-narrow.png", fullPage: true });
  await aki.screenshot({ path: shots + "/campaign.png" });
  // On Tosa's map Aki steps east, reconnects on the road, then meets Bun coming north.
  assert.equal(await aki.locator('#campaign-actions [value^="visit "]').count(), 0);
  await uncover(aki);
  await aki.keyboard.press("ArrowRight");
  await aki.locator("#campaign-departure").waitFor();
  assert.ok((await state(aki)).own!.estate!.home);
  await aki.keyboard.press("3");
  const east = (p: Page) => p.waitForFunction(() =>
    (window.openSamurai as unknown as { campaign(): CampaignView | undefined } | undefined)?.campaign()?.households[0].cell === 85);
  await east(bun);
  await aki.reload();
  await east(aki);
  await aki.locator("#campaign-own").waitFor();
  await uncover(bun);
  const field = (await bun.locator("#campaign-map").boundingBox())!;
  await bun.mouse.click(field.x + field.width * 5.5/20, field.y + field.height * 5.5/20);
  await bun.locator("#campaign-departure [value=disguised]").click();
  await aki.locator("#campaign-location").getByText("You meet").waitFor();
  await bun.locator("#campaign-location").getByText("You meet").waitFor();
  await aki.locator("#campaign-company canvas").waitFor();
  assert.equal((await state(aki)).households[1].cell, 105);
  assert.equal(await aki.locator('#campaign-actions [value^="raid "]').count(), 0);
  await aki.waitForTimeout(400);
  await aki.screenshot({ path: shots + "/campaign-road.png" });
  await challenge();
  await bun.click("#campaign-refuse");
  await Promise.all(all.map(p => round(p, 4)));
  assert.equal((await state(bun)).households[1].cell, 105);
  assert.equal((await state(aki)).households[0].host, (await state(aki)).own!.household);
  await uncover(bun);
  // Quick successive key taps each get a step, even when the first one is still animating.
  const bunAt = (cell: number) => aki.waitForFunction(n =>
    (window.openSamurai as unknown as { campaign(): CampaignView }).campaign().households[1].cell === n, cell), south = bunAt(125);
  await bun.keyboard.press("s");
  await bun.keyboard.press("w");
  await south;
  await bunAt(105);
  dai.once("dialog", d => d.accept());
  await dai.click("#campaign-release");
  await dai.locator("#campaign-claim").waitFor();
  await aki.locator("#campaign-households").getByText(/^AI ·/).waitFor();
  assert.equal(JSON.parse(readFileSync(join(campaigns, "smoke.json"), "utf8")).round, 4);
  assert.deepEqual(errors, []);
  console.log("Campaign pages passed" + (lan ? " on a LAN server." : "."));
} finally {
  await browser.close();
  await stop();
}
process.exit(0);
