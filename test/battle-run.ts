// Plays a campaign's battle request without waiting, for test/encounter-battle.test.ts.
import { openBattle, type CampaignBattle } from "../scripts/campaign/battle.ts";
import { battleResult, plan } from "../scripts/campaign/encounter.ts";
import type { Battle } from "../src/battle/model.ts";
import type { BattleControl, BattleStep, EncounterRequest } from "../src/campaign/encounter.ts";

export async function open(asked: EncounterRequest, swap = false) {
  const planned = plan(asked, swap);
  if (planned.mode !== "battle") throw new Error("not a battle");
  return { planned, battle: await openBattle(planned.setup) };
}
/** `orders` gives a human's, each step. Undefined if it was not over after `steps`. */
export async function play(asked: EncounterRequest, orders: (character: string, b: Battle) => BattleControl | undefined = () => undefined,
    { swap = false, steps = 6000 } = {}) {
  const { planned, battle } = await open(asked, swap);
  planned.seats.forEach((_, role) => battle.control(role, { type: "ready" }));
  const deployed = battle.models.map(m => m.forces.map(f => ({ ...f })));
  let n = 0;
  while (!battle.step()) {
    if (++n > steps) return { planned, battle, deployed, n };
    planned.seats.forEach((who, role) => {
      const order = !planned.setup.ai[role] && orders(who!, battle.models[role]);
      if (order) battle.control(role, order);
    });
  }
  return { planned, battle, deployed, n, result: battleResult(asked, planned, battle.end()) };
}
/** Everybody goes for the enemy in sight, now and then. */
export function charge(b: Battle): BattleControl | undefined {
  const enemy = b.troops.find(u => u.side !== b.side), units = b.troops.filter(u => u.side === b.side).map(u => u.index);
  if (b.tick % 60 === 1 && enemy && units.length) return { type: "command", order: { kind: "attack", units, target: enemy.index } };
}
export const field: BattleStep = { kind: "battle", attacker: "a", rank: 2,
  commanders: { aki: { generalship: 64 }, bun: { generalship: 64 } },
  forces: [{ owner: "house of aki", side: "a", troops: 90 }, { owner: "house of bun", side: "d", troops: 90 }] };
export type { CampaignBattle };
