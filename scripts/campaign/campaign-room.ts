// The campaign's connections and its clock. Players send what they have decided; the world changes here, is saved, and only
// then is each of them shown his own part of it. Each of their fights is held in a room of its own (room.ts).
import { availableParallelism } from "node:os";
import { WebSocket } from "ws";
import type { EncounterResult } from "../../src/campaign/encounter.ts";
import type { EncounterMessage } from "../../src/campaign/protocol.ts";
import { duration, exitAt, route, seatOf, travelModes, validCell, type ProvinceMap, type WindowArt } from "../../src/campaign/travel.ts";
import { speeds, stands, tasks, terms, type Effort, type Affair, type CampaignMessage, type CampaignReply, type Order, type World } from "../../src/campaign/world.ts";
import type { FightGame } from "../fight-engine.mjs";
import type { Room } from "../play-server.ts";
import type { Atlas } from "./map.ts";
import { encounterRoom, validEncounterMessage, type EncounterRoom } from "./room.ts";
import type { Store } from "./save.ts";
import { affairOf, agree, answer, awaited, bargainOf, callOff, challengeOf, claim, concerning, decideUnseen, decline, due, elapse, encounterOf, face, fights as takesPart, gateOf, help, householdOf, introductions, join as joinFight, joinable, meet, muster, nextChange, nextFight, order, pace, peers, planning, playerWith, position, release, resolve, settle, stand, startClock, travel, unasked, unseen, view, walk, warOf, whereabouts, type Entry } from "./world.ts";

export type CampaignRoom = Room<CampaignMessage> & { fights: Room<EncounterMessage>;
  /** Closes the room and sends everyone on it away, telling them why. */
  end(reason: string): void };
/** Begins a new game in place of this one. Answers why not, if it cannot. */
export type Restart = () => Promise<string | void>;
export type Times = {
  /** Duration of a season at normal speed, in milliseconds. */
  turn: number;
  /** Deadline to answer an insult, choose a side or be ready for a fight. */
  answer: number;
  /** How long to wait for an absent player before the AI answers or fights for them. */
  grace: number;
  /** How many fights are held at once. The others wait for one to end. */
  fights?: number };

const usual: Times = { turn: 48_000, answer: 90_000, grace: 60_000 };
/** Each duel or melee has a thread of its own. */
const atOnce = Math.max(2, Math.min(8, availableParallelism() - 2));
/** How long until something that failed is tried again, and how often a fight that breaks down is begun. */
const again = 5000, attempts = 3;

const text = (value: unknown, most: number) => typeof value === "string" && value.length <= most;
function validOrder(input: unknown): input is Order {
  if (!input || typeof input !== "object") return false;
  const { action, target } = input as Record<string, unknown>;
  return ["visit", "challenge", "tea", "raid", "assassinate", "kidnap", "rescue", "aid", ...terms].includes(action as string) ? text(target, 40) : target === undefined && (action === "home" || action === "usurp" || action === "court" || action === "retire" || action === "deed" || action === "campaign" || action === "give" || action === "rents");
}
function validEffort(input: unknown): input is Effort {
  if (!input || typeof input !== "object" || Object.keys(input).length !== tasks.length) return false;
  const shares = tasks.map(t => (input as Effort)[t]);
  return shares.every(n => Number.isInteger(n) && n >= 0 && n <= 100) && shares.reduce((a, b) => a + b) === 100;
}
export function validCampaignMessage(input: unknown): input is CampaignMessage {
  if (!input || typeof input !== "object" || !("type" in input)) return false;
  const m = input as Record<string, unknown>;
  switch (m.type) {
    case "join": return m.code === undefined || text(m.code, 20);
    case "return": return text(m.credential, 64);
    case "claim": return text(m.name, 20) && /^[\p{L}\p{N}][\p{L}\p{N} '_-]*$/u.test(m.name as string) && text(m.household, 40);
    case "effort": return validEffort(m.effort);
    case "speed": return speeds.includes(m.speed as never);
    case "order": return Number.isSafeInteger(m.round) && (m.order === null || validOrder(m.order));
    case "walk": return Number.isSafeInteger(m.round) && validCell(m.from as number) && validCell(m.to as number) &&
      (m.mode === undefined || travelModes.includes(m.mode as never));
    case "travel": return Number.isSafeInteger(m.round) && validCell(m.from as number);
    case "answer": return Number.isSafeInteger(m.challenge) && typeof m.accept === "boolean";
    case "stand": return Number.isSafeInteger(m.war) && stands.includes(m.stand as never) && (m.inPerson === undefined || typeof m.inPerson === "boolean");
    case "agree": return Number.isSafeInteger(m.bargain) && typeof m.accept === "boolean";
    case "face": return Number.isSafeInteger(m.round) && typeof m.fight === "boolean" && (m.encounter === undefined || Number.isSafeInteger(m.encounter));
    case "kick": return text(m.household, 40);
    case "restart": return true;
    case "release": case "leave": return true;
    default: return false;
  }
}

/** `create`: the world of a campaign that has no file yet. `load`: the game's files, which its duels and melees need. `icons`: its battles'. `maps`: the province with one lord's castle, with two and so on. `atlas`: those around it, without which nobody leaves. `art`: RP's pictures, shown in place of the map. */
export function campaignRoom(store: Store, create: () => World, load: () => FightGame, times = usual, icons?: Uint8Array, maps?: ProvinceMap[], atlas?: Atlas, art?: WindowArt, restart?: Restart): CampaignRoom {
  const saved = store.load();
  let world = saved ?? create();
  const fresh = !saved?.clock;
  startClock(world, times.turn);
  if (fresh) store.save(world);
  // (the one with all the castles serves every rule: nobody lives at those that have no lord yet)
  const map = maps?.at(-1);
  const roadsOf = (province: string) => province === world.province ? map : atlas?.at(province);
  // (`player`: undefined until he has a household)
  const seats = new Map<WebSocket, { player?: string; map?: ProvinceMap; art?: true }>();
  /** Since when each player has been away, while anybody is here. */
  const away = new Map<string, number>();
  // Anchor for the saved elapsed time. Undefined while empty, paused or held up at a season's end.
  let since: number | undefined, closed = false, timer: ReturnType<typeof setTimeout> | undefined;

  const players = () => Object.values(world.households).flatMap(h => h.player ?? []);
  const here = (player: string) => [...seats.values()].some(s => s.player === player);
  const covered = (player: string) => !here(player) && Date.now() - (away.get(player) ?? Date.now()) >= times.grace;
  const present = () => players().some(here);

  // All by the affair's number. `asked`: since when those it waits for have been. `rooms`: an affair keeps its own through all its
  // steps. `broken`: how often its present fight has.
  const asked = new Map<number, number>(), fighting = new Set<number>(), broken = new Map<number, number>(), queued = new Set<number>();
  const rooms = new Map<number, EncounterRoom>(), opened = new Set<EncounterRoom>();
  /** Who is connected to which fight. */
  const seated = new Map<string, { action: number; socket: WebSocket }>();
  const newRoom = () => {
    const room = encounterRoom(load, icons, { identify: credential => playerWith(world, credential), ready: times.answer, grace: times.grace, waiting: present });
    opened.add(room);
    return room;
  };
  /** Over, but its players may still be reading how it ended. */
  function retire(action: number) {
    const room = rooms.get(action)!;
    rooms.delete(action);
    void room.empty().then(() => {
      opened.delete(room);
      room.close();
    });
  }

  const send = (socket: WebSocket, reply: CampaignReply) => { if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(reply)); };
  function publish() {
    const { season, elapsed } = world.clock!, speed = pace(world), left = (until?: number) => until === undefined ? null : Math.max(0, until - Date.now());
    const end = since === undefined || !speed ? undefined : since + (season - elapsed) / speed;
    for (const [socket, seat] of seats) {
      const { player } = seat;
      const affair = concerning(world, player && householdOf(world, player)), askedAt = affair && asked.get(affair.action);
      const state = view(world, player, here, covered, left(end), action => queued.has(action), map, left(askedAt === undefined ? undefined : askedAt + times.answer));
      const shown = state.here === state.province ? maps?.[state.lords.length - 1] : atlas?.at(state.here);
      if (shown && seat.map !== shown) send(socket, seat.map = shown);
      if (art && !seat.art) send(socket, art), seat.art = true;
      send(socket, state);
    }
  }
  /** Changes a copy of the world, which takes its place once it is saved. A host that cannot save stays where it was. */
  function commit<T>(change: (world: World) => T): T {
    const now = Date.now(), next = structuredClone(world);
    if (since !== undefined) elapse(next, now - since);
    const result = change(next);
    if (result === false) return result; // refused step or superseded result
    store.save(next);
    world = next;
    if (since !== undefined) since = now;
    return result;
  }

  const nextStep = new Map<string, number>(), met = new Set<string>();
  const finishRound = (w: World) => resolve(w, map);
  /** An AI's trip plays out during planning. Give a passing player time to stop and issue a challenge.
   * A challenged traveller stays put through resolution. No clock runs while the campaign is empty. */
  function travellers(roads: ProvinceMap): number {
    let next = Infinity;
    const now = Date.now(), houses = peers(world);
    for (const h of houses) {
      const c = world.characters[world.households[h].character], trip = c.walk;
      if (!trip?.to) { met.delete(h); continue; }
      const company = houses.filter(other => {
        const p = world.households[other].player;
        return h !== other && p && here(p) && meet(world, h, other);
      });
      if (!company.length) met.delete(h);
      else if (!met.has(h)) {
        met.add(h);
        nextStep.set(h, now + 5000);
      }
      if (company.some(id => {
        const order = world.orders[id];
        return order?.action === "challenge" && order.target === h;
      })) continue;
      let when = nextStep.get(h) ?? now;
      if (when <= now) {
        const cell = route(roads, trip.cell, seatOf(roads, gateOf(world, trip.to)))[0];
        if (cell === undefined) continue;
        if (!commit(w => walk(w, roads, h, trip.cell, cell, { automatic: true }))) continue;
        when = now + duration(roads, trip.cell, cell);
        nextStep.set(h, when);
      }
      next = Math.min(next, when);
    }
    return next;
  }

  /** Changes the world when nobody in particular asked for it, now or once it can be saved. */
  function proceed(change: (world: World) => void) {
    try {
      commit(change);
    } catch (why) {
      console.error("The campaign could not be saved. Trying again.", why);
      timer = setTimeout(advance, again);
      return publish();
    }
    advance();
  }
  function stopClock() {
    if (since === undefined) return;
    try { commit(() => {}); }
    catch (why) { console.error("Could not save the last part of the season.", why); }
    since = undefined;
  }
  /** Holds the fights that can be held, resolves what waits for nobody any more, or looks again when that may have changed. */
  function advance(): void {
    clearTimeout(timer);
    timer = undefined;
    if (closed) return;
    const actions = world.affairs.map(a => a.action);
    for (const action of rooms.keys()) if (!actions.includes(action)) retire(action);
    for (const of of [asked, broken, queued]) for (const action of of.keys()) if (!actions.includes(action)) of.delete(action);
    // Spectators do not run the campaign.
    if (!present() || world.over) {
      stopClock();
      asked.clear();
      return publish();
    }
    if (!world.clock!.speed || world.resolving) since = undefined;
    else since ??= Date.now();
    let next = Infinity;
    /** The moments at which somebody who is away no longer counts. */
    const covers = (players: string[]) => players.filter(p => !here(p)).map(p => (away.get(p) ?? Date.now()) + times.grace);
    for (const action of actions) {
      const affair = affairOf(world, action)!, houses = awaited(world, affair);
      if (!houses) {
        asked.delete(action);
        if (fight(affair)) return;
        continue;
      }
      if (!asked.has(action)) asked.set(action, Date.now());
      const deadline = asked.get(action)! + times.answer, left = houses.flatMap(h => world.households[h].player ?? []).filter(p => !covered(p));
      if (!left.length || Date.now() >= deadline) return proceed(w => affair.kind === "challenge" ? answer(w, undefined, action) : affair.kind === "bargain" ? agree(w, undefined, action) : affair.kind === "encounter" ? help(w, false, action) : muster(w, true, action));
      next = Math.min(next, deadline, ...covers(left));
    }
    if (map && !world.resolving && world.clock!.speed) {
      // (what the affairs wait for may come before anybody's next step)
      try { next = Math.min(next, travellers(map)); }
      catch (why) {
        console.error("The journey could not be saved. Trying again.", why);
        next = Math.min(next, Date.now() + again);
      }
    }
    if (world.resolving && due(world)) return proceed(finishRound);
    if (since !== undefined) {
      const when = since + Math.ceil(nextChange(world) / pace(world));
      if (Date.now() >= when) return proceed(w => {
        if (w.clock!.elapsed >= w.clock!.season) finishRound(w);
      });
      next = Math.min(next, when);
    }
    if (next < Infinity) timer = setTimeout(advance, Math.max(1, next - Date.now()));
    publish();
  }

  /** Holds an affair's fight, once, or has it wait for a room. The round goes on without those in it. Tells whether the world has gone on in the meantime. */
  function fight({ action, kind, stage }: Affair): boolean {
    if (fighting.has(action)) return false;
    if (unseen(world, covered, action)) {
      proceed(w => decideUnseen(w, action));
      return true;
    }
    if (!rooms.has(action) && rooms.size >= (times.fights ?? atOnce)) {
      queued.add(action);
      return false;
    }
    queued.delete(action);
    fighting.add(action);
    const over = () => {
      fighting.delete(action);
      broken.delete(action);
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
      fighting.delete(action);
      console.error("The fight stopped.", why);
      const times = (broken.get(action) ?? 0) + 1;
      broken.set(action, times);
      if (times < attempts) return advance();
      over();
      proceed(w => callOff(w, action));
    };
    let playing;
    try {
      if (kind === "challenge" || stage !== "battle") load();
      const room = rooms.get(action) ?? newRoom();
      rooms.set(action, room);
      const request = commit(w => nextFight(w, covered, action));
      playing = room.play(request, undefined, settled);
      // Whoever still looks at the end of another fight is brought here: his page connects again.
      for (const { controller } of request.participants) {
        const seat = controller.by === "human" ? seated.get(controller.player) : undefined;
        if (seat && seat.action !== action) seat.socket.close();
      }
    } catch (why) {
      failed(why);
      return true;
    }
    playing.then(advance, failed);
    return false;
  }

  /** Somebody has come to a fight that is under way, and joins it or stays out of it. */
  function enter(household: string, action: number, side: Entry | "away"): string | void {
    const open = joinable(world, household);
    if (open?.affair.action !== action) return;
    if (side === "away") commit(w => decline(w, household, action));
    else {
      if (!("sides" in open) || !open.sides.includes(side)) return "You cannot join it any more.";
      // (one still waiting for a room, or about to begin again, takes him in as it begins)
      const room = fighting.has(action) ? rooms.get(action) : undefined, group = open.affair.kind === "encounter" ? "travellers" : side === "assault" ? "assault" : "defense";
      if (room && !room.open()) return "That fight is just ending.";
      const came = commit(w => joinFight(w, household, action, side, room?.leaderless(group)));
      if (!came) return "You cannot join it any more.";
      room?.arrive(came.participant, came.force);
    }
    advance();
  }

  /** One address for all the fights: a player gets to the one he has a part in. */
  const fights: Room<EncounterMessage> = {
    valid: validEncounterMessage,
    join(socket, input) {
      if (input.type !== "join") return "Join the fight first.";
      const player = playerWith(world, input.credential ?? "");
      if (!player) return "You are not one of this campaign's players.";
      const household = householdOf(world, player)!, own = world.affairs.find(a => takesPart(a, household))?.action;
      const action = own !== undefined && rooms.has(own) ? own : [...rooms.keys()].at(-1);
      if (action === undefined) return "No fight is under way here.";
      const joined = rooms.get(action)!.join(socket, input);
      if (typeof joined === "string") return joined;
      const seat = { action, socket };
      seated.set(player, seat);
      return {
        receive: joined.receive,
        leave() {
          if (seated.get(player) === seat) seated.delete(player);
          joined.leave();
        },
      };
    },
    close() { for (const room of opened) room.close(); },
  };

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
      const back = playerWith(world, message.credential);
      if (!back) return send(socket, { type: "refused", message: "That household is no longer yours.", forget: true });
      seat(socket, back);
    } else if (message.type === "claim") {
      if (player) return "You already have a household.";
      const claimed = commit(w => claim(w, message.name, message.household));
      if (typeof claimed === "string") return claimed;
      seat(socket, claimed.player);
      send(socket, { type: "welcome", credential: claimed.credential, introductions: introductions(world, message.household) });
    } else if (message.type === "effort" || message.type === "speed") {
      if (!player || world.over) return;
      const household = householdOf(world, player)!;
      if (message.type === "speed") commit(w => { w.clock!.speed = message.speed; });
      else commit(w => { w.households[household].estate!.effort = message.effort; });
    } else if (message.type === "walk") {
      if (!map || !player || message.round !== planning(world)) return;
      const household = householdOf(world, player)!, now = Date.now(), roads = roadsOf(whereabouts(world, household));
      if (now < (nextStep.get(household) ?? 0)) return "Finish this step first.";
      if (!roads || !commit(w => walk(w, roads, household, message.from, message.to, { mode: message.mode }))) return "You cannot walk there now.";
      nextStep.set(household, now + duration(roads, message.from, message.to));
    } else if (message.type === "travel") {
      if (!player || message.round !== planning(world)) return;
      const household = householdOf(world, player)!, roads = roadsOf(whereabouts(world, household)), to = roads && exitAt(roads, message.from)?.province;
      if (Date.now() < (nextStep.get(household) ?? 0)) return "Finish this step first.";
      if (!to || !atlas || position(world, roads, household) !== message.from) return "No road leads to another province from here.";
      const beyond = roadsOf(to);
      // (looked at again from the start once the map is there: much may have happened)
      if (!beyond) return void atlas.load(to).then(() => handle(socket, message), why => {
        console.error("The map of " + to + " could not be drawn.", why);
        send(socket, { type: "refused", message: "The host could not draw the map of " + to + "." });
      });
      if (!commit(w => travel(w, roads, beyond, household, message.from))) return "You cannot travel now.";
    } else if (message.type === "order") {
      // (a late one for the round before is expected around its end)
      if (!player || message.round !== planning(world)) return;
      const household = householdOf(world, player)!;
      if (commit(w => order(w, household, message.order, map)) === false) return "You cannot do that now.";
    } else if (message.type === "answer") {
      const challenge = challengeOf(world, message.challenge);
      // (the AI may have answered just before him)
      if (!player || challenge?.stage !== "answer" || challenge.target !== householdOf(world, player)) return;
      commit(w => answer(w, message.accept, message.challenge));
    } else if (message.type === "stand") {
      const household = player && householdOf(world, player), war = warOf(world, message.war);
      if (!household || !war) return;
      if (unasked(world, war).includes(household)) commit(w => stand(w, household, message.stand, message.inPerson, message.war));
      else return enter(household, war.action, message.stand === "defense" && message.inPerson ? "person" : message.stand);
    } else if (message.type === "agree") {
      if (!player || bargainOf(world, message.bargain)?.target !== householdOf(world, player)) return;
      commit(w => agree(w, message.accept, message.bargain));
    } else if (message.type === "face") {
      const household = player && householdOf(world, player), { encounter } = message;
      if (!household) return;
      // (whom he met is asked about for the season he plans, and may be gone by now)
      if (encounter === undefined) { if (message.round === planning(world)) commit(w => face(w, household, message.fight, here)); }
      else if (encounterOf(world, encounter)?.asked === household) commit(w => help(w, message.fight, encounter));
      else return enter(household, encounter, message.fight ? "assault" : "away");
    } else if (message.type === "release") {
      if (!player) return;
      const refused = commit(w => release(w, player));
      if (refused) return refused;
      delete seats.get(socket)!.player;
      away.delete(player);
    } else if (message.type === "kick") {
      // (anyone watching may: it is for friends who leave their window open)
      const kicked = world.households[message.household]?.player;
      if (!kicked) return "Nobody plays that household now.";
      const name = world.players[kicked].name;
      if (commit(w => release(w, kicked, true))) return name + " is in the middle of a fight or an answer. Kick them once it is settled.";
      // (his window stays, as a spectator's)
      for (const s of seats.values()) if (s.player === kicked) delete s.player;
      away.delete(kicked);
    } else if (message.type === "restart") {
      if (!restart) return "This host cannot begin a new game.";
      void restart().then(why => { if (why) send(socket, { type: "refused", message: why }); });
      return;
    }
    advance();
  }

  function handle(socket: WebSocket, message: CampaignMessage) {
    if (closed || !seats.has(socket)) return;
    let refused: string | void;
    try {
      // A message can reach the host just before an already due timer callback.
      if (since !== undefined && (Date.now() - since) * pace(world) >= nextChange(world)) advance();
      refused = receive(socket, message);
    }
    catch (why) {
      console.error("The campaign could not be saved.", why);
      refused = "The host could not save the campaign, so nothing has changed. Try again.";
    }
    if (refused) send(socket, { type: "refused", message: refused });
  }

  return {
    fights,
    valid: validCampaignMessage,
    join(socket, input) {
      if (input.type !== "join") return "Join the campaign first.";
      seats.set(socket, {});
      publish();
      return {
        receive(message) { handle(socket, message); },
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
      stopClock();
      fights.close();
      store.close();
    },
    end(reason) {
      this.close();
      for (const socket of seats.keys()) {
        send(socket, { type: "error", message: reason });
        socket.close();
      }
      seats.clear();
    },
  };
}
