// A duel and a melee in two pages. Default: local tabs on the dev server; --built: vite preview; --lan RED_DUEL_URL: two
// isolated profiles on a running LAN server.
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdirSync } from "node:fs";
import { chromium, type Page } from "playwright-core";
import { createServer, preview } from "vite";
import WebSocket from "ws";
import { Control, playPath, screenBytes, type FightState } from "../src/fight/protocol.ts";

const dir = "test/generated/shots";
mkdirSync(dir, { recursive: true });
const built = process.argv.includes("--built");
const lan = process.argv.includes("--lan") ? new URL(process.argv[process.argv.indexOf("--lan") + 1]) : undefined;
const server = lan ? undefined : built
  ? await preview({ logLevel: "error", preview: { port: 5197 } })
  : await (await createServer({ logLevel: "error", server: { port: 5197, hmr: false, watch: null } })).listen();
const browser = await chromium.launch({ channel: "chrome", headless: true });
const base = lan?.origin ?? new URL(server!.resolvedUrls!.local[0]).origin;

// A bare connection: what the server answers to raw messages.
async function raw() {
  const socket = new WebSocket(base.replace("http", "ws") + playPath, { origin: base });
  const states: FightState[] = [], errors: string[] = [], screens: number[] = [];
  socket.on("message", (data: Buffer, binary) => {
    if (binary) {
      assert.ok(screens.length ? data.length <= screenBytes : data.length === screenBytes);
      screens.push(performance.now());
      return;
    }
    const message = JSON.parse(data.toString());
    if (message.type === "error") errors.push(message.message);
    else states.push(message);
  });
  await once(socket, "open");
  let seq = 0;
  return {
    socket, states, errors, screens,
    join: (side?: "A" | "B") => socket.send(JSON.stringify({ type: "join", mode: "duel", side })),
    send(message: object) {
      const { encounter, round } = states.at(-1)!;
      socket.send(JSON.stringify({ encounter, round, seq: ++seq, ...message }));
    },
    async until(test: () => unknown, what: string) {
      const limit = performance.now() + 8000;
      while (!test()) {
        assert.ok(performance.now() < limit, "timed out: " + what + " " + JSON.stringify([states.at(-1), errors]));
        await new Promise(r => setTimeout(r, 5));
      }
    },
  };
}

try {
  // The connection by itself: validation, stale messages, and how long a key takes to show.
  const a = await raw(), b = await raw();
  a.join();
  await a.until(() => a.states.length, "red's seat");
  assert.equal(a.states[0].side, "B");
  b.join();
  await b.until(() => b.states.length, "blue's seat");
  assert.equal(b.states[0].side, "A");
  a.send({ type: "ready", round: 7 });
  a.send({ type: "ready", encounter: "another" });
  a.send({ type: "ready" });
  b.send({ type: "ready" });
  await a.until(() => a.states.at(-1)!.phase === "fight" && a.screens.length, "the fight");
  await new Promise(r => setTimeout(r, 1500));
  const bytes = (a.socket as unknown as { _socket: { bytesRead: number } })._socket, read = bytes.bytesRead;
  const from = performance.now(), delays: number[] = [];
  for (let i = 0; i < 20; i++) {
    const at = performance.now(), n = a.screens.length;
    a.send({ type: "controls", held: i % 2 ? 0 : i % 4 ? Control.Right : Control.Left, tapped: 0 });
    await a.until(() => a.screens.length > n, "a screen after a key");
    delays.push(a.screens[n] - at);
    await new Promise(r => setTimeout(r, 120 + i * 7 % 60));
  }
  delays.sort((x, y) => x - y);
  console.log("Key to screen: median %d ms, worst %d ms. Download: %d KB/s a player while moving.", Math.round(delays[10]),
    Math.round(delays[19]), Math.round((bytes.bytesRead - read) / 1024 / ((performance.now() - from) / 1000)));
  b.send({ type: "controls", held: 64, tapped: 0 });
  await once(b.socket, "close");
  await a.until(() => a.states.at(-1)!.paused && !a.states.at(-1)!.connected, "a pause after a lost seat");
  a.socket.close();
  await once(a.socket, "close");

  const errors: string[] = [];
  const profile = async () => {
    const c = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    c.setDefaultTimeout(8000);
    c.on("weberror", e => errors.push(e.error().message));
    return c;
  };
  const context = await profile(), guest = lan ? await profile() : context;
  const red = await context.newPage();
  await red.goto(lan?.href ?? base + "/?duel");
  await red.locator("#fight-title").getByText("Red fighter").waitFor();
  const openOther = async () => {
    if (lan) {
      const p = await guest.newPage();
      await p.goto((await red.getAttribute("#fight-invite", "href"))!);
      return p;
    }
    const tab = context.waitForEvent("page");
    await red.click("#fight-invite");
    return tab;
  };
  let blue = await openOther();
  await blue.locator("#fight-title").getByText("Blue fighter").waitFor();
  const phase = (p: Page, text: string) => p.locator("#fight-phase").getByText(text, { exact: true }).waitFor();
  const state = (p: Page) => p.evaluate(() => (window.openSamurai as unknown as { fight(): FightState }).fight());
  const screen = (p: Page) => p.evaluate(() => (document.getElementById("screen") as HTMLCanvasElement).toDataURL());
  const pause = (ms: number) => new Promise(r => setTimeout(r, ms));
  const hold = async (p: Page, keys: string[], ms: number) => {
    for (const key of keys) await p.keyboard.down(key);
    await pause(ms);
    for (const key of keys) await p.keyboard.up(key);
  };

  await blue.click("#fight-options button");
  await red.getByText("Arena: Musashi vs Kojiro").waitFor();
  await red.click("#fight-options button");
  await red.click("#fight-ready");
  await blue.getByText("Red is ready").waitFor();
  await blue.keyboard.press("Enter");
  await phase(red, "Duel");
  await pause(800);
  const before = await screen(red);
  await red.screenshot({ path: dir + "/duel-red.png" });
  await hold(blue, ["ArrowDown"], 900);
  await pause(400);
  assert.notEqual(await screen(red), before);
  assert.equal(await screen(red), await screen(blue));

  // Blue leaves with a key held: the fight waits, and goes on without that key.
  await hold(red, ["ArrowUp"], 400);
  await blue.keyboard.down("ArrowLeft");
  await pause(150);
  await blue.close();
  await phase(red, "Paused");
  await pause(300);
  const frozen = await screen(red);
  await pause(700);
  assert.equal(await screen(red), frozen);
  blue = await openOther();
  await phase(blue, "Paused");
  await blue.waitForFunction(old => (document.getElementById("screen") as HTMLCanvasElement).toDataURL() === old, frozen);
  await red.keyboard.press("Enter");
  await phase(blue, "Duel");

  // Red cuts until blue, who never guards, has fallen.
  const limit = Date.now() + 45000;
  while ((await state(red)).phase === "fight") {
    assert.ok(Date.now() < limit, "nobody fell: " + JSON.stringify(await state(red)));
    await hold(red, ["ArrowUp"], 350);
    await hold(red, ["Space", "ArrowUp"], 500);
    await pause(250);
  }
  await phase(red, "Victory");
  await phase(blue, "Defeat");
  await pause(700);
  const { result, wounds } = await state(blue);
  assert.deepEqual([result, wounds], [{ winner: "B", how: "fell" }, [0, 4]]);
  assert.equal(await screen(red), await screen(blue));
  await blue.screenshot({ path: dir + "/duel-blue.png" });

  await red.click("#fight-options button");
  await red.keyboard.press("Enter");
  await blue.getByText("Red is ready").waitFor();
  await blue.click("#fight-ready");
  await phase(blue, "Duel");
  assert.deepEqual([(await state(red)).round, (await state(red)).wounds], [2, [0, 0]]);
  await pause(800);
  await red.screenshot({ path: dir + "/duel-arena.png" });
  blue.once("dialog", d => d.accept());
  await blue.click("#fight-resign");
  await phase(red, "Victory");

  // Two allies in a melee: each his own samurai, his own screen and his own colour.
  await Promise.all([red.close(), blue.close()]);
  const meleeUrl = new URL(lan?.href ?? base + "/");
  meleeUrl.search = "?melee=red";
  const one = await context.newPage();
  await one.goto(meleeUrl.href);
  await one.locator("#fight-title").getByText("Red samurai").waitFor();
  const url = (await one.getAttribute("#fight-invite", "href"))!, two = await guest.newPage();
  await two.goto(url);
  await two.locator("#fight-title").getByText("Blue samurai").waitFor();
  const option = (name: string) => one.locator("#fight-options button", { hasText: name });
  const begin = async () => {
    await one.click("#fight-ready");
    await two.getByText("Red is ready").waitFor();
    await two.click("#fight-ready");
    await phase(two, "Melee");
    await pause(700);
  };
  await begin();
  await one.screenshot({ path: dir + "/melee-together.png" });
  await hold(one, ["ArrowUp"], 500);
  await one.locator("#fight-resign").waitFor();
  one.once("dialog", d => d.accept());
  await one.click("#fight-resign");
  await phase(two, "Defeat");
  assert.equal((await state(two)).result!.winner, "nobody");

  // Two enemies: the owner seated in his castle, the intruder at its door, neither told how the other does.
  await option("Play").click();
  await two.getByText("Play: Against each other").waitFor();
  await begin();
  const [intruder, owner] = [await state(one), await state(two)];
  assert.deepEqual([intruder.role, owner.role, intruder.wounds[1], owner.wounds[0]], [0, 1, null, null]);
  const shownBy = performance.now() + 8000, begun = performance.now();
  while (await screen(one) === await screen(two)) {
    assert.ok(performance.now() < shownBy, "both see the same");
    await pause(50);
  }
  console.log("The two enemies' first screens came %d ms after the start.", Math.round(performance.now() - begun + 700));
  await one.screenshot({ path: dir + "/melee-intruder.png" });
  await two.screenshot({ path: dir + "/melee-owner.png" });
  await two.close();
  await phase(one, "Paused");
  const back = await guest.newPage();
  await back.goto(url);
  await phase(back, "Paused");
  await back.locator("#fight-title").getByText("Blue owner").waitFor();
  await back.keyboard.press("Enter");
  await phase(back, "Melee");
  const sitting = await screen(back);
  await hold(back, ["ArrowDown"], 900);
  await hold(back, ["ArrowRight"], 600);
  assert.notEqual(await screen(back), sitting);
  await back.screenshot({ path: dir + "/melee-owner-up.png" });
  assert.deepEqual(errors, []);
  console.log(lan ? "LAN profiles passed" : built ? "Preview passed" : "Local tabs passed",
    "— seats, stale and invalid input, arenas, movement, reconnect, a fight to the fall, rematch, resign, and melees together and against each other.");
} finally {
  await browser.close();
  await server?.close();
}
