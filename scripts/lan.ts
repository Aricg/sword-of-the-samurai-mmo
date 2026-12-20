// A dedicated server for a trusted LAN. Build only the multiplayer clients in
// memory so no Vite dev routes, source directories or game files are served.
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { networkInterfaces } from "node:os";
import { parseArgs } from "node:util";
import { build } from "vite";
import { scenarios } from "./campaign/scenarios.ts";
import { attachPlay, campaignOptions, chosenEncounter } from "./play-server.ts";

const { values } = parseArgs({ options: {
  host: { type: "string" }, port: { type: "string", default: "5174" },
  game: { type: "string", default: process.env.OPENSAMURAI_GAME || "OpenSamurai-data" },
  encounter: { type: "string" },
  campaign: { type: "string" }, province: { type: "string" }, seed: { type: "string" },
} });
if (values.encounter) process.env.OPENSAMURAI_ENCOUNTER = values.encounter;
for (const option of Object.keys(campaignOptions) as (keyof typeof campaignOptions)[])
  if (values[option]) process.env[campaignOptions[option]] = values[option];
const encounter = chosenEncounter();
const addresses = Object.entries(networkInterfaces())
  .sort(([a], [b]) => Number(!/^(en|eth|wl)/.test(a)) - Number(!/^(en|eth|wl)/.test(b)))
  .flatMap(([, entries]) => entries ?? [])
  .filter(i => i.family === "IPv4" && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(i.address))
  .map(i => i.address);
const host = values.host ?? addresses[0];
if (!host || (!addresses.includes(host) && host !== "127.0.0.1"))
  throw new Error("Connect to a private IPv4 network or select a local address with --host. Available: " + addresses.join(", "));
const port = Number(values.port);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid port.");
// (a bare link lands in the campaign or encounter this host runs, otherwise on the mode picker)
const landing = process.env[campaignOptions.campaign] ? "campaign" : encounter ? "encounter" : "";
const output = await build({
  configFile: false, publicDir: false, logLevel: "error",
  build: { target: "es2022", write: false },
  define: { LAN_LANDING: JSON.stringify(landing) },
  plugins: [{
    name: "lan-client",
    transformIndexHtml: { order: "pre", handler: html => html.replace("/src/start.ts", "/src/lan.ts") },
  }],
});
if (!("output" in output)) throw new Error("Expected a single client build.");
const files = new Map<string, { type: string; body: string | Uint8Array }>();
for (const entry of output.output) {
  const type = entry.fileName.endsWith(".js") ? "text/javascript" :
    entry.fileName.endsWith(".css") ? "text/css" : "text/html";
  files.set("/" + entry.fileName, { type, body: entry.type === "chunk" ? entry.code : entry.source });
}
files.set("/Fieldwork-LICENSE.txt", { type: "text/plain", body: readFileSync("public/Fieldwork-LICENSE.txt") });

const server = createServer((req, res) => {
  const path = req.url?.split("?")[0];
  const file = files.get(path === "/" ? "/index.html" : path ?? "");
  if (!file || req.headers.host !== host + ":" + port || !["GET", "HEAD"].includes(req.method ?? "")) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, { "Content-Type": file.type + "; charset=utf-8", "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "X-Frame-Options": "DENY" });
  res.end(file.body);
});
await attachPlay(server, { host, gameDir: values.game });
server.listen(port, host, () => {
  const base = "http://" + host + ":" + port + "/";
  console.log("Red:  " + base + "?skirmish=red");
  console.log("Blue: " + base + "?skirmish=blue");
  for (const mode of ["Duel", "Melee"])
    for (const side of ["Red", "Blue"])
      console.log((mode + " " + side + ": ").padEnd(12) + base + "?" + mode.toLowerCase() + "=" + side.toLowerCase());
  if (encounter) for (const player of scenarios[encounter].players)
    console.log("Encounter " + player + ": " + base + "?encounter=" + player);
  if (process.env[campaignOptions.campaign]) console.log("Campaign: " + base + "?campaign");
  console.log("Or open " + base + (landing ? " to join the " + landing : " and choose a mode"));
});
