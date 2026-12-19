// Whole battles between AIs on a campaign's request.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { BattleStep, EncounterRequest } from "../src/campaign/encounter.ts";
import { field, play } from "./battle-run.ts";
import { ai, request, someone } from "./encounter-run.ts";

const aki = someone("aki", "a", ai, { part: "commander" }), bun = someone("bun", "d", ai, { part: "commander" });
const ask = (more: Partial<BattleStep> = {}, rest: Partial<EncounterRequest> = {}) => request([aki, bun], { ...field, ...more }, rest);

test("the same request gives the same battle whatever the order of its people and forces", async () => {
  const asked = ask({ forces: [...field.forces, { owner: "house of chie", side: "a", troops: 20 }] }, { seed: 3 });
  const other = { ...asked, participants: [...asked.participants].reverse(), setup: { ...asked.setup, forces: [...(asked.setup as BattleStep).forces].reverse() } as BattleStep };
  const [one, two] = await Promise.all([play(asked), play(other)]);
  assert.ok(one.result);
  assert.deepEqual([one.n, one.result.winner], [two.n, two.result!.winner]);
  assert.deepEqual(one.result.forces, [...two.result!.forces!].reverse());
  assert.deepEqual(one.result.participants, [...two.result!.participants].reverse());
});

test("an AI orders only its own army, from either seat, and only an attacker presses on", async () => {
  for (const swap of [false, true]) {
    const { planned, battle } = await play(ask({}, { seed: 2 }), undefined, { swap });
    battle.models.forEach((b, role) => {
      assert.equal(b.side, role ? "A" : "B");
      const own = b.forces.filter(f => f.side === b.side).map(f => f.index);
      const numbers = new Set([...b.forces.filter(f => f.side !== b.side).map(f => f.index)]);
      assert.ok(b.general!.log.every(o => !numbers.has(o.index)), own.join());
    });
    const attacker = battle.models[planned.setup.attacker], defender = battle.models[1 - planned.setup.attacker];
    assert.ok(defender.general!.log.every(o => !/press|search/.test(o.reason)), "a defender holds");
    assert.ok(attacker.general!.log.length);
  }
});

for (const swap of [false, true]) {
  test("battles between AIs end" + (swap ? ", with the attacker on top" : ""), async () => {
    const played = await Promise.all([1, 2, 3, 4].map(seed => play(ask({ castle: seed > 2 }, { seed }), undefined, { swap })));
    for (const { result, battle } of played) {
      assert.ok(result, "it never ended");
      const { left } = battle.end();
      for (const f of result.forces!) assert.ok(f.lost >= 0 && f.lost <= f.troops);
      assert.ok(left.some(n => n < 157));
    }
  });
}
