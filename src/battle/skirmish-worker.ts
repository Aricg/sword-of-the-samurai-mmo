// A single clock and native battle for both tabs. The two Battle objects
// compute the commanders' views, order buffers and morale, never movement.
import createOpenSamurai from "../generated/opensamurai.mjs";
import { Battle, formations, type Side } from "./model.ts";
import { colors, opposite, type SkirmishInput, type SkirmishReply, type SkirmishState } from "./skirmish.ts";

function army(side: Side) {
  return { model: new Battle({ commander: side }), formation: 0, mirror: 0, ready: false };
}
const armies = { B: army("B"), A: army("A") };
const ports = new Map<Side, MessagePort>();
let round = 0;
let paused = false;
let winner: SkirmishState["winner"];
let timer: ReturnType<typeof setInterval> | undefined;

function reply(port: MessagePort, message: SkirmishReply) {
  port.postMessage(message);
}
function publish() {
  for (const [side, port] of ports) {
    const own = armies[side];
    reply(port, { type: "state", side, connected: ports.size === 2, ready: own.ready,
      otherReady: armies[opposite(side)].ready, round, paused, winner, frame: own.model.snapshot() });
  }
}

const loading = createOpenSamurai({
  noInitialRun: true,
  onBattle(live, info, units, terrain, visible, orders, redFigures, blueFigures) {
    armies.B.model.read(live, info, units, terrain, visible, orders, redFigures);
    armies.A.model.read(live, info, units, terrain, visible, orders, blueFigures);
  },
});

function deploy(engine: Awaited<typeof loading>) {
  const { B: red, A: blue } = armies;
  engine._skirmish_deploy(red.formation, red.mirror, blue.formation, blue.mirror);
}

function start(engine: Awaited<typeof loading>, seed: number) {
  round++;
  paused = false;
  winner = undefined;
  armies.B = army("B");
  armies.A = army("A");
  engine._skirmish_start(seed);
  deploy(engine);
}

function finish(result: SkirmishState["winner"]) {
  clearInterval(timer);
  timer = undefined;
  winner = result;
  paused = false;
  armies.B.ready = armies.A.ready = false;
}

function begin(engine: Awaited<typeof loading>) {
  armies.B.ready = armies.A.ready = false;
  const step = () => {
    if (paused || ports.size !== 2) return;
    const result = engine._skirmish_step();
    if (result) finish(result === 1 ? "B" : result === 2 ? "A" : "draw");
    publish();
  };
  timer = setInterval(step, 1000 * 17 / 70.086);
  step();
}

function handle(engine: Awaited<typeof loading>, side: Side, input: SkirmishInput) {
  const own = armies[side], b = own.model;
  if (input.type === "leave") {
    ports.delete(side);
    own.ready = false;
    if (!ports.size) {
      clearInterval(timer);
      timer = undefined;
    }
  } else if (winner) {
    if (input.type !== "rematch") return;
    own.ready = !own.ready;
    if (armies.B.ready && armies.A.ready) start(engine, Date.now());
  } else if (!b.live) {
    if (input.type === "ready") {
      own.ready = !own.ready;
      if (armies.B.ready && armies.A.ready) return begin(engine);
    } else if (!own.ready) {
      if (input.type === "mirror") own.mirror ^= 1;
      else if (input.type === "next" || input.type === "previous") {
        const n = formations.length;
        own.formation = (own.formation + (input.type === "next" ? 1 : -1) + n) % n;
      } else return;
      deploy(engine);
    }
  } else if (input.type === "command") {
    const { units, kind, point, target } = input.order;
    // A port can only order its own commandable ranks and target visible enemies.
    b.select(b.troops.filter(u => units.includes(u.index)));
    b.command(kind, point, target ? b.get(target) : undefined);
    if (!paused && ports.size === 2) return;
  } else if (input.type === "pause" && ports.size === 2) {
    paused = !paused;
  } else if (input.type === "resign") {
    finish(opposite(side));
  } else return;
  publish();
}

addEventListener("connect", async event => {
  const port = (event as MessageEvent).ports[0];
  try {
    const engine = await loading;
    port.onmessage = ({ data }: MessageEvent<SkirmishInput>) => {
      if (data.type !== "join") return;
      const side = data.side ?? (ports.has("B") ? "A" : "B");
      if (ports.has(side)) {
        reply(port, { type: "error", message: colors[side] + " is already open. Return to that tab or close it and retry." });
        return;
      }
      if (!ports.size) start(engine, data.seed);
      ports.set(side, port);
      port.onmessage = ({ data }: MessageEvent<SkirmishInput>) => {
        if (ports.get(side) === port) handle(engine, side, data);
      };
      publish();
    };
  } catch (error) {
    reply(port, { type: "error", message: "Could not load the battle engine. " + error });
  }
});
