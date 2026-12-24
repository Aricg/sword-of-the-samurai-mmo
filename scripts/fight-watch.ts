// What a fight was like for its players, as one line in the host's log when it is over: whether the processor, the program or the
// way to a player was late. On the friends' server: journalctl -u samurai -g '^Watched'.
import { monitorEventLoopDelay } from "node:perf_hooks";
import { cpus } from "node:os";
import type { WebSocket } from "ws";

const at = (values: number[], share: number) => [...values].sort((a, b) => a - b)[Math.floor((values.length - 1) * share)] ?? 0;
const times = () => cpus().reduce(([busy, all], { times: t }) => {
  const sum = t.user + t.nice + t.sys + t.irq + t.idle;
  return [busy + sum - t.idle, all + sum];
}, [0, 0]);
type Way = { screens: number; bytes: number; waits: number[]; pings: number[]; asked?: number };

export class FightWatch {
  private readonly started = performance.now();
  private readonly loop = monitorEventLoopDelay({ resolution: 10 });
  private readonly ways = new Map<string, Way>();
  private readonly sockets = new Map<string, WebSocket>();
  private readonly seconds: number[] = [];
  private readonly lates: number[] = [];
  private readonly first = times();
  private last = this.first;
  private over = false;
  private readonly timer = setInterval(() => this.second(), 1000);

  constructor(private readonly what: string) {
    this.loop.enable();
    this.timer.unref();
  }
  private second() {
    const now = times();
    this.seconds.push((now[0] - this.last[0]) / (now[1] - this.last[1] || 1));
    this.last = now;
    // (one ping on its way at a time; the page's browser answers by itself)
    for (const [name, socket] of this.sockets) {
      const way = this.ways.get(name)!;
      if (way.asked !== undefined || socket.readyState !== 1 || !socket.ping) continue;
      const asked = way.asked = performance.now();
      const answered = (data: Buffer) => {
        if (data.toString() !== String(asked)) return;
        socket.off("pong", answered);
        way.pings.push(performance.now() - asked);
        way.asked = undefined;
      };
      socket.on("pong", answered);
      socket.ping(String(asked));
    }
  }
  /** The longest the program was silent before this screen, in milliseconds: it draws every 14. */
  drew(late = 0) { this.lates.push(late); }
  /** A screen goes to `name`. Call the answer once it is written. */
  sends(name: string, socket: WebSocket, bytes: number) {
    let way = this.ways.get(name);
    if (!way || this.sockets.get(name) !== socket) this.ways.set(name, way = { ...way ?? { screens: 0, bytes: 0, waits: [], pings: [] }, asked: undefined });
    this.sockets.set(name, socket);
    way.screens++;
    way.bytes += bytes;
    const from = performance.now(), { waits } = way;
    return () => { waits.push(performance.now() - from); };
  }
  end() {
    if (this.over) return;
    this.over = true;
    clearInterval(this.timer);
    this.loop.disable();
    const s = (performance.now() - this.started) / 1000, now = times(), n = (x: number) => x.toFixed(0);
    if (s < 3) return;
    const busy = (now[0] - this.first[0]) / (now[1] - this.first[1] || 1);
    console.log([`Watched ${this.what}, ${n(s)} s: processor ${n(busy * 100)}% busy, ${n(Math.max(0, ...this.seconds) * 100)}% in the worst second`,
      `program's longest silence ${n(Math.max(0, ...this.lates))} ms, over 40 ms ${this.lates.filter(l => l > 40).length} times`,
      `host thread late by ${n(Math.max(0, this.loop.percentile(99) / 1e6 - 10))} ms (99%), ${n(Math.max(0, this.loop.max / 1e6 - 10))} at worst`,
      ...[...this.ways].map(([name, { screens, bytes, waits, pings }]) => `${name}: ${(screens / s).toFixed(1)} screens/s of ${(bytes / screens / 1024).toFixed(1)} KB, ` +
        `written in ${n(at(waits, .5))} ms, ${n(at(waits, 1))} at worst, ping ${n(at(pings, .5))} ms, ${n(at(pings, .95))} (95%), ${n(at(pings, 1))} at worst`)].join(" · "));
  }
}
