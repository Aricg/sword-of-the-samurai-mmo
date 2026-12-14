// node --import tsx test/battle-smoke.ts [--large] [--fight]
// Fresh profile, real game files and WASM. No test placement or simulated keys inside the game.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright-core";
import { createServer } from "vite";
import { UnitKind, UnitState } from "../src/battle/native.ts";
import type { BattleView } from "../src/battle/view.ts";

declare global {
  interface Window { openSamurai: { battle: BattleView; stats: { frames: number; quit: number | null } } }
}
const large = process.argv.includes("--large"), fight = process.argv.includes("--fight");
const dir = "test/generated/shots";
mkdirSync(dir, { recursive: true });
const server = await createServer({ logLevel: "error", server: { port: 5199, hmr: false } });
await server.listen();
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const errors: string[] = [];
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.on("pageerror", e => { errors.push(e.message); console.error(e.message); });
  const shot = (name: string) => page.screenshot({ path: dir + "/" + (large ? "large" : "skirmish") + "-" + name + ".png" });
  const press = async (code: string) => {
    await page.keyboard.press(code, { delay: 70 });
    await page.waitForTimeout(430);
  };
  await page.goto(server.resolvedUrls!.local[0] + "?play&career&sound=N");
  await page.waitForFunction(() => window.openSamurai?.stats.frames >= 70);
  for (let i = 0; i < (large ? 8 : 7); i++) await press("ArrowDown");
  await press("Enter");
  await page.waitForTimeout(2500);
  await press("Enter"); // difficulty
  await page.waitForTimeout(3200);
  await press("Enter"); // encounter briefing
  await page.locator("#deployment").waitFor();
  const setup = await page.evaluate(() => window.openSamurai.battle.current!.setup);
  console.log("Deployment", setup);
  await shot("setup");
  const tuning = page.locator("#tuning");
  assert.equal(await tuning.getByRole("slider").count(), 9);
  const isolation = tuning.getByRole("slider", { name: "Isolation threshold" });
  await isolation.press("ArrowRight");
  assert.equal(await isolation.inputValue(), "25");
  assert.equal(await page.evaluate(() => window.openSamurai.battle.current!.general!.tuning.minIsolation), 25);
  await tuning.getByRole("button", { name: "Reset defaults" }).click();
  assert.equal(await isolation.inputValue(), "24");
  assert.equal(await page.evaluate(() => window.openSamurai.battle.current!.setup.mirror), setup.mirror);
  await page.click('[data-key="ArrowUp"]');
  await page.waitForFunction(f => window.openSamurai.battle.current!.setup.formation !== f, setup.formation);
  await page.click('[data-key="ArrowLeft"]');
  await page.waitForFunction(m => window.openSamurai.battle.current!.setup.mirror !== m, setup.mirror);
  await page.click('[data-key="Enter"]');
  await page.waitForFunction(() => window.openSamurai.battle.current!.tick >= 3);
  assert.ok(await tuning.isVisible());
  const bounds = (await page.locator("#orders").boundingBox())!;
  const move = (x: number, y: number) => page.mouse.move(bounds.x + x * bounds.width / 900, bounds.y + y * bounds.height / 600);
  await move(5, 301);
  await page.mouse.down();
  await move(895, 599);
  await page.mouse.up();
  assert.ok(await page.locator('#roster [aria-pressed="true"]').count() >= 2);
  await press("s");
  // Both minus keys should move ranks sideways without turning them.
  for (const [key, x] of [["Minus", 730], ["NumpadSubtract", 170]] as const) {
    await move(x, 410);
    const before = await page.evaluate(() => window.openSamurai.battle.current!.members());
    await page.keyboard.press(key);
    assert.equal(await page.locator("#feedback").textContent(), "Strafe ordered");
    const tick = await page.evaluate(() => window.openSamurai.battle.current!.tick);
    await page.waitForFunction(t => window.openSamurai.battle.current!.tick >= t + 3, tick);
    const after = await page.evaluate(() => window.openSamurai.battle.current!.members());
    assert.ok(after.some(u => {
      const start = before.find(v => v.index === u.index)!;
      return u.state === UnitState.Moving && u.facing === start.facing && (u.x - start.x) * (x - 450) > 0;
    }), key + " moved a rank without turning");
  }
  await press("s");
  await move(460, 345);
  await page.mouse.click(bounds.x + bounds.width * .51, bounds.y + bounds.height * .575, { button: "right" });
  await page.waitForFunction(moving => window.openSamurai.battle.current!.members().some(u => u.state === moving), UnitState.Moving);
  await shot("move");
  await press("f");
  // The native program applies F after drawing. Allow two more drawing
  // passes, then check the actual pivot and destination in the wasm records.
  const afterF = await page.evaluate(() => window.openSamurai.battle.current!.tick);
  await page.waitForFunction(t => window.openSamurai.battle.current!.tick >= t + 2, afterF);
  const pivots = await page.evaluate(({ UnitKind, UnitState }) => window.openSamurai.battle.current!.members()
    .filter(u => u.group && u.kind <= UnitKind.Cavalry && [UnitState.Idle, UnitState.Moving].includes(u.state))
    .map(u => ({ index: u.index, x: u.x, y: u.y, destination: u.destination })), { UnitKind, UnitState });
  assert.ok(pivots.length);
  for (const u of pivots) assert.deepEqual(u.destination, { x: u.x, y: u.y });
  await shot("face");
  await press("Escape");
  assert.equal(await page.locator('#roster [aria-pressed="true"]').count(), 0);
  // 1-9 pick that red unit (Shift adds), 0 the one nearest the pointer, without the game's halt
  const [first, second] = await page.evaluate(() => window.openSamurai.battle.current!.troops
    .filter(u => u.side === "B" && u.index <= 9).map(u => u.index));
  const picked = () => page.evaluate(() => [...window.openSamurai.battle.current!.selected].sort((a, b) => a - b));
  await press("Digit" + first);
  assert.deepEqual(await picked(), [first]);
  await press("Shift+Digit" + second);
  assert.deepEqual(await picked(), [first, second]);
  const near = await page.evaluate(i => window.openSamurai.battle.current!.get(i)!, second);
  await move(near.x, near.y);
  await press("Digit0");
  assert.deepEqual(await picked(), [second]);
  assert.notEqual((await page.evaluate(i => window.openSamurai.battle.current!.get(i)!, second)).state, UnitState.Selected);
  await press("Escape");
  await page.locator("#roster button").first().dblclick();
  assert.ok(await page.locator('#roster [aria-pressed="true"]').count() >= 2);
  await page.waitForFunction(() => window.openSamurai.battle.current!.troops.some(u => u.side === "A"));
  const enemy = await page.evaluate(() => window.openSamurai.battle.current!.troops.find(u => u.side === "A")!);
  await move(enemy.x, enemy.y);
  await page.mouse.down({ button: "right" });
  await page.mouse.up({ button: "right" });
  await page.waitForFunction(states => window.openSamurai.battle.current!.members().some(u => states.includes(u.state)),
    [UnitState.Charging, UnitState.Shooting]);
  await shot("attack");
  console.log("Orders and morale", await page.evaluate(() => window.openSamurai.battle.current!.troops.map(
    u => [u.index, u.state, u.targetId, u.morale, u.modifier, u.effective])));
  if (fight) {
    await page.waitForFunction(melee => window.openSamurai.battle.current?.troops
      .some(u => u.side === "B" && u.state === melee), UnitState.Melee, { timeout: 150000 });
    await shot("contact");
    console.log("Native melee reached.");
    // Record each observed rout and the strongest rout shock per side.
    await page.evaluate(routedState => {
      const log: { routs: string[]; worst: Record<string, number> } = { routs: [], worst: { A: 0, B: 0 } };
      const routed = new Set<number>();
      (window as any).routLog = log;
      const timer = setInterval(() => {
        const b = window.openSamurai.battle.current;
        if (!b) return clearInterval(timer);
        for (const u of b.troops) {
          if (u.state === routedState && !routed.has(u.index)) { routed.add(u.index); log.routs.push(u.side + u.index + "@" + b.tick); }
          log.worst[u.side] = Math.min(log.worst[u.side], u.shock);
        }
      }, 100);
    }, UnitState.Routed);
  } else await press("r");
  await page.locator("#command").waitFor({ state: "hidden", timeout: fight ? 240000 : 60000 });
  assert.ok(await tuning.isHidden());
  if (fight) console.log("Routs and worst shock", JSON.stringify(await page.evaluate(() => (window as any).routLog)));
  await page.waitForTimeout(3000);
  await shot("result");
  assert.equal(await page.evaluate(() => window.openSamurai.stats.quit), null);
  assert.deepEqual(errors, []);
  console.log("Battle returned to the game.");
} finally {
  await browser.close();
  await server.close();
}
