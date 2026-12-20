// The LAN bundle needs only the multiplayer clients.
import { BattleView } from "./battle/view.ts";
import { joinSkirmish } from "./battle/skirmish-client.ts";
import { joinEncounter } from "./campaign/client.ts";
import { joinCampaign } from "./campaign/home.ts";
import { joinFight } from "./fight/client.ts";

const el = (id: string) => document.getElementById(id)!;
const form = el("lan-join") as HTMLFormElement;
const input = el("lan-code") as HTMLInputElement;
const status = el("lan-status");
const mode = el("lan-mode") as HTMLSelectElement;
const params = new URLSearchParams(location.search);
const fight = (["duel", "melee"] as const).find(m => params.has(m));
mode.value = params.has("campaign") ? "campaign" : params.has("encounter") ? "encounter" : fight ?? "skirmish";
const code = location.hash.slice(1).toUpperCase();
el("setup").hidden = true;
form.hidden = false;
form.onsubmit = e => {
  e.preventDefault();
  // (the seat a link asks for, unless the other mode was chosen)
  const search = params.has(mode.value) ? location.search : "?" + mode.value;
  location.replace(location.pathname + search + "#" + encodeURIComponent(input.value.trim().toUpperCase()));
  location.reload();
};
function retry(reason: string) {
  el("screen").hidden = true;
  status.textContent = reason;
  form.hidden = false;
  input.focus();
}
if (!code) input.focus();
else if (params.has("campaign")) {
  status.textContent = "Connecting to the campaign…";
  joinCampaign(params, retry, code);
} else if (params.has("encounter")) {
  status.textContent = "Connecting to the encounter…";
  joinEncounter(params, retry, code);
} else if (fight) {
  status.textContent = "Connecting to the " + fight + "…";
  joinFight(fight, params, retry, code);
} else {
  status.textContent = "Connecting to the skirmish…";
  let matchKey: (code: string) => void;
  const key = (e: KeyboardEvent, down: boolean) => {
    if (!battle.current || e.metaKey || e.altKey || e.ctrlKey) return;
    if (battle.key(e, down)) e.preventDefault();
    else if (/^(Enter|NumpadEnter|Space|KeyR|Arrow\w+)$/.test(e.code) &&
             !(e.target instanceof HTMLAnchorElement || e.target instanceof HTMLButtonElement)) {
      e.preventDefault();
      if (down && !e.repeat) matchKey(e.code);
    }
  };
  const battle = new BattleView(code => key(new KeyboardEvent("keydown", { code }), true));
  addEventListener("keydown", e => key(e, true));
  addEventListener("keyup", e => key(e, false));
  matchKey = joinSkirmish(battle, params, reason => {
    battle.end();
    retry(reason);
  }, code);
  Object.assign(globalThis, { openSamurai: { battle } });
}
