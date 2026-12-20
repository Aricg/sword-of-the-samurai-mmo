import type { BattleView } from "./view.ts";
import { Battle } from "./model.ts";
import { colors, opposite, decodeReply, socketPath, type SkirmishInput, type SkirmishState } from "./skirmish.ts";

const el = (id: string) => document.getElementById(id)!;

/** The battlefield rows a host sends (scripts/battle-engine.ts's battleIcons), with the original layout. */
export function iconSheet(data: ArrayBuffer) {
  const sheet = new ImageData(320, 200);
  sheet.data.set(new Uint8ClampedArray(data), 37 * 320 * 4);
  return sheet;
}

export function joinSkirmish(view: BattleView, params: URLSearchParams, fail: (reason: string) => void, code?: string) {
  const opponent = el("open-opponent") as HTMLAnchorElement;
  let state: SkirmishState | undefined;
  let battle: Battle;
  let socket: WebSocket;
  let leaving = false;
  let attempts = 0;
  const send = (input: SkirmishInput) => {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(input));
  };
  const show = (data: SkirmishState) => {
    const { side, frame, ready, otherReady, connected, winner, paused } = data;
    const color = colors[side], other = colors[opposite(side)];
    if (state?.round !== data.round) {
      document.title = color + " · OpenSamurai Skirmish";
      const url = new URL(location.href);
      url.searchParams.set("skirmish", color.toLowerCase());
      history.replaceState(null, "", url);
      url.searchParams.set("skirmish", other.toLowerCase());
      opponent.href = url.href;
      if (code) {
        opponent.textContent = url.href;
        opponent.title = "Share this link with " + other;
        el("invitation").textContent = other + " can join with code " + code;
      } else opponent.textContent = "Open " + other + " in a new tab ↗";
      el("phase").textContent = color + " army";
      el("phase").className = el("command").dataset.army = color.toLowerCase();
      el("red-label").textContent = side === "B" ? "You" : "Red";
      el("blue-label").textContent = side === "A" ? "You" : "Blue";
      el("red-men").title = side === "B" ? "Your troops" : "Visible enemy troops";
      el("blue-men").title = side === "A" ? "Your troops" : "Visible enemy troops";
      el("setup").hidden = el("lan-join").hidden = true;
      el("match").hidden = el("leave").hidden = el("screen").hidden = false;
      battle = new Battle({ commander: side, send: order => send({ type: "command", order }) });
      el("screen").focus();
    }
    state = data;
    const b = battle;
    b.receive(frame);
    b.finished = !!winner;
    const result = winner === "draw" ? "Draw" : winner === side ? "Victory" : "Defeat";
    el("rank").textContent = "Skirmish · " + (winner ? result : !b.live ? "Deployment" :
      paused || !connected ? "Paused" : "Battle");
    el("connection").textContent = !connected ? "Waiting for " + other : winner ?
      (otherReady ? other + " wants a rematch" : winner === "draw" ? "Both armies fell" : colors[winner] + " wins") :
      b.live ? (paused ? "Orders queued until resume" : other + " connected") :
      other + (otherReady ? " is ready" : " is deploying");
    opponent.hidden = connected;
    el("invitation").hidden = connected || !code;
    el("match-actions").hidden = !b.live || !!winner;
    el("pause").textContent = paused ? "Resume" : "Pause";
    (el("pause") as HTMLButtonElement).disabled = !connected;
    el("rematch").hidden = !winner;
    el("rematch").textContent = ready ? "Cancel rematch" : "Rematch ↵";
    el("begin").textContent = ready ? "Ready · Undo ↵" : "Ready ↵";
    for (const button of document.querySelectorAll<HTMLButtonElement>("#deployment .actions button"))
      button.disabled = ready;
    view.show(b);
  };
  const choice = params.get("skirmish");
  const url = new URL(socketPath, location.href);
  url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
  function connect() {
    if (leaving) return;
    socket = new WebSocket(url);
    socket.binaryType = "arraybuffer";
    socket.onopen = () => send({ type: "join", code,
      side: state?.side ?? (choice === "red" ? "B" : choice === "blue" ? "A" : undefined),
      seed: params.get("seed")?.match(/^\d{1,10}$/) ? Number(params.get("seed")) : undefined });
    socket.onmessage = ({ data }) => {
      if (data instanceof ArrayBuffer) {
        view.loadIcons(iconSheet(data));
        return;
      }
      const reply = decodeReply(data, state);
      if (reply.type === "error") {
        if (attempts && reply.message.includes("already open")) return;
        leaving = true;
        fail(reply.message);
        return;
      }
      attempts = 0;
      show(reply);
    };
    socket.onclose = () => {
      if (leaving) return;
      if (!state || ++attempts > 15) return fail("Lost the skirmish server. Check the connection and retry.");
      battle.finished = true;
      el("connection").textContent = "Reconnecting…";
      setTimeout(connect, 1000);
    };
  }
  connect();
  addEventListener("pagehide", () => {
    leaving = true;
    socket.close();
  });
  addEventListener("pageshow", e => { if (e.persisted) location.reload(); });
  return (code: string) => {
    if (!state) return;
    if (code === "Enter" || code === "NumpadEnter") {
      if (state.winner) send({ type: "rematch" });
      else if (!state.frame.live) send({ type: "ready" });
    } else if (!state.frame.live) {
      if (code === "ArrowUp") send({ type: "next" });
      if (code === "ArrowDown") send({ type: "previous" });
      if (code === "ArrowLeft" || code === "ArrowRight") send({ type: "mirror" });
    } else if (!state.winner) {
      if (code === "Space") send({ type: "pause" });
      if (code === "KeyR" && confirm("Resign this skirmish? The other army will win.")) send({ type: "resign" });
    }
  };
}
