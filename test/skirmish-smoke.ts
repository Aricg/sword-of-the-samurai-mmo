// Two tabs in one real browser profile, connected through the production worker.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium, type Page } from "playwright-core";
import { createServer, preview } from "vite";
import { UnitState } from "../src/battle/native.ts";
import type { Side } from "../src/battle/model.ts";

const dir = "test/generated/shots";
mkdirSync(dir, { recursive: true });
const built = process.argv.includes("--built");
const server = built
  ? await preview({ logLevel: "error", preview: { port: 5198 } })
  : await (await createServer({ logLevel: "error", server: { port: 5198, hmr: false, watch: null } })).listen();
const browser = await chromium.launch({ channel: "chrome", headless: true,
  ignoreDefaultArgs: ["--disable-background-timer-throttling", "--disable-renderer-backgrounding"] });
try {
  const errors: string[] = [];
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  context.setDefaultTimeout(8000);
  context.on("weberror", e => errors.push(e.error().message));
  const red = await context.newPage();
  const url = server.resolvedUrls!.local[0];
  await red.goto(url + "?skirmish&seed=1");
  if (built) {
    await red.waitForFunction(() => !!window.openSamurai);
    await red.setInputFiles("#picker", "OpenSamurai-data");
  }
  const openOther = async () => {
    await red.locator("#open-opponent:visible, #ended:visible").waitFor();
    assert.ok(await red.locator("#open-opponent").isVisible(), await red.innerText("body"));
    const tab = context.waitForEvent("page");
    await red.click("#open-opponent");
    const p = await tab;
    await p.locator("#phase").getByText("Blue army").waitFor();
    return p;
  };
  let blue = await openOther();
  const frame = (p: Page) => p.evaluate(() => window.openSamurai.battle.current!.snapshot());
  const selected = (p: Page) => p.evaluate(() => window.openSamurai.battle.current!.members().map(u => u.index));
  const advance = (p: Page, t: number) => p.waitForFunction(t => window.openSamurai.battle.current!.tick >= t, t);
  const click = async (p: Page, x: number, y: number, button: "left" | "right") => {
    const r = (await p.locator("#orders").boundingBox())!;
    await p.mouse.click(r.x + x / 900 * r.width, r.y + y / 600 * r.height, { button });
  };
  const checkSide = async (p: Page, side: Side) => {
    const { troops, figures } = await frame(p);
    const own = troops.filter(u => u.side === side);
    assert.ok(own.length > 1);
    assert.equal(await p.locator("#roster button").count(), own.length);
    assert.ok(await p.locator("#tuning").isHidden());
    const numbers = [...figures].filter((slot, i) => i % 3 === 2 && slot >= 96);
    assert.deepEqual(numbers, own.map(u => u.number + 96));
    assert.equal(await p.evaluate(() => window.openSamurai.battle.current!.side), side);
  };
  await checkSide(red, "B");
  await checkSide(blue, "A");
  assert.deepEqual((await frame(red)).terrain, (await frame(blue)).terrain);
  assert.equal(await red.textContent("#red-men"), await blue.textContent("#blue-men"));
  const extra = await context.newPage();
  await extra.goto(red.url());
  await extra.locator("#ended").waitFor();
  assert.match(await extra.innerText("#ended"), /already open/);
  await extra.close();
  await blue.keyboard.press("ArrowUp");
  await red.waitForFunction(() => window.openSamurai.battle.current!.setup.enemyFormation === 1);
  assert.equal((await frame(red)).setup.formation, 0);
  await blue.keyboard.press("ArrowDown");
  await red.click('[data-key="ArrowLeft"]');
  await blue.waitForFunction(() => window.openSamurai.battle.current!.setup.mirror === 1);
  assert.equal((await frame(blue)).setup.enemyMirror, 0);
  await red.click('[data-key="ArrowLeft"]');
  await red.click("#begin");
  await blue.getByText("Red is ready").waitFor();
  assert.equal((await frame(blue)).live, false);
  await blue.keyboard.press("Enter");
  await advance(blue, 3);
  await blue.keyboard.press("Space");
  await red.getByText("Skirmish · Paused").waitFor();
  const initial = await frame(red);
  const r = initial.troops.find(u => u.side === "B" && u.number === 1)!;
  const b = initial.troops.find(u => u.side === "A" && u.number === 1)!;
  await click(red, b.x, b.y, "left");
  await click(blue, r.x, r.y, "left");
  assert.deepEqual(await selected(red), []);
  assert.deepEqual(await selected(blue), []);
  await red.keyboard.press("Digit1");
  await click(blue, b.x, b.y, "left");
  assert.deepEqual(await selected(red), [r.index]);
  assert.deepEqual(await selected(blue), [b.index]);
  await click(red, 280, 351, "right");
  await click(blue, 285, 245, "right");
  await blue.waitForFunction(() => window.openSamurai.battle.current!.orders.size === 1);
  assert.equal((await frame(blue)).tick, initial.tick);
  await red.click("#pause");
  await advance(red, initial.tick + 12);
  await blue.click("#pause");
  await red.getByText("Skirmish · Paused").waitFor();
  const after = await frame(red);
  const units = (f: typeof after) => f.troops.map(u => [u.index, u.x, u.y, u.state, u.men, u.destination]);
  assert.deepEqual(units(after), units(await frame(blue)));
  for (const [u, x, y] of [[r, 280, 351], [b, 285, 245]] as const) {
    const moved = after.troops.find(v => v.index === u.index)!;
    assert.equal(moved.state, UnitState.Moving);
    assert.ok(Math.abs(moved.destination.x - x) < 2 && Math.abs(moved.destination.y - y) < 2);
    assert.ok(moved.x !== u.x || moved.y !== u.y);
  }
  await red.screenshot({ path: dir + "/multiplayer-red.png" });
  await blue.screenshot({ path: dir + "/multiplayer-blue.png" });
  await blue.keyboard.press("s");
  await red.click("#pause");
  await advance(blue, after.tick + 3);
  assert.equal((await frame(blue)).troops.find(v => v.index === b.index)!.state, UnitState.Idle);
  await blue.close();
  await red.locator("#open-opponent").waitFor();
  const frozen = (await frame(red)).tick;
  await red.waitForTimeout(600);
  assert.equal((await frame(red)).tick, frozen);
  blue = await openOther();
  await advance(blue, frozen + 2);
  await blue.reload();
  await blue.locator("#battle-actions").waitFor();
  await advance(blue, frozen + 4);
  await blue.keyboard.press("Digit1");
  await red.keyboard.press("Space");
  await blue.getByText("Skirmish · Paused").waitFor();
  const beforeAttack = await frame(red);
  for (const [p, target] of [[red, b], [blue, r]] as const) {
    const u = beforeAttack.troops.find(v => v.index === target.index)!;
    await click(p, u.x, u.y, "right");
    assert.equal(await p.textContent("#feedback"), "Attack ordered");
  }
  await blue.click("#pause");
  await advance(red, beforeAttack.tick + 3);
  for (const [u, target] of [[r, b], [b, r]]) {
    const attacking = (await frame(red)).troops.find(v => v.index === u.index)!;
    assert.equal(attacking.targetId, target.index);
    assert.equal(attacking.state, UnitState.Charging);
  }
  blue.once("dialog", d => d.accept());
  await blue.getByRole("button", { name: "Resign" }).click();
  await red.getByText("Skirmish · Victory").waitFor();
  await blue.getByText("Skirmish · Defeat").waitFor();
  await red.click("#zoom");
  await red.click("#rematch");
  await blue.click("#rematch");
  await red.locator("#deployment").waitFor();
  await blue.locator("#deployment").waitFor();
  assert.equal((await frame(blue)).tick, 0);
  assert.equal(await red.textContent("#zoom"), "2× zoom");
  assert.notDeepEqual((await frame(red)).terrain, initial.terrain);
  assert.deepEqual(errors, []);
  console.log("Two-tab skirmish passed: seats, deployment, pause, movement, stop, reconnect, attack, result and rematch.");
} finally {
  await browser.close();
  await server.close();
}
