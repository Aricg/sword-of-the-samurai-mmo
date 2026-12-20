// The campaign's page in Chrome: three players and the AI, its household taken over by a fourth, and a host that restarts.
// --lan: the same with scripts/lan.ts as the host and a browser profile for each player.
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type BrowserContext, type Page } from "playwright-core";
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
  c.setDefaultTimeout(10000);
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
  let url = await start();
  const players: Page[] = [];
  for (const name of ["Aki", "Bun", "Chie"]) players.push(await join1(url, name));
  const [aki, bun, chie] = players;
  assert.equal(new Set(await Promise.all(players.map(async p => (await state(p)).own!.household))).size, 3);
  await aki.keyboard.press("6");
  await bun.locator("#campaign-actions [value=rest]").click();
  await aki.locator("#campaign-status").getByText("Waiting for Chie").waitFor();
  await chie.locator("#campaign-status").getByText("The others are waiting for you").waitFor();
  await aki.screenshot({ path: shots + "/campaign-waiting.png" });
  await chie.keyboard.press("6");
  await Promise.all(players.map(p => round(p, 1)));

  const dai = await join1(url, "Dai");
  assert.equal((await state(dai)).round, 1);
  await aki.keyboard.press("6");
  await aki.locator("#campaign-actions [value=rest][aria-pressed=true]").waitFor();
  await bun.reload();
  await bun.locator("#campaign-name").waitFor();
  const before = (await state(aki)).own;

  await stop();
  await aki.locator("#campaign-status").getByText("Reconnecting").waitFor();
  url = await start();
  if (lan) for (const p of [aki, bun, chie, dai]) {
    // (a LAN server has a new code each time it starts)
    const there = new URL(p.url());
    there.hash = new URL(url).hash;
    await p.goto("about:blank");
    await p.goto(there.href);
  }
  await aki.locator("#campaign-status").getByText("Waiting for").waitFor();
  assert.deepEqual((await state(aki)).own, before);
  for (const p of [bun, chie, dai]) {
    await p.locator("#campaign-actions [value=rest]:enabled").waitFor();
    await p.keyboard.press("6");
  }
  await Promise.all([aki, dai].map(p => round(p, 2)));
  await dai.setViewportSize({ width: 390, height: 844 });
  await dai.screenshot({ path: shots + "/campaign-narrow.png", fullPage: true });
  await aki.screenshot({ path: shots + "/campaign.png" });
  dai.once("dialog", d => d.accept());
  await dai.click("#campaign-release");
  await dai.locator("#campaign-claim").waitFor();
  await aki.locator("#campaign-households").getByText(/^AI ·/).waitFor();
  assert.equal(JSON.parse(readFileSync(join(campaigns, "smoke.json"), "utf8")).round, 2);
  assert.deepEqual(errors, []);
  console.log("Campaign pages passed" + (lan ? " on a LAN server." : "."));
} finally {
  await browser.close();
  await stop();
}
process.exit(0);
