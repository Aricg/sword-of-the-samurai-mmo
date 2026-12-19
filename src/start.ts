// The local page: a duel or melee needs only its own client, everything else the game itself.
// (scripts/lan.ts puts src/lan.ts in this file's place.)
const params = new URLSearchParams(location.search);
const mode = (["duel", "melee"] as const).find(m => params.has(m));
if (mode) {
  const { joinFight } = await import("./fight/client.ts");
  joinFight(mode, params, reason => {
    document.getElementById("setup")!.hidden = document.getElementById("screen")!.hidden = true;
    const ended = document.getElementById("ended")!;
    ended.hidden = false;
    ended.querySelector("p")!.textContent = reason;
    ended.querySelector("button")!.textContent = "Retry";
  });
} else await import("./main.ts");
export {};
