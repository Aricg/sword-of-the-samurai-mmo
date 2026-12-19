// node --import tsx test/enemy-observe.ts [--seeds 1,2,3] [--type N] [--scenario file.json] [--large] [--native]
// --support runs a bounded seed 1 regression with the general and native AI.
// --type sets the battle type (?battletype=N): 1 or 2 make red attack and blue defend, without a castle.
// Plays real encounters without player orders (red keeps its native route) and
// reports what blue's general did and the melee terrain under both sides.
// Each seed (?seed=N) repeats the same map and deployment: it plays once with
// the enemy AI and once with &nativeai (only the latter with --native).
// A scenario (model.ts Scenario) is applied at the first live step of both.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { chromium } from "playwright-core";
import { createServer } from "vite";
import { OrderCode, UnitState } from "../src/battle/native.ts";
import type { Scenario } from "../src/battle/model.ts";
import type { BattleView } from "../src/battle/view.ts";

declare global {
  interface Window { openSamurai: { battle: BattleView; stats: { frames: number; quit: number | null } } }
}
const arg = (name: string) => { const i = process.argv.indexOf(name); return i < 0 ? undefined : process.argv[i + 1]; };
const support = process.argv.includes("--support");
const relief: Scenario = {
  terrain: [{ x: 0, y: 0, w: 640, h: 400, code: 0 }],
  remove: [2],
  units: [
    { index: 1, x: 160, y: 160, facing: -90 },
    { index: 3, x: 160, y: 108, facing: 90 },
    { index: 4, x: 160, y: 28, facing: 90 },
  ],
};
const seeds = support ? [1] : (arg("--seeds") ?? "1,2,3").split(",").map(Number);
const scenario = support ? relief : arg("--scenario") ? JSON.parse(readFileSync(arg("--scenario")!, "utf8")) : undefined;
const type = support ? "1" : arg("--type");
const large = !support && process.argv.includes("--large"), nativeOnly = !support && process.argv.includes("--native");
const plays = seeds.flatMap(seed => (nativeOnly ? [true] : [false, true]).map(native => ({ seed, native })));
const server = await createServer({ logLevel: "error", server: { port: 5198, hmr: false } });
await server.listen();
const browser = await chromium.launch({ channel: "chrome", headless: true });
type Sample = { tick: number; melee: { index: number; side: string; terrainMod: number; men: number }[] };
try {
  for (const [run, { seed, native }] of plays.entries()) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    page.on("pageerror", e => console.error("page error:", e.message));
    const press = async (code: string) => {
      await page.keyboard.press(code, { delay: 70 });
      await page.waitForTimeout(430);
    };
    await page.goto(server.resolvedUrls!.local[0] + "?play&career&sound=N&seed=" + seed + (type ? "&battletype=" + type : "") + (native ? "&nativeai" : ""));
    await page.waitForFunction(() => window.openSamurai?.stats.frames >= 70);
    await page.evaluate(s => { window.openSamurai.battle.scenario = s; }, scenario);
    for (let i = 0; i < (large ? 8 : 7); i++) await press("ArrowDown");
    await press("Enter");
    await page.waitForTimeout(2500);
    await press("Enter");
    await page.waitForTimeout(3200);
    await press("Enter");
    if (!await page.locator("#deployment").waitFor({ timeout: 20000 }).then(() => true, () => false)) {
      mkdirSync("test/generated/shots", { recursive: true });
      await page.screenshot({ path: `test/generated/shots/observe-${run + 1}-no-deployment.png` });
      console.log(`\nRun ${run + 1}: no deployment screen (screenshot saved)`);
      if (support) assert.fail("No deployment for support scenario");
      await page.close();
      continue;
    }
    await page.click('[data-key="Enter"]');
    await page.waitForFunction(() => window.openSamurai.battle.current!.tick >= 2);
    if (support) {
      await page.waitForFunction(() => window.openSamurai.battle.current!.tick >= 32);
      const result = await page.evaluate(() => {
        const b = window.openSamurai.battle.current!;
        const helper = b.forces.find(f => f.index === 4)!;
        const ally = b.get(3)!;
        return { y: helper.y, state: helper.state, isolation: b.field.exposure(ally.id).isolation,
          exposure: ally.exposure, morale: ally.effective, orders: b.general?.log.map(o => [o.index, o.action]) ?? [] };
      });
      console.log(native ? "Native" : "Support", result);
      assert.deepEqual(result.orders, native ? [] : [[4, OrderCode.MarchKeepingFacing], [4, OrderCode.Hold]]);
      assert.equal(result.state, UnitState.Defending);
      assert.equal(result.y, native ? 28 : 64);
      assert.ok(native ? result.isolation > 30 && result.exposure > 40 : result.isolation < 17 && result.exposure < 26);
      await page.close();
      continue;
    }
    const deployed = await page.evaluate(() => window.openSamurai.battle.current!.forces
      .map(f => `${f.side}${f.index}:${f.kind}/${f.state}@${Math.round(f.x)},${Math.round(f.y)}`).join(" "));
    const setup = await page.evaluate(() => window.openSamurai.battle.current!.setup);
    const defending = setup.enemyFormation < 3;
    // Sample every unit in melee, hidden blue included, until the battle ends.
    await page.evaluate(meleeState => {
      const w = window as any;
      w.samples = [];
      w.final = null;
      const timer = setInterval(() => {
        const b = window.openSamurai.battle.current;
        if (!b) return clearInterval(timer);
        const ground: Record<number, number> = {};
        b.terrain.forEach(t => ground[t] = (ground[t] ?? 0) + 1);
        w.final = { tick: b.tick, log: b.general?.log ?? [], notes: b.general?.notes ?? [], ground,
          men: b.forces.map(f => [f.index, f.side, f.kind, f.state, f.men]) };
        const melee = b.forces.filter(f => f.state === meleeState)
          .map(({ index, side, terrainMod, men }) => ({ index, side, terrainMod, men }));
        if (melee.length && w.samples.at(-1)?.tick !== b.tick) w.samples.push({ tick: b.tick, melee });
      }, 100);
    }, UnitState.Melee);
    const ended = await page.locator("#command").waitFor({ state: "hidden", timeout: 300000 }).then(() => true, () => false);
    const { samples, final } = await page.evaluate(() => ({ samples: (window as any).samples as Sample[], final: (window as any).final }));
    if (!final) {
      console.log(`\nRun ${run + 1}: no battle state recorded`);
      await page.close();
      continue;
    }
    // Average melee terrain modifier per side over every sampled unit-step in melee.
    const mean = (side: string) => {
      const v = samples.flatMap(s => s.melee.filter(m => m.side === side).map(m => m.terrainMod));
      return v.length ? (v.reduce((a, b) => a + b, 0) / v.length).toFixed(1) + " over " + v.length : "none";
    };
    const men = (side: string) => final.men.filter((m: any[]) => m[1] === side).reduce((a: number, m: any[]) => a + m[4], 0);
    console.log(`\nRun ${run + 1}, seed ${seed}: ${native ? "native AI" : "enemy AI"}, blue ${defending ? "defending" : "attacking"}` +
      ` (type ${setup.type}, formation ${setup.enemyFormation}), ${ended ? "ended" : "timed out"} at tick ${final.tick}`);
    console.log("  ground cells:", JSON.stringify(final.ground));
    console.log("  deployed (side index:kind/state@x,y):", deployed);
    for (const n of final.notes) console.log("  " + n);
    for (const d of final.log) console.log(`  t${d.tick} blue ${d.index} action ${d.action}: ${d.reason}`);
    console.log(`  melee terrain: blue ${mean("A")}, red ${mean("B")}; men left: blue ${men("A")}, red ${men("B")}`);
    await page.close();
  }
} finally {
  await browser.close();
  await server.close();
}
