// The LAN bundle needs only the multiplayer clients.
import { BattleView } from "./battle/view.ts";
import { wasd } from "./keyboard.ts";
import { joinSkirmish } from "./battle/skirmish-client.ts";
import { joinEncounter } from "./campaign/client.ts";
import { joinCampaign } from "./campaign/home.ts";
import { joinFight } from "./fight/client.ts";

const el = (id: string) => document.getElementById(id)!;
const form = el("lan-join") as HTMLFormElement;
const status = el("lan-status");
const mode = el("lan-mode") as HTMLSelectElement;
const params = new URLSearchParams(location.search);
// The mode a bare link opens, which scripts/lan.ts sets from what the host is running ("" to choose).
declare const LAN_LANDING: string;
// There is no join code: knowing the address is enough for a trusted group of friends.
const modes = ["campaign", "encounter", "duel", "melee", "skirmish"] as const;
const chosen = modes.find(m => params.has(m)) ?? modes.find(m => m === LAN_LANDING);
if (chosen) mode.value = chosen;
el("setup").hidden = true;
form.hidden = !!chosen;
form.onsubmit = e => {
  e.preventDefault();
  // (the seat a link asks for, unless the other mode was chosen)
  location.replace(location.pathname + (params.has(mode.value) ? location.search : "?" + mode.value));
};
function retry(reason: string) {
  el("screen").hidden = true;
  status.textContent = reason;
  form.hidden = false;
}
if (!chosen) mode.focus();
else if (chosen === "campaign") {
  status.textContent = "Connecting to the campaign…";
  joinCampaign(params, retry);
} else if (chosen === "encounter") {
  status.textContent = "Connecting to the encounter…";
  joinEncounter(params, retry);
} else if (chosen !== "skirmish") {
  status.textContent = "Connecting to the " + chosen + "…";
  joinFight(chosen, params, retry);
} else {
  status.textContent = "Connecting to the skirmish…";
  let matchKey: (code: string) => void;
  const key = (e: KeyboardEvent, down: boolean) => {
    if (!battle.current || e.metaKey || e.altKey || e.ctrlKey) return;
    if (battle.key(e, down)) e.preventDefault();
    else if (/^(Enter|NumpadEnter|Space|KeyR|Arrow\w+)$/.test(wasd(e.code)) &&
             !(e.target instanceof HTMLAnchorElement || e.target instanceof HTMLButtonElement)) {
      e.preventDefault();
      if (down && !e.repeat) matchKey(wasd(e.code));
    }
  };
  const battle = new BattleView(code => key(new KeyboardEvent("keydown", { code }), true));
  addEventListener("keydown", e => key(e, true));
  addEventListener("keyup", e => key(e, false));
  matchKey = joinSkirmish(battle, params, reason => {
    battle.end();
    retry(reason);
  });
  Object.assign(globalThis, { openSamurai: { battle } });
}
