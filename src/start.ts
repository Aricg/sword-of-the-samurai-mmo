// The local page: a duel, melee, encounter or campaign needs only its own client, everything else the game itself.
// (scripts/lan.ts puts src/lan.ts in this file's place.)
const params = new URLSearchParams(location.search);
const mode = (["duel", "melee"] as const).find(m => params.has(m));
const fail = (reason: string) => {
  document.getElementById("setup")!.hidden = document.getElementById("screen")!.hidden = true;
  const ended = document.getElementById("ended")!;
  ended.hidden = false;
  ended.querySelector("p")!.textContent = reason;
  ended.querySelector("button")!.textContent = "Retry";
};
if (params.has("campaign")) (await import("./campaign/home.ts")).joinCampaign(params, fail);
else if (params.has("encounter")) (await import("./campaign/client.ts")).joinEncounter(params, fail);
else if (mode) (await import("./fight/client.ts")).joinFight(mode, params, fail);
else await import("./main.ts");
export {};
