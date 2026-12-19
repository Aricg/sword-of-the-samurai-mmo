// A duel's page: it shows the host's screens and sends the buttons held. The same for local tabs and LAN guests.
import "../battle/style.css";
import type { Side } from "../battle/model.ts";
import { colors, opposite } from "../battle/skirmish.ts";
import { arenas, Control, fighters, pixels, playPath, screenBytes, type DuelInput, type DuelMessage,
  type DuelState } from "./protocol.ts";

const el = (id: string) => document.getElementById(id)!;
const keys: Record<string, number> = {
  ArrowLeft: Control.Left, ArrowRight: Control.Right, ArrowUp: Control.Up, ArrowDown: Control.Down,
  Space: Control.Sword, ShiftLeft: Control.Parry, ShiftRight: Control.Parry, Backspace: Control.Parry,
};

export function joinDuel(params: URLSearchParams, fail: (reason: string) => void, code?: string) {
  const canvas = el("screen") as HTMLCanvasElement;
  const context = canvas.getContext("2d", { alpha: false })!;
  const image = new ImageData(320, 200);
  const colours = new Uint32Array(256), target = new Uint32Array(image.data.buffer);
  const opponent = el("duel-invite") as HTMLAnchorElement;
  let state: DuelState | undefined;
  let socket: WebSocket;
  let leaving = false, attempts = 0, seq = 0;

  const transmit = (input: DuelInput) => {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(input));
  };
  type Action = DuelMessage extends infer M ? M extends DuelMessage ? Omit<M, "encounter" | "round" | "seq"> : never : never;
  const send = (action: Action) => {
    if (state) transmit({ ...action, encounter: state.encounter, round: state.round, seq: ++seq } as DuelMessage);
  };

  // The buttons held, sent as they change (at most every 25 ms, with what was tapped in between) and again now
  // and then while any is down.
  const down = new Set<string>();
  let tapped = 0, sent = 0, sentAt = 0, flush: ReturnType<typeof setTimeout> | undefined;
  const held = () => [...down].reduce((bits, key) => bits | keys[key], 0);
  const playing = () => state?.phase === "fight" && !state.paused && state.connected;
  function sendControls() {
    clearTimeout(flush);
    flush = undefined;
    if (!playing()) return;
    sent = held();
    sentAt = performance.now();
    send({ type: "controls", held: sent, tapped });
    tapped = 0;
  }
  function changed() {
    flush ??= setTimeout(sendControls, Math.max(0, sentAt + 25 - performance.now()));
  }
  function release() {
    if (!down.size) return;
    down.clear();
    tapped = 0;
    changed();
  }
  setInterval(() => { if (down.size) sendControls(); }, 500);
  addEventListener("blur", release);
  document.addEventListener("visibilitychange", () => { if (document.hidden) release(); });

  const enter = () => send({ type: state?.phase === "fight" ? "pause" : "ready" });
  addEventListener("keydown", e => {
    if (e.metaKey || e.altKey || e.ctrlKey || !state) return;
    if (e.code in keys) {
      e.preventDefault();
      if (e.repeat || !playing()) return;
      down.add(e.code);
      tapped |= keys[e.code];
      changed();
    } else if (e.code === "Enter" || e.code === "NumpadEnter") {
      if (e.target instanceof HTMLAnchorElement) return;
      e.preventDefault();
      if (!e.repeat) enter();
    }
  });
  addEventListener("keyup", e => {
    // (a focused button would take the sword's key as a click)
    if (e.code in keys && state) e.preventDefault();
    if (down.delete(e.code)) changed();
  });
  const button = (id: string, action: () => void) => {
    el(id).onclick = () => {
      el(id).blur();
      action();
    };
  };
  button("duel-ready", enter);
  button("duel-pause", enter);
  button("duel-arena", () => send({ type: "arena" }));
  button("duel-resign", () => { if (confirm("Resign this duel? Your opponent will win.")) send({ type: "resign" }); });

  function draw(data: ArrayBuffer) {
    if (data.byteLength !== screenBytes) return;
    const bytes = new Uint8Array(data);
    for (let i = 0; i < 256; i++) {
      const [r, g, b] = [0, 1, 2].map(k => bytes[pixels + i * 3 + k] * 255 / 63);
      colours[i] = 255 << 24 | b << 16 | g << 8 | r;
    }
    for (let i = 0; i < pixels; i++) target[i] = colours[bytes[i]];
    context.putImageData(image, 0, 0);
  }

  function show(data: DuelState) {
    const { side, phase, connected, ready, otherReady, paused, result } = data;
    const color = colors[side], other = colors[opposite(side)];
    if (state?.encounter !== data.encounter) {
      document.title = color + " · OpenSamurai Duel";
      const url = new URL(location.href);
      url.searchParams.set("duel", color.toLowerCase());
      history.replaceState(null, "", url);
      url.searchParams.set("duel", other.toLowerCase());
      opponent.href = url.href;
      opponent.textContent = code ? url.href : "Open " + other + " in a new tab ↗";
      el("duel-code").textContent = code ? other + " can join with code " + code : "";
      el("duel-title").textContent = color + " fighter";
      el("duel-title").className = color.toLowerCase();
      el("setup").hidden = el("lan-join").hidden = true;
      el("duel").hidden = canvas.hidden = false;
      for (const s of fighters) el("duel-" + colors[s].toLowerCase()).textContent = s === side ? "You" : colors[s];
    }
    if (state?.round !== data.round || state.phase !== phase || state.paused !== paused) {
      down.clear();
      tapped = 0;
    }
    state = data;
    const names = (s: Side) => s === side ? "You" : colors[s];
    el("duel-phase").textContent = result ? (result.winner === "draw" ? "Draw" : result.winner === side ? "Victory" : "Defeat")
      : phase === "lobby" ? "Before the duel" : paused || !connected ? "Paused" : "Duel";
    el("duel-status").textContent = !connected ? "Waiting for " + other
      : result ? (result.winner === "draw" ? "Both withdrew" : names(opposite(result.winner)) + " " + result.how) +
        (otherReady ? ". " + other + " wants a rematch" : "")
      : phase === "lobby" ? other + (otherReady ? " is ready" : " is not ready yet")
      : paused ? "Enter to go on" : other + " is fighting";
    for (const [i, s] of fighters.entries())
      el("duel-" + colors[s].toLowerCase() + "-wounds").textContent = "●".repeat(data.wounds[i]) + "○".repeat(4 - data.wounds[i]);
    el("duel-invitation").hidden = connected;
    el("duel-lobby").hidden = phase === "fight";
    el("duel-actions").hidden = phase !== "fight";
    el("duel-arena").textContent = "Arena: " + arenas[data.arena].name;
    (el("duel-arena") as HTMLButtonElement).disabled = ready || otherReady;
    const verb = phase === "over" ? "Rematch" : "Ready";
    el("duel-ready").textContent = ready ? verb + " · Undo ↵" : verb + " ↵";
    el("duel-pause").textContent = (paused ? "Resume" : "Pause") + " ↵";
    (el("duel-pause") as HTMLButtonElement).disabled = !connected;
    const toward = side === "B" ? "↑" : "↓", away = side === "B" ? "↓" : "↑";
    el("duel-help").textContent = `Arrows move. Space with ${toward} cuts: add ← or → for the side. Space with ← or → slashes. ` +
      `Space with ${away}, then let go, swings over the shoulder: slow, but no guard stops it. ` +
      `Shift guards the centre, with ← or → that side. Four wounds end the duel. Staying at your own edge (${away}) withdraws.`;
  }

  const choice = params.get("duel"), url = new URL(playPath, location.href);
  url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
  function connect() {
    if (leaving) return;
    socket = new WebSocket(url);
    socket.binaryType = "arraybuffer";
    socket.onopen = () => {
      seq = 0;
      transmit({ type: "join", mode: "duel", code,
        side: state?.side ?? (choice === "red" ? "B" : choice === "blue" ? "A" : undefined),
        seed: params.get("seed")?.match(/^\d{1,10}$/) ? Number(params.get("seed")) : undefined });
    };
    socket.onmessage = ({ data }) => {
      if (data instanceof ArrayBuffer) return draw(data);
      const reply: DuelState | { type: "error"; message: string } = JSON.parse(data);
      if (reply.type === "error") {
        // (the server may not have noticed yet that our last connection went)
        if (attempts && reply.message.includes("already open")) return;
        leaving = true;
        socket.close();
        el("duel").hidden = true;
        fail(reply.message);
        return;
      }
      attempts = 0;
      show(reply);
    };
    socket.onclose = () => {
      if (leaving) return;
      if (!state || ++attempts > 15) {
        leaving = true;
        el("duel").hidden = true;
        return fail("Lost the duel server. Check the connection and retry.");
      }
      down.clear();
      state = { ...state, connected: false };
      el("duel-status").textContent = "Reconnecting…";
      setTimeout(connect, 1000);
    };
  }
  connect();
  addEventListener("pagehide", () => {
    leaving = true;
    socket.close();
  });
  addEventListener("pageshow", e => { if (e.persisted) location.reload(); });
  Object.assign(globalThis, { openSamurai: { duel: () => state } });
}
