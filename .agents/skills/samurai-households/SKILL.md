---
name: samurai-households
description: Change OpenSamurai families, weddings, heirs, retirement, kidnapping, rescues, captives, ransom and hostage bargains.
---

# Change family and hostage rules

- Use `src/campaign/world.ts` for saved `Relative`, `Bride`, `Bargain` and news shapes. In `scripts/campaign/world.ts`, `homeLife` handles court-specific competition, weddings and births at the end of a round. Ages are in tenths of a year. Five seasons advance a year. Check a bride's last eligible season and a tied rank.
- `successor` builds a preview. `succeed` updates the character, office, suitors and ties. Household and player identity persist. Check retirement separately from death, including a held or underage heir.
- A captive stays in the original character's family with `held` set to the captor household. `scripts/campaign/rules.ts` separates family honor from personal honor. Use `firstOfKin`, `moved`, `hostageWorth` and `ownHonor`. Pass the actual relative from that copy of the world to `moved` since it matches by identity.
- Follow `prey` → `march` → `settleAbduction` / `ransomed` → `bringHome`. Check an owner at home versus an absent owner directing guards. Raids use `endRaid` and can trigger `avenged` before combat. Promotion can free captives through `forget`.
- Threats and offers wait for `agree`. Check that `struck` and the preview in `view` agree about honor, land and deserters. Test an absent player's default decision, an AI's decision and a refusal. Keep names and terms private in the Family and Hostages tabs. Test a ransom with another action starting before the first one settles.

## Verify

Run `node --import tsx --test test/campaign-family.test.ts test/campaign-hostages.test.ts test/campaign-rules.test.ts`. For Chrome choose `node --import tsx test/family-smoke.ts`, `node --import tsx test/hostage-smoke.ts` or `node --import tsx test/bargain-smoke.ts`.
