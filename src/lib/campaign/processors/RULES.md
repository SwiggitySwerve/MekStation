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

A co-op guest mirror writes no vault record: its pilots are the host's and it
cannot save. The guard sits in `applyOutcome` because every apply path goes
through it; enqueueing an outcome writes no pilot state.

Records are saved through the pilot award save chain (`savePilotAwards`, the
unsaved mark). In the day pipeline they are saved once the day stands
(`persistDayAwardGrants`) and rolled back with it (`dayAdvanceSnapshot`);
`applyPostBattle` saves them at once.
