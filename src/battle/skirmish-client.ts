import type { BattleView } from "./view.ts";
import { Battle } from "./model.ts";
import { colors, opposite, type SkirmishInput, type SkirmishReply, type SkirmishState } from "./skirmish.ts";

const el = (id: string) => document.getElementById(id)!;

export function joinSkirmish(view: BattleView, params: URLSearchParams, fail: (reason: string) => void) {
  const worker = new SharedWorker(new URL("./skirmish-worker.ts", import.meta.url), { type: "module" });
  const send = (input: SkirmishInput) => worker.port.postMessage(input);
  const opponent = el("open-opponent") as HTMLAnchorElement;
  let state: SkirmishState | undefined;
  let battle: Battle;
  worker.onerror = () => fail("The shared battle could not start. Reload both tabs and try again.");
  worker.port.onmessage = ({ data }: MessageEvent<SkirmishReply>) => {
    if (data.type === "error") return fail(data.message);
    const { side, frame, ready, otherReady, connected, winner, paused } = data;
    const color = colors[side], other = colors[opposite(side)];
    if (state?.round !== data.round) {
      document.title = color + " · OpenSamurai Skirmish";
      const url = new URL(location.href);
      url.searchParams.set("skirmish", color.toLowerCase());
      history.replaceState(null, "", url);
      url.searchParams.set("skirmish", other.toLowerCase());
      opponent.href = url.href;
      opponent.textContent = "Open " + other + " in a new tab ↗";
      el("phase").textContent = color + " army";
      el("phase").className = el("command").dataset.army = color.toLowerCase();
      el("red-label").textContent = side === "B" ? "You" : "Red";
      el("blue-label").textContent = side === "A" ? "You" : "Blue";
      el("red-men").title = side === "B" ? "Your troops" : "Visible enemy troops";
      el("blue-men").title = side === "A" ? "Your troops" : "Visible enemy troops";
      el("setup").hidden = true;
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
  addEventListener("pagehide", () => {
    send({ type: "leave" });
    worker.port.close();
  });
  addEventListener("pageshow", e => { if (e.persisted) location.reload(); });
  const choice = params.get("skirmish");
  send({ type: "join", side: choice === "red" ? "B" : choice === "blue" ? "A" : undefined,
    seed: params.has("seed") ? Number(params.get("seed")) : Date.now() });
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
