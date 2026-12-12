# Battle outcome application: pilot tallies

`applyOutcome` in `postBattleProcessor.ts` is the one place an applied battle
outcome reaches a pilot. The day pipeline, the review page's "Apply outcome"
and the store's retry all reach it (`applyPostBattle` for the last two).

A battle a pilot fought is counted in two places, by two owners with different
scopes. Both are written from the same step of `applyOutcome`, for the same
delta, at the D-5 commit point:

- **Per-campaign tally: the roster entry's `campaignKills` and
  `campaignMissions`** (`ICampaignRosterEntry`, saved with the campaign).
  Every roster pilot, NPCs included. The auto-award engine thresholds against
  these (`awards/categoryCheckers.ts`), and the D-8 invariant
  `assertAwardsMatchParticipation` pins them. Written by `applyPilotDelta`'s
  patch, committed by `applyPilotPatches`.
- **Career record: the vault pilot's `battleRecords`** (`IPilot`, saved to
  SQLite through `/api/pilots`). Vault pilots only, across every campaign. One
  record per matchId, so a re-apply after a campaign save that never landed
  adds nothing. Career stats (award progress, the Career Statistics card, the
  pilot list's missions and kills) derive from it through `derivePilotStats`
  and are never stored. Written by `commitBattleRecords`.

A record is written only where the roster patch is (a roster entry resolved
for the delta), and only for a pilot the vault holds. No other code adds to
either tally.

The pilot store is not persisted, so after a reload the vault is empty until a
list load applies. `applyOutcome` refuses an outcome while the vault has never
loaded (`outcomesAwaitPilotVault` in `pilotVaultReadiness.ts`: no list load
applied, the vault empty, a delta resolving to a roster entry). The refusal
throws before the commit point, so nothing moves and the outcome stays queued
with its error, as any failed apply does. The entry points load the vault
first (`loadPilotVaultFor`): the day advance (`advanceOneDay`), the review
page's Apply and the store's retry. A vault that loaded empty is ready; a
guest loads nothing.

A co-op guest mirror writes no vault record: its pilots are the host's and it
cannot save. The guard sits in `applyOutcome` because every apply path goes
through it; enqueueing an outcome writes no pilot state.

Records are saved through the pilot award save chain (`savePilotAwards`, the
unsaved mark). In the day pipeline they are saved once the day stands
(`persistDayAwardGrants`) and rolled back with it (`dayAdvanceSnapshot`);
`applyPostBattle` saves them at once.

# Battle outcome application: award grants

Awards are granted one way, `grantAutoAwards` in `autoAwardsProcessor.ts`:
the engine evaluates the categories its trigger covers
(`AUTO_AWARD_TRIGGER_CATEGORIES` beside `AutoAwardTrigger`), the grants are
written to the vault in memory and marked unsaved. Two callers use it:

- **The monthly tick** (`autoAwardsProcessor`, phase PERSONNEL): every
  category.
- **`applyOutcome`**, right after the tallies and records are committed:
  `post_scenario` for a scenario battle, `post_mission` otherwise. Those
  triggers cover only the categories a battle can move (kill, scenario,
  injury, and the stubbed scenario-kill, combat and survival); time, skill and
  rank wait for the monthly tick. A co-op guest grants nothing.

A post-battle grant evaluates only the battle's roster pilots
(`pilotsUpdated`, passed as `participantPilotIds`); the monthly tick
evaluates the whole roster. An empty participant list grants nothing; it
never falls back to the whole roster.

Grants are saved like battle records: in the day pipeline once the day stands
(`persistDayAwardGrants` reads the `award_granted` events) and rolled back with
it; `applyPostBattle` saves them at once. A held award is never granted again
(every auto-grant award is non-stackable), so a re-apply earns nothing twice.
