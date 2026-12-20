// The campaign's connections and its clock. Players send what they have decided; the world changes here, is saved, and only
// then is each of them shown his own part of it.
import { WebSocket } from "ws";
import { actions, type CampaignMessage, type CampaignReply, type World } from "../../src/campaign/world.ts";
import type { Room } from "../play-server.ts";
import type { Store } from "./save.ts";
import { claim, householdOf, open, order, playerWith, release, resolve, view } from "./world.ts";

export type CampaignRoom = Room<CampaignMessage>;
type Times = {
  /** How long the others have once somebody has decided. */
  turn: number;
  /** How long a round waits for a player whose connection is gone before the AI decides for him. */
  grace: number };

const text = (value: unknown, most: number) => typeof value === "string" && value.length <= most;
export function validCampaignMessage(input: unknown): input is CampaignMessage {
  if (!input || typeof input !== "object" || !("type" in input)) return false;
  const m = input as Record<string, unknown>;
  switch (m.type) {
    case "join": return m.code === undefined || text(m.code, 20);
    case "return": return text(m.credential, 64);
    case "claim": return text(m.name, 20) && /^[\p{L}\p{N}][\p{L}\p{N} '_-]*$/u.test(m.name as string) && text(m.household, 40);
    case "order": return Number.isSafeInteger(m.round) && (m.action === null || actions.includes(m.action as never));
    case "release": case "leave": return true;
    default: return false;
  }
}

/** `create`: the world of a campaign that has no file yet. */
export function campaignRoom(store: Store, create: () => World, times: Times = { turn: 90_000, grace: 60_000 }): CampaignRoom {
  let world = store.load();
  if (!world) store.save(world = create());
  // (`player`: undefined until he has a household)
  const seats = new Map<WebSocket, { player?: string }>();
  /** Since when each player has been away, while anybody is here. */
  const away = new Map<string, number>();
  let decidedAt: number | undefined, timer: ReturnType<typeof setTimeout> | undefined;

  const players = () => Object.values(world!.households).flatMap(h => h.player ?? []);
  const here = (player: string) => [...seats.values()].some(s => s.player === player);
  const covered = (player: string) => !here(player) && Date.now() - (away.get(player) ?? Date.now()) >= times.grace;
  const undecided = () => players().filter(p => !world!.orders[householdOf(world!, p)!]);
  const started = () => Object.keys(world!.orders).length > 0;

  const send = (socket: WebSocket, reply: CampaignReply) => { if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(reply)); };
  function publish() {
    const remaining = decidedAt === undefined ? null : Math.max(0, decidedAt + times.turn - Date.now());
    for (const [socket, { player }] of seats) send(socket, view(world!, player, here, covered, remaining));
  }
  /** Changes a copy of the world, which takes its place once it is saved. A host that cannot save stays where it was. */
  function commit<T>(change: (world: World) => T): T {
    const next = structuredClone(world!), result = change(next);
    store.save(next);
    world = next;
    return result;
  }

  /** Resolves the round if it waits for nobody any more, or looks again when that may have changed. */
  function advance() {
    clearTimeout(timer);
    timer = undefined;
    // With nobody here the world stands still, and with nobody deciding too: a campaign does not play itself.
    const present = players().some(here);
    if (!present || world!.over || !started()) {
      decidedAt = undefined;
      return publish();
    }
    decidedAt ??= Date.now();
    const deadline = decidedAt + times.turn;
    const waiting = undecided().filter(p => !covered(p));
    if (!waiting.length || Date.now() >= deadline) {
      try { commit(resolve); }
      catch (why) {
        console.error("The campaign could not be saved. Trying again.", why);
        timer = setTimeout(advance, 5000);
        return publish();
      }
      decidedAt = undefined;
      return publish();
    }
    const covers = waiting.filter(p => !here(p)).map(p => (away.get(p) ?? Date.now()) + times.grace);
    timer = setTimeout(advance, Math.max(1, Math.min(deadline, ...covers) - Date.now()));
    publish();
  }

  function seat(socket: WebSocket, player: string) {
    // His latest page is the one he is looking at.
    for (const [other, s] of seats) if (s.player === player && other !== socket) {
      seats.delete(other);
      send(other, { type: "error", message: "You went on playing in another window." });
      other.close();
    }
    // (time away is counted from when somebody was here to wait for them)
    if (!players().some(here)) for (const p of players()) away.set(p, Date.now());
    seats.get(socket)!.player = player;
    away.delete(player);
  }
  function receive(socket: WebSocket, message: CampaignMessage): string | void {
    const { player } = seats.get(socket)!;
    if (message.type === "return") {
      if (player) return;
      const back = playerWith(world!, message.credential);
      if (!back) return send(socket, { type: "refused", message: "That household is no longer yours.", forget: true });
      seat(socket, back);
    } else if (message.type === "claim") {
      if (player) return "You already have a household.";
      const claimed = commit(w => claim(w, message.name, message.household));
      if (typeof claimed === "string") return claimed;
      seat(socket, claimed.player);
      send(socket, { type: "welcome", credential: claimed.credential });
    } else if (message.type === "order") {
      // (a late one for the round before is expected around its end)
      if (!player || message.round !== world!.round) return;
      const household = householdOf(world!, player)!;
      if (message.action && !open(world!, household, message.action)) return "You cannot do that now.";
      commit(w => order(w, household, message.action));
    } else if (message.type === "release") {
      if (!player) return;
      commit(w => release(w, player));
      delete seats.get(socket)!.player;
      away.delete(player);
    }
    advance();
  }

  return {
    valid: validCampaignMessage,
    join(socket, input) {
      if (input.type !== "join") return "Join the campaign first.";
      seats.set(socket, {});
      publish();
      return {
        receive(message) {
          if (!seats.has(socket)) return;
          let refused: string | void;
          try { refused = receive(socket, message); }
          catch (why) {
            console.error("The campaign could not be saved.", why);
            refused = "The host could not save the campaign, so nothing has changed. Try again.";
          }
          if (refused) send(socket, { type: "refused", message: refused });
        },
        leave() {
          const gone = seats.get(socket);
          if (!seats.delete(socket)) return;
          if (gone?.player) away.set(gone.player, Date.now());
          advance();
        },
      };
    },
    close() {
      clearTimeout(timer);
      store.close();
    },
  };
}
