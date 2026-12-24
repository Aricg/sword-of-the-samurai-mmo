// The campaign's page: the household a player decides for, his lord's other samurai and what is told of them.
import "./home.css";
import { windows as art, roadside, brides } from "./windows.ts";
import { joinEncounter } from "./client.ts";
import { overworld, type Mark, type Scene } from "./overworld.ts";
import type { EncounterState } from "./protocol.ts";
import { allocate, balanced, campaignFightPath, campaignPath, foes, sameOrder, speeds, tasks, type Action, type Effort, type AffairView, type CampaignMessage, type CampaignReply, type CampaignView, type Foe, type HouseholdView, type Introduction, type Kin, type News, type Order, type Person, type Quest, type Skills, type Stand, errandOf } from "./world.ts";

const el = (id: string) => document.getElementById("campaign-" + id)!;
function make<K extends keyof HTMLElementTagNameMap>(tag: K, text = "", className = "", ...children: Node[]) {
  const e = document.createElement(tag);
  if (text) e.textContent = text;
  if (className) e.className = className;
  e.append(...children);
  return e;
}

const labels: Record<Exclude<Action, "rest">, string> = { recruit: "Recruit men", kenjutsu: "Practice kenjutsu", drill: "Drill your army",
  give: "Give land to the peasants", rents: "Raise the rice tax" };
const closed = { give: "too little land", rents: "not possible now" };
/** What the lord asks, in RP's words on its status screen, the order that takes it up, and what was done, for the news. */
const quests: Record<Quest, [asked: string, order: string, done: string]> = {
  bandits: ["Bandits are robbing villages near the lord’s castle.", "Drive off the bandits", "drove the bandits from the villages"],
  swordsman: ["At your lord’s castle, a swordsman craves a duel.", "Meet the swordsman", "beat the swordsman who craved a duel"],
  hostage: ["Peasants near your lord’s castle hold a hostage.", "Free the peasants’ hostage", "freed the peasants’ hostage"],
  ronin: ["Ronin are menacing travelers near the lord’s castle.", "Drive off the ronin", "drove off the ronin"],
  assassin: ["An assassin has been cornered in your lord’s castle.", "Hunt down the assassin", "caught the assassin in the castle"],
  castle: ["The lord would like an enemy castle taken.", "Take the enemy castle", "took an enemy castle"],
  pass: ["The lord wants the enemy cleared from the pass.", "Clear the pass", "cleared the enemy from the pass"],
  invasion: ["The lord wants the enemy invasion force destroyed.", "Destroy the invasion force", "destroyed the enemy invasion force"],
  monks: ["Your lord wants the warrior-monks army defeated.", "Defeat the warrior-monks", "defeated the warrior-monks"],
};
/** RP's words, for one whom the daimyo asks. */
const askedBy = (quest: Quest, daimyo: boolean) => daimyo ? quests[quest][0].replace(/[Yy]our lord’s|the lord’s/g, "the daimyo’s").replace(/^(The|Your) lord/, "The daimyo") : quests[quest][0];
/** Whom he meets, after RP's own windows (0xF1 to 0xFA): how it begins, what fighting them means, and what they are called in the news. */
const meetings: Record<Foe, [title: string, deed: string, name: string]> = {
  thieves: ["Thieves on the road show you no respect", "Draw your sword in the defense of honor", "a band of thieves"],
  ronin: ["Drunken ronin in a village make remarks about your appearance", "Teach them a lesson", "drunken ronin"],
  ninja: ["A strangled cry wakes you in a village inn. Have assassins followed you?", "Take your sword and find them", "ninja"],
  kidnappers: ["A headman begs for your help: bandits have carried off his wife", "Enter their den and free her", "the kidnappers of a headman’s wife"],
  bandits: ["You have found the fortress of the bandits who plague this district", "Enter it and fell them all", "the bandits in their fortress"],
  pirates: ["An informer shows you the hidden fortress of the coast’s pirates", "Enter it and find their leader", "the pirates of the coast"],
  swordsman: ["A travelling samurai wants to prove that his school is better than yours", "Accept his challenge", "a travelling samurai"],
  brothers: ["Three brothers practice by the side of the path, and ask you for a duel each", "Fight one after the other", "three brothers"],
  monk: ["“Do not gaze so at me!” shrieks a monk. “I can take your head as easily as I pick a flower!”", "Draw your sword", "a violent monk"],
  bullies: ["A boastful gang of armed bullies blocks the road", "Clear the road", "the bullies who blocked the road"],
};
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
  let state: CampaignView | undefined, socket: WebSocket, connected = false, leaving = false, attempts = 0, returning = false, secret: string | null = null;
  let name = params.get("campaign") ?? "", deadline: number | undefined, answerBy: number | undefined;
  const page = document.getElementById("campaign")!, player = el("player") as HTMLInputElement;
  const send = (message: CampaignMessage) => { if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message)); };
  const field = overworld(send, () => {
    const gates = state?.own?.options.filter(o => o.order.action === "visit" || o.order.action === "home") ?? [];
    if (gates.length === 1) choose(gates[0].order);
    // (below a castle there are several houses)
    else {
      turnTo("orders");
      el("actions").querySelector<HTMLButtonElement>('[value^="visit "], [value=home]')?.focus();
    }
  }, () => {
    if (introduction.length) introduction.shift();
    else if (preview) preview = undefined;
    else pending.shift();
    field.show(waiting());
  });

  /** What his part of the page shows: what he can do, his family, or who is held where. */
  const tabs = ["orders", "family", "hostages", "lord"] as const;
  let shown: typeof tabs[number] = "orders";
  function turnTo(tab: typeof shown, focus = false) {
    shown = tab;
    for (const t of tabs) {
      const button = el("tab-" + t) as HTMLButtonElement;
      el(t).hidden = t !== tab;
      button.ariaSelected = String(t === tab);
      button.tabIndex = t === tab ? 0 : -1;
    }
    if (focus) el("tab-" + tab).focus();
  }
  for (const t of tabs) el("tab-" + t).onclick = () => turnTo(t);
  el("tabs").onkeydown = e => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key], i = tabs.indexOf(shown);
    const to = step ? tabs[(i + step + tabs.length) % tabs.length] : e.key === "Home" ? tabs[0] : e.key === "End" ? tabs[tabs.length - 1] : undefined;
    if (!to) return;
    e.preventDefault();
    // (the map is walked with the same keys)
    e.stopPropagation();
    turnTo(to, true);
  };

  const pace = speeds.map(speed => {
    const button = make("button", speed ? speed + "×" : "Pause");
    button.value = String(speed);
    button.title = speed ? "Set the shared clock to " + speed + "×" : "Pause the campaign for everyone";
    button.onclick = () => send({ type: "speed", speed });
    el("speed").append(button);
    return { button, speed };
  });
  const season = el("season") as HTMLProgressElement;
  const balance = el("balance") as HTMLButtonElement;
  balance.title = "Divide effort evenly among tasks that can still improve";
  balance.onclick = () => send({ type: "effort", effort: balanced(state!.own!.estate!.yields) });
  // Keep these elements in place through map and clock updates, including mid-drag.
  let draft: Effort | undefined;
  const sliders = tasks.map(task => {
    const input = make("input"), label = make("label", labels[task]), percent = make("output");
    const bar = make("progress"), detail = make("small");
    input.type = "range";
    input.id = label.htmlFor = "campaign-" + task;
    input.min = "0";
    input.max = "100";
    bar.setAttribute("aria-label", labels[task] + " progress");
    input.oninput = () => {
      draft = allocate(state!.own!.estate!.effort, task, input.valueAsNumber);
      updateTime();
    };
    input.onchange = () => {
      if (draft) {
        send({ type: "effort", effort: draft });
        preview = { window: training[task], text: labels[task] + " · " + draft[task] + "% of estate work" };
        field.show(scene());
      }
      draft = undefined;
    };
    el("sliders").append(make("div", "", "estate-task", label, input, percent, bar, detail));
    return { task, input, percent, bar, detail };
  });
  function showClock() {
    const { own, clock, over } = state!, estate = own?.estate;
    el("clock").hidden = !clock || over;
    el("speed").hidden = !own;
    el("estate").hidden = !estate || over;
    if (!connected || !estate) draft = undefined;
    if (!clock || over) return;
    for (const { button, speed } of pace) {
      button.disabled = !connected || !own;
      button.ariaPressed = String(speed === clock.speed);
    }
    if (estate) {
      const idle = tasks.reduce((sum, task) => sum + (estate.yields[task] ? 0 : estate.effort[task]), 0);
      const full = !Object.keys(estate.yields).length;
      balance.disabled = !connected || full;
      for (const { input } of sliders) input.disabled = !connected;
      el("production").textContent = !estate.home ? "No production until you return home." :
        full ? "All three tasks have reached their limits." :
        idle ? idle + "% idle. Balance to reassign effort." :
        own.busy ? "No work gets done until your fight is over." :
        !clock.running ? "Work resumes with the campaign clock." : "Divide 100% among the three tasks.";
      el("decrees").hidden = !estate.home;
      el("decrees").textContent = estate.decreeUsed ? "Land or taxes · Available next season" : "Land or taxes · Once per season";
    }
    updateTime();
  }
  /** Animate only the display. The host applies every gain and owns the time remaining. */
  function updateTime() {
    const { clock, own, over } = state!;
    if (!clock || over) return;
    const { running, speed, pace, elapsed } = clock;
    const left = running && deadline !== undefined ? Math.max(0, deadline - Date.now()) : 0;
    const delta = running ? Math.max(0, clock.season - elapsed - left * pace) : 0;
    season.max = clock.season;
    season.value = elapsed + delta;
    // (nobody loses time to somebody else's fight)
    const time = running ? Math.ceil(left / 1000) + "s left" + (pace < speed ? " · " + pace + "× while anyone fights" : "") : clock.held ? "Season held" : "Paused";
    if (el("time").textContent !== time) el("time").textContent = time;
    const estate = own?.estate;
    if (!estate) return;
    const worked = own.busy ? 0 : delta;
    for (const { task, input, percent, bar, detail } of sliders) {
      const share = (draft ?? estate.effort)[task], gain = estate.yields[task];
      if (input.valueAsNumber !== share) input.valueAsNumber = share;
      if (percent.value !== share + "%") percent.value = input.ariaValueText = share + "%";
      // (the bar fills over a season at 100%; what it holds at the season's end is paid out in proportion)
      bar.max = clock.season * 100;
      const done = estate.progress[task] + (estate.home && gain ? worked * estate.effort[task] : 0);
      bar.value = Math.min(bar.max, done);
      const rest = estate.home && gain ? (clock.season - elapsed - delta) * share : 0;
      const expected = gain ? Math.min(gain, Math.floor(gain * (done + rest) / bar.max + 1e-9)) : 0;
      const skill = { recruit: expected === 1 ? "troop" : "troops", kenjutsu: "swordsmanship", drill: "generalship" }[task];
      const preview = gain ? "+" + expected + " of " + gain + " " + skill + " this season" : "At limit";
      if (detail.textContent !== preview) detail.textContent = preview;
    }
  }

  /** The address is this player's from now on: a reload brings him back. */
  function remember(who: string) {
    name = who;
    const url = new URL(location.href);
    url.searchParams.set("campaign", who);
    history.replaceState(null, "", url);
  }
  /** What he can choose from, numbered as the keys that choose it. Away from home there is little to do. */
  function choices() {
    const { own, households } = state!, mine = households.find(h => h.id === own!.household)!, home = mine.host === mine.id;
    const option = (order: Order) => own!.options.find(o => sameOrder(o.order, order));
    const rows: { order: Order | "return"; label: string; detail: string }[] = [];
    const mapped = own!.canWalk !== undefined;
    if (option({ action: "home" })) rows.push({ order: { action: "home" }, label: mapped ? mine.castle ? "Enter your castle" : "Enter your estate" : "Ride home", detail: mapped ? "" : "at season’s end" });
    // (no order, only a walk: he is asked at his gate whether to go in)
    if (mapped && !home && !option({ action: "home" })) rows.push({ order: "return", label: "Return home", detail: "walk to your own gate" });
    if (option({ action: "usurp" })) rows.push({ order: { action: "usurp" }, label: "Take Lord " + state!.lord.name + "’s place by force", detail: "all your men, and your life" });
    const murder = option({ action: "assassinate", target: state!.lord.id });
    if (murder) rows.push({ order: murder.order, label: "Assassinate Lord " + state!.lord.name, detail: "your life, even if you flee. If he dies, his first samurai succeeds him: " + changes(murder.change) });
    if (home) for (const action of ["give", "rents"] as const) {
      const o = option({ action });
      const blocked = own!.busy || (state!.clock?.speed && !state!.clock.running);
      const reason = own!.estate?.decreeUsed || own!.travelled ? "next season" : own!.order ? "order pending" :
        blocked ? "unavailable now" : closed[action];
      rows.push({ order: { action }, label: labels[action], detail: o ? changes(o.change) : reason });
    }
    const bride = own!.bride, suit = option({ action: "court" }), heir = own!.family.find(r => r.heir), leave = option({ action: "retire" });
    if (bride && suit) rows.push({ order: suit.order, label: "Ask for the bride’s hand", detail: "if nobody of higher rank does: " + changes(suit.change) });
    if (heir && leave) rows.push({ order: leave.order, label: "Leave the house to " + heir.name, detail: changes(leave.change) });
    // (what the lord asks is done from his castle, so it is ordered here as well as in the Lord tab)
    for (const request of own!.requests) {
      const errand = errandOf(request.quest), o = option({ action: errand });
      if (o) rows.push({ order: o.order, label: quests[request.quest][1], detail: (errand === "campaign" ? "your men in battle" : "your life") + ": " + (changes(o.change) || "the lord’s favor") });
    }
    const others = households.filter(h => h !== mine), aid = own!.aid, helped = aid && option({ action: "aid", target: aid.household });
    if (aid && helped) rows.push({ order: helped.order, label: "Help defend " + family(households.find(h => h.id === aid.household)!) + " against " + aid.men + " invaders",
      detail: "all your men in battle at season’s end: " + [changes(helped.change), aid.owed && "he owes you " + aid.owed].filter(Boolean).join(", ") });
    for (const h of others) {
      const o = option({ action: "challenge", target: h.id });
      if (o) rows.push({ order: o.order, label: "Insult " + family(h), detail: ["he loses " + o.refusal + " honor or fights", changes(o.change)].filter(Boolean).join(", ") });
    }
    for (const h of others) {
      const o = option({ action: "tea", target: h.id });
      if (o?.tea) {
        // (RP's words for it on its status screen, 2209:0929)
        const { regard, chance } = o.tea, much = ["mildly", "moderately", "intensely"][Math.min(2, Math.floor(Math.abs(regard) / 15))];
        rows.push({ order: o.order, label: "Invite " + family(h) + " to a tea ceremony", detail: (regard ? "he " + (regard < 0 ? much + " dislikes you" : "is " + much + " friendly") + ", and " : "") + "accepts " + chance + " times in 100" });
      }
    }
    for (const h of others) {
      const o = option({ action: "raid", target: h.id });
      const held = own!.family.filter(r => r.held === h.id).map(r => r.name).join(" and ");
      if (o) rows.push({ order: o.order, label: "Raid " + family(h), detail: ["all your men in battle", held && (h.player ? "frees " + held + " if you win" : "he will have " + held + " killed"), changes(o.change)].filter(Boolean).join(", ") });
    }
    for (const h of others) {
      const o = h.id !== state!.lord.id && option({ action: "assassinate", target: h.id });
      if (o) rows.push({ order: o.order, label: "Murder " + family(h), detail: ["your life, or if he dies", changes(o.change)].filter(Boolean).join(": ") });
    }
    for (const h of others) {
      const o = option({ action: "rescue", target: h.id }), captive = o && firstOf(own!.family.filter(r => r.held === h.id));
      if (o && captive) rows.push({ order: o.order, label: "Rescue " + relation(captive) + " " + captive.name + " from " + family(h), detail: ["land if you are caught, or your life. If it succeeds", changes(o.change)].filter(Boolean).join(": ") });
    }
    for (const h of others) for (const action of ["ransom", "restore"] as const) {
      const o = option({ action, target: h.id }), hostage = o && firstOf(own!.hostages.filter(r => r.household === h.id));
      if (o && hostage) rows.push({ order: o.order, label: (action === "ransom" ? "Offer " : "Give ") + family(h) + " his " + relation(hostage) + " " + hostage.name + (action === "ransom" ? " for land" : " back"), detail: "if he agrees: " + (changes(o.change) || "nothing to gain") });
    }
    for (const h of others) {
      const o = option({ action: "kidnap", target: h.id });
      if (o) rows.push({ order: o.order, label: "Kidnap one of " + family(h) + "’s family", detail: "land and half your own honor if you are caught, or your life" + (h.host === h.id ? "" : ". He is away") });
    }
    const visits: typeof rows = [];
    for (const h of others) {
      const o = h.id !== state!.lord.id && option({ action: "visit", target: h.id });
      if (o) visits.push({ order: o.order, label: mapped ? "Enter " + (h.castle ? state!.lords.find(l => l.id === h.id)!.seat : "the " + h.name + " estate") : "Ride to " + family(h), detail: [h.host !== h.id && "away", !mapped && "at season’s end"].filter(Boolean).join(" · ") });
    }
    if (option({ action: "visit", target: state!.lord.id })) visits.push({ order: { action: "visit", target: state!.lord.id }, label: mapped ? "Enter " + state!.lord.seat : "Ride to Lord " + state!.lord.name, detail: mapped ? "" : "at season’s end" });
    // (at home its own keys come first: below a castle the neighbours' doors are always open)
    if (mapped && mine.cell !== undefined) rows.unshift(...visits);
    else rows.push(...visits);
    // A rival can leave while a challenge is still pending. The player can always withdraw it.
    if (own!.order && !option(own!.order)) rows.unshift({ order: own!.order, label: "Withdraw order", detail: "no longer possible" });
    return rows.map(row => ({ ...row, open: row.order === "return" ? !!own!.free : !!option(row.order) || sameOrder(own!.order, row.order) }));
  }
  function choose(order: Order | "return") {
    if (order === "return") {
      if (connected) {
        introduction = [];
        pending.length = 0;
        preview = undefined;
        field.show(undefined);
        field.goHome();
      }
      return;
    }
    const own = state?.own;
    if (!own || !connected || (!sameOrder(own.order, order) && !own.options.some(o => sameOrder(o.order, order)))) return;
    field.cancel();
    preview = undefined;
    if (!sameOrder(own.order, order) && (order.action === "kidnap" || order.action === "rescue" || order.action === "assassinate")) {
      const mission = { kidnap: "take a hostage", rescue: "free your captive", assassinate: "target" in order && order.target === state!.lord.id ? "strike at your lord" : "strike at your rival" };
      preview = { window: art.night, text: "At nightfall you plan to slip past the guards and " + mission[order.action] + "." };
    }
    send({ type: "order", round: state!.planning, order: sameOrder(own.order, order) ? null : order });
  }
  const answer = (accept: boolean) => { if (state?.challenge) send({ type: "answer", challenge: state.challenge.action, accept }); };
  el("accept").onclick = () => answer(true);
  el("refuse").onclick = () => answer(false);
  const agree = (accept: boolean) => { if (state?.bargain) send({ type: "agree", bargain: state.bargain.action, accept }); };
  el("agree").onclick = () => agree(true);
  el("decline").onclick = () => agree(false);

  const face = (fight: boolean) => {
    const met = state?.own?.met ?? state?.own?.joins;
    if (!met) return;
    // (he is going nowhere until the host has answered)
    field.cancel();
    send({ type: "face", round: state!.planning, fight, encounter: met.action });
  };
  el("fight").onclick = () => face(true);
  el("pass").onclick = () => face(false);

  el("stand-person").onclick = () => { if (state?.war) send({ type: "stand", war: state.war.action, stand: "defense", inPerson: true }); };
  for (const side of ["assault", "defense", "away"] as Stand[]) el("stand-" + side).onclick = () => {
    if (state?.war) send({ type: "stand", war: state.war.action, stand: side });
  };

  /** His fight, in this page's place until he comes back from it. `left`: the last one he did come back from. */
  let bout: AbortController | undefined, left = "";
  const fighting = () => (globalThis as { openSamurai?: { encounter?(): EncounterState | undefined } }).openSamurai?.encounter?.();
  function comeBack() {
    const id = fighting()?.id;
    left = id ? id.action + "." + id.step : state!.own?.fight ?? "";
    bout?.abort();
    bout = undefined;
    render();
  }
  function goAndFight() {
    const { own } = state!;
    if (own?.fight && !bout && secret && own.fight !== left) {
      bout = new AbortController();
      joinEncounter(params, () => {}, code, { path: campaignFightPath, credential: secret, signal: bout.signal, leave: comeBack });
    } else if (bout && !own?.fight) {
      // (how it ended is told on the other connection, perhaps a little later)
      const { signal } = bout;
      setTimeout(() => { if (!signal.aborted && !state?.own?.fight && fighting()?.phase !== "over") comeBack(); }, 2000);
    }
  }
  // The roster and the admin tab beside it.
  const roster = [["standing", "households"], ["tab-admin", "admin"]] as const;
  let rostered = 0, kicking = false;
  function rosterTo(i: number, focus = false) {
    rostered = i;
    roster.forEach(([tab, panel], j) => {
      const button = el(tab) as HTMLButtonElement;
      el(panel).hidden = j !== i;
      button.ariaSelected = String(j === i);
      button.tabIndex = j === i ? 0 : -1;
    });
    if (focus) el(roster[i][0]).focus();
  }
  roster.forEach(([tab], i) => el(tab).onclick = () => rosterTo(i));
  el("roster").onkeydown = e => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    e.stopPropagation();
    rosterTo((rostered + step + roster.length) % roster.length, true);
  };
  function kick(h: HouseholdView) {
    if (!confirm("Kick " + h.player + " from the house of " + h.name + "? The AI decides for it from now on, and anyone can take it over.")) return;
    el("unkicked").textContent = "";
    kicking = true;
    send({ type: "kick", household: h.id });
  }

  el("restart").onclick = () => {
    if (!confirm("Start a new game for everyone, at year one in another province? This game ends now for every player.")) return;
    el("unkicked").textContent = "";
    kicking = true;
    send({ type: "restart" });
  };

  el("release").onclick = () => {
    if (!confirm("Give up this household? The AI decides for it from now on, and anyone can take it over. You cannot undo this.")) return;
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
    if (page.hidden || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.repeat || e.target instanceof HTMLInputElement) return;
    // (only while he sees the numbers)
    if (/^Digit[1-9]$/.test(e.code) && state?.own && shown === "orders") {
      const row = choices()[Number(e.code[5]) - 1];
      if (row) choose(row.order);
    }
  });

  /** Whose profile is open. Anything that names somebody opens it with a `data-profile`. */
  let profiled = "";
  const dialog = el("profile") as HTMLDialogElement;
  page.addEventListener("click", e => {
    const id = (e.target as Element).closest<HTMLElement>("[data-profile]")?.dataset.profile;
    if (!id || !state?.profiles[id]) return;
    profiled = id;
    showProfile();
    if (!dialog.open) dialog.showModal();
  });
  el("profile-close").onclick = () => dialog.close();
  dialog.onclick = e => { if (e.target === dialog) dialog.close(); };
  // (the map and the numbered orders listen to the whole window)
  dialog.onkeydown = e => e.stopPropagation();
  const naming = (id: string, text: string) => {
    const button = make("button", text, "campaign-who");
    button.dataset.profile = id;
    button.title = "Stats, family and hostages";
    return button;
  };

  const place = (name: string) => name.endsWith(" Castle") ? name : "the " + name;
  const lordOf = (household: string) => state!.lords.find(l => l.id === state!.households.find(h => h.id === household)!.lord)!;
  const family = (h: HouseholdView) => h.name + " " + h.character;
  /** Anybody's, a lord's too who is not among the households. */
  const master = (id: string) => { const h = state!.households.find(h => h.id === id); return h ? family(h) : "Lord " + state!.lords.find(l => l.id === id)!.name; };
  const relation = (r: Kin) => r.heir ? "heir" : r.kind;
  /** Whom a kidnapper takes, or a rescuer brings home, first. */
  const firstOf = <T extends Kin>(all: T[]) => all.find(r => r.heir) ?? all.find(r => r.kind === "wife") ?? all[0];
  function told(n: News): string {
    const { households, own, lords, names } = state!, house = (id: string) => ({ name: names[id] });
    // (who was lord at the time. Older news does not say.)
    const now = lords.find(l => l.id === (households.find(h => h.id === n.household)?.lord ?? n.household)) ?? state!.lord;
    const lord = { id: now.id, name: n.lord ?? now.name, seat: n.castle ?? now.seat }, above = names[n.household] + " " + n.who === lord.name;
    const mine = (id: string) => id === own?.household, name = (p: Person) => house(p.household).name + " " + p.name;
    const castle = "Lord " + lord.name + "’s castle", whose = (p: Person) => mine(p.household) ? "your" : name(p) + "’s";
    const who = mine(n.household) ? "You" : above ? "Lord " + lord.name : name({ household: n.household, name: n.who });
    const him = "whom" in n && n.whom ? mine(n.whom.household) ? "you" : name(n.whom) : "";
    switch (n.kind) {
      case "claimed": return n.player + " now decides for " + (n.house && n.house !== n.player ? "the house of " + n.house + ", which bears his name" : "the house of " + n.player) + (lord.id === state!.lord.id || above ? "." : ", under Lord " + lord.name + ".");
      case "released": return n.player + " has given up his house, which is the house of " + house(n.household).name + " again.";
      case "ended": return n.house + " " + n.who + " died without an heir, and the house of " + n.house + " died with him. " + n.player + "’s game is over. The house of " + house(n.household).name + " takes its place.";
      case "kicked": return n.player + " was kicked from his house, which is the house of " + house(n.household).name + " again. The AI decides for it now.";
      case "covered": return n.bargain ? "You gave no answer in time, and your steward sent your visitor away." : n.war ? "You did not choose a side in time, and stayed out of it." : n.insult ? "You did not answer the insult in time. Your steward did." : "You did not decide in time. Your steward did.";
      case "ill": return (n.daimyo ? "The daimyo" : who) + " has fallen ill.";
      case "worse": return (n.daimyo ? "The daimyo" : who) + " is getting worse.";
      case "died": return (n.daimyo ? "The daimyo" : who) + " has died.";
      case "inherited": return who + (who === "You" ? ", the first of his samurai, succeed Lord " : ", the first of his samurai, succeeds Lord ") + lord.name + ".";
      case "reduced": return "The house of " + names[n.household] + " has lost its castle, and serves as samurai now.";
      case "ascended": return (who === "You" ? "You are" : names[n.household] + " " + n.who + " is") + " lord of " + n.seat + " now.";
      case "serves": return who + " now " + (who === "You" ? "serve" : "serves") + " " + (him === "you" ? "you" : "Lord " + him) + ".";
      case "daimyo": return (who === "You" ? "You are" : who + " is") + " the new daimyo.";
      case "visited": return who + " entered " + (n.to === lord.id && !mine(n.to) ? "Lord " + lord.name + "’s castle" : lords.some(l => l.id === n.to) && !mine(n.to) ? "the castle of " + names[n.to] : (mine(n.to) ? "your" : "the " + house(n.to).name) + " estate") + ".";
      case "returned": return who + " returned home.";
      case "missed": return n.terms ? "You could not offer " + him + " a hostage any more." : n.night ? "There was nobody at " + whose(n.whom) + " house for you to " + (n.night === "kidnap" ? "carry off." : "bring home.") : "You came to " + (n.raid ? "raid " : n.murder ? "murder " : n.tea ? "invite " : "insult ") + him + ", but he had left.";
      case "tea": return n.accepted ? him + " came to your tea ceremony, and thinks better of you now." : him + " curtly refused your invitation to a tea ceremony.";
      case "refused": return him[0].toUpperCase() + him.slice(1) + " insulted " + (who === "You" ? "you" : who) + ", who pretended not to hear. The whole province knows.";
      case "parted": return "The duel between " + (who === "You" ? "you" : who) + " and " + him + " did not take place.";
      case "changed": return "It left you with " + changes(n.change) + ".";
      case "rose": return who + " marched on " + castle + ".";
      case "raided": return who + " marched on " + whose(n.whom) + (above ? " castle." : " estate.");
      case "fought": return n.won === null ? "The battle between " + (who === "You" ? "you" : who) + " and " + him + " ended with nobody the winner."
        : n.won ? who + " beat " + (him === "you" ? "your" : him + "’s") + " men at " + (him === "you" ? "your" : "the") + (above ? " castle." : " estate.")
        : him[0].toUpperCase() + him.slice(1) + " beat " + (who === "You" ? "your" : who + "’s") + " men back.";
      case "sided": return who + " sent " + n.men + (n.men === 1 ? " man " : " men ") + (n.stand === "assault" ? "to help in the " + (him ? "raid." : "assault.") : "to defend " + (him || "the lord") + ".");
      case "stormed": {
        const dead = n.fell.map(p => mine(p.household) ? "You" : name(p)), lost = dead.length ? " " + dead.join(" and ") + " fell." : "";
        return (n.stage === "battle" ? n.won ? "The lord’s army is beaten, and the way into " + castle + " is open." : "The assault on " + castle + " was beaten back."
          : n.stage === "melee" ? n.won ? who + " reached Lord " + lord.name + " in his castle." : who + " never reached Lord " + lord.name + "."
          : n.won ? who + " won the duel with Lord " + lord.name + "." : who + " lost the duel with Lord " + lord.name + ".") + lost;
      }
      case "murdered": return n.by ? "It was " + name(n.by) + " who murdered you in your house." : (who === "You" ? "Your " + n.who : who) + " was found dead, slain by an assassin. Nobody knows whose hand it was.";
      case "foiled": {
        const dead = n.by.map(p => mine(p.household) ? "you" : name(p)).join(" and ");
        return dead[0].toUpperCase() + dead.slice(1) + (n.by.length > 1 || dead === "you" ? " were" : " was") + " cut down at night in " + (who === "You" ? "your" : who + "’s") + (above ? " castle" : " house") + ", having come to " + (n.night ? n.night === "kidnap" ? "carry off one of the family." : "free a hostage." : "murder " + (who === "You" ? "you." : "him."));
      }
      case "kidnapped": return n.whose ? "You took " + name(n.whose) + "’s " + relation(n.relative) + " " + n.relative.name + " to your house. Only the two of you know."
        : name(n.by) + " came at night and took your " + relation(n.relative) + " " + n.relative.name + " away as a hostage.";
      case "freed": {
        const { name: called } = n.relative;
        if (n.whose && (n.how === "ransom" || n.how === "restore")) return name(n.whose) + " has his " + relation(n.relative) + " " + called + " back, " + (n.how === "ransom" ? "and paid you for it with land." : "and thanks you for it.");
        if (n.how === "ransom" || n.how === "restore") return "Your " + relation(n.relative) + " " + called + " is home again. You " + (n.how === "ransom" ? "paid " + name(n.from) + " for it with land." : "had to thank " + name(n.from) + " for it.");
        if (n.whose) return (n.how === "rescued" ? name(n.whose) + " came at night and brought " : n.how === "won" ? name(n.whose) + " won the battle, and you had to send " : "You sent ") + relation(n.relative) + " " + called + " home" + (n.how === "sent" ? " to " + name(n.whose) : "") + ". You have one hostage less.";
        return (n.how === "rescued" ? "You brought your " : "Your ") + relation(n.relative) + " " + called + (n.how === "rescued" ? " home from " : n.how === "won" ? " is free after your victory over " : " was sent home by ") + name(n.from) + (n.how === "rescued" ? "’s house." : ".");
      }
      case "ransomed": return n.victim ? "Your guards caught " + him + " at night, who had come to " + (n.night === "kidnap" ? "carry off one of your family" : "free a hostage") + ", and let him go for land worth " + n.land + "."
        : "You were caught at night in " + him + "’s house, and let go for land worth " + n.land + "." + (n.night === "kidnap" ? " You owe him for what you meant to do." : "");
      case "bribed": return n.victim ? him[0].toUpperCase() + him.slice(1) + " gave you land worth " + n.land + ", so that you leave his family alone."
        : "You gave " + him + " land worth " + n.land + ", and he leaves your family alone.";
      case "declined": return n.captor ? him[0].toUpperCase() + him.slice(1) + " would not " + (n.terms === "ransom" ? "pay for his " : "be in your debt for his ") + relation(n.relative) + " " + n.relative.name + ", who stays with you."
        : "You refused what " + him + " wanted for your " + relation(n.relative) + " " + n.relative.name + ", who stays with him.";
      case "avenged": return "In retaliation for " + (who === "You" ? "your" : who + "’s") + " attack, " + name(n.by) + " had " + n.relatives.map(r => (who === "You" ? "your " : "his ") + relation(r) + " " + r.name).join(" and ") + " killed, whom he held hostage.";
      case "crept": return n.night ? n.victim ? him[0].toUpperCase() + him.slice(1) + " came at night for " + (n.night === "kidnap" ? "one of your family" : "his hostage") + ", and left alone. Only the two of you know."
          : "You left " + him + "’s house in the night without a hostage."
        : n.victim ? him[0].toUpperCase() + him.slice(1) + " came at night to murder you, and you lived through it. Only the two of you know."
        : "You left " + him + "’s house in the night, and he lives. Nobody else knows you were there.";
      case "asked": return askedBy(n.quest, !!n.daimyo);
      case "forgotten": return (n.daimyo ? "The daimyo" : "Lord " + lord.name) + " no longer asks for it: " + askedBy(n.quest, !!n.daimyo)[0].toLowerCase() + askedBy(n.quest, !!n.daimyo).slice(1);
      case "beset": return (who === "You" ? "Your estate is" : (above ? "Lord " + lord.name + "’s castle" : who + "’s estate") + " is") + " under attack by a group of " + n.men + " invaders."
        + (who === "You" ? " They come at the end of the season. The others may bring their men to help." : " He asks for help, at the end of the season.");
      case "aiding": return who + " brought " + (who === "You" ? "your" : "his") + " men to help defend " + (him === "you" ? "you" : him) + ".";
      case "defended": return n.whom
        ? (n.won === null ? "The defence of " + whose(n.whom) + " estate was never fought." : "You helped defend " + whose(n.whom) + " estate, and the invaders were " + (n.won ? "beaten." : "too strong.")) + (n.honor ? " " + changes({ honor: n.honor }) + "." : "")
        : n.won === null ? "The battle with the invaders " + (who === "You" ? "at your estate" : "at " + whose({ household: n.household, name: n.who }) + " estate") + " was never fought."
        : n.won ? who + " beat back the invaders." : "The invaders beat " + (who === "You" ? "your" : who + "’s") + " men" + (n.land ? ", and " + (who === "You" ? "you" : "he") + " lost land worth " + n.land + "." : ".");
      case "served": return n.end === "won" && n.lent ? who + " brought " + (who === "You" ? "your" : "his") + " men to " + quests[n.quest][1].toLowerCase() + ", and shares in the victory" + (mine(n.household) ? ": " + changes({ honor: n.honor, land: n.land }) + "." : ".")
        : n.end === "won" ? who + " " + quests[n.quest][2] + (n.honor || n.land ? ", as was asked" + (mine(n.household) ? ": " + changes({ honor: n.honor, land: n.land }) + "." : ".") : ".")
        : n.end === null ? "You never finished what the lord asked: " + quests[n.quest][1].toLowerCase() + "."
        : n.end === "lost" ? (who === "You" ? "Your" : who + "’s") + " army was beaten, sent to " + quests[n.quest][1].toLowerCase() + "."
        : who + (n.end === "fell" ? " fell trying to " : " gave up trying to ") + quests[n.quest][1].toLowerCase() + ".";
      case "met": return n.end === null ? "Your fight with " + meetings[n.foe][2] + " was never finished."
        : who + { won: " overcame ", fell: " fell in a fight with ", fled: " ran away from " }[n.end] + meetings[n.foe][2] + (n.end === "won" ? " on the way." : ".");
      case "executed": return who + " paid for it with " + (who === "You" ? "your" : "his") + " life.";
      case "dispersed": return (n.private ? "Your night at the house of " + him : him ? "The battle between " + (who === "You" ? "you" : who) + " and " + him : "The fight for " + castle) + " was never finished, and everyone went home.";
      case "usurped": return who + " killed Lord " + lord.name + " and took his castle.";
      case "succeeded": return house(n.household).name + " " + n.by + (n.heir ? ", his heir," : "") + " takes over the house of " + house(n.household).name + (mine(n.household) ? ". You decide for him now." : ".");
      case "retired": return who + " withdrew from the world and left the house to " + (who === "You" ? "your" : "his") + " heir, " + n.by + (who === "You" ? ". You decide for him now." : ".");
      case "bride": return (n.daimyo ? "The daimyo" : who) + (who === "You" && !n.daimyo ? " look" : " looks") + " for a husband for a young lady of good family.";
      case "courted": return "You asked for the bride’s hand.";
      case "wed": return who + " married the bride, for land worth " + n.dowry + ".";
      case "jilted": return "The bride went to " + name(n.by) + " and not to you.";
      case "born": return who + (who === "You" ? " have" : " has") + " a " + (n.son ? "son" : "daughter") + ", " + n.child + (n.heir ? ", who will inherit the house." : ".");
      case "duelled": {
        const [first, second] = n.fates, people = [who, him[0].toUpperCase() + him.slice(1)];
        const fate = { fell: "fell", withdrew: "fled", surrendered: "surrendered", survived: "walked away" };
        return who + " insulted " + him + " and they fought. " + (first === "fell" && second === "fell" ? "Both fell."
          : n.won === null ? "Nobody won." : people[+n.won] + " " + fate[n.fates[+n.won]] + ".");
      }
      case "acted": return who + " " + { recruit: "recruited " + n.amount + (n.amount === 1 ? " man." : " men."), kenjutsu: "practiced kenjutsu.",
        drill: "drilled the army.", give: "gave land to the peasants.", rents: "raised taxes.", rest: "did nothing." }[n.action];
    }
  }
  const requests: Record<Quest, number> = {
    bandits: art.bandits, swordsman: art.swordsman, hostage: art.hostage, ronin: art.ronin, assassin: art.assassin,
    castle: art.castle, pass: art.pass, invasion: art.march, monks: art.monks,
  };
  function windowOf(n: News, me: HouseholdView): number | undefined {
    const first = n.household === me.id, second = "whom" in n && n.whom?.household === me.id;
    const own = state!.own!;
    switch (n.kind) {
      case "asked": return own.requests.some(r => r.quest === n.quest) ? requests[n.quest] : undefined;
      case "bride": return own.bride ? art.bride : undefined;
      case "visited":
        if (n.to === me.id && !first && me.host === me.id) return art.visit;
        if (first) return state!.lords.some(l => l.id === n.to) ? art.court : art.manor;
        return;
      case "raided": return second ? art.invasion : first ? art.march : undefined;
      case "refused": return first || second ? art.refused : undefined;
      case "fought": return (first || second) && n.won !== null ? n.won === first ? art.won : art.lost : undefined;
      case "duelled": {
        if (!first && !second) return;
        const fate = n.fates[first ? 0 : 1];
        return fate === "fell" ? art.fell : n.won === null ? undefined : n.won === first ? art.duel : art.fled;
      }
    }
    if (!first) return;
    switch (n.kind) {
      case "tea": return n.accepted ? art.audience : undefined;
      case "acted":
        if (n.action === "rents") return art.tax;
        if (n.action === "give") return art.give;
        // Continuous estate production can tick several times during one walk.
        if (!own.estate && n.action !== "rest") return training[n.action];
        return;
      case "returned": return art.home;
      case "sided": return n.stand === "defense" ? art.siege : art.march;
      case "met": case "served":
        if (n.kind === "served" && n.quest === "hostage" && n.end === "won") return art.priest;
        if (n.kind === "served" && errandOf(n.quest) === "campaign")
          return n.end === "won" ? art.won : n.end === "lost" ? art.lost : undefined;
        return n.end === "won" ? art.victory : n.end === "fell" ? art.fell : n.end === "fled" ? art.fled : undefined;
      case "beset": return art.invasion;
      case "aiding": return art.march;
      case "defended": return n.won === null ? undefined : n.won ? art.won : art.lost;
      case "rose": return art.assault;
      case "stormed": return n.won ? n.stage === "battle" ? art.won : art.assault : art.lost;
      case "usurped": return art.usurp;
      case "ascended": case "inherited": return art.promotion;
      case "daimyo": return art.daimyo;
      case "retired": return art.retire;
      case "succeeded": return art.heir;
      case "executed": return art.execution;
      case "murdered": return art.fell;
      case "foiled": return art.blade;
      case "crept": return n.victim ? art.blade : art.night;
      case "kidnapped": return n.whose ? art.kidnapped : art.spy;
      case "ransomed": case "bribed": case "declined": return art.audience;
      case "freed": return n.how === "rescued" ? art.rescued : art.home;
      case "avenged": return art.fell;
      case "courted": return brides + n.round % 5;
      case "jilted": return art.jilted;
      case "wed": return art.wedding;
      case "born": return n.son ? art.son : art.daughter;
    }
  }
  const training = { recruit: art.recruit, kenjutsu: art.practice, drill: art.drill };
  function sceneText(n: News, window: number) {
    if (window === art.tax) return "You demand a greater share of the rice harvest. The peasants grumble, but your stern warning silences their protests.";
    if (n.kind === "tea") return n.whom.name + " graciously accepts your invitation. He arrives at your tea-house at the appointed time and praises its simple elegance. You perform the tea ritual perfectly, and he compliments you on your skill. You demean your abilities, but inside you are exultant. The beauty of the ceremony has helped erase any bad feelings between you.";
    if (window === art.swordsman) return "A strange samurai waits at the gate. His stance marks him as a master of the blade. " +
      (n.kind === "asked" && n.daimyo ? "The daimyo" : "Your lord") + " seeks a challenger.";
    return told(n);
  }
  // Remember the previous news feed, including repeated visits in the same season.
  // A reconnect starts with a public view, then the household's private history.
  let heard: string[] = [], heardBy: string | undefined, welcome: Introduction[] | undefined;
  const pending: Scene[] = [];
  let preview: Scene | undefined;
  /** His lord's welcome, and everybody he is introduced to. The news of a running campaign waits behind it. */
  let introduction: Scene[] = [];
  const waiting = () => introduction[0] ?? preview ?? pending[0];
  function scene(): Scene | undefined {
    const { own, news, households, lord } = state!, me = households.find(h => h.id === own?.household);
    const keys = news.map(n => JSON.stringify(n));
    if (!me || !own || heardBy !== me.id) {
      pending.length = 0;
      preview = undefined;
      if (welcome && me && own) {
        // (RP's own words. Whoever is his lord's only samurai, or the only lord, has nobody to meet)
        const others = welcome.length > 1, clan = lord.clan ? "the " + lord.clan + " clan" : "my house";
        introduction = [{ portrait: me.castle ? me.look : lord.look, text: me.castle
          ? "You take command of " + lord.seat + "." + (others ? " The daimyo introduces you to his other lords. “You now join the ranks of my trusted lieutenants,” he says. “I depend on all of you to work together.” The other lords eye you speculatively."
            : " Your samurai await your orders.")
          : "Lord " + lord.name + ", whom you will serve, welcomes you to " + lord.seat + " and into the ranks of his samurai. He says, “Your father served " + clan + " well. I am sure you will live up to his name." +
            (others ? " Please be introduced to my other samurai.” Each rival inspects you closely as you meet him." : "”") },
          ...welcome.map(({ look, text }) => ({ portrait: look, text }))];
        welcome = undefined;
      }
    } else {
      let overlap = Math.min(heard.length, keys.length);
      while (overlap && !heard.slice(-overlap).every((key, i) => key === keys[i])) overlap--;
      for (const n of news.slice(overlap)) {
        const window = windowOf(n, me);
        // (as in RP, whoever refuses is shown himself)
        const host = n.kind === "tea" && !n.accepted && households.find(h => h.id === n.whom.household);
        if (host) pending.push({ portrait: host.look, text: n.whom.name + "’s refusal is curt, barely polite. The bad feelings between you are like an uncrossable chasm." });
        if (window === undefined) continue;
        const text = sceneText(n, window);
        preview = undefined;
        if (n.kind === "acted" || window === art.daimyo) pending.unshift({ window, text });
        else pending.push({ window, text });
      }
    }
    heard = keys;
    heardBy = me?.id;
    const met = own?.met;
    if (met) return { window: roadside + foes.indexOf(met.foe), text: meetings[met.foe][0], choice: true };
    if (own?.insulted) return { window: art.blade, text: el("insulted").textContent!, choice: true };
    if (own?.bargain) return { window: art.audience, text: el("proposal").textContent!, choice: true };
    if (own?.joins) {
      const { foe, quest, beset } = state!.encounter!;
      return { window: quest ? requests[quest] : beset !== undefined ? art.invasion : roadside + foes.indexOf(foe), text: arrival(state!.encounter!), choice: true };
    }
    if (own?.asked && state!.war) {
      const window = state!.war.kind === "raid" ? art.siege : state!.war.kind === "usurpation" ? art.assault : art.night;
      return { window, text: el("risen").textContent!, choice: true };
    }
    return waiting();
  }
  const changes = (change: Partial<Skills>) =>
    skills.flatMap(([s]) => change[s] ? [skillNames[s] + " " + (change[s]! > 0 ? "+" : "−") + Math.abs(change[s]!)] : []).join(", ");

  /** What somebody finds who comes to another's fight with strangers. */
  function arrival({ people, quest, beset, foe }: NonNullable<AffairView["encounter"]>): string {
    const names = people.map(master).join(" and ");
    return beset !== undefined ? names + (people.length > 1 ? " are" : " is") + " fighting " + beset + " invaders before " + master(people[0]) + "’s " + (state!.households.find(h => h.id === people[0])?.castle ? "castle" : "estate")
      : names + (people.length > 1 ? " are" : " is") + " fighting here" + (quest ? " to " + quests[quest][1].toLowerCase() + ", as the lord asked" : ", against " + meetings[foe][2]);
  }
  /** Every fight on this map, and what it is called there. Nobody else can enter a duel. */
  function marks(): Mark[] {
    return [state!, ...state!.elsewhere].flatMap(({ at, challenge, war, encounter }) => {
      const affair = challenge ?? war ?? encounter;
      if (!at || !affair || affair.stage === "answer" || (encounter && encounter.stage === "choose")) return [];
      const duel = affair.stage === "duel", name = challenge ? "Duel of " + master(challenge.challenger) + " and " + master(challenge.target)
        : encounter ? (encounter.beset !== undefined ? "Defence of " : (duel ? "Duel" : "Fight") + " of ") + encounter.people.map(master).join(" and ") + (encounter.quest ? ", for the lord" : encounter.beset !== undefined ? " against invaders" : " with " + meetings[encounter.foe][2])
        : war!.kind === "raid" || war!.kind === "usurpation" ? (war!.aggressor ? master(war!.aggressor) + "’s attack on " : "Attack on ") + master(war!.target) : "Something stirs at the house of " + master(war!.target);
      return [{ action: affair.action, at, name, duel }];
    });
  }
  /** Why he cannot join the fight that he has come to. */
  const barred = () => state!.own?.barred && " " + { men: "Only men can help here, and you came without yours. Set out from home at the head of your troops.",
    full: "There is no room for another sword in there.", spent: "You have had all the fights on the road that a season has time for." }[state!.own.barred.why];
  /** What the season waits for, if it cannot end. */
  function holding(): string {
    const held = state!.clock?.held;
    if (!held) return "";
    if (!held.target) return "The season ends when the fights under way do, for a reign ends with it.";
    const whom = held.target === state!.own?.household ? "you" : master(held.target);
    if (!held.mine) return "The season cannot end before " + (whom === "you" ? "your fight does: somebody comes to your house next." : whom + "’s fight does.");
    const deed = { raid: "raid on ", assassinate: "murder of ", kidnap: "visit by night to ", rescue: "rescue from ", usurp: "attack on " }[held.mine.action as string] ?? "attack on ";
    return whom + " is in another fight. Your " + deed + (deed === "attack on " ? "him" : "his house") + " waits until he can defend himself, and the season waits with you.";
  }

  function status(): string {
    const { households, own, over, victor } = state!;
    if (!connected) return "Reconnecting…";
    if (over && victor && state!.tier === 1) return (victor === own?.household ? "You have" : family(households.find(h => h.id === victor)!) + " has") + " taken Lord " + lordOf(victor).name + "’s place. These are the final ranks.";
    if (over && state!.tier === 2) return "The daimyo is dead, and " + (victor === own?.household ? "you take" : family(households.find(h => h.id === victor)!) + " takes") + " his place. These are the final ranks.";
    if (over) return "The reign of Lord " + state!.lord.name + " is over. These are his samurai’s final ranks.";
    const left = answerBy === undefined ? "" : " " + Math.max(0, Math.ceil((answerBy - Date.now()) / 1000)) + " s";
    if (state!.challenge || state!.war || state!.bargain || state!.encounter) return progress(state!, left) + (barred() ?? "");
    if (state!.clock?.held?.mine) return holding();
    if (!own) return state!.clock?.running ? "The campaign is in progress." : "The campaign is paused.";
    if (!state!.clock?.speed) return "Campaign paused for everyone. Choose a speed to resume.";
    if (own.order && own.delayed) return (own.delayed === own.household ? "You were" : master(own.delayed) + " is") + " in a fight, so your order waits for this season’s end. Select it again to cancel.";
    if (own.order) return "Order set for season’s end. Select it again to cancel.";
    return own.estate?.home ? "Leaving home pauses estate work." : "Away from home · Estate production stopped.";
  }
  /** How far an affair is. `left`: the time for what it waits for, of his own only. */
  function progress({ challenge, war, bargain, encounter }: AffairView, left = ""): string {
    if (encounter?.beset !== undefined) {
      const { households, own } = state!, [master] = encounter.people, mine = encounter.people.includes(own?.household ?? ""), name = (id: string) => family(households.find(h => h.id === id)!);
      const where = master === own?.household ? "your estate" : "the estate of " + name(master);
      return mine && own?.fight ? "Your fight is under way." : encounter.beset + " invaders attack " + where + (encounter.queued ? ". The host is busy with other fights, and this one comes next." : ".");
    }
    if (encounter?.quest) {
      const { households, own } = state!, [who] = encounter.people, mine = who === own?.household, doing = quests[encounter.quest][1].toLowerCase();
      if (encounter.queued) return (mine ? "You set out to " : family(households.find(h => h.id === who)!) + " sets out to ") + doing + ". The host is busy with other fights, and this one comes next.";
      return mine && own?.fight ? "Your fight is under way." : (mine ? "You are" : family(households.find(h => h.id === who)!) + " is") + " out to " + doing + ", as the lord asked.";
    }
    if (encounter) {
      const { households, own } = state!, { foe, people, stage } = encounter, mine = people.includes(own?.household ?? ""), name = (id: string) => family(households.find(h => h.id === id)!);
      if (own?.met?.by) return name(own.met.by) + " asks for your help:" + left;
      if (stage === "choose") return (mine ? "You wait" : name(people[0]) + " waits") + " for a fellow traveller’s answer" + (left ? ":" + left : "") + ".";
      return encounter.queued ? (mine ? "You face " : people.map(name).join(" and ") + " on the road: ") + meetings[foe][2] + ". The host is busy with other fights, and this one comes next."
        : (mine && own?.fight ? "Your fight is under way." : people.map(name).join(" and ") + (people.length > 1 ? " are" : " is") + " fighting " + meetings[foe][2] + ".");
    }
    if (bargain) {
      const { households, own } = state!, target = family(households.find(h => h.id === bargain.target)!);
      return own?.bargain && left ? "You have a visitor who wants an answer:" + left : bargain.aggressor === own?.household ? target + " considers your offer" + (left ? ":" + left : "") + "."
        : target + " is speaking with a visitor in private.";
    }
    const { households, own, lords } = state!, fights = !!own?.fight && own.fight.split(".")[0] === String((war ?? challenge!).action);
    const waits = (war ?? challenge!).queued ? " The host is busy with other fights, and this one comes next." : "";
    if (war) {
      const { stage, leader, target } = war;
      if (war.kind !== "usurpation" && war.kind !== "raid") {
        const house = target === own?.household ? "your house" : (lords.some(l => l.id === target) ? "the castle of " : "the house of ") + master(target);
        if (left && own?.asked) return "You are awake in " + house + ", and you are not the only one:" + left;
        if (fights) return "Your fight is under way.";
        return (own && leader === own.household ? "You are in " + house + (stage === "choose" ? ", waiting until all is quiet:" + left : "") : "Something is stirring at night in " + house) + "." + waits;
      }
      const who = leader === own?.household ? "You" : family(households.find(h => h.id === leader)!);
      const raided = war.kind === "raid" ? households.find(h => h.id === target) : undefined, where = !raided ? target === own?.household ? "your castle" : target === state!.lord.id ? "the lord’s castle" : lords.find(l => l.id === target)!.seat : (target === own?.household ? "your " : "the ") + (raided.castle ? "castle" : "estate") + (target === own?.household ? "" : " of " + family(raided));
      if (left && own?.asked) return who + " marches on " + where + ". Your side:" + left;
      if (stage === "choose") return (who === "You" ? "You march" : who + " marches") + " on " + where + ". Whoever is there is choosing a side" + (left ? ":" + left : "") + ".";
      if (fights) return "Your fight is under way.";
      return { battle: "The armies are fighting before " + where + ".", melee: who + (who === "You" ? " are" : " is") + " in the castle, looking for the lord.",
        duel: who + (who === "You" ? " are" : " is") + " fighting a duel with the lord." }[stage] + waits;
    }
    if (challenge) {
      const [challenger, target] = [challenge.challenger, challenge.target].map(id => households.find(h => h.id === id)!);
      if (left && own?.insulted) return family(challenger) + " has insulted you. Your answer:" + left;
      if (challenge.stage === "answer") return family(target) + " has been insulted by " + (challenger.id === own?.household ? "you" : family(challenger)) + " and has to answer" + (left ? ":" + left : "") + ".";
      if (fights) return "Your duel is being fought.";
      return family(challenger) + " and " + family(target) + " are fighting a duel." + waits;
    }
    return "";
  }

  /** What happens if he dies: his heir takes over, or without one his game is over. */
  const successor = () => {
    const heir = state!.own?.family.find(r => r.heir);
    return heir ? "your heir " + heir.name + " takes over the house" : "your game is over, for you have no heir";
  };
  const entry = (title: string, detail: string, held = false) => make("li", "", held ? "held" : "", make("strong", title), make("small", detail));
  const list = (items: Node[]) => make("ul", "", "", ...items);
  const captor = (id: string) => family(state!.households.find(h => h.id === id)!);
  /** His family, and the bride he could have. A child is ten when RP begins to count, and an heir of fifteen can take over. */
  function kin({ family, bride }: NonNullable<CampaignView["own"]>, castle: boolean): Node[] {
    const about = ({ kind, heir, age, held, honor }: typeof family[number]) => (kind === "wife" ? "your wife"
      : heir ? "your heir, " + (age >= 150 ? Math.floor(age / 10) + " years" : "of age in " + Math.ceil((150 - age) / 10) + (age >= 140 ? " year" : " years")) : "your " + kind) +
      (held ? ". Held by " + captor(held) + ": Honor −" + honor + " until " + (kind === "son" ? "he" : "she") + " is home" : ". Honor +" + honor);
    const wife = family.some(r => r.kind === "wife"), heir = family.some(r => r.heir);
    return [family.length ? list(family.map(r => entry(r.name, about(r), !!r.held))) : make("p", "You have no family yet."),
      make("p", !wife ? "You are unmarried. A lady looks for a husband now and then, and you need land for her father." : heir ? "" : "You have no heir. If you die, your game is over."),
      ...bride ? [make("h3", "A bride"), make("p", (castle ? "The daimyo" : "Lord " + state!.lord.name) + " looks for a husband for a lady whose father asks for land worth " + bride.dowry + ". Ask for her " +
        (castle ? "from here" : "in his castle") + " within " + bride.rounds + (bride.rounds === 1 ? " season." : " seasons."))] : []].filter(e => e.textContent);
  }
  /** Who is held where. */
  function held({ family: own, hostages }: NonNullable<CampaignView["own"]>): Node[] {
    const away = own.filter(r => r.held), players = new Set(state!.households.filter(h => h.player).map(h => h.id));
    return [make("h3", "In your house"), hostages.length ? list(hostages.map(h => entry(h.name, relation(h) + " of " + captor(h.household) + ". Counts " + h.worth + " for your rank, as if he owed it to you")))
        : make("p", "You hold nobody. To take somebody, enter the estate of a rival who has a family."),
      make("h3", "Of your family"), away.length ? list(away.map(r => entry(r.name, "your " + relation(r) + ", held by " + captor(r.held!) + ". Enter his estate to bring " + (r.kind === "son" ? "him" : "her") + " home" +
          (players.has(r.held!) ? ", or beat him in a raid" : ". If you raid him, he has " + (r.kind === "son" ? "him" : "her") + " killed"), true)))
        : make("p", own.length ? "Everybody is at home." : "You have no family yet.")];
  }
  /** His lord, and what he asks for now. A lord is asked by the daimyo, who has no picture here. */
  function liege({ requests }: NonNullable<CampaignView["own"]>, castle: boolean): Node[] {
    const { lord, households } = state!, picture = castle ? undefined : field.portrait(lord.look);
    const head = make("div", "", "campaign-liege", ...picture ? [picture] : [], castle ? make("strong", "The daimyo") : make("strong", "", "", naming(lord.id, "Lord " + lord.name)),
      make("span", castle ? "whom all the lords serve" : (lord.clan ? "of Clan " + lord.clan + " · " : "") + lord.seat), make("span", castle ? "" : lord.men + " men"));
    const where = castle ? "from your own castle" : "in " + lord.seat;
    const shown = (errand: "deed" | "campaign") => {
      const all = requests.filter(r => errandOf(r.quest) === errand);
      if (!all.length) return make("p", "None at this time.");
      return list(all.map(r => {
        const by = r.by && (r.by === state!.own!.household ? "you" : family(households.find(h => h.id === r.by)!));
        const detail = by ? (by === "you" ? "You are" : by + " is") + " at it now." : "Ask for it " + where + " within " + r.rounds + (r.rounds === 1 ? " season" : " seasons") +
          ". " + (errand === "campaign" ? "Your army against the enemy’s" : "Alone, at the risk of your life") + ". If you win: " + [changes(r.gain), "the lord’s favor over his other samurai"].filter(Boolean).join(", and ") + ".";
        const item = entry(askedBy(r.quest, castle), detail, !!by), order = { action: errand } as const;
        if (!by && state!.own!.options.some(o => sameOrder(o.order, order))) {
          const pressed = sameOrder(state!.own!.order, order), button = make("button", pressed ? "Ordered for season’s end · cancel" : quests[r.quest][1]);
          button.ariaPressed = String(pressed);
          button.disabled = !connected;
          button.onclick = () => choose(order);
          item.append(button);
        }
        return item;
      }));
    };
    return [head, make("h3", "Bold deeds available"), shown("deed"), make("h3", "Campaign action available"), shown("campaign")];
  }
  const bars = (his: Skills) => skills.flatMap(([s, label]) => {
    const bar = make("i");
    bar.style.setProperty("--of", his[s] / 1.28 + "%");
    return [make("dt", label), bar, make("dd", String(his[s]))];
  });
  /** Fills in the profile, again whenever the campaign moves on while it is open. */
  function showProfile() {
    const { profiles, households, lords, tier } = state!, his = profiles[profiled];
    if (!his) return dialog.close();
    const h = households.find(h => h.id === profiled), lord = lords.find(l => l.id === profiled), picture = field.portrait((h ?? lord!).look);
    const title = make("h2", lord ? "Lord " + lord.name : family(h!));
    title.id = "campaign-profiled";
    const about = [his.years + " years", h && (ranks[h.rank - 1] ?? h.rank + "th") + (h.castle ? " among the lords" : " in rank"), h && (h.player ? h.id === state!.own?.household ? "you" : "played by " + h.player : "AI")];
    el("profile-head").replaceChildren(...picture ? [picture] : [], title, make("span", about.filter(Boolean).join(" · ")),
      make("span", lord ? (lord.clan ? "Clan " + lord.clan + " · " : "") + lord.seat : "serves Lord " + lordOf(profiled).name));
    el("profile-skills").replaceChildren(...bars(his.skills));
    el("profile-measure").hidden = !(lord && tier === 2);
    el("profile-family").replaceChildren(his.family.length ? list(his.family.map(r => entry(r.name, relation(r) + (r.kind === "wife" ? "" : ", " + Math.floor(r.age / 10) + " years") +
      (r.held ? ". Held hostage by " + master(r.held) : ""), !!r.held))) : make("p", "He has no family yet."));
    el("profile-hostages").replaceChildren(his.hostages.length ? list(his.hostages.map(r => entry(r.name, relation(r) + " of " + master(r.household)))) : make("p", "He holds nobody."));
  }
  let lastLord = "", lastRoster = "", pressing = false;
  const fate = ({ flight, lesson }: { flight: number; lesson: number }) => "The fourth wound kills, and " + successor() + ". " +
    "Whoever flees or surrenders lives, and loses " + flight + " honor. The winner gains " + lesson + " swordsmanship, and a loser who lives loses as much.";
  let lastActions = "", lastOpen = "";
  function render() {
    const { own, households, lord, lords, year, turn, turns, news, here, province } = state!, mine = households.find(h => h.id === own?.household);
    const location = (h: HouseholdView) => lords.find(l => l.id === h.host)?.seat ?? (      !page.classList.contains("mapped") ? h.at : households.find(other => other.id === h.host)!.name + " estate");
    page.hidden = !!bout;
    // (a fight, or a question with a deadline, must not wait behind somebody's profile)
    const pressed = !!own && !!(own.insulted || own.bargain || own.met || own.asked || own.joins);
    if (dialog.open && (bout || (pressed && !pressing))) dialog.close();
    pressing = pressed;
    if (dialog.open) showProfile();
    field.update(state!, connected && !bout, state!.over ? [] : marks());
    document.title = (mine ? family(mine) + " · " : "") + "OpenSamurai campaign";
    el("title").textContent = here + " Province";
    el("date").textContent = "Year " + year + ", season " + turn + " of " + turns + (mine?.castle ? " · lord of " : " · under Lord " + lord.name + " of ") + lord.seat;
    el("status").textContent = status();
    showClock();
    const busy = state!.challenge || state!.war || state!.bargain || state!.encounter;
    el("elsewhere").textContent = state!.over ? "" : [state!.clock?.held?.mine && !busy ? "" : holding(), ...state!.elsewhere.map(a => "Meanwhile: " + progress(a))].filter(Boolean).join(" ");
    el("own").hidden = el("turn").hidden = el("release").hidden = !own;
    el("claim").hidden = !!own || state!.over;
    if (own && mine) {
      el("name").textContent = family(mine);
      el("about").textContent = mine.years + " years · " + (ranks[mine.rank - 1] ?? mine.rank + "th") + (mine.castle ? " among the lords · " : " in rank · ") +
        (here !== province ? "in " + here + ", away from " + province : mine.cell !== undefined ? "on the road" : mine.host === mine.id ? "at home" : location(mine)) + (mine.castle ? " · your land and men count five times a samurai’s" : "");
      el("family").replaceChildren(...kin(own, !!mine.castle));
      el("hostages").replaceChildren(...held(own));
      // (what he should not miss while he looks at his orders)
      const count = own.hostages.length + own.family.filter(r => r.held).length;
      el("tab-family").textContent = "Family" + (own.bride ? " · a bride" : "");
      el("tab-hostages").textContent = "Hostages" + (count ? " · " + count : "");
      const asks = own.requests.filter(r => !r.by).length;
      el("tab-lord").textContent = "Lord" + (asks ? " · " + asks : "");
      el("tab-lord").title = asks ? (asks === 1 ? "The lord has a request" : "The lord has " + asks + " requests") : "";
      // (rebuilt only when it changes, so that its buttons stay under the pointer; the portrait comes with the map)
      const lordKey = JSON.stringify([connected, own.requests, own.order, own.options.filter(o => o.order.action === "deed" || o.order.action === "campaign"), state!.lord, !!mine.castle, !!field.portrait(0)]);
      if (lordKey !== lastLord) {
        lastLord = lordKey;
        el("lord").replaceChildren(...liege(own, !!mine.castle));
      }
      el("skills").replaceChildren(...bars(own.skills));
      el("question").textContent = state!.over ? "The campaign is over" : own.order ? "Order for season’s end" : state!.planning > state!.round ? "Next season" :
        mine.cell !== undefined ? own.options.some(o => o.order.action === "challenge") ? "Meeting on the road" : here !== province ? "In " + here + " Province" : "On the road" :
        mine.host === mine.id ? mine.castle ? "At your castle" : "At your estate" : location(mine);
      const { insulted, stakes } = own, loss = insulted ? changes(insulted.refusal) || "nothing left to lose" : "";
      const fresh = insulted && el("insult").hidden;
      el("insult").hidden = !insulted;
      if (insulted) {
        const by = family(households.find(h => h.id === insulted.by)!);
        el("insulted").textContent = by + " insults your ancestors to your face";
        el("stakes").textContent = fate(stakes);
        el("accept").querySelector("small")!.textContent = "you fight him with your own hands";
        el("refuse").querySelector("small")!.textContent = loss + ", and everyone hears of it";
        if (fresh) el("insult").scrollIntoView({ block: "nearest" });
      }
      const { bargain } = own, pressed = bargain && el("bargain").hidden;
      el("bargain").hidden = !bargain;
      if (bargain) {
        const by = family(households.find(h => h.id === bargain.by)!), threat = bargain.what === "threat", one = bargain.relative && relation(bargain.relative) + " " + bargain.relative.name;
        el("proposal").textContent = threat ? by + " wants land from you, or he will carry off one of your family" : by + " offers you your " + one + (bargain.what === "ransom" ? " for land" : " back, for the honor of it");
        el("terms").textContent = threat ? "Nobody else will hear of it. If you pay, he never comes for your family again. If you refuse, he comes tonight, " + (one ? "and looks for your " + one + " first." : "for whomever he finds.")
          : "Nobody else will hear of it. If you refuse, nothing changes, and you can still bring your " + one + " home by force.";
        el("agree").firstChild!.textContent = bargain.what === "restore" ? "Thank him" : "Give him the land";
        el("decline").firstChild!.textContent = threat ? "Refuse, and wake the guards" : "Refuse";
        el("agree").querySelector("small")!.textContent = changes(bargain.change) || "it costs you nothing";
        el("decline").querySelector("small")!.textContent = !threat ? "your " + one + " stays with him" : mine.host === mine.id ? "you meet him yourself" : "you are away, and direct your guards";
        if (pressed) el("bargain").scrollIntoView({ block: "nearest" });
      }
      const { met, joins } = own, stopped = (met || joins) && el("met").hidden;
      el("met").hidden = !met && !joins;
      if (joins) {
        const { foe, stage, quest, beset } = state!.encounter!, men = joins.men + (joins.men === 1 ? " man" : " men");
        el("strangers").textContent = arrival(state!.encounter!);
        el("danger").textContent = stage === "battle"
          ? "Your " + men + " march onto the field from the edge, and you give orders to the whole army beside whoever leads it. Men who fall are lost whatever the outcome."
          : "You come in from the edge and fight beside him with your own hands. The second wound kills. If you fall, " + successor() + ". If you flee, you lose honor and " + stakes.lesson + " swordsmanship.";
        el("fight").firstChild!.textContent = stage === "battle" ? "Bring your men to his help" : "Fight beside him";
        el("fight").querySelector("small")!.textContent = [beset !== undefined ? "Honor +" + joins.gain + (joins.owed ? ", and he owes you up to " + joins.owed : "") : "if you win: " + [joins.gain && "Honor +" + joins.gain, stage === "melee" && "Swordsmanship +" + stakes.lesson * (!quest && foe === "pirates" ? 2 : 1)].filter(Boolean).join(", ")].join("") || "for the honor of it";
        el("pass").firstChild!.textContent = "Stay out of it";
        el("pass").querySelector("small")!.textContent = "it costs you nothing";
      } else if (met) {
        const [title, deed, name] = meetings[met.foe], by = met.by && family(households.find(h => h.id === met.by)!), helper = met.helper && family(households.find(h => h.id === met.helper)!);
        const duel = met.foe === "swordsman" || met.foe === "monk" || met.foe === "brothers";
        el("strangers").textContent = by ? by + " faces " + name + " and asks for your help" : title;
        el("danger").textContent = (duel ? "The fourth wound kills" + (met.foe === "brothers" ? ", and you take your wounds from one duel into the next. " : ". ")
          : "The second wound kills. " + (met.foe === "pirates" ? "Their leader wants a duel after that. " : "")) +
          "If you fall, " + successor() + ". If you flee, you lose " + (met.flight ? met.flight + " honor and " : "") +
          stakes.lesson + " swordsmanship. After a road fight you can still travel and train, but other orders wait until next season." +
          (helper ? " " + helper + " is beside you, and is asked to help." : "");
        el("fight").firstChild!.textContent = by ? "Fight beside him" : deed;
        el("fight").querySelector("small")!.textContent = "if you win: " + (met.gain ? "Honor +" + met.gain + ", " : "") + "Swordsmanship +" + stakes.lesson * (met.foe === "brothers" ? 3 : met.foe === "pirates" ? 2 : 1);
        el("pass").firstChild!.textContent = by ? "Leave him to it" : "Go on your way";
        el("pass").querySelector("small")!.textContent = "it costs you nothing";
      }
      if (stopped) el("met").scrollIntoView({ block: "nearest" });
      const { asked } = own, rising = state!.war, called = asked && el("rising").hidden;
      el("rising").hidden = !asked;
      if (asked && rising) {
        const murder = rising.kind !== "usurpation" && rising.kind !== "raid", by = family(households.find(h => h.id === rising.aggressor)!), men = asked.men + (asked.men === 1 ? " man" : " men");
        const victim = murder && master(rising.target);
        const raided = rising.kind !== "raid" ? undefined : households.find(h => h.id === rising.target), raider = households.find(h => h.id === rising.aggressor)!;
        // (an army whose master is the AI's follows a player who helps it)
        const lend = (leads: boolean) => "lend " + men + (leads ? " and lead the whole army, if no other player does. " : ". ");
        const label = (id: string, text: string) => { el("stand-" + id).firstChild!.textContent = text; };
        el("risen").textContent = victim ? by + (rising.kind === "kidnap" ? " has come to carry off one of " + victim + "’s family" : rising.kind === "rescue" ? " has come for a hostage in " + victim + "’s house" : " has come to murder " + victim) : by + " marches on " + (raided ? family(raided) + (raided.castle ? "’s castle" : "’s estate") : "Lord " + lords.find(l => l.id === rising.target)!.name + "’s castle");
        const { late, sides } = asked, army = rising.stage === "choose" || rising.stage === "battle";
        label("away", murder ? "See nothing" : "Stay out of it");
        label("assault", murder ? "Go in with him" : raided ? "Join the raid" : "Join the assault");
        label("defense", murder ? "Rouse the guards" : raided ? "Defend " + family(raided) : "Defend the lord with his guards");
        for (const side of ["assault", "defense", "person"] as const) el("stand-" + side).hidden = !sides.includes(side);
        const small = (id: string, text: string) => { el("stand-" + id).querySelector("small")!.textContent = text; };
        if (victim && rising.kind !== "murder") {
          el("sides").textContent = "You are staying in the same house, and nobody elsewhere will be told. Whoever falls in there is dead. Whoever gives himself up is let go for some of his land. " + by + " does not learn your choice before it is made.";
          small("assault", "fight beside him with your own hands, in danger of your life. If you leave without a hostage or are caught: " + (rising.kind === "kidnap" ? "up to Honor −" : "Honor −") + asked.shame);
          small("defense", "direct the guards against him, in no danger yourself. If he leaves alone: Honor +" + asked.reward);
        } else if (victim) {
          el("sides").textContent = "You are staying in the same house, and nobody elsewhere will be told. Whoever is killed or caught in there is dead, and everyone learns why. " + by + " does not learn your choice before it is made.";
          small("assault", "fight beside him with your own hands, in danger of your life. If " + victim + " dies: Honor −" + asked.shame);
          small("defense", "direct the guards against him, in no danger yourself. If the murderer dies: Honor +" + asked.reward);
        } else if (raided) {
          el("sides").textContent = "One battle before the " + (raided.castle ? "castle" : "estate") + ". Men who fall are lost whatever the outcome, and whoever leads an army off the field loses " + asked.shame +
            " honor. Whomever you help will owe you a debt of " + asked.owed + " for your men. Nobody learns your choice before all have chosen.";
          small("assault", lend(!raider.player));
          small("defense", lend(!raided.player) + "Honor +" + asked.reward);
        } else el("sides").textContent = "A battle, the way to the lord, then a duel with him. If " + by + " wins, the castle is his" + (state!.tier === 1 ? ". A player who becomes lord takes the other players up with him" : "") + ". " +
          "A player who defends the lord leads his army, and meets " + by + " in the castle if no ally goes in there too. " +
          "Men who fall are lost whatever the outcome. Nobody learns your choice before all have chosen.";
        if (late) {
          // (it is under way already, and he comes into it as it stands)
          el("risen").textContent = victim ? el("risen").textContent + ", and is in there now" : army ? "The battle for " + (raided ? family(raided) + (raided.castle ? "’s castle" : "’s estate") : "Lord " + lords.find(l => l.id === rising.target)!.name + "’s castle") + " is being fought here. " + by + " attacks"
            : by + " has fought his way into Lord " + lords.find(l => l.id === rising.target)!.name + "’s castle";
          const field = "your " + men + " march onto the field from this side’s edge, and you give orders to the whole army beside whoever leads it. ";
          if (army) el("sides").textContent = "The battle is under way. Men who fall are lost whatever the outcome, and whoever leads an army off the field loses " + asked.shame + " honor. Whomever you help will owe you a debt of " + asked.owed + " for your men.";
          else if (!victim) el("sides").textContent = "The fight is under way, and there is room for one more. If " + by + " wins, and the duel after it, the castle is his.";
          if (army) small("assault", field + (raided ? "" : "You can enter the castle after it, in danger of your life. If it fails: Honor −" + asked.shame));
          if (army) small("defense", field + (raided ? "Honor +" : "If the lord lives: Honor +") + asked.reward);
          if (army && !raided) small("person", field + "In the castle after it you stand in the way with your own sword. If the lord lives: Honor +" + asked.reward);
          if (!army && !victim) small("assault", "go in after him and fight beside him, in danger of your life. If it fails: Honor −" + asked.shame);
          if (!army && !victim) small("defense", "direct the guards against him, in no danger yourself. If the lord lives: Honor +" + asked.reward);
          if (!army && !victim) small("person", "stand in his way with your own sword, in danger of your life. If the lord lives: Honor +" + asked.reward);
        }
        if (!late && !raided && !murder) small("assault", "lend " + men + " and enter the castle, in danger of your life. " + by + " will owe you for them. If it fails: Honor −" + asked.shame);
        if (!late && !raided && !murder) small("defense", "lend " + men + ". In the castle you direct the guards, in no danger yourself. If the lord lives: Honor +" + asked.reward);
        if (!late && !raided && !murder) small("person", "lend " + men + ". In the castle you stand in the way with your own sword, in danger of your life. If the lord lives: Honor +" + asked.reward);
        small("away", "it is not your fight");
        if (called) el("rising").scrollIntoView({ block: "nearest" });
      }
      const rows = state!.over ? [] : choices();
      // A step elsewhere in the province must not replace a button under the pointer mid-click.
      const key = JSON.stringify([connected, own.order, rows]);
      if (lastActions !== key) {
        lastActions = key;
        const focus = document.activeElement instanceof HTMLButtonElement ? document.activeElement.value : "";
        el("actions").replaceChildren(...rows.map(({ order, label, detail, open }) => {
          const button = make("button", "", "", make("span", label), make("small", detail));
          button.value = order === "return" ? order : "target" in order ? order.action + " " + order.target : order.action;
          button.disabled = !open || !connected;
          if (order !== "return") button.ariaPressed = String(sameOrder(own.order, order));
          button.onclick = () => choose(order);
          return button;
        }));
        if (focus) el("actions").querySelector<HTMLButtonElement>(`[value="${CSS.escape(focus)}"]`)?.focus();
      }
    } else {
      // Those with the most company first.
      const company = (h: HouseholdView) => households.filter(o => o.player && o.lord === h.lord).length;
      const free = households.filter(h => !h.player).sort((a, b) => company(b) - company(a));
      const key = JSON.stringify([connected, free.map(h => [h.id, h.name, h.advantage])]);
      if (lastOpen !== key) {
        lastOpen = key;
        el("open").replaceChildren(...free.map(h => {
          const button = make("button", "", "", make("span", "House of " + h.name), make("small", (lords.length > 1 ? "under Lord " + lords.find(l => l.id === h.lord)!.name + " · " : "") + "known for " + (h.advantage === "land" ? "its land" : skillNames[h.advantage!].toLowerCase())));
          button.value = h.id;
          button.disabled = !connected;
          return button;
        }));
        if (!free.length) el("open").replaceChildren(make("p", "Every household in the province has a player. You can watch until one is free."));
      }
    }
    el("standing").textContent = state!.tier === 2 ? "The lords and their samurai" : lords.length > 1 ? "The lords’ samurai" : "The lord’s samurai";
    const realm = [lord, ...lords.filter(l => l !== lord && l.id !== lord.id)];
    const groups = realm.map(l => ({ lord: l.id, title: lords.length > 1 ? "Under Lord " + l.name + " of " + l.seat : "", members: households.filter(h => h.lord === l.id && !h.castle) }));
    if (state!.tier === 2) groups.unshift({ lord: "", title: "Lords under the daimyo", members: households.filter(h => h.castle) });
    const roll = groups.filter(g => g.members.length).flatMap(g => [...g.title ? [make("li", "", "lord", g.lord ? naming(g.lord, g.title) : document.createTextNode(g.title))] : [],
      ...g.members.sort((a, b) => a.rank - b.rank).map(h => {
      const item = make("li", "", h === mine ? "own" : "",
        make("span", String(h.rank)), make("strong", "", "", naming(h.id, family(h))), make("span", h.player && !state!.over && h.decided ? "order set" : ""),
        make("small", (h === mine ? "you" : !h.player ? "AI" : h.here ? "player" : "player, offline") + " · " +
          (h.cell !== undefined ? "travelling" : !h.host ? "in another province" : h.host === h.id ? "at home" : "visiting " + place(location(h))) + " · " + h.years + " years" + (h.married ? ", married" : "") + (h.heir ? ", has an heir" : "")));
      item.style.setProperty("--sash", field.colour(h.look));
      item.dataset.profile = h.id;
      return item;
    })]);
    // (rebuilt only when it changes, so that a name stays under the pointer)
    const rollKey = roll.map(item => item.outerHTML).join("");
    if (rollKey !== lastRoster) {
      lastRoster = rollKey;
      const focus = el("households").contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.profile : undefined;
      el("households").replaceChildren(...roll);
      if (focus) el("households").querySelector<HTMLButtonElement>(`button[data-profile="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true });
    }
    const played = households.filter(h => h.player && h !== mine);
    (el("restart") as HTMLButtonElement).disabled = !connected;
    el("kicks").replaceChildren(...played.length ? played.map(h => {
      const button = make("button", "Kick") as HTMLButtonElement;
      button.disabled = !connected || !!state!.over;
      button.onclick = () => kick(h);
      return make("li", "", "", make("span", "", "", make("strong", h.player!), document.createTextNode(" · " + family(h) + " "),
        make("small", h.here ? (h.decided ? "online, order set" : "online") : "offline")), button);
    }) : [make("li", "No other players to kick.")]);
    field.show(scene());
    el("messages").replaceChildren(...[...news].reverse().map(n => make("li", "", n.household === own?.household ? "own" : "",
      make("time", Math.floor(n.round / turns) + 1 + "." + (n.round % turns + 1) + " "), document.createTextNode(told(n)))));
  }
  setInterval(() => {
    if (!state || !connected || page.hidden) return;
    updateTime();
    const line = status();
    if (el("status").textContent !== line) el("status").textContent = line;
  }, 150);

  const url = new URL(campaignPath, location.href);
  url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
  function end(reason: string) {
    leaving = true;
    bout?.abort();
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
      if (reply.type === "province") return field.load(reply);
      if (reply.type === "art") return field.art(reply);
      if (reply.type === "error") return end(reply.message);
      if (reply.type === "welcome") {
        welcome = reply.introductions;
        return stored.set(keyOf(state!.world, name), secret = reply.credential);
      }
      if (reply.type === "refused") {
        preview = undefined;
        field.cancel();
        if (state) field.show(scene());
        showClock();
        if (reply.forget) {
          secret = null;
          stored.forget(keyOf(state!.world, name));
          render();
        }
        el(kicking ? "unkicked" : state?.own ? "refused" : "unclaimed").textContent = reply.message;
        kicking = false;
        return;
      }
      attempts = 0;
      kicking = false;
      if (connected && state?.own && !reply.own) {
        // He gave it up, or died without an heir.
        stored.forget(keyOf(reply.world, name));
        secret = null;
        returning = true;
        const ended = [...reply.news].reverse().find(n => n.kind === "ended" && n.player === name);
        if (ended) {
          // Game over: he begins again from the first page, under a name he types anew.
          el("unclaimed").textContent = "You died without an heir, and the house of " + (ended.kind === "ended" ? ended.house : "") + " is no more. Your game is over. Type a family name and take over a household to begin again.";
          player.value = "";
          remember("");
        }
      }
      connected = true;
      document.getElementById("setup")!.hidden = document.getElementById("lan-join")!.hidden = true;
      if (!state) player.value = name;
      state = reply;
      deadline = reply.remaining === null ? undefined : Date.now() + reply.remaining;
      answerBy = reply.answer === null ? undefined : Date.now() + reply.answer;
      const credential = !reply.own && !returning && name ? secret ?? stored.get(keyOf(reply.world, name)) : null;
      if (credential) {
        returning = true;
        secret = credential;
        return send({ type: "return", credential });
      }
      goAndFight();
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
