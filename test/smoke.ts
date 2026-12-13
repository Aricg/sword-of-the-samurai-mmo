// A smoke test in a real browser (headless Google Chrome, through playwright-core): the page served by Vite with the
// game's folder (./OpenSamurai-data, or --game DIR, as npm run dev), Play, then a script of waits, key presses and
// screenshots of the game's canvas. --picker: the folder through the page's folder picker instead. The game starts
// at Career Choices; --intro: with the credits first (and --title the title sequence before them).
//
//   node --import tsx test/smoke.ts [--game DIR] [--picker] [--out DIR] [--headed] [--sound A|T|I|N] [--intro]
//     [--title] [SCRIPT...]
//
// SCRIPT: wait:MS  press:CODE (a KeyboardEvent.code, with Alt+/Shift+ before it)  shot:NAME  frames:N (wait for N
// frames in all). Default: wait:4000 shot:start. Needs `npm run wasm` first. Prints the console's warnings and errors.
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright-core";
import { createServer } from "vite";

const args = process.argv.slice(2);
const opt = (name: string, def: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args.splice(i, 2)[1] : def;
};
const flag = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? (args.splice(i, 1), true) : false;
};
const game = resolve(opt("--game", "OpenSamurai-data"));
const out = resolve(opt("--out", "test/generated/shots"));
const sound = opt("--sound", "N");
const headed = flag("--headed"), title = flag("--title"), intro = flag("--intro") || title, picker = flag("--picker");
process.env.OPENSAMURAI_GAME = picker ? "none" : game;
const script = args.length ? args : ["wait:4000", "shot:start"];
mkdirSync(out, { recursive: true });

const server = await createServer({ logLevel: "error", server: { port: 5199 } });
await server.listen();
const url = server.resolvedUrls!.local[0];
const browser = await chromium.launch({ channel: "chrome", headless: !headed,
  args: ["--autoplay-policy=no-user-gesture-required"] });
let failed = false;
try {
  const page = await browser.newPage({ viewport: { width: 1040, height: 800 } });
  page.on("console", (m) => {
    if (m.type() === "error" || m.type() === "warning") console.log(`[${m.type()}] ${m.text()}`);
  });
  page.on("pageerror", (e) => ((failed = true), console.log(`[pageerror] ${e.message}`)));
  await page.goto(intro ? url : `${url}?career`);
  await page.waitForFunction(() => document.getElementById("status")!.textContent !== "Loading…");
  if (picker) await page.setInputFiles("#picker", game);
  await page.waitForFunction(() => !(document.getElementById("play") as HTMLButtonElement).disabled);
  console.log(await page.locator("#status").textContent());
  await page.selectOption("#sound", sound);
  await page.locator("#no-title").setChecked(!title);
  await page.click("#play");
  const stats = () => page.evaluate(() => (globalThis as any).openSamurai.stats as { frames: number; quit: number | null; samples: number; loudSamples: number });
  for (const step of script) {
    const [kind, value] = [step.slice(0, step.indexOf(":")), step.slice(step.indexOf(":") + 1)];
    if (kind === "wait") await page.waitForTimeout(Number(value));
    else if (kind === "frames") await page.waitForFunction((n) => (globalThis as any).openSamurai.stats.frames >= n, Number(value), { timeout: 120000 });
    else if (kind === "press") await page.keyboard.press(value, { delay: 80 });
    else if (kind === "shot") {
      const s = await stats();
      if (s.quit !== null) {
        console.log(`the game ended (${s.quit}) before shot:${value}`);
        failed = true;
        break;
      }
      await page.locator("#screen").screenshot({ path: `${out}/${value}.png` });
      console.log(`shot:${value} at frame ${s.frames} -> ${out}/${value}.png`);
    } else throw new Error(`no step ${step}`);
  }
  const s = await stats();
  console.log(`frames: ${s.frames}, quit: ${s.quit}, sound samples: ${s.samples} (${s.loudSamples} not silent)`);
  if (!s.frames) failed = true;
} finally {
  await browser.close();
  await server.close();
}
process.exit(failed ? 1 : 0);
