// Temporary, until the forest melee runs smoothly for Aric: how evenly a melee's screens come. node --import tsx test/forest-frames.ts serve PORT, then
// play PORT PLACE,PLACE SECONDS (places as in src/fight/protocol.ts: 3 a village, 10 the forest, 11 bamboo).
// The server prints its own CPU use between two "GET /cpu"; the client is separate so that it can run on another machine.
import { createServer } from "node:http";
import { WebSocket } from "ws";
const [what, ...rest] = process.argv.slice(2);
const at = (v: number[], share: number) => [...v].sort((a, b) => a - b)[Math.floor((v.length - 1) * share)] ?? NaN;
const pause = (ms: number) => new Promise(r => setTimeout(r, ms));

if (what === "serve") {
  const { attachPlay } = await import("../scripts/play-server.ts");
  let last = process.cpuUsage(), then = performance.now();
  const server = createServer((req, res) => {
    if (req.url === "/quit") { res.end(); return setTimeout(() => process.exit(0), 100); }
    const used = process.cpuUsage(last), t = performance.now();
    res.end(((used.user + used.system) / 10 / (t - then)).toFixed(0));
    last = process.cpuUsage(), then = t;
  });
  await attachPlay(server as any);
  server.listen(+rest[0], "127.0.0.1", () => console.log("listening"));
} else {
  const [port, places, seconds] = [rest[0], rest[1].split(",").map(Number), +rest[2]];
  for (const place of places) {
    const gaps: number[] = [], sizes: number[] = [];
    let on = false, wire = 0;
    const join = async (side: string) => {
      const socket = new WebSocket("ws://127.0.0.1:" + port + "/play/1", { headers: { origin: "http://127.0.0.1:" + port } });
      let state: any, seq = 0, last = 0;
      socket.on("message", (data, binary) => {
        if (!binary) { state = JSON.parse(data.toString()); if (state.type === "error") console.log(state); return; }
        const t = performance.now();
        if (on && last) gaps.push(t - last);
        last = t;
      });
      await new Promise(r => socket.on("open", r));
      const send = (m: object) => socket.send(JSON.stringify({ encounter: state?.encounter, round: state?.round, seq: ++seq, ...m }));
      send({ type: "join", mode: "melee", side, seed: 7 });
      while (state?.type !== "state") await pause(10);
      return { socket, send, get state() { return state; } };
    };
    const a = await join("B"), b = await join("A");
    for (let i = 0; i < place; i++) a.send({ type: "option", option: 1 }), await pause(25);
    a.send({ type: "ready" }), b.send({ type: "ready" });
    while (a.state.phase !== "fight") await pause(20);
    await pause(700);
    await (await fetch("http://127.0.0.1:" + port + "/cpu")).text();
    const read = () => (a.socket as any)._socket.bytesRead + (b.socket as any)._socket.bytesRead;
    const from = read(), start = performance.now();
    on = true;
    while (performance.now() - start < seconds * 1000 && a.state.phase === "fight") {
      const way = [4, 1, 4, 2, 8, 1, 4, 2][Math.floor((performance.now() - start) / 700) % 8];
      a.send({ type: "controls", held: way, tapped: 0 }), b.send({ type: "controls", held: way ^ 3 && way < 4 ? way ^ 3 : way, tapped: 0 });
      await pause(200);
    }
    on = false;
    const s = (performance.now() - start) / 1000, cpu = await (await fetch("http://127.0.0.1:" + port + "/cpu")).text();
    wire = read() - from;
    console.log(`place ${place}: ${(gaps.length / 2 / s).toFixed(1)} screens/s, gap median ${at(gaps, .5).toFixed(0)} 95% ${at(gaps, .95).toFixed(0)} worst ${at(gaps, 1).toFixed(0)} ms, ${(wire / 2 / s / 1024).toFixed(0)} KB/s a player, ${(wire / gaps.length / 1024).toFixed(1)} KB a screen, server CPU ${cpu}% of a core, ${s.toFixed(1)} s ${a.state.phase}`);
    a.socket.close(), b.socket.close();
    await pause(1500);
  }
  process.exit(0);
}
