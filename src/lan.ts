// The LAN bundle needs only the command UI, renderer and WebSocket client.
import { BattleView } from "./battle/view.ts";
import { joinSkirmish } from "./battle/skirmish-client.ts";

const el = (id: string) => document.getElementById(id)!;
const form = el("lan-join") as HTMLFormElement;
const input = el("lan-code") as HTMLInputElement;
const status = el("lan-status");
const code = location.hash.slice(1).toUpperCase();
el("setup").hidden = true;
form.hidden = false;
form.onsubmit = e => {
  e.preventDefault();
  location.replace(location.pathname + location.search + "#" + encodeURIComponent(input.value.trim().toUpperCase()));
  location.reload();
};
if (!code) input.focus();
else {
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
  matchKey = joinSkirmish(battle, new URLSearchParams(location.search), reason => {
    battle.end();
    el("screen").hidden = true;
    status.textContent = reason;
    form.hidden = false;
    input.focus();
  }, code);
  Object.assign(globalThis, { openSamurai: { battle } });
}
