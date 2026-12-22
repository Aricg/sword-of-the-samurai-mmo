// A campaign's fight, as the host asks for it and as it comes back: who the fighters are, never which of a native
// program's slots, colours or sockets they had. scripts/campaign/encounter.ts maps the one to the other.
import type { Command } from "../battle/model.ts";
import { validCommand } from "../battle/skirmish.ts";
import type { MeleeOutcome } from "../fight/protocol.ts";

export type Controller = { by: "human"; player: string } | { by: "ai" };
/**
 * What he does in this step: fights in person (of two enemies in a castle or a home, as its intruder or its owner,
 * or as the defender of a castle's lord, whom the intruder still has to reach),
 * or directs the guards from away, his own character in no danger. In a battle he commands his side's army, or is an
 * ally whose men are under that command, and who orders its units beside him.
 */
export type Part = "fighter" | "intruder" | "owner" | "defender" | "guards" | "commander" | "ally";
export type Participant = {
  household: string;
  character: string;
  /** What the players call him, if it is not his id. */
  name?: string;
  /** Whom he fights for in this step only. */
  side: string;
  part: Part;
  controller: Controller;
  /** Brought from an earlier step. */
  wounded?: boolean;
  /** What a player may spend on ninja. Without it they cost him nothing. */
  honor?: number;
};

/** One attempt at one step of one action. A restarted step keeps its seed and counts up its attempts. */
export type StepId = { world: string; action: string; encounter: string; step: number; attempt: number };
export type DuelStep = { kind: "duel"; background: 0 | 1 | 2;
  /** Swordsmanship alone sets an AI's skill; his temperament (RP's shared+312) how bold he is. */
  fighters: Record<string, { swordsmanship: number; temperament?: number }> };
export type MeleeStep = { kind: "melee"; mission: number; difficulty: number;
  /** One of our own places instead of the mission's (native/melee_places.c). */
  place?: number;
  /** Two enemies by themselves. */
  alone?: boolean;
  /** Whom the mission may ask to duel at its end. */
  lord?: string;
  /** How many ninja each character has hired. */
  ninjas?: Record<string, number> };

/** The honour a ninja costs, paid once the melee is over. */
export const ninjaCost = 2;
/** They take enemies' places in the program, of which there are six (native/melee_versus.c): three for a samurai by himself, two if there is another. */
const ninjaSlots = { one: 3, two: 2 };
/** How many ninja he may hire for this step. The guards' director has his guards. */
export function ninjaLimit({ participants, setup }: Pick<EncounterRequest, "participants" | "setup">, character: string): number {
  const samurai = participants.filter(p => p.part !== "guards"), hirers = samurai.filter(p => p.controller.by === "human");
  const own = hirers.find(p => p.character === character);
  if (setup.kind !== "melee" || !own) return 0;
  const most = Math.floor((samurai.length > 1 ? ninjaSlots.two : ninjaSlots.one) / hirers.length);
  // (he keeps a point of honour)
  return own.honor === undefined ? most : Math.max(0, Math.min(most, Math.floor((own.honor - 1) / ninjaCost)));
}
/** Men a household brings to a side, its commander's own or lent to him. */
export type Force = { owner: string; side: string; troops: number };
export type BattleStep = { kind: "battle";
  /** The side that marches on the other. */
  attacker: string;
  /** The defenders' castle is behind them. */
  castle?: boolean;
  /** 1 to 3, samurai to daimyo: how many men a strength fields, and in which formations. One for both, as in RP. */
  rank: 1 | 2 | 3;
  /** By character, from 1 to 128, human or AI alike: no difficulty changes it. */
  commanders: Record<string, { generalship: number }>;
  forces: Force[];
  /** Sides of peasants or robbers: fewer units and lighter formations. */
  irregulars?: string[] };
export type EncounterRequest = StepId & {
  seed: number;
  objective: string;
  participants: Participant[];
  setup: DuelStep | MeleeStep | BattleStep;
  /** Nobody but its participants may know of it. */
  secret?: boolean;
};

export type Fate = "survived" | "fell" | "withdrew" | "surrendered";
export type ParticipantResult = { household: string; character: string; name?: string; fate: Fate;
  /** In all, with what he brought. A duel's fourth and a melee's second one fells. */
  wounds: number };
export type EncounterResult = StepId & {
  objective: string;
  kind: "duel" | "melee" | "battle";
  /** The side that had its way, or null: a draw, or a mission given up with nobody to gain by it. */
  winner: string | null;
  participants: ParticipantResult[];
  /** Who has hired how many ninja, for which he pays now. */
  ninjas?: Record<string, number>;
  /** A melee's men without a character. */
  guards?: { felled: number; total: number };
  escaped?: boolean;
  /** A battle's, in the request's order. Men who left the field are not lost. */
  forces?: (Force & { lost: number })[];
  /** The duel the mission asks for next: who may fight it, and their opponent. */
  duel?: { challengers: string[]; opponent?: string };
};

/** The seed of a step: the same whenever it is restarted, unrelated to its neighbours'. */
export function stepSeed(campaign: number, action: number, step: number): number {
  let h = 0x811c9dc5;
  for (const n of [campaign, action, step]) {
    h = Math.imul(h ^ n, 0x9e3779b1) + 0x7f4a7c15 | 0;
    h = Math.imul(h ^ h >>> 16, 0x85ebca6b);
    h ^= h >>> 13;
  }
  return h >>> 1;
}
/** A stream of its own for a character, whatever seat he takes. */
export function characterSeed(seed: number, character: string): number {
  let h = seed ^ 0x811c9dc5;
  for (const c of character) h = Math.imul(h ^ c.codePointAt(0)!, 0x01000193);
  return stepSeed(h, 0, 0);
}

/**
 * An AI duellist's skill, 0 to 7: his own swordsmanship (1 to 128) in eight even bands, whoever he faces. DUEL.EXE
 * instead compares it with the player's and adds the difficulty, and puts any weaker opponent at top skill.
 */
export function duelSkill(swordsmanship: number): number {
  return Math.max(0, Math.min(7, swordsmanship - 1 >> 4));
}

const same = (a: StepId, b: StepId) =>
  a.world === b.world && a.action === b.action && a.encounter === b.encounter && a.step === b.step && a.attempt === b.attempt;

/** A commander's: his formation and whether he is ready for the battle, then his orders. */
export type BattleControl = { type: "next" | "previous" | "mirror" | "ready" | "withdraw" } | { type: "command"; order: Command };
export function validControl(input: unknown): input is BattleControl {
  if (!input || typeof input !== "object" || !("type" in input)) return false;
  return input.type === "command" ? "order" in input && validCommand(input.order)
    : ["next", "previous", "mirror", "ready", "withdraw"].includes(input.type as string);
}
/**
 * Controls for one step: anything of another step, attempt or player, or out of order, is refused. `guard`: the
 * assignment they are meant for, from the guards' director, who can also `cycle` to another guard.
 */
export type EncounterInput = StepId & { seq: number; character: string } &
  ({ held: number; tapped: number; guard?: number } | { battle: BattleControl } | { ninjas: number } | { act: "ready" | "pause" | "surrender" | "cycle" });

/** The one step under way, and what has been settled: each result counts once. One encounter at a time. */
export class EncounterLedger {
  #open?: EncounterRequest;
  #seqs = new Map<string, number>();
  #last = new Map<string, { step: number; attempt: number; settled: boolean }>();

  /** `resumed`: the host keeps its own record of what is settled, and says itself where an encounter goes on. */
  open(request: EncounterRequest, resumed = false) {
    const key = JSON.stringify([request.world, request.action, request.encounter]);
    const last = this.#last.get(key), open = this.#open;
    if (open && !(open.world === request.world && open.action === request.action && open.encounter === request.encounter))
      throw new Error("Another encounter is under way.");
    const next = resumed ? !last || request.step > last.step || (request.step === last.step && request.attempt > last.attempt) : !last ? request.step === 0
      : last.settled ? request.step === last.step + 1
      : request.step === last.step && request.attempt > last.attempt;
    if (!next) throw new Error("Step " + request.step + " of this encounter is not the one to fight next.");
    this.#open = request;
    this.#seqs.clear();
    this.#last.set(key, { step: request.step, attempt: request.attempt, settled: false });
  }
  accepts(player: string, input: EncounterInput): boolean {
    const count = (n: unknown) => Number.isSafeInteger(n) && (n as number) >= 0, bits = (n: number) => count(n) && n < 64;
    if (!this.#open || !same(this.#open, input)) return false;
    const who = this.#open.participants.find(p => p.character === input.character);
    if (who?.controller.by !== "human" || who.controller.player !== player) return false;
    // (a battle's commander says when he is ready among his orders)
    const battle = this.#open.setup.kind === "battle";
    // An ally gives his army's units their orders beside its commander: its formation, readiness and flight stay the commander's.
    if (who.part === "ally" && !(battle && "battle" in input && validControl(input.battle) && input.battle.type === "command")) return false;
    if ("act" in input) {
      if (!(input.act === "cycle" ? who.part === "guards" : input.act === "ready" ? !battle : input.act === "pause" || input.act === "surrender")) return false;
    } else if ("ninjas" in input) {
      if (!count(input.ninjas) || input.ninjas > ninjaLimit(this.#open, input.character)) return false;
    } else if (battle ? !("battle" in input) || !validControl(input.battle)
        : !("held" in input) || !bits(input.held) || !bits(input.tapped) || (input.guard !== undefined && !count(input.guard))) return false;
    if (!Number.isSafeInteger(input.seq) || input.seq <= this.seq(input.character)) return false;
    this.#seqs.set(input.character, input.seq);
    return true;
  }
  /** The last number accepted for him in this step: one who comes back counts on from there. */
  seq(character: string) { return this.#seqs.get(character) ?? 0; }
  /** Whether this result is the step's own, for the first time. */
  settle(result: StepId): boolean {
    if (!this.#open || !same(this.#open, result)) return false;
    this.#last.get(JSON.stringify([result.world, result.action, result.encounter]))!.settled = true;
    this.#open = undefined;
    return true;
  }
}

/** What each native program tells at its end, by role. */
export type DuelEnd = { wounds: number[]; fell: number; withdrew: number };
/** The army left on the field, and everybody's men when it began and now, those who fled it included. */
export type BattleEnd = { standing: 0 | 1 | null; withdrew: boolean[]; started: number[]; left: number[] };
export type MeleeEnd = MeleeOutcome & { loser: number; loserFell: boolean; wounds: number[] };
