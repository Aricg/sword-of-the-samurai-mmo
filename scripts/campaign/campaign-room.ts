// The campaign's connections and its clock. Players send what they have decided; the world changes here, is saved, and only
// then is each of them shown his own part of it. Their fights are held in a room of their own (room.ts).
import { WebSocket } from "ws";
import type { EncounterResult } from "../../src/campaign/encounter.ts";
import { actions, stands, type CampaignMessage, type CampaignReply, type Order, type World } from "../../src/campaign/world.ts";
import type { FightGame } from "../fight-engine.mjs";
import type { Room } from "../play-server.ts";
import { Abandoned, encounterRoom, type EncounterRoom } from "./room.ts";
import type { Store } from "./save.ts";
import { answer, callOff, claim, decideUnseen, fightId, householdOf, muster, nextFight, open, order, planning, playerWith, release, resolve, settle, stand, unasked, unseen, view } from "./world.ts";

export type CampaignRoom = Room<CampaignMessage> & { fights: EncounterRoom };
export type Times = {
  /** How long the others have once somebody has decided. */
  turn: number;
  /** And somebody to answer an insult, to choose a side, or to be ready for his fight. */
  answer: number;
  /** How long a round waits for a player whose connection is gone before the AI decides for him. */
  grace: number };

const usual: Times = { turn: 90_000, answer: 90_000, grace: 60_000 };
/** How long until something that failed is tried again, and how often a fight that breaks down is begun. */
const again = 5000, attempts = 3;

const text = (value: unknown, most: number) => typeof value === "string" && value.length <= most;
function validOrder(input: unknown): input is Order {
  if (!input || typeof input !== "object") return false;
  const { action, target } = input as Record<string, unknown>;
  return action === "visit" || action === "challenge" || action === "raid" || action === "assassinate" ? text(target, 40) : target === undefined && (action === "home" || action === "usurp" || actions.includes(action as never));
}
export function validCampaignMessage(input: unknown): input is CampaignMessage {
  if (!input || typeof input !== "object" || !("type" in input)) return false;
  const m = input as Record<string, unknown>;
  switch (m.type) {
    case "join": return m.code === undefined || text(m.code, 20);
    case "return": return text(m.credential, 64);
    case "claim": return text(m.name, 20) && /^[\p{L}\p{N}][\p{L}\p{N} '_-]*$/u.test(m.name as string) && text(m.household, 40);
    case "order": return Number.isSafeInteger(m.round) && (m.order === null || validOrder(m.order));
    case "answer": return Number.isSafeInteger(m.challenge) && typeof m.accept === "boolean";
    case "stand": return Number.isSafeInteger(m.war) && stands.includes(m.stand as never) && (m.inPerson === undefined || typeof m.inPerson === "boolean");
    case "release": case "leave": return true;
    default: return false;
  }
}

/** `create`: the world of a campaign that has no file yet. `load`: the game's files, which its duels and melees need. `icons`: its battles'. */
export function campaignRoom(store: Store, create: () => World, load: () => FightGame, times = usual, icons?: Uint8Array): CampaignRoom {
  let world = store.load();
  if (!world) store.save(world = create());
  // (`player`: undefined until he has a household)
  const seats = new Map<WebSocket, { player?: string }>();
  /** Since when each player has been away, while anybody is here. */
  const away = new Map<string, number>();
  let decidedAt: number | undefined, closed = false, timer: ReturnType<typeof setTimeout> | undefined;

  const players = () => Object.values(world!.households).flatMap(h => h.player ?? []);
  const here = (player: string) => [...seats.values()].some(s => s.player === player);
  const covered = (player: string) => !here(player) && Date.now() - (away.get(player) ?? Date.now()) >= times.grace;
  const undecided = () => players().filter(p => !world!.orders[householdOf(world!, p)!]);
  const present = () => players().some(here);
  const started = () => Object.keys(world!.orders).length > 0;

  /** Since when those whom a challenge or a war waits for are asked, and the fight under way here. */
  let askedAt: { action: number; since: number } | undefined, fighting: string | undefined, broken = 0;
  const fights = encounterRoom(load, icons, { identify: credential => playerWith(world!, credential), ready: times.answer, grace: times.grace, waiting: present });

  const send = (socket: WebSocket, reply: CampaignReply) => { if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(reply)); };
  function publish() {
    const until = askedAt ? askedAt.since + times.answer : decidedAt === undefined ? undefined : decidedAt + times.turn;
    const remaining = until === undefined ? null : Math.max(0, until - Date.now());
    for (const [socket, { player }] of seats) send(socket, view(world!, player, here, covered, remaining));
  }
  /** Changes a copy of the world, which takes its place once it is saved. A host that cannot save stays where it was. */
  function commit<T>(change: (world: World) => T): T {
    const next = structuredClone(world!), result = change(next);
    store.save(next);
    world = next;
    return result;
  }

  /** Changes the world when nobody in particular asked for it, now or once it can be saved. */
  function proceed(change: (world: World) => void) {
    try {
      commit(change);
      decidedAt = undefined;
    } catch (why) {
      console.error("The campaign could not be saved. Trying again.", why);
      timer = setTimeout(advance, again);
      return publish();
    }
    advance();
  }
  /** Resolves the round if it waits for nobody any more, or looks again when that may have changed. */
  function advance(): void {
    clearTimeout(timer);
    timer = undefined;
    if (closed) return;
    const { challenge, war, resolving } = world!;
    const asked = challenge?.stage === "answer" ? [challenge.target] : war?.stage === "choose" ? unasked(world!) : undefined;
    if (!asked) askedAt = undefined;
    // With nobody here the world stands still, and with nobody deciding too: a campaign does not play itself.
    if (!present() || world!.over) {
      decidedAt = askedAt = undefined;
      return publish();
    }
    if (asked) {
      const { action } = challenge ?? war!;
      if (askedAt?.action !== action) askedAt = { action, since: Date.now() };
      const deadline = askedAt.since + times.answer, left = asked.flatMap(h => world!.households[h].player ?? []).filter(p => !covered(p));
      if (!left.length || Date.now() >= deadline) return proceed(w => challenge ? answer(w) : muster(w, true));
      timer = setTimeout(advance, Math.max(1, Math.min(deadline, ...left.filter(p => !here(p)).map(p => (away.get(p) ?? Date.now()) + times.grace)) - Date.now()));
      return publish();
    }
    const id = fightId(world!);
    if (id) return fight(id);
    if (resolving) return proceed(resolve);
    if (!started()) {
      decidedAt = undefined;
      return publish();
    }
    decidedAt ??= Date.now();
    const deadline = decidedAt + times.turn;
    const waiting = undecided().filter(p => !covered(p));
    if (!waiting.length || Date.now() >= deadline) return proceed(resolve);
    const covers = waiting.filter(p => !here(p)).map(p => (away.get(p) ?? Date.now()) + times.grace);
    timer = setTimeout(advance, Math.max(1, Math.min(deadline, ...covers) - Date.now()));
    publish();
  }

  /** Holds this fight, once. The world waits for its result, its players can plan on. */
  function fight(id: string): void {
    if (fighting === id) return publish();
    if (unseen(world!, covered)) return proceed(decideUnseen);
    fighting = id;
    const over = () => {
      fighting = undefined;
      broken = 0;
    };
    /** The result counts once it is saved, and is told to nobody before that. */
    async function settled(result: EncounterResult) {
      while (!closed) {
        try {
          if (!commit(w => settle(w, result))) console.error("A result was not for the fight under way.", result);
          return over();
        } catch (why) { console.error("The fight's result could not be saved. Trying again.", why); }
        await new Promise(resolve => setTimeout(resolve, again));
      }
    }
    const failed = (why: unknown): void => {
      if (closed) return;
      fighting = undefined;
      // (again from its beginning, with the AI for whoever is gone)
      if (why instanceof Abandoned) return advance();
      console.error("The fight stopped.", why);
      if (++broken < attempts) return advance();
      over();
      proceed(callOff);
    };
    let playing;
    try {
      if (world!.war?.stage !== "battle") load();
      playing = fights.play(commit(w => nextFight(w, covered)), undefined, settled);
    } catch (why) {
      return failed(why);
    }
    playing.then(advance, failed);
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
    if (!present()) for (const p of players()) away.set(p, Date.now());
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
      if (!player || message.round !== planning(world!)) return;
      const household = householdOf(world!, player)!;
      if (message.order && !open(world!, household, message.order)) return "You cannot do that now.";
      commit(w => order(w, household, message.order));
    } else if (message.type === "answer") {
      const { challenge } = world!;
      // (the AI may have answered just before him)
      if (!player || challenge?.stage !== "answer" || challenge.action !== message.challenge || challenge.target !== householdOf(world!, player)) return;
      commit(w => answer(w, message.accept));
    } else if (message.type === "stand") {
      const household = player && householdOf(world!, player);
      if (!household || world!.war?.action !== message.war || !unasked(world!).includes(household)) return;
      commit(w => stand(w, household, message.stand, message.inPerson));
    } else if (message.type === "release") {
      if (!player) return;
      const refused = commit(w => release(w, player));
      if (refused) return refused;
      delete seats.get(socket)!.player;
      away.delete(player);
    }
    advance();
  }

  return {
    fights,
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
      closed = true;
      clearTimeout(timer);
      fights.close();
      store.close();
    },
  };
}
