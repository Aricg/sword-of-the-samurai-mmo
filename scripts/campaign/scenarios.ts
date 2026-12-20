// Encounters for the room until there is a campaign to ask for them. The host chooses one: --encounter NAME.
import { stepSeed, type BattleStep, type Controller, type DuelStep, type EncounterRequest, type EncounterResult, type MeleeStep, type Participant }
  from "../../src/campaign/encounter.ts";
import type { EncounterRoom } from "./room.ts";

type Next = Pick<EncounterRequest, "objective" | "participants" | "setup">;
/** The step after these results, or nothing once the action is settled. */
type Scenario = { about: string; players: string[]; next(results: EncounterResult[]): Next | undefined };

const ai: Controller = { by: "ai" };
const swordsmanship: Record<string, number> = { aki: 70, bun: 60, shogen: 90 };
const someone = (character: string, side: string, part: Participant["part"], by?: Controller): Participant =>
  ({ household: "house of " + character, character, side, part, controller: by ?? { by: "human", player: character } });
const duel = (background: DuelStep["background"], ...people: Participant[]): Next => ({ objective: "duel", participants: people,
  setup: { kind: "duel", background, fighters: Object.fromEntries(people.map(p => [p.character, { swordsmanship: swordsmanship[p.character] }])) } });
const castle: MeleeStep = { kind: "melee", mission: 5, difficulty: 1, lord: "shogen" };
const battle: BattleStep = { kind: "battle", attacker: "attack", rank: 2,
  commanders: { aki: { generalship: 70 }, bun: { generalship: 60 }, shogen: { generalship: 50 } },
  forces: [{ owner: "house of aki", side: "attack", troops: 90 }, { owner: "house of bun", side: "defense", troops: 90 }] };
const single = (about: string, step: Next): Scenario => ({ about, players: ["aki", "bun"], next: results => results.length ? undefined : step });

/** Together into the castle, then whoever reached the lord with the fewest wounds fights him, with those wounds. */
function infiltrate(results: EncounterResult[]): Next | undefined {
  const [melee, done] = results;
  if (!melee) return { objective: "reach the lord", setup: castle,
    participants: [someone("aki", "attack", "intruder"), someone("bun", "attack", "intruder")] };
  if (done || !melee.duel) return;
  const wounds = (c: string) => melee.participants.find(p => p.character === c)!.wounds;
  const [champion] = [...melee.duel.challengers].sort((a, b) => wounds(a) - wounds(b));
  return duel(2, { ...someone(champion, "attack", "fighter"), wounded: wounds(champion) > 0 }, someone("shogen", "defense", "fighter", ai));
}

export const scenarios: Record<string, Scenario> = {
  challenge: single("aki challenges bun to a duel", duel(1, someone("aki", "challenger", "fighter"), someone("bun", "target", "fighter"))),
  guards: single("aki enters a castle, bun directs its guards", { objective: "reach the lord", setup: castle,
    participants: [someone("aki", "attack", "intruder"), someone("bun", "defense", "guards")] }),
  rivals: single("aki enters bun's castle", { objective: "fell the owner", setup: castle,
    participants: [someone("aki", "attack", "intruder"), someone("bun", "defense", "owner")] }),
  defender: single("aki enters a castle, and bun defends its lord himself", { objective: "reach the lord", setup: castle,
    participants: [someone("aki", "attack", "intruder"), someone("bun", "defense", "defender")] }),
  battle: single("aki's army marches on bun's", { objective: "take the field", setup: battle,
    participants: [someone("aki", "attack", "commander"), someone("bun", "defense", "commander")] }),
  castle: { about: "aki and bun enter a castle together, and one of them fights its lord", players: ["aki", "bun"], next: infiltrate },
  usurpation: { about: "aki leads the battle with bun's men, then both enter the castle and one fights its lord", players: ["aki", "bun"],
    next([field, ...rest]) {
      if (!field) return { objective: "open the way to the castle", participants: [someone("aki", "attack", "commander"),
          someone("bun", "attack", "ally"), someone("shogen", "defense", "commander", ai)],
        setup: { ...battle, castle: true, forces: [battle.forces[0], { owner: "house of bun", side: "attack", troops: 30 },
          { owner: "house of shogen", side: "defense", troops: 70 }] } };
      return field.winner === "attack" ? infiltrate(rest) : undefined;
    } },
};

/** Plays it, and again from the start with another seed each time everybody has left. */
export async function host(room: EncounterRoom, name: string, seed = Date.now()) {
  for (let action = 1; ; action++) {
    const results: EncounterResult[] = [];
    for (let next; next = scenarios[name].next(results);) {
      const step = results.length;
      for (let attempt = 0; results.length === step; attempt++) {
        try {
          results.push(await room.play({ world: name, action: String(action), encounter: "1", step, attempt, seed: stepSeed(seed, action, step), ...next }));
        } catch (why) {
          console.error("The encounter stopped.", why);
          if (attempt === 2) return;
        }
      }
    }
    await room.empty();
  }
}
