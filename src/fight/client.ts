// A duel's or melee's page: it shows the host's screens and sends the buttons held. The same for local tabs and LAN guests.
import "../battle/style.css";
import type { Side } from "../battle/model.ts";
import { colors, opposite } from "../battle/skirmish.ts";
import { Control, modes, optionName, pixels, places, Play, playPath, screenBytes, sides, type FightInput, type FightMessage,
  type FightState, type Mode } from "./protocol.ts";

const el = (id: string) => document.getElementById(id)!;
const keys: Record<string, number> = {
  ArrowLeft: Control.Left, ArrowRight: Control.Right, ArrowUp: Control.Up, ArrowDown: Control.Down,
  Space: Control.Sword, ShiftLeft: Control.Parry, ShiftRight: Control.Parry, Backspace: Control.Parry,
};

/** What the program wants of the samurai in a castle, by the place. */
const goals: Record<number, string> = {
  0: "Find the lord. ",
  6: "Search every room and fell them all. ",
  7: "Find the pirates’ leader. ",
  8: "Find the hostage in the three-story tower, free them with Space and lead them out. ",
};

export function joinFight(mode: Mode, params: URLSearchParams, fail: (reason: string) => void, code?: string) {
  const canvas = el("screen") as HTMLCanvasElement;
  const context = canvas.getContext("2d", { alpha: false })!;
  const image = new ImageData(320, 200);
  const colours = new Uint32Array(256), target = new Uint32Array(image.data.buffer);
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
    send({ type: "controls", held: sent, tapped, guard: state!.assignment });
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
    } else if (e.code === "Tab" && state.assignment !== undefined && playing()) {
      e.preventDefault();
      if (!e.repeat) send({ type: "cycle" });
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
        state.assignment !== data.assignment) {
      down.clear();
      tapped = 0;
    }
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
    const toward = data.role ? "↓" : "↑", away = data.role ? "↑" : "↓";
    el("fight-help").textContent = defender
      ? "You direct the guard under the yellow mark, once one is alerted and on screen. Arrows move him, Space strikes or " +
        "shoots the way he faces, Tab takes another. Near the samurai he always faces him. The other guards act on their own, " +
        "and one who panics runs. Two wounds fell the samurai."
      : melee
        ? (allies ? "You fight side by side, and everyone is after you both. Mind your swords: they cut " + other + " too. " +
            "If one of you falls, the other goes on. " + (ground === "open" || ground === "home" ? "Fell them all. " : "")
          : play === Play.Guards ? ""
          : ground === "open" ? "You start far apart, and each sees only his own part of the map. Bandits attack you both. Fell " + other + " to win. "
          : who[data.role] === "owner" ? (ground === "castle" ? "You sit in your room until you move. " : "You wake at night, and somebody has come in. ") +
            "Find the intruder and fell him before he fells you. "
          : "Enter, find the owner and fell him. You see only where you have been. Going back out gives up. ") +
          (ground === "castle" && play !== Play.Against ? goals[place] ?? "" : "") +
          (ground === "open" ? "" : "Push twice against a door to open it. ") +
          "Arrows move, Space strikes or shoots. The second wound fells you."
        : `Arrows move. Space with ${toward} cuts: add ← or → for the side. Space with ← or → slashes. ` +
          `Space with ${away}, then let go, swings over the shoulder: slow, but no guard stops it. ` +
          `Shift guards the centre, with ← or → that side. Four wounds end the duel. Staying at your own edge (${away}) withdraws.`;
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
      down.clear();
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
