// The campaign's page: the household a player decides for, his lord's other samurai and what is told of them.
import "./home.css";
import { actions, campaignPath, type Action, type CampaignMessage, type CampaignReply, type CampaignView, type HouseholdView, type News, type Skills } from "./world.ts";

const el = (id: string) => document.getElementById("campaign-" + id)!;
function make<K extends keyof HTMLElementTagNameMap>(tag: K, text = "", className = "", ...children: Node[]) {
  const e = document.createElement(tag);
  if (text) e.textContent = text;
  if (className) e.className = className;
  e.append(...children);
  return e;
}

const labels: Record<Action, string> = { recruit: "Recruit men", kenjutsu: "Practice kenjutsu", drill: "Drill your army",
  give: "Give land to the peasants", rents: "Raise their rents", rest: "Do nothing" };
const closed: Record<Action, string> = { recruit: "your land feeds no more", kenjutsu: "you have nothing left to learn", drill: "you have nothing left to learn",
  give: "you have too little", rents: "not possible now", rest: "" };
const skills: [keyof Skills, string][] = [["honor", "Honor"], ["swordsmanship", "Swordsmanship"], ["generalship", "Generalship"], ["land", "Land"], ["troops", "Troops"]];
const skillNames = Object.fromEntries(skills) as Record<keyof Skills, string>;
const ranks = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth"];

/** Credentials are kept by world and player, so that two windows of one browser can be two players. */
const keyOf = (world: string, name: string) => "opensamurai.campaign." + world + "." + name.toLowerCase();
const stored = {
  get(key: string) { try { return localStorage.getItem(key); } catch { return null; } },
  set(key: string, value: string) { try { localStorage.setItem(key, value); } catch { /* (a private window: he cannot come back) */ } },
  forget(key: string) { try { localStorage.removeItem(key); } catch { /* */ } },
};

export function joinCampaign(params: URLSearchParams, fail: (reason: string) => void, code?: string) {
  let state: CampaignView | undefined, socket: WebSocket, connected = false, leaving = false, attempts = 0, returning = false;
  let name = params.get("campaign") ?? "", deadline: number | undefined;
  const page = document.getElementById("campaign")!, player = el("player") as HTMLInputElement;
  const send = (message: CampaignMessage) => { if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message)); };

  /** The address is this player's from now on: a reload brings him back. */
  function remember(who: string) {
    name = who;
    const url = new URL(location.href);
    url.searchParams.set("campaign", who);
    history.replaceState(null, "", url);
  }
  function choose(action: Action) {
    const own = state?.own;
    if (!own || !connected || !own.options.some(o => o.action === action)) return;
    send({ type: "order", round: state!.round, action: own.order === action ? null : action });
  }
  el("release").onclick = () => {
    if (!confirm("Give up this household? The AI decides for it from now on, and anyone can take it over. You cannot undo this.")) return;
    stored.forget(keyOf(state!.world, name));
    send({ type: "release" });
  };
  el("claim").onsubmit = e => {
    e.preventDefault();
    const household = ((e as SubmitEvent).submitter as HTMLButtonElement | null)?.value;
    if (!household || !player.reportValidity()) return;
    el("unclaimed").textContent = "";
    remember(player.value.trim());
    send({ type: "claim", name, household });
  };
  addEventListener("keydown", e => {
    if (page.hidden || e.metaKey || e.ctrlKey || e.altKey || e.repeat || e.target instanceof HTMLInputElement) return;
    const action = /^Digit[1-9]$/.test(e.code) ? actions[Number(e.code[5]) - 1] : undefined;
    if (action) choose(action);
  });

  const family = (h: HouseholdView) => h.name + " " + h.character;
  function told(n: News): string {
    const h = state!.households.find(h => h.id === n.household), own = n.household === state!.own?.household;
    const who = own ? "You" : h ? family(h) : "Lord " + state!.lord.name;
    switch (n.kind) {
      case "claimed": return n.player + " now decides for the house of " + h!.name + ".";
      case "released": return n.player + " has given up the house of " + h!.name + ".";
      case "covered": return "You did not decide in time. Your steward did.";
      case "ill": return who + " has fallen ill.";
      case "worse": return who + " is getting worse.";
      case "died": return who + " has died.";
      case "acted": return who + " " + { recruit: "recruited " + n.amount + (n.amount === 1 ? " man." : " men."), kenjutsu: "practiced kenjutsu.",
        drill: "drilled the army.", give: "gave land to the peasants.", rents: "raised the peasants’ rents.", rest: "did nothing." }[n.action];
    }
  }
  const changes = (change: Partial<Skills>) =>
    skills.flatMap(([s]) => change[s] ? [skillNames[s] + " " + (change[s]! > 0 ? "+" : "−") + Math.abs(change[s]!)] : []).join(", ");

  function status(): string {
    const { households, own, over } = state!;
    if (!connected) return "Reconnecting…";
    if (over) return "Lord " + state!.lord.name + " is dead. These are his samurai’s final ranks.";
    const waiting = households.filter(h => h.player && !h.decided && !h.covered && h.id !== own?.household);
    const left = deadline === undefined ? "" : " " + Math.max(0, Math.ceil((deadline - Date.now()) / 1000)) + " s";
    if (own && !own.order) return left ? "The others are waiting for you:" + left : "Decide what to do this season.";
    if (waiting.length) return "Waiting for " + waiting.map(h => h.player + (h.here ? "" : " (away)")).join(" and ") + (left ? ":" + left : ".");
    return own ? "The season passes." : "";
  }

  function render() {
    const { own, households, lord, year, turn, turns, news, province } = state!, mine = households.find(h => h.id === own?.household);
    page.hidden = false;
    document.title = (mine ? family(mine) + " · " : "") + "OpenSamurai campaign";
    el("title").textContent = province;
    el("date").textContent = "Year " + year + ", season " + turn + " of " + turns + " · under Lord " + lord.name + " of " + lord.seat;
    el("status").textContent = status();
    el("own").hidden = el("turn").hidden = el("release").hidden = !own;
    el("claim").hidden = !!own || state!.over;
    if (own && mine) {
      el("name").textContent = family(mine);
      el("about").textContent = mine.years + " years old, at " + mine.estate + ", " + (ranks[mine.rank - 1] ?? mine.rank + "th") + " among the lord’s samurai";
      el("skills").replaceChildren(...skills.flatMap(([s, label]) => {
        const bar = make("i");
        bar.style.setProperty("--of", own.skills[s] / 1.28 + "%");
        return [make("dt", label), bar, make("dd", String(own.skills[s]))];
      }));
      el("question").textContent = state!.over ? "The campaign is over" : own.order ? "You have decided" : "What will you do?";
      // (the focus stays where it is, for the keyboard)
      const focus = document.activeElement instanceof HTMLButtonElement ? document.activeElement.value : "";
      el("actions").replaceChildren(...(state!.over ? [] : actions.map((action, i) => {
        const option = own.options.find(o => o.action === action), button = make("button", "", "", make("span", i + 1 + "  " + labels[action]),
          make("small", !option ? closed[action] : changes(option.change)));
        button.value = action;
        button.disabled = !option || !connected;
        button.ariaPressed = String(own.order === action);
        button.onclick = () => choose(action);
        return button;
      })));
      if (focus) el("actions").querySelector<HTMLButtonElement>(`[value="${CSS.escape(focus)}"]`)?.focus();
    } else {
      const free = households.filter(h => !h.player);
      el("open").replaceChildren(...free.map(h => {
        const button = make("button", "", "", make("span", "House of " + h.name), make("small", "known for " + (h.advantage === "land" ? "its land" : skillNames[h.advantage!].toLowerCase())));
        button.value = h.id;
        button.disabled = !connected;
        return button;
      }));
      if (!free.length) el("open").replaceChildren(make("p", "Every household has a player. You can watch until one is free."));
    }
    el("households").replaceChildren(...[...households].sort((a, b) => a.rank - b.rank).map(h => make("li", "", h === mine ? "own" : "",
      make("span", String(h.rank)), make("strong", family(h)), make("span", h.player && !state!.over ? h.decided ? "decided" : "deciding" : ""),
      make("small", (h === mine ? "you" : !h.player ? "AI" : h.player + (h.here ? "" : h.covered ? ", away: the AI decides" : ", away")) + " · " + h.estate + " · " + h.years + " years"))));
    el("messages").replaceChildren(...[...news].reverse().map(n => make("li", "", n.household === own?.household ? "own" : "",
      make("time", Math.floor(n.round / turns) + 1 + "." + (n.round % turns + 1) + " "), document.createTextNode(told(n)))));
  }
  setInterval(() => { if (state && connected) el("status").textContent = status(); }, 1000);

  const url = new URL(campaignPath, location.href);
  url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
  function end(reason: string) {
    leaving = true;
    socket.close();
    page.hidden = true;
    fail(reason);
  }
  function connect() {
    if (leaving) return;
    const current = socket = new WebSocket(url);
    returning = false;
    socket.onopen = () => send({ type: "join", code });
    socket.onmessage = ({ data }) => {
      // (the host closes a connection this page has already replaced)
      if (current !== socket) return;
      const reply: CampaignReply = JSON.parse(data);
      if (reply.type === "error") return end(reply.message);
      if (reply.type === "welcome") return stored.set(keyOf(state!.world, name), reply.credential);
      if (reply.type === "refused") {
        if (reply.forget) {
          stored.forget(keyOf(state!.world, name));
          render();
        }
        el(state?.own ? "refused" : "unclaimed").textContent = reply.message;
        return;
      }
      attempts = 0;
      connected = true;
      document.getElementById("setup")!.hidden = document.getElementById("lan-join")!.hidden = true;
      if (!state) player.value = name;
      state = reply;
      deadline = reply.remaining === null ? undefined : Date.now() + reply.remaining;
      const credential = !reply.own && !returning && name ? stored.get(keyOf(reply.world, name)) : null;
      if (credential) {
        returning = true;
        return send({ type: "return", credential });
      }
      el("refused").textContent = "";
      render();
    };
    socket.onclose = () => {
      connected = false;
      if (leaving) return;
      if (!state || ++attempts > 60) return end("Lost the host. Check the connection and retry.");
      render();
      setTimeout(connect, 1000);
    };
  }
  connect();
  addEventListener("pagehide", () => {
    leaving = true;
    socket.close();
  });
  addEventListener("pageshow", e => { if (e.persisted) location.reload(); });
  Object.assign(globalThis, { openSamurai: { campaign: () => state } });
}
