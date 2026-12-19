// The local page: a duel needs only its own client, everything else the game itself.
// (scripts/lan.ts puts src/lan.ts in this file's place.)
const params = new URLSearchParams(location.search);
if (params.has("duel")) {
  const { joinDuel } = await import("./duel/client.ts");
  joinDuel(params, reason => {
    document.getElementById("setup")!.hidden = document.getElementById("screen")!.hidden = true;
    const ended = document.getElementById("ended")!;
    ended.hidden = false;
    ended.querySelector("p")!.textContent = reason;
    ended.querySelector("button")!.textContent = "Retry";
  });
} else await import("./main.ts");
export {};
