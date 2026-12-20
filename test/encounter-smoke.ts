// A campaign's encounters in two pages: the host asks for a battle, a melee and a duel, one after the other.
// --lan AKI_URL: instead, the first moments of the encounter a running LAN server was started with, in two profiles.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium, type Page } from "playwright-core";
import { createServer } from "vite";
import { attachPlay } from "../scripts/play-server.ts";
import type { EncounterState } from "../src/campaign/protocol.ts";
import { field } from "./battle-run.ts";
import { ai, human, request, someone } from "./encounter-run.ts";

const dir = "test/generated/shots";
mkdirSync(dir, { recursive: true });
const lan = process.argv.includes("--lan") ? process.argv[process.argv.indexOf("--lan") + 1] : undefined;
const browser = await chromium.launch({ channel: "chrome", headless: true });
const errors: string[] = [];
const profile = async () => {
  const c = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  c.setDefaultTimeout(10000);
  c.on("weberror", e => errors.push(e.error().stack ?? e.error().message));
  return c;
};
const state = (p: Page) => p.evaluate(() => (window.openSamurai as unknown as { encounter(): EncounterState }).encounter());
const phase = (p: Page, text: string) => p.locator("#fight-phase").getByText(text, { exact: true }).waitFor();
const screen = (p: Page) => p.evaluate(() => (document.getElementById("screen") as HTMLCanvasElement).toDataURL());
const changed = (p: Page, old: string) =>
  p.waitForFunction(old => (document.getElementById("screen") as HTMLCanvasElement).toDataURL() !== old, old);
const server = lan ? undefined
  : await (await createServer({ configFile: false, logLevel: "error", server: { port: 5199, hmr: false, watch: null } })).listen();
try {
  const context = await profile();
  if (lan) {
    const aki = await context.newPage(), bun = await (await profile()).newPage();
    await aki.goto(lan);
    await aki.locator("#fight-invite").waitFor();
    await bun.goto((await aki.getAttribute("#fight-invite", "href"))!);
    await bun.locator("#fight-title").getByText("Bun").waitFor();
    for (const p of [aki, bun]) await p.click("#fight-ready");
    const before = await screen(bun);
    await changed(bun, before);
    assert.equal((await state(aki)).phase, "fight");
  } else {
    const room = await attachPlay(server!.httpServer as never);
    const base = server!.resolvedUrls!.local[0] + "?encounter=";
    const none = await context.newPage();
    await none.goto(base + "aki");
    await none.getByText(/No encounter is under way/).waitFor();
    await none.close();

    // A battle: each commander deploys and orders his own, and aki withdraws.
    const aki = someone("aki", "a", human("aki"), { part: "commander" }), bun = someone("bun", "d", human("bun"), { part: "commander" });
    const battle = room.play(request([aki, bun], { ...field, commanders: { aki: { generalship: 71 }, bun: { generalship: 53 } } }));
    const one = await context.newPage();
    await one.goto(base + "aki");
    await one.locator("#fight-status").getByText("Waiting for Bun").waitFor();
    const tab = context.waitForEvent("page");
    await one.click("#fight-invite");
    let two = await tab;
    await Promise.all([one, two].map(p => p.locator("#deployment").waitFor()));
    const strengths = (p: Page) => p.evaluate(() => ["red-gen", "blue-gen"].map(id => document.getElementById(id)!.textContent));
    assert.deepEqual([await strengths(one), await strengths(two)], [["71", "?"], ["?", "53"]]);
    await one.keyboard.press("Enter");
    await two.getByText("Aki is ready").waitFor();
    await two.keyboard.press("Enter");
    await Promise.all([one, two].map(p => p.locator("#battle-actions").waitFor()));
    await one.keyboard.press("Digit1");
    const r = (await one.locator("#orders").boundingBox())!;
    await one.mouse.click(r.x + r.width * 0.3, r.y + r.height * 0.6, { button: "right" });
    assert.equal(await one.textContent("#feedback"), "March ordered");
    await two.keyboard.press("Space");
    await one.locator("#rank").getByText("Paused").waitFor();
    await one.screenshot({ path: dir + "/encounter-battle.png" });
    await one.keyboard.press("Space");
    await two.locator("#rank").getByText("Battle", { exact: true }).waitFor();
    one.once("dialog", d => d.accept());
    await one.keyboard.press("r");
    const limit = setTimeout(() => errors.push("the withdrawal took too long"), 60000);
    assert.equal((await battle).winner, "d");
    clearTimeout(limit);
    await one.locator("#rank").getByText("Defeat").waitFor();
    await two.locator("#rank").getByText("Victory").waitFor();
    await two.screenshot({ path: dir + "/encounter-battle-over.png" });

    // The same pages go on to a melee as allies, one of them reloading on the way.
    const melee = room.play(request([{ ...aki, part: "intruder" }, { ...bun, side: "a", part: "intruder" }],
      { kind: "melee", mission: 5, difficulty: 1, lord: "shogen" }, { step: 1 }));
    await phase(one, "Before the melee");
    assert.ok(await one.locator("#command").isHidden());
    await one.locator("#fight-status").getByText(/The step before/).waitFor();
    await one.keyboard.press("Enter");
    await two.click("#fight-ready");
    await phase(one, "Melee");
    await one.waitForTimeout(1500);
    const standing = await screen(one);
    await one.keyboard.down("ArrowUp");
    await changed(one, standing);
    await one.keyboard.up("ArrowUp");
    await two.reload();
    await phase(two, "Paused");
    await two.keyboard.press("Enter");
    await phase(one, "Melee");
    const seated = await screen(two);
    await two.keyboard.down("ArrowUp");
    await changed(two, seated);
    await two.keyboard.up("ArrowUp");
    await one.screenshot({ path: dir + "/encounter-melee.png" });
    two.once("dialog", d => d.accept());
    await two.click("#fight-resign");
    assert.equal((await melee).winner, null);
    await phase(two, "Nobody won");

    // Only aki fights the duel, with his wound.
    const duel = room.play(request([{ ...aki, part: "fighter", wounded: true }, someone("shogen", "d", ai)],
      { kind: "duel", background: 2, fighters: { aki: { swordsmanship: 64 }, shogen: { swordsmanship: 80 } } }, { step: 2 }));
    await phase(one, "Before the duel");
    await one.keyboard.press("Enter");
    await phase(one, "Duel");
    await two.getByText("You have no part in this fight").waitFor();
    assert.deepEqual([(await state(one)).people.map(p => p.wounds), (await state(two)).people.map(p => p.wounds)], [[1, 0], [null, null]]);
    await one.waitForTimeout(800);
    await one.screenshot({ path: dir + "/encounter-duel.png" });
    await two.screenshot({ path: dir + "/encounter-watcher.png" });
    one.once("dialog", d => d.accept());
    await one.click("#fight-resign");
    assert.equal((await duel).winner, "d");
    await phase(one, "Defeat");
    await phase(two, "Shogen won");
  }
  assert.deepEqual(errors, []);
  console.log("Encounter pages passed" + (lan ? " on the LAN." : ": a battle, a melee and a duel."));
} finally {
  await browser.close();
  await server?.close();
}
process.exit(0);
