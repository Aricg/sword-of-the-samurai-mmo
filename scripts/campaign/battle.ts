// A campaign's army battle: deployment by each commander, human or AI, then the native battle to its end.
import { formations, Battle, type Side } from "../../src/battle/model.ts";
import type { BattleControl, BattleEnd } from "../../src/campaign/encounter.ts";
import { give, loadBattle } from "../battle-engine.ts";

/** By role: 0 the native program's player (red, at the bottom), 1 its enemy (blue, at the top). */
export type BattleSetup = { seed: number; attacker: 0 | 1; castle: boolean; rank: number;
  /** Strengths, 1 to 128, generalships the same. */
  sizes: number[]; generalship: number[]; irregulars: boolean[]; ai: boolean[] };
export type CampaignBattle = Awaited<ReturnType<typeof openBattle>>;

/** Steps without a loss after which both armies give the day up: over three minutes. Some native fights never end. */
const undecided = 1200;

const side = (role: number): Side => role ? "A" : "B";
const bits = (flags: boolean[]) => +flags[0] | +flags[1] << 1;

export async function openBattle({ seed, attacker, castle, rank, sizes, generalship, irregulars, ai: played }: BattleSetup) {
  const ai = [...played];
  const models = [0, 1].map(role => new Battle({ commander: side(role), enemyAi: ai[role], attacks: role === attacker }));
  const engine = await loadBattle(of => models[of === "A" ? 1 : 0]);
  engine._encounter_start(seed, attacker, +castle, rank, sizes[0], sizes[1], generalship[0], generalship[1], bits(irregulars), bits(ai));
  const { setup } = models[0];
  const chosen = [{ formation: setup.formation, mirror: setup.mirror }, { formation: setup.enemyFormation, mirror: setup.enemyMirror }];
  const ready = [...ai], withdrew = [false, false];
  const started = [engine._skirmish_men(0), engine._skirmish_men(1)];
  let quiet = 0, men = started[0] + started[1];
  const coming: { role: number; size: number }[] = [];
  let live = false, standing: BattleEnd["standing"] | undefined;

  return {
    models, ready,
    get live() { return live; },
    /** A human commander's. Whatever does not belong to the present phase is ignored. */
    control(role: number, input: BattleControl) {
      if (ai[role] || standing !== undefined) return;
      if (live) {
        if (input.type === "command") give(models[role], input.order);
        else if (input.type === "withdraw" && !withdrew[role]) {
          withdrew[role] = true;
          engine._skirmish_withdraw(role);
        }
      } else if (input.type === "ready") ready[role] = !ready[role];
      else if (!ready[role]) {
        const own = chosen[role], first = own.formation - own.formation % (formations.length / 2);
        if (input.type === "mirror") own.mirror ^= 1;
        else if (input.type === "next" || input.type === "previous")
          own.formation = first + (own.formation - first + (input.type === "next" ? 1 : 2)) % 3;
        else return;
        engine._skirmish_deploy(chosen[0].formation, chosen[0].mirror, chosen[1].formation, chosen[1].mirror);
      }
    },
    /** The AI goes on for a commander. One still deploying keeps the formation he has. */
    standIn(role: number) {
      ai[role] = ready[role] = true;
      models[role].takeOver(role === attacker);
    },
    /** A player goes on for the AI. */
    lead(role: number) {
      ai[role] = false;
      models[role].handBack();
    },
    /** More men for one of them, a strength of 1 to 128: they march on from their army's edge with the next step. */
    reinforce(role: number, size: number) {
      coming.push({ role, size });
    },
    /** One step, once both are ready. Tells whether the battle is over. */
    step() {
      if (standing !== undefined) return true;
      if (!live && !(ready[0] && ready[1])) return false;
      live = true;
      const result = engine._skirmish_step();
      // (the native battle is under way only now)
      for (const { role, size } of result ? [] : coming.splice(0)) started[role] += engine._skirmish_reinforce(role, size);
      if (result) standing = result === 3 ? null : result - 1 as 0 | 1;
      const now = engine._skirmish_men(0) + engine._skirmish_men(1);
      quiet = now === men ? quiet + 1 : 0;
      men = now;
      if (quiet >= undecided) standing ??= null;
      return standing !== undefined;
    },
    /** What there is to tell now, or at the end. */
    end(): BattleEnd {
      return { standing: standing ?? null, withdrew: [...withdrew], started, left: [engine._skirmish_men(0), engine._skirmish_men(1)] };
    },
  };
}
