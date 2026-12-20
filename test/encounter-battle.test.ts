// A campaign's battles: who commands which native army, human or AI, and what each household loses.
import assert from "node:assert/strict";
import { test } from "node:test";
import { battleResult, plan, start } from "../scripts/campaign/encounter.ts";
import { EncounterLedger, type BattleControl, type BattleStep, type EncounterRequest } from "../src/campaign/encounter.ts";
import { UnitState } from "../src/battle/native.ts";
import { charge, field, open, play } from "./battle-run.ts";
import { ai, human, request, someone } from "./encounter-run.ts";

const aki = (by = human("p1")) => someone("aki", "a", by, { part: "commander" });
const bun = (by = human("p2")) => someone("bun", "d", by, { part: "commander" });
const ask = (more: Partial<BattleStep> = {}, people = [aki(), bun()], rest: Partial<EncounterRequest> = {}) =>
  request(people, { ...field, ...more }, rest);
const setup = (r: EncounterRequest, swap = false) => {
  const planned = plan(r, swap);
  assert.ok(planned.mode === "battle");
  return planned;
};
const fates = (r: { participants: { fate: string }[] } | undefined) => r!.participants.map(p => p.fate);

test("the seats follow the attack, not the order of the request", () => {
  for (const people of [[aki(), bun()], [bun(), aki()]]) {
    assert.deepEqual(setup(ask({}, people)).seats, ["aki", "bun"]);
    assert.deepEqual(setup(ask({ attacker: "d" }, people)).seats, ["bun", "aki"]);
    assert.deepEqual(setup(ask({}, people), true).seats, ["bun", "aki"]);
  }
  assert.equal(setup(ask(), true).setup.attacker, 1);
});

test("the attacker marches and the castle is the defender's, from either seat", async () => {
  for (const swap of [false, true]) {
    for (const castle of [false, true]) {
      const { planned, battle } = await open(ask({ castle }), swap);
      const [red] = battle.models;
      assert.equal(red.setup.type, swap ? castle ? 4 : 9 : castle ? 5 : 8);
      const attacker = planned.setup.attacker ? "A" : "B";
      assert.ok(red.forces.every(f => f.state === (f.side === attacker ? UnitState.FormationRoute : UnitState.Defending)));
      const walls = [...red.terrain.keys()].filter(i => red.terrain[i] === -11).map(i => Math.floor(i / 164) < 52 ? "A" : "B");
      assert.deepEqual([...new Set(walls)], castle ? [attacker === "A" ? "B" : "A"] : []);
    }
  }
});

test("each army has its own strength and its commander's own generalship, in either seat", async () => {
  const asked = ask({ commanders: { aki: { generalship: 110 }, bun: { generalship: 20 } },
    forces: [{ owner: "x", side: "a", troops: 120 }, { owner: "y", side: "d", troops: 40 }] });
  for (const swap of [false, true]) {
    const { planned, battle } = await open(asked, swap);
    const a = planned.seats.indexOf("aki"), { setup } = battle.models[0];
    const men = battle.end().started;
    assert.deepEqual([men[a], men[1 - a]], [210, 70]);
    const generalship = [setup.generalship, setup.enemyGeneralship];
    assert.deepEqual([generalship[a], generalship[1 - a]], [110, 20], "nothing is taken off or added for the top seat");
    battle.control(0, { type: "ready" });
    battle.control(1, { type: "ready" });
    battle.step();
    battle.step();
    const morale = (side: string) => battle.models[0].forces.filter(f => f.side === side).map(f => f.morale);
    assert.ok(Math.min(...morale(a ? "A" : "B")) > Math.max(...morale(a ? "B" : "A")));
  }
});

test("the AI chooses its formation and is ready; a human has those of his role", async () => {
  const { battle } = await open(ask({}, [aki(), bun(ai)]));
  const formation = () => battle.models[0].setup;
  assert.deepEqual(battle.ready, [false, true]);
  assert.ok(formation().enemyFormation < 3, "a defender's");
  const theirs = [formation().enemyFormation, formation().enemyMirror], seen = new Set<number>();
  for (let i = 0; i < 3; i++) {
    seen.add(formation().formation);
    battle.control(0, { type: "next" });
  }
  assert.deepEqual([...seen].sort(), [3, 4, 5]);
  battle.control(0, { type: "previous" });
  assert.equal(formation().formation, 5);
  battle.control(1, { type: "mirror" });
  assert.deepEqual([formation().enemyFormation, formation().enemyMirror], theirs, "nobody else controls the AI's army");
  assert.equal(battle.step(), false);
  assert.ok(!battle.live, "not before he is ready");
  battle.control(0, { type: "ready" });
  battle.control(0, { type: "next" });
  assert.equal(formation().formation, 5, "his choice stands once he is ready");
  battle.step();
  assert.ok(battle.live);
});

test("the ground is the same whoever commands", async () => {
  const grounds = await Promise.all([[aki(), bun()], [aki(ai), bun()], [aki(), bun(ai)], [aki(ai), bun(ai)]].map(async people =>
    (await open(ask({}, people, { seed: 9 }))).battle.models[0].terrain));
  for (const ground of grounds) assert.deepEqual(ground, grounds[0]);
});

for (const swap of [false, true]) {
  test("a much larger army wins, led by a player or the AI" + (swap ? ", from the top" : ""), async () => {
    const forces = [{ owner: "x", side: "a", troops: 128 }, { owner: "y", side: "d", troops: 24 }];
    for (const people of [[aki(), bun(ai)], [aki(ai), bun(ai)], [aki(), bun()]]) {
      const { result } = await play(ask({ forces }, people), (who, b) => who === "aki" ? charge(b) : undefined, { swap });
      assert.equal(result!.winner, "a");
      assert.ok(result!.forces![0].lost / 128 < result!.forces![1].lost / 24 || result!.forces![1].lost === 24);
    }
  });
  test("withdrawing loses the battle and saves the men" + (swap ? ", over the other edge" : ""), async () => {
    const { result, deployed, battle, planned } = await play(ask(), (who, b) => who === "aki" && b.tick === 5 ? { type: "withdraw" } : undefined, { swap });
    assert.equal(result!.winner, "d");
    assert.deepEqual(fates(result), ["withdrew", "survived"]);
    assert.deepEqual(result!.forces!.map(f => f.lost), [0, 0], "nobody had met yet");
    assert.ok(deployed[0].length);
    assert.ok(battle.models[planned.seats.indexOf("aki")].retreat);
    assert.ok(!battle.models[planned.seats.indexOf("bun")].retreat);
  });
}

test("nobody who withdraws wins, even with both on their way", async () => {
  const { result } = await play(ask(), (_who, b) => b.tick === 5 ? { type: "withdraw" } : undefined);
  assert.equal(result!.winner, null);
  assert.deepEqual(fates(result), ["withdrew", "withdrew"]);
});

test("armies that never meet part undecided", async () => {
  // Both defend: the attacker's route stops short, and neither commander gives an order.
  const asked = ask({}, undefined, { seed: 5 });
  const { planned, battle } = await open(asked);
  battle.control(0, { type: "ready" });
  battle.control(1, { type: "ready" });
  let n = 0;
  for (; n < 8000 && !battle.step(); n++)
    for (const [role, b] of battle.models.entries())
      if (b.tick < 3) battle.control(role, { type: "command", order: { kind: "stop", units: b.forces.filter(f => f.side === b.side).map(f => f.index) } });
  const result = battleResult(asked, planned, battle.end());
  assert.ok(n < 8000);
  assert.equal(result.winner, null);
  assert.deepEqual(fates(result), ["survived", "survived"]);
});

test("households share their side's losses, and armies beyond 128 keep their proportion", () => {
  const asked = ask({ forces: [{ owner: "aki", side: "a", troops: 200 }, { owner: "chie", side: "a", troops: 99 }, { owner: "dai", side: "a", troops: 1 },
    { owner: "bun", side: "d", troops: 150 }] }, [aki(), bun(), someone("chie", "a", human("p3"), { part: "ally", wounded: true })]);
  const planned = setup(asked);
  assert.deepEqual(planned.setup.sizes, [128, 64]);
  const { forces, participants, winner } = battleResult(asked, planned, { standing: 0, withdrew: [false, false], started: [224, 112], left: [112, 0] });
  assert.equal(winner, "a");
  assert.deepEqual(forces!.map(f => f.lost), [100, 50, 0, 150]);
  assert.deepEqual(participants.map(p => [p.character, p.fate, p.wounds]), [["aki", "survived", 0], ["bun", "survived", 0], ["chie", "survived", 1]]);
  const none = battleResult(asked, planned, { standing: 0, withdrew: [false, true], started: [224, 112], left: [224, 112] });
  assert.ok(none.forces!.every(f => f.lost === 0), "RP's rounding would take a man or two");
});

test("irregulars are fewer on the field, on either side", async () => {
  for (const irregulars of ["a", "d"]) {
    const { planned, battle } = await open(ask({ rank: 3, irregulars: [irregulars] }));
    const { started } = battle.end(), at = irregulars === "a" ? planned.setup.attacker : 1 - planned.setup.attacker;
    assert.ok(started[at] < started[1 - at]);
  }
});

test("a battle runs at its pace; each player is shown his own view, and one who surrenders loses it", async () => {
  const views: any[] = [];
  const running = start(undefined, ask({}, [aki(), bun(ai)]), { show: view => views.push(view) });
  assert.throws(() => running.input("aki", 0, 0));
  assert.throws(() => running.command("nobody", { type: "ready" }));
  running.command("aki", { type: "ready" });
  const limit = Date.now() + 10000;
  while (!views.some(v => v.live) && Date.now() < limit) await new Promise(r => setTimeout(r, 20));
  assert.ok(views.some(v => v.live));
  assert.ok(views.every(v => v.character === "aki" && !("forces" in v.frame)));
  running.surrender("aki");
  const result = await running.result;
  assert.deepEqual([result.winner, ...fates(result)], ["d", "surrendered", "survived"]);
});

test("an ally sees his commander's army and orders its units beside him", async () => {
  const views: any[] = [];
  const chie = someone("chie", "a", human("p3"), { part: "ally" });
  const running = start(undefined, ask({}, [aki(), bun(ai), chie]), { show: view => views.push(view) });
  running.command("aki", { type: "ready" });
  const limit = Date.now() + 10000;
  while (!views.some(v => v.live && v.character === "chie") && Date.now() < limit) await new Promise(r => setTimeout(r, 20));
  const last = (character: string) => views.filter(v => v.character === character).at(-1).frame;
  const frame = last("chie");
  const unit = frame.troops.find((u: any) => !u.enemy && u.men > 0);
  assert.ok(unit, "his commander's troops");
  running.command("chie", { type: "command", order: { kind: "move", units: [unit.index], point: { x: unit.x, y: unit.y - 400 } } });
  while (!last("chie").orders.has(unit.index) && Date.now() < limit) await new Promise(r => setTimeout(r, 20));
  assert.ok(last("aki").orders.has(unit.index), "the commander sees the ally's order");
  running.stop();
});

test("the ledger takes a commander's orders, and his allies' unit orders, and nobody else's", () => {
  const ledger = new EncounterLedger();
  const asked = ask({}, [aki(), bun(ai), someone("chie", "a", human("p3"), { part: "ally" })]);
  const { world, action, encounter } = asked;
  const id = { world, action, encounter, step: 0, attempt: 0 };
  ledger.open(asked);
  const order: BattleControl = { type: "command", order: { kind: "stop", units: [1] } };
  assert.ok(ledger.accepts("p1", { ...id, seq: 1, character: "aki", battle: { type: "ready" } }));
  assert.ok(ledger.accepts("p1", { ...id, seq: 2, character: "aki", battle: order }));
  assert.ok(!ledger.accepts("p1", { ...id, seq: 2, character: "aki", battle: order }));
  assert.ok(!ledger.accepts("p1", { ...id, seq: 3, character: "aki", held: 1, tapped: 0 }), "a duel's");
  assert.ok(!ledger.accepts("p1", { ...id, seq: 3, character: "aki", battle: { type: "command", order: { kind: "stop", units: [99] } } }));
  assert.ok(!ledger.accepts("p1", { ...id, seq: 3, attempt: 1, character: "aki", battle: order }), "another attempt's");
  assert.ok(!ledger.accepts("p1", { ...id, seq: 3, character: "bun", battle: order }), "the AI's");
  assert.ok(ledger.accepts("p3", { ...id, seq: 1, character: "chie", battle: order }), "an ally orders the army's units");
  for (const type of ["ready", "next", "mirror", "withdraw"] as const)
    assert.ok(!ledger.accepts("p3", { ...id, seq: 2, character: "chie", battle: { type } }), "the commander's " + type);
  assert.ok(!ledger.accepts("p3", { ...id, seq: 2, character: "chie", act: "surrender" }), "the commander's surrender");
});

test("battles that cannot be fought are refused", () => {
  for (const bad of [
    ask({}, [aki()]), ask({}, [aki(), bun(), { ...bun(), character: "dai" }]), ask({ attacker: "x" }), ask({ commanders: {} }),
    ask({ forces: [field.forces[0]] }), ask({ forces: [field.forces[0], { ...field.forces[1], troops: 1.5 }] }),
    ask({}, [aki(), { ...bun(), part: "fighter" }]), ask({ irregulars: ["x"] }), ask({ forces: [...field.forces, { owner: "z", side: "z", troops: 3 }] }),
    request([aki(), bun()], { kind: "melee", mission: 5, difficulty: 1 }),
  ]) assert.throws(() => plan(bad));
});
