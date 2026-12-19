// A campaign's fight, as the host asks for it and as it comes back: who the fighters are, never which of a native
// program's slots, colours or sockets they had. scripts/campaign/encounter.ts maps the one to the other.
import type { MeleeOutcome } from "../fight/protocol.ts";

export type Controller = { by: "human"; player: string } | { by: "ai" };
/**
 * What he does in this step: fights in person (of two enemies in a castle or a home, as its intruder or its owner),
 * or directs the guards from away, his own character in no danger.
 */
export type Part = "fighter" | "intruder" | "owner" | "guards";
export type Participant = {
  household: string;
  character: string;
  /** Whom he fights for in this step only. */
  side: string;
  part: Part;
  controller: Controller;
  /** Brought from an earlier step. */
  wounded?: boolean;
};

/** One attempt at one step of one action. A restarted step keeps its seed and counts up its attempts. */
export type StepId = { world: string; action: string; encounter: string; step: number; attempt: number };
export type DuelStep = { kind: "duel"; background: 0 | 1 | 2;
  /** 0 to 3, the game's. For an AI's skill, with both swordsmanships and his temperament (RP's shared+312). */
  difficulty: number; fighters: Record<string, { swordsmanship: number; temperament?: number }> };
export type MeleeStep = { kind: "melee"; mission: number; difficulty: number;
  /** Two enemies by themselves. */
  alone?: boolean;
  /** Whom the mission may ask to duel at its end. */
  lord?: string };
export type EncounterRequest = StepId & {
  seed: number;
  objective: string;
  participants: Participant[];
  setup: DuelStep | MeleeStep;
};

export type Fate = "survived" | "fell" | "withdrew" | "surrendered";
export type ParticipantResult = { household: string; character: string; fate: Fate;
  /** In all, with what he brought. A duel's fourth and a melee's second one fells. */
  wounds: number };
export type EncounterResult = StepId & {
  objective: string;
  kind: "duel" | "melee";
  /** The side that had its way, or null: a draw, or a mission given up with nobody to gain by it. */
  winner: string | null;
  participants: ParticipantResult[];
  /** A melee's men without a character. */
  guards?: { felled: number; total: number };
  escaped?: boolean;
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
 * The skill of the original opponent (DUEL 1000:0010), 0 to 7. The program's shift is unsigned: any opponent weaker
 * than his enemy is at his best. (docs/FINDINGS.md 5.14)
 */
export function duelSkill(difficulty: number, own: number, enemy: number): number {
  return Math.min(7, 2 * difficulty + 32 - Math.clz32((own - enemy & 0xffff) >>> 4));
}

const same = (a: StepId, b: StepId) =>
  a.world === b.world && a.action === b.action && a.encounter === b.encounter && a.step === b.step && a.attempt === b.attempt;

/** Controls for one step: anything of another step, attempt or player, or out of order, is refused. */
export type EncounterInput = StepId & { seq: number; character: string; held: number; tapped: number; guard?: number };

/** The one step under way, and what has been settled: each result counts once. One encounter at a time. */
export class EncounterLedger {
  #open?: EncounterRequest;
  #seqs = new Map<string, number>();
  #last = new Map<string, { step: number; attempt: number; settled: boolean }>();

  open(request: EncounterRequest) {
    const key = JSON.stringify([request.world, request.action, request.encounter]);
    const last = this.#last.get(key), open = this.#open;
    if (open && !(open.world === request.world && open.action === request.action && open.encounter === request.encounter))
      throw new Error("Another encounter is under way.");
    const next = !last ? request.step === 0
      : last.settled ? request.step === last.step + 1
      : request.step === last.step && request.attempt > last.attempt;
    if (!next) throw new Error("Step " + request.step + " of this encounter is not the one to fight next.");
    this.#open = request;
    this.#seqs.clear();
    this.#last.set(key, { step: request.step, attempt: request.attempt, settled: false });
  }
  accepts(player: string, input: EncounterInput): boolean {
    const bits = (n: number) => Number.isInteger(n) && n >= 0 && n < 64;
    if (!this.#open || !same(this.#open, input) || !bits(input.held) || !bits(input.tapped)) return false;
    const who = this.#open.participants.find(p => p.character === input.character);
    if (who?.controller.by !== "human" || who.controller.player !== player) return false;
    if (!Number.isSafeInteger(input.seq) || input.seq <= (this.#seqs.get(input.character) ?? 0)) return false;
    this.#seqs.set(input.character, input.seq);
    return true;
  }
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
export type MeleeEnd = MeleeOutcome & { loser: number; loserFell: boolean; wounds: number[] };
