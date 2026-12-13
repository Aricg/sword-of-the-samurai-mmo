// Test a short march on blue's private Fieldwork observation. Never step
// the simulation or move a unit in the live field.
import { Field, type Point } from "../../TacticalBlocksMk2/sim.ts";
import type { Force, Observation } from "./enemy.ts";
import { fieldPoint, fieldScale } from "./field.ts";
import { isMeleeKind, UnitState } from "./native.ts";
import { supportRouteClear } from "./terrain.ts";

const minIsolation = 24; // 35 alone, about 17 with one friend half an influence radius away
const minPressure = 7;   // enemy proximity plus surround, independent of missing friends
const spacing = 44, maxMarch = 40, danger = 48; // native pixels
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

const stationary = [UnitState.Defending, UnitState.Idle, UnitState.Melee, UnitState.Shooting, UnitState.TurningToAttacker];

function threatened(s: Observation, u: Force, turning = false) {
  // Don't follow an ally on the move or chase a retreating front.
  if (!stationary.includes(u.state) && !(turning && u.state === UnitState.Moving)) return false;
  const e = s.exposures.get(u.index)!;
  return e.proximity + e.surround >= minPressure;
}

export function supportStop(s: Observation, u: Force, ally: number, elapsed: number, turning: boolean) {
  const target = s.blue.find(f => f.index === ally);
  if (!target || !threatened(s, target, turning)) return "support no longer needed";
  if (s.nearest(u) < danger) return "supporter threatened";
  // Infantry moving sideways covers only half a pixel per native step.
  if (elapsed >= 96) return "support march timed out";
}

type March = { helper: Force; ally: Force; to: Point; gain: number; net: number };

export class SupportPlanner {
  private readonly trial = new Field(fieldScale);

  plan(s: Observation, free: Force[], reserved: Set<number>) {
    const needs = s.blue.filter(u => !reserved.has(u.index) && threatened(s, u) &&
      s.exposures.get(u.index)!.isolation >= minIsolation);
    const marches: March[] = [];
    if (!needs.length) return marches;
    const helpers = free.filter(u => isMeleeKind(u.kind) && u.morale > 2 && s.nearest(u) >= 60 && !threatened(s, u));
    if (!helpers.length) return marches;

    // Give the most exposed ally first choice. Native record order breaks ties.
    needs.sort((a, b) => s.exposures.get(b.index)!.total - s.exposures.get(a.index)!.total);
    this.trial.units = s.field.units.map(u => ({ ...u }));
    const exposure = (u: Force) => this.trial.exposure("A" + u.index);
    for (const ally of needs) {
      const before = exposure(ally);
      if (before.isolation < minIsolation) continue; // already covered by another planned move
      const prior = s.blue.map(u => exposure(u).total);
      let best: March | undefined;
      for (const helper of helpers) {
        if (reserved.has(helper.index)) continue;
        const d = distance(helper, ally);
        if (d <= spacing || d > 100) continue;
        const fraction = Math.min(maxMarch, d - spacing) / d;
        const to = { x: helper.x + (ally.x - helper.x) * fraction, y: helper.y + (ally.y - helper.y) * fraction };
        if (s.nearest(to) < danger) continue;
        if (s.blue.some(u => u !== helper && distance(u, to) < 32)) continue;
        if (marches.some(m => distance(m.to, to) < 32) || !supportRouteClear(s, helper, to)) continue;

        const unit = this.trial.unit("A" + helper.index);
        Object.assign(unit, fieldPoint(to));
        const gain = before.total - exposure(ally).total;
        // Count the risk to the helper and every friend it leaves behind.
        const cost = s.blue.reduce((sum, u, i) => sum + Math.max(0, exposure(u).total - prior[i]), 0);
        Object.assign(unit, fieldPoint(helper));
        const net = gain - cost;
        if (gain >= 6 && net >= 4 && (!best || net > best.net)) best = { helper, ally, to, gain, net };
      }
      if (!best) continue;
      reserved.add(best.helper.index);
      Object.assign(this.trial.unit("A" + best.helper.index), fieldPoint(best.to));
      marches.push(best);
    }
    return marches;
  }
}
