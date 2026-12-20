// The dev server, with the game's folder from the command line:
//
//   npm run dev -- [--game DIR | --no-game] [--port N] [--no-open] [--encounter NAME]
//                  [--campaign NAME [--province NAME] [--seed N]]
//
// The page loads the game from ./OpenSamurai-data at each load, no folder picker; --game DIR (or OPENSAMURAI_GAME)
// another folder; --no-game none (the folder picker, and what IndexedDB keeps, as when deployed). Open
// http://localhost:5173/?play&career, straight to Career Choices (?play alone: the title and the credits first;
// &sound=T|I|A|N, &title for the title sequence). --encounter NAME plays one of scripts/campaign/scenarios.ts at ?encounter,
// --campaign NAME goes on with campaigns/NAME.json at ?campaign, or begins it.
import { createServer } from "vite";
import { campaignOptions } from "./play-server.ts";

const args = process.argv.slice(2);
let open = true, port = 5173;
for (let k = 0; k < args.length; k++) {
  if (args[k] === "--game") process.env.OPENSAMURAI_GAME = args[++k];
  else if (args[k] === "--no-game") process.env.OPENSAMURAI_GAME = "none";
  else if (args[k] === "--port") port = Number(args[++k]);
  else if (args[k] === "--encounter") process.env.OPENSAMURAI_ENCOUNTER = args[++k] ?? "?";
  else if (args[k].startsWith("--") && Object.hasOwn(campaignOptions, args[k].slice(2)))
    process.env[campaignOptions[args[k].slice(2) as keyof typeof campaignOptions]] = args[++k] ?? "?";
  else if (args[k] === "--no-open") open = false;
  else {
    console.error(`usage: npm run dev -- [--game DIR | --no-game] [--port N] [--no-open] [--encounter NAME] [--campaign NAME [--province NAME] [--seed N]] (not ${args[k]})`);
    process.exit(2);
  }
}
const server = await createServer({ server: { port, open: open && (process.env.OPENSAMURAI_GAME === "none" ? "/" : "/?play&career") } });
await server.listen();
server.printUrls();
