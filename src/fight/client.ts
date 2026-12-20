// A duel's or melee's page: it shows the host's screens and sends the buttons held. The same for local tabs and LAN guests.
import "../battle/style.css";
import type { Side } from "../battle/model.ts";
import { colors, opposite } from "../battle/skirmish.ts";
import { buttons, duelHelp, meleeHelp, painter } from "./pad.ts";
import { modes, optionName, places, Play, playPath, sides, type FightInput, type FightMessage, type FightState, type Mode }
  from "./protocol.ts";

const el = (id: string) => document.getElementById(id)!;

export function joinFight(mode: Mode, params: URLSearchParams, fail: (reason: string) => void, code?: string) {
  const canvas = el("screen") as HTMLCanvasElement;
  const draw = painter(canvas);
  const opponent = el("fight-invite") as HTMLAnchorElement;
  let state: FightState | undefined;
  let socket: WebSocket;
  let leaving = false, attempts = 0, seq = 0;

  const transmit = (input: FightInput) => {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(input));
  };
  type Action = FightMessage extends infer M ? M extends FightMessage ? Omit<M, "encounter" | "round" | "seq"> : never : never;
  const send = (action: Action) => {
    if (state) transmit({ ...action, encounter: state.encounter, round: state.round, seq: ++seq } as FightMessage);
  };

  const enter = () => send({ type: state?.phase === "fight" ? "pause" : "ready" });
  const forget = buttons({
    shown: () => !!state,
    playing: () => state?.phase === "fight" && !state.paused && state.connected,
    send: (held, tapped) => send({ type: "controls", held, tapped, guard: state!.assignment }),
    enter,
    cycle() {
      if (state!.assignment === undefined) return false;
      send({ type: "cycle" });
      return true;
    },
  });
  const button = (id: string, action: () => void) => {
    el(id).onclick = () => {
      el(id).blur();
      action();
    };
  };
  button("fight-ready", enter);
  button("fight-pause", enter);
  const options = modes[mode].options.map((_, option) => {
    const choice = document.createElement("button");
    choice.onclick = () => {
      choice.blur();
      send({ type: "option", option });
    };
    return choice;
  });
  el("fight-options").replaceChildren(...options);
  button("fight-resign", () => { if (confirm(mode === "melee" && state?.options[0] === Play.Together ? "Give up this melee for both of you?" : "Resign this fight? Your opponent will win.")) send({ type: "resign" }); });

  function show(data: FightState) {
    const { side, phase, connected, ready, otherReady, paused, result } = data;
    const color = colors[side], other = colors[opposite(side)];
    if (state?.encounter !== data.encounter) {
      document.title = color + " · OpenSamurai " + modes[mode].title;
      const url = new URL(location.href);
      url.searchParams.set(mode, color.toLowerCase());
      history.replaceState(null, "", url);
      url.searchParams.set(mode, other.toLowerCase());
      opponent.href = url.href;
      opponent.textContent = code ? url.href : "Open " + other + " in a new tab ↗";
      el("fight-code").textContent = code ? other + " can join with code " + code : "";
      el("fight-title").className = color.toLowerCase();
      el("setup").hidden = el("lan-join").hidden = true;
      el("fight").hidden = canvas.hidden = false;
    }
    if (state?.round !== data.round || state.phase !== phase || state.paused !== paused ||
        state.assignment !== data.assignment) forget();
    state = data;
    const names = (s: Side) => s === side ? "You" : colors[s];
    const melee = mode === "melee", [play, place] = data.options;
    const allies = melee && play === Play.Together, defender = melee && play === Play.Guards && data.role === 1;
    const ground = places[melee ? place : 0].ground;
    const who = !melee ? ["fighter", "fighter"] : play === Play.Guards ? ["samurai", "guards"]
      : allies || ground === "open" ? ["samurai", "samurai"] : ground === "home" ? ["owner", "intruder"] : ["intruder", "owner"];
    const won = result && (result.winner === side || result.winner === "both");
    const loser = result && (result.winner === "A" || result.winner === "B") ? names(opposite(result.winner)) : "";
    el("fight-title").textContent = color + " " + who[data.role];
    el("fight-phase").textContent = result ? result.winner === "draw" ? "Draw" : won ? "Victory" : "Defeat"
      : phase === "lobby" ? "Before the " + mode : paused || !connected ? "Paused" : modes[mode].title;
    const outcome = !result ? ""
      : result.winner === "draw" ? melee ? "Nobody won" : "Both withdrew"
      : result.winner === "both" ? result.outcome?.cleared ? "Nobody is left to fight you" : "You succeeded together"
      : result.winner === "nobody" ? result.how === "fell" ? "You both fell" : result.how === "resigned" ? "You gave up"
        : "You left with nothing done"
      : result.how === "succeeded" ? names(result.winner) + " succeeded"
      : melee && result.how === "withdrew" ? loser + " left" : loser + " " + result.how;
    const fallen = data.wounds[data.role]! >= 2;
    el("fight-status").textContent = !connected ? "Waiting for " + other
      : result ? outcome + (otherReady ? ". " + other + " wants " + (allies ? "another go" : "a rematch") : "")
      : phase === "lobby" ? other + (otherReady ? " is ready" : " is not ready yet")
      : paused ? "Enter to go on"
      : allies ? fallen ? "You fell. " + other + " fights on" : (data.felled ?? 0) + " felled"
      : melee && play === Play.Against ? ground === "open" ? "Find " + other : "The " + who[1 - data.role] + " is somewhere here"
      : !defender ? other + " is fighting"
      : data.guard ? "You direct the marked guard" + (data.guard.wounds ? ", wounded" : "") +
        (data.choices! > 1 ? ". Tab takes another" : "")
      : "Waiting until a guard in view is on the samurai’s track";
    for (const [i, s] of sides(mode, data.options).entries()) {
      const row = el("fight-" + (i ? "top" : "bottom")), n = data.wounds[i], most = melee ? 2 : 4;
      row.className = colors[s].toLowerCase();
      row.children[0].textContent = names(s);
      row.children[1].textContent = melee ? who[i] : i ? "top" : "bottom";
      row.children[2].textContent = melee && play === Play.Guards && i ? (data.felled ?? 0) + " felled"
        : n === null ? "unknown" : "●".repeat(Math.min(n, most)) + "○".repeat(Math.max(0, most - n));
    }
    el("fight-invitation").hidden = connected;
    el("fight-lobby").hidden = phase === "fight";
    el("fight-actions").hidden = phase !== "fight";
    for (const [i, { values }] of modes[mode].options.entries()) {
      const name = optionName(mode, data.options, i);
      options[i].hidden = !name;
      options[i].textContent = name + ": " + values[data.options[i]];
      options[i].disabled = ready || otherReady;
    }
    const verb = phase !== "over" ? "Ready" : allies ? "Again" : "Rematch";
    el("fight-ready").textContent = ready ? verb + " · Undo ↵" : verb + " ↵";
    el("fight-pause").textContent = (paused ? "Resume" : "Pause") + " ↵";
    (el("fight-pause") as HTMLButtonElement).disabled = !connected;
    el("fight-help").textContent = melee ? meleeHelp({ place: places[place], directs: defender, ally: allies ? other : undefined,
      enemy: play === Play.Against ? other : undefined, owner: who[data.role] === "owner" }) : duelHelp(data.role);
  }

  const choice = params.get(mode), url = new URL(playPath, location.href);
  url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
  function connect() {
    if (leaving) return;
    socket = new WebSocket(url);
    socket.binaryType = "arraybuffer";
    socket.onopen = () => {
      seq = 0;
      transmit({ type: "join", mode, code,
        side: state?.side ?? (choice === "red" ? "B" : choice === "blue" ? "A" : undefined),
        seed: params.get("seed")?.match(/^\d{1,10}$/) ? Number(params.get("seed")) : undefined });
    };
    socket.onmessage = ({ data }) => {
      if (data instanceof ArrayBuffer) return draw(data);
      const reply: FightState | { type: "error"; message: string } = JSON.parse(data);
      if (reply.type === "error") {
        // (the server may not have noticed yet that our last connection went)
        if (attempts && reply.message.includes("already open")) return;
        leaving = true;
        socket.close();
        el("fight").hidden = true;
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
        el("fight").hidden = true;
        return fail("Lost the server. Check the connection and retry.");
      }
      forget();
      state = { ...state, connected: false };
      el("fight-status").textContent = "Reconnecting…";
      setTimeout(connect, 1000);
    };
  }
  connect();
  addEventListener("pagehide", () => {
    leaving = true;
    socket.close();
  });
  addEventListener("pageshow", e => { if (e.persisted) location.reload(); });
  Object.assign(globalThis, { openSamurai: { fight: () => state } });
}
