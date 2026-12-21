// A campaign encounter's page: one player's view of each step the host plays, whether duel, melee or battle.
import "../battle/style.css";
import { windows as art } from "./windows.ts";
import { Battle, type BattleFrame } from "../battle/model.ts";
import { iconSheet } from "../battle/skirmish-client.ts";
import { colors, decodeFrame } from "../battle/skirmish.ts";
import { BattleView } from "../battle/view.ts";
import { wasd } from "../keyboard.ts";
import { buttons, duelHelp, meleeHelp, painter } from "../fight/pad.ts";
import { grounds, screenBytes } from "../fight/protocol.ts";
import type { BattleControl, EncounterInput, EncounterResult, StepId } from "./encounter.ts";
import { encounterPath, type BattleMessage, type EncounterMessage, type EncounterReply, type EncounterState, type Person } from "./protocol.ts";

const el = (id: string) => document.getElementById(id)!;
const named = (name: string) => name[0].toUpperCase() + name.slice(1);
const titles = { duel: "Duel", melee: "Melee", battle: "Battle" };

/** Where a campaign's page shows its player's fight: until `signal`, or until he leaves it himself when it is over. */
export type Visit = { path: string; credential: string; signal: AbortSignal; leave(): void; picture?(window: number): HTMLCanvasElement | undefined };

/** How long the ending stays before he is taken home anyway. */
const endingMs = 8000;

export function joinEncounter(params: URLSearchParams, fail: (reason: string) => void, code?: string, visit?: Visit) {
  const { signal } = visit ?? {};
  const canvas = el("screen") as HTMLCanvasElement, paint = painter(canvas);
  const view = new BattleView(code => battleKey(code));
  let state: EncounterState | undefined, socket: WebSocket, connected = false, leaving = false, attempts = 0, seq = 0;
  let icons: ImageData | undefined, battle: Battle | undefined, field: BattleMessage | undefined, terrain: BattleFrame["terrain"] | undefined;

  const transmit = (message: EncounterMessage) => { if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message)); };
  type Action = EncounterInput extends infer I ? I extends EncounterInput ? Omit<I, keyof StepId | "seq" | "character"> : never : never;
  const send = (action: Action) => {
    if (state?.character) transmit({ type: "input", ...state.id, seq: ++seq, character: state.character, ...action } as EncounterMessage);
  };
  const me = () => state?.people.find(p => p.character === state!.character);
  /** He is dead, and only watches how it goes on. */
  const fallen = () => state?.kind === "melee" && (me()?.wounds ?? 0) >= 2;
  const missing = () => state!.people.filter(p => !p.here && p.part !== "ally");
  const playing = () => connected && state?.phase === "fight" && !state.paused;

  const enter = () => {
    if (state?.phase === "gathering") send({ act: "ready" });
    else if (state?.phase === "fight" && !missing().length && !fallen()) send({ act: "pause" });
    else if (state?.phase === "over" || !state?.character) visit?.leave();
  };
  const forget = buttons({
    shown: () => !!state?.character && state.kind !== "battle",
    playing,
    send: (held, tapped) => send({ held, tapped, guard: state!.assignment }),
    enter,
    cycle() {
      if (me()?.part !== "guards") return false;
      send({ act: "cycle" });
      return true;
    },
    signal,
  });
  el("leave").addEventListener("click", e => {
    if (!visit) return;
    e.preventDefault();
    visit.leave();
  }, { signal });
  for (const [id, action] of [["fight-ready", enter], ["fight-pause", enter], ["fight-back", enter],
    ["fight-resign", () => { if (confirm("Surrender? " + (state?.id.encounter === "murder" && me()?.side === "assault" ? "You are caught then, and pay for it with your life." : (state?.id.encounter === "kidnap" || state?.id.encounter === "rescue") && me()?.side === "assault" ? "You are caught then, and have to buy your freedom with land." : "This step ends, and it counts."))) send({ act: "surrender" }); }]] as const)
    el(id).onclick = () => {
      el(id).blur();
      action();
    };

  /** How it ended, over everything, in RP's picture for it if there is one. A click, a key or the timer takes him home. */
  const curtain = el("fight-end");
  let ended: { key: string; timer: ReturnType<typeof setTimeout> } | undefined;
  const home = () => { if (!curtain.hidden) visit?.leave(); };
  curtain.onclick = home;
  addEventListener("keydown", e => {
    if (curtain.hidden || e.metaKey || e.ctrlKey || e.altKey) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!e.repeat) home();
  }, { signal, capture: true });
  function closeCurtain() {
    if (ended) clearTimeout(ended.timer);
    ended = undefined;
    curtain.hidden = true;
  }
  function showEnding() {
    const { phase, result, kind, id, character } = state!;
    if (!visit || phase !== "over" || !result) return closeCurtain();
    const own = result.participants.find(p => p.character === character), side = me()?.side;
    const shot = !own || result.winner === null ? own?.fate === "fell" ? art.fell : undefined
      : kind === "battle" ? result.winner === side ? art.won : art.lost
      : own.fate === "fell" ? art.fell : result.winner === side ? kind === "duel" ? art.duel : art.victory : art.fled;
    const picture = shot === undefined ? undefined : visit.picture?.(shot), screen = curtain.querySelector("canvas")!;
    screen.hidden = !picture;
    if (picture) {
      // In a frame like RP's windows, as the map shows them.
      const ctx = screen.getContext("2d")!, x = (320 - picture.width) >> 1, y = (200 - picture.height) >> 1;
      ctx.clearRect(0, 0, 320, 200);
      ctx.fillStyle = "#080708";
      ctx.fillRect(x-2, y-2, picture.width+4, picture.height+4);
      ctx.drawImage(picture, x, y);
    }
    curtain.querySelector("h2")!.textContent = verdict(result);
    curtain.querySelector("p")!.textContent = account(result);
    curtain.hidden = false;
    const key = JSON.stringify(id);
    if (ended?.key !== key) {
      if (ended) clearTimeout(ended.timer);
      ended = { key, timer: setTimeout(home, endingMs) };
    }
  }

  const command = (control: BattleControl) => send({ battle: control });
  function battleKey(code: string) {
    if (visit && (state?.phase === "over" || !me()) && /Enter$/.test(code)) return visit.leave();
    if (!field || state?.phase !== "fight" || me()?.part !== "commander") return;
    if (!field.live) {
      if (code === "Enter" || code === "NumpadEnter") command({ type: "ready" });
      if (code === "ArrowUp") command({ type: "next" });
      if (code === "ArrowDown") command({ type: "previous" });
      if (code === "ArrowLeft" || code === "ArrowRight") command({ type: "mirror" });
    } else if (code === "Space") enter();
    else if (code === "KeyR" && battle && !battle.retreat && confirm("Withdraw your army? You lose the field and save your men." +
        (state.id.encounter === "usurpation" && me()?.side === "assault" ? " The assault has failed then, and you pay for it with your life." : ""))) {
      command({ type: "withdraw" });
      battle.retreat = true;
    }
  }
  const key = (e: KeyboardEvent, down: boolean) => {
    if (!view.current || e.metaKey || e.altKey || e.ctrlKey) return;
    if (view.key(e, down)) e.preventDefault();
    else if (/^(Enter|NumpadEnter|Space|KeyR|Arrow\w+)$/.test(wasd(e.code)) &&
             !(e.target instanceof HTMLAnchorElement || e.target instanceof HTMLButtonElement)) {
      e.preventDefault();
      if (down && !e.repeat) battleKey(wasd(e.code));
    }
  };
  addEventListener("keydown", e => key(e, true), { signal });
  addEventListener("keyup", e => key(e, false), { signal });

  const called = ({ character }: Pick<Person, "character">) => state!.people.find(p => p.character === character)?.name ?? named(character);
  const name = (p: Pick<Person, "character">) => p.character === state!.character ? "You" : called(p);
  const list = (people: Person[]) => people.map(name).join(" and ");
  /** How a step went, for this player. */
  function verdict({ winner, participants }: EncounterResult) {
    const side = participants.some(p => p.character === state!.character) ? me()?.side : undefined;
    return winner === null ? "Nobody won" : side === undefined ? list(state!.people.filter(p => p.side === winner)) + " won" : side === winner ? "Victory" : "Defeat";
  }
  function account({ participants, forces, guards }: EncounterResult) {
    // (of an earlier step perhaps, with people who have no part in this one)
    const who = (p: EncounterResult["participants"][0]) => p.character === state!.character ? "You" : p.name ?? called(p);
    const owner = (household: string) => participants.filter(p => p.household === household).map(who)[0] ?? (/^lord(-|$)/.test(household) ? "the lord" : household);
    return participants.map((p, i) => (i ? who(p).replace("You", "you") : who(p)) + " " + p.fate).join(", ") + "." +
      (guards?.felled ? " " + guards.felled + " guards felled." : "") +
      (forces ? " Men lost: " + forces.map(f => f.lost + " of " + f.troops + " (" + owner(f.owner) + ")").join(", ") + "." : "");
  }
  const link = (player: string) => {
    const url = new URL(location.href);
    url.searchParams.set("encounter", player);
    return url.href;
  };

  function show(data: EncounterState) {
    const next = JSON.stringify(data.id), fresh = JSON.stringify(state?.id) !== next;
    if (fresh || state?.phase !== data.phase || state.paused !== data.paused || state.assignment !== data.assignment) forget();
    if (fresh) {
      view.end();
      battle = field = terrain = undefined;
      canvas.getContext("2d", { alpha: false })!.clearRect(0, 0, canvas.width, canvas.height);
      if (!visit) {
        const url = new URL(location.href);
        url.searchParams.set("encounter", data.player);
        history.replaceState(null, "", url);
        document.title = named(data.player) + " · OpenSamurai";
      }
      el("setup").hidden = el("lan-join").hidden = true;
      canvas.hidden = false;
      el("fight-options").replaceChildren();
    }
    state = data;
    seq = Math.max(seq, data.seq);
    render();
  }

  function render() {
    const { phase, kind, people, paused, result, felled, mission } = state!, own = me(), away = missing();
    const over = phase === "over" || phase === "stopped", absent = !connected ? "Reconnecting…" : "Waiting for " + list(away);
    const title = own ? called(own) + " · " + own.part : visit ? "" : named(state!.player);
    const color = own ? colors[own.color].toLowerCase() : "";
    const heading = phase === "over" && result ? verdict(result) : phase === "stopped" ? "Stopped"
      : phase === "gathering" ? "Before the " + kind : paused ? "Paused" : titles[kind];
    const stopped = "The fight broke down on the host. It starts over if it can.";
    el("fight").hidden = !!battle;
    showEnding();

    if (battle && field) {
      const commander = own?.part === "commander", live = field.live;
      const enemy = people.find(p => p.part === "commander" && p.side !== own?.side);
      const leader = people.find(p => p.part === "commander" && p.side === own?.side);
      // An ally orders the army's units beside its commander once the battle is under way.
      battle.finished = over || !(commander || own?.part === "ally" && live);
      view.finishedHelp = commander ? "" : own?.part === "ally" ? (leader ? called(leader) : "Its commander") + " deploys this army. You both order its units once the battle begins."
        : "Your men fight in this army, under its commander.";
      el("phase").textContent = title;
      el("phase").className = el("command").dataset.army = color;
      el("rank").textContent = !over && !live ? "Deployment" : heading;
      for (const side of ["red", "blue"]) {
        const yours = side === color;
        el(side + "-label").textContent = yours ? commander ? "You" : "Yours" : enemy ? called(enemy) : named(side);
        el(side + "-men").title = yours ? "Your troops" : "Visible enemy troops";
      }
      el("connection").textContent = phase === "stopped" ? stopped : over && result ? account(result)
        : !connected || away.length ? absent : live ? paused ? "Orders queued until resume" : "Against " + (enemy ? called(enemy) : "")
        : (enemy ? called(enemy) : "") + (field.otherReady ? " is ready" : " is deploying");
      const invite = el("open-opponent") as HTMLAnchorElement, guest = away.find(p => p.player);
      invite.hidden = !guest || !connected;
      if (guest) invite.href = invite.textContent = link(guest.player!);
      el("invitation").hidden = el("rematch").hidden = true;
      el("match").hidden = el("leave").hidden = false;
      el("leave").hidden = !!visit && !over;
      el("leave").textContent = visit ? "Back to your household ↵" : "Leave";
      el("match-actions").hidden = !live || over || !commander;
      el("pause").textContent = paused ? "Resume" : "Pause";
      (el("pause") as HTMLButtonElement).disabled = !!away.length;
      document.querySelector("#match-actions [data-key=KeyR]")!.textContent = "Withdraw";
      el("begin").textContent = field.ready ? "Ready · Undo ↵" : "Ready ↵";
      for (const button of document.querySelectorAll<HTMLButtonElement>("#deployment .actions button")) button.disabled = field.ready || !commander;
      (el("begin") as HTMLButtonElement).disabled = !commander;
      view.show(battle);
      return;
    }

    el("fight-title").textContent = title;
    el("fight-title").className = color;
    el("fight-phase").textContent = heading;
    const enemies = people.filter(p => p.side !== own?.side), allies = own ? people.filter(p => p.side === own.side && p !== own) : [];
    const place = grounds.find(p => p.mission === mission), guard = state!.guard;
    const waiting = people.filter(p => !p.ready && p !== own && p.part !== "ally");
    el("fight-status").textContent = !connected ? "Reconnecting…" : phase === "stopped" ? stopped
      : phase === "over" && result ? account(result)
      : away.length ? absent + (visit && connected ? ". The AI takes over after a minute" : "")
      : phase === "gathering" ? (result ? "The step before: " + account(result) + " " : "") +
        (visit && own && !own.ready ? "Be ready within a minute and a half, or the AI fights for you. " : "") + (waiting.length ? list(waiting) + (waiting.length > 1 ? " are" : " is") + " not ready yet" : "Everyone else is ready")
      : paused ? own ? "Enter to go on" : "The others have paused"
      : !own ? list(people) + " are fighting" + (state!.relieved ? ". The AI has taken your part" : "")
      : kind === "duel" ? "Against " + list(enemies)
      : own.part === "guards" ? guard ? "You direct the marked guard" + (guard.wounds ? ", wounded" : "") +
          (state!.choices! > 1 ? ". Tab takes another" : "") : "Waiting until a guard in view is on the samurai’s track"
      : own.wounds! >= 2 ? "You fell. " + list(allies.length ? allies : enemies) + " fights on"
      : own.part === "defender" ? "Keep " + list(enemies) + " from the lord"
      : enemies.some(p => p.part === "defender") ? (felled ?? 0) + " felled. " + list(enemies) + " is in your way"
      : enemies.some(p => p.part !== "guards") ? "Find " + list(enemies) : (felled ?? 0) + " felled";
    for (const seat of [0, 1]) {
      const row = el("fight-" + (seat ? "top" : "bottom")), p = people.find(p => p.seat === seat), most = kind === "melee" ? 2 : 4;
      row.hidden = !p;
      if (!p) continue;
      row.className = colors[p.color].toLowerCase();
      row.children[0].textContent = name(p);
      row.children[1].textContent = kind === "duel" ? seat ? "top" : "bottom" : p.part === "fighter" ? "samurai" : p.part;
      row.children[2].textContent = kind === "battle" ? "" : p.part === "guards" ? (felled ?? 0) + " felled"
        : p.wounds === null ? "unknown" : "●".repeat(Math.min(p.wounds, most)) + "○".repeat(Math.max(0, most - p.wounds));
    }
    const guest = visit ? undefined : away.find(p => p.player), invite = el("fight-invite") as HTMLAnchorElement;
    el("fight-invitation").hidden = !guest;
    if (guest) {
      invite.href = link(guest.player!);
      invite.textContent = code ? invite.href : "Open " + named(guest.player!) + " in a new tab ↗";
      el("fight-code").textContent = code ? named(guest.player!) + " can join with code " + code : "";
    }
    el("fight-lobby").hidden = phase !== "gathering" || !own || kind === "battle";
    el("fight-actions").hidden = phase !== "fight" || !own || kind === "battle" || fallen();
    el("fight-back-home").hidden = !visit || (!!own && phase !== "over");
    el("fight-leave").hidden = !!visit;
    el("fight-ready").textContent = own?.ready ? "Ready · Undo ↵" : "Ready ↵";
    el("fight-pause").textContent = (paused ? "Resume" : "Pause") + " ↵";
    (el("fight-pause") as HTMLButtonElement).disabled = !!away.length;
    el("fight-resign").textContent = "Surrender";
    const samurai = (some: Person[]) => some.filter(p => p.part !== "guards")[0];
    el("fight-help").textContent = !own ? state!.relieved ? "You were away or not ready in time." : "You have no part in this fight. Its outcome will be told here." : kind === "duel" ? duelHelp(own.seat!)
      : !place ? "" : meleeHelp({ place, directs: own.part === "guards", owner: own.part === "owner", defends: own.part === "defender", defended: enemies.some(p => p.part === "defender"),
        ally: allies.length ? list(allies) : undefined, enemy: samurai(enemies) && named(samurai(enemies).character) });
  }

  const url = new URL(visit?.path ?? encounterPath, location.href);
  url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
  function end(reason: string) {
    leaving = true;
    socket.close();
    view.end();
    el("fight").hidden = true;
    fail(reason);
  }
  function connect() {
    if (leaving) return;
    const current = socket = new WebSocket(url);
    socket.binaryType = "arraybuffer";
    socket.onopen = () => transmit(visit ? { type: "join", code, credential: visit.credential } : { type: "join", code, player: state?.player ?? (params.get("encounter") || undefined) });
    socket.onmessage = ({ data }) => {
      if (current !== socket || leaving) return;
      if (data instanceof ArrayBuffer) {
        if (data.byteLength !== screenBytes) icons = iconSheet(data);
        else if (!battle) paint(data);
        return;
      }
      const reply: EncounterReply = JSON.parse(data);
      if (reply.type === "error") {
        // (a campaign's page knows itself whether there is still a fight)
        if (visit) return;
        // (the server may not have noticed yet that our last connection went)
        if (!attempts || !reply.message.includes("already open")) end(reply.message);
        return;
      }
      attempts = 0;
      connected = true;
      if (reply.type === "state") return show(reply);
      const own = me();
      if (!own || !icons) return;
      if (!battle) {
        battle = new Battle({ commander: own.color, send: order => command({ type: "command", order }) });
        view.loadIcons(icons);
        canvas.focus();
      }
      const frame = decodeFrame(reply.frame, terrain);
      terrain = frame.terrain;
      field = reply;
      battle.receive(frame);
      render();
    };
    socket.onclose = () => {
      connected = false;
      if (leaving) return;
      if (!visit && (!state || ++attempts > 15)) return end("Lost the host. Check the connection and retry.");
      forget();
      if (state) render();
      setTimeout(connect, 1000);
    };
  }
  connect();
  const stop = () => {
    leaving = true;
    socket.close();
  };
  addEventListener("pagehide", stop, { signal });
  signal?.addEventListener("abort", () => {
    stop();
    view.end();
    canvas.hidden = el("fight").hidden = true;
    closeCurtain();
  });
  addEventListener("pageshow", e => { if (e.persisted) location.reload(); }, { signal });
  const page = globalThis as { openSamurai?: object };
  page.openSamurai = { ...visit && page.openSamurai, encounter: () => state, battle: view };
}
