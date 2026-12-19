// node --import tsx test/battle-smoke.ts [--large] [--fight] [--compare]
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
const server = await createServer({ logLevel: "error", server: { port: 5199, hmr: false, watch: null } });
await server.listen();
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const errors: string[] = [];
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.on("pageerror", e => { errors.push(e.message); console.error(e.message); });
  const shot = (name: string) => page.screenshot({ path: dir + "/" + (large ? "large" : "skirmish") + "-" + name + ".png" });
  const press = async (code: string) => {
    await page.keyboard.press(code, { delay: 70 });
    await page.waitForTimeout(600);
  };
  const deploy = async (classic = false) => {
    await page.goto(server.resolvedUrls!.local[0] + "?play&career&sound=N&seed=1" + (classic ? "&classic" : ""));
    await page.waitForFunction(() => window.openSamurai?.stats.frames >= 70);
    for (let i = 0; i < (large ? 8 : 7); i++) await press("ArrowDown");
    await press("Enter");
    await page.waitForTimeout(2500);
    await press("Enter"); // difficulty
    await page.waitForTimeout(3200);
    await press("Enter"); // encounter briefing
  };
  // The player's deployment is identical on both fields apart from the
  // extra margins. The enemy chooses its formation based on the new terrain.
  let reference: number[] | undefined;
  if (process.argv.includes("--compare")) {
    await deploy(true);
    await shot("classic");
    // Deployment draws white route previews over the ranks. The first live
    // frame clears those lines and shows the same positions for 17 ticks.
    await page.keyboard.press("Enter", { delay: 70 });
    reference = await page.locator("#screen").evaluate((screen: HTMLCanvasElement) =>
      Array.from(new Uint32Array(screen.getContext("2d")!.getImageData(0, 100, 320, 100).data.buffer)));
  }
  await deploy();
  await page.locator("#deployment").waitFor();
  const setup = await page.evaluate(() => window.openSamurai.battle.current!.setup);
  console.log("Deployment", setup);
  const screenSize = () => page.locator("#screen").evaluate((c: HTMLCanvasElement) => [c.width, c.height]);
  assert.deepEqual(await screenSize(), [640, 400]);
  assert.ok(await page.evaluate(() => {
    const b = window.openSamurai.battle.current!;
    return b.terrain.length === 164 * 104 && b.visible.length === b.terrain.length &&
      b.figures.length > 0 && b.forces.some(u => u.x > 320 && u.y > 200);
  }));
  await shot("setup");
  if (reference) {
    const comparison = await page.evaluate(classic => {
      const units = window.openSamurai.battle["battlefield"]!.units;
      const screen = document.querySelector<HTMLCanvasElement>("#screen")!;
      const [mask, actual] = [units, screen].map(c =>
        new Uint32Array(c.getContext("2d")!.getImageData(160, 250, 320, 100).data.buffer));
      let count = 0, different = 0;
      for (let i = 0; i < mask.length; i++) {
        if (!mask[i]) continue;
        count++;
        if (actual[i] !== classic[i]) different++;
      }
      return { count, different };
    }, reference);
    console.log("Player sprite pixels compared with classic", comparison);
    // Also catch a missing figure or number that would otherwise drop out of the mask.
    assert.equal(comparison.count, large ? 1660 : 805);
    assert.equal(comparison.different, 0);
    // Inspect the same deployment at 2× before any movement.
    const box = (await page.locator("#orders").boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height - 1);
    await page.mouse.wheel(0, -100);
    await page.getByRole("button", { name: "Fit", exact: true }).waitFor();
    await shot("ranks");
    await page.click("#zoom");
  }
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
  // Zoom at the centre, then pan to the southeast corner. The centre of
  // that viewport is (480, 300) in the expanded simulation.
  await page.click("#zoom");
  await move(450, 300);
  await page.mouse.down({ button: "middle" });
  await move(1, 1);
  await page.mouse.up({ button: "middle" });
  await page.keyboard.press("Digit1");
  await move(450, 300);
  await page.mouse.down({ button: "right" });
  await page.mouse.up({ button: "right" });
  await page.waitForFunction(() => {
    const u = window.openSamurai.battle.current!.get(1)!;
    return Math.abs(u.destination.x - 675) < 3 && Math.abs(u.destination.y - 450) < 3;
  });
  await shot("zoom");
  await page.click("#zoom");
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
    // A group order sends ranks in empty sectors only to the front. Give
    // idle ranks fresh individual orders when the lines separate.
    for (let attempt = 0; attempt < 30; attempt++) {
      await page.waitForTimeout(3000);
      const orders = await page.evaluate(({ idle, routed }) => {
        const b = window.openSamurai.battle.current;
        if (!b || b.retreat) return null;
        const blue = b.troops.filter(u => u.side === "A" && u.state !== routed);
        if (!blue.length) return [];
        return b.troops.filter(u => u.side === "B" && u.state === idle).map(u => {
          const target = blue.reduce((a, v) =>
            Math.hypot(u.x - v.x, u.y - v.y) < Math.hypot(u.x - a.x, u.y - a.y) ? v : a);
          return { index: u.index, x: target.x, y: target.y };
        });
      }, { idle: UnitState.Idle, routed: UnitState.Routed });
      if (!orders) break;
      for (const { index, x, y } of orders) {
        await page.keyboard.press("Digit" + index);
        await move(x, y);
        await page.mouse.down({ button: "right" });
        await page.mouse.up({ button: "right" });
      }
    }
  } else await press("r");
  await page.locator("#command").waitFor({ state: "hidden", timeout: fight ? 240000 : 60000 });
  assert.ok(await tuning.isHidden());
  assert.deepEqual(await screenSize(), [320, 200]);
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
