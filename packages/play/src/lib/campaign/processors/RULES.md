# Battle outcome application

[planBattleOutcome](planBattleOutcome.ts) owns the calculation for one match. It takes the campaign, outcome, roster, vault pilots, time and vault-write permission as data. It reads no browser store. An applied match produces no effects. A failed calculation throws before any caller commits. The launch manifest maps session units back to campaign instances. The resulting plan contains the campaign, roster patches, career records, events and proposed effects.

## Phase order, linkage and retries

- The day pipeline runs processors in ascending phase order. A battle's effects run in this order: post-battle (350, `MISSIONS - 50`), salvage (375), repair queue (390), contract (400). They hand results on through campaign fields such as `recentlyAppliedOutcomes`; none calls another.
- A launch that names a contract must also name its campaign and scenario ([validateContractLaunchLinkage](../../../services/encounter/EncounterLifecycle.ts)). The session config always carries `encounterId`; `contractId` and `scenarioId` pass from it to the outcome. A generated scenario's ID is `scn-<contractId>-<date>-<teamId>`.
- A retry cannot apply a battle twice. The session publishes its outcome once, and tries again if nothing received it. The store does not queue a match that is already queued or in `processedBattleIds`, and the planner returns no effects for one in `processedBattleIds`. Salvage keeps its own `salvageReportedBattleIds`, and contract payment `processedFulfilledContractIds`.
- An outcome that fails to apply stays queued and out of `processedBattleIds`. The day reports `post_battle_apply_failed` and the store keeps the message in `outcomeApplyErrors`. The review page offers **Retry application**, and the next day advance tries again by itself.

## Repair and restore

[Check the waiting results](../../../../../server/src/lib/campaign/battle/validateBattleRecount.ts) before choosing a repair save or replacing a campaign from a backup or battle correction. Each reported unit needs a matching result on the same side. Older reports can omit units. The [saved battle planner](../coop/coopBattleResult.ts) uses the recorded manifest and passes each result's campaign and roster to the next calculation. Each intermediate save must load and project to the journal. This trial writes no campaign, pilot credit or history. Repair tries an older save if the trial fails.

[Repair credit](../../../../../server/src/services/campaignPersistence/campaignRepairPilots.ts) follows the shared pilot. A backup can contain a waiting result that the pilot has already spent on training. Carry the paid amount forward and return only the unspent earnings the repair took back. The copy records its inherited waiting matches and the roster totals when the last one counts. Cap the receipt before saving the pilot for a future correction. Earlier saves in the same queue can still carry a higher paid receipt. Correcting them reopens every waiting result and never charges that excess to the pilot.

A correction keeps vault purchases made after the battle. Repair and correction use the same calculation for how much of a campaign’s XP remains unspent after allowing for other campaigns. Only an amount actually taken back can be paid again. A changed result with no award releases its receipt for future battles. The copy tracks the latest inherited award separately from the amount spent on training. If the copy itself needs repairing, carry that purchase only when the new save reopens the same result. Deleting the copy and repairing again reopens only the unspent share of that award. A purchase survives even if the award first appeared in a correction or a later correction reduced it to zero.

The latest recount of the same waiting battles owns their credit, even when intermediate copies have been deleted. A different set of battles has its own earnings. If only some waiting battles overlap, leave the campaign read-only.

[Campaign XP payments](../../../../../server/src/services/pilots/campaignPilotXp.ts) record each award’s position in both the campaign tally and the pilot’s lifetime earnings, including pilots hired after the fallback. A purchase spends the oldest points first. Repair or correction can remove only campaign points above the retained tally that are still unspent. Consecutive awards share one entry until a different source pays the pilot or the pilot gives back experience. Recounting replaces the corrected part of the tally. Where older records leave the order uncertain, proceed only if the earliest and latest possible payments give the same result.

A reversal removes lifetime positions, shifting every later point down by the number removed before it. The [pilot journal](../../../../../server/src/services/pilots/pilotExperienceJournal.ts) records those ranges in descending order in the same transaction as the debit. Each new payment remembers the last reversal it followed. Apply only subsequent reversals to its still credited points. This keeps an award in another campaign at its current position without editing its record. A new award can then occupy a vacated position without being mistaken for the old award. A correction uses the pilot’s current balance even if the pre-battle save still includes a reversed award.

A pilot’s receipt at the chosen save bounds the spent credit that already belonged to the waiting group. Keep that credit even if a correction made the award zero and another pilot fought a later battle. Only a confirmed recount can establish a higher amount. The current receipt may drop to zero so future battles pay normally. If a later fallback reopens an earlier save, use the deleted copy’s payments for the results it recounted and the original payments for the earlier battles it kept. The original correction still proves what the pilot spent on the reopened battles. A newer copy’s zero-point recount cannot cancel that purchase. Limit evidence from a different group of battles to the pilot’s receipt at the selected save, excluding later spending.

Check the result and report for matching battle IDs even if the roster or damage prevents a recount. Resolve index disagreements using the original campaign’s pilot history and co-op receipts. A sound index still identifies lost battles when the compressed save alone is torn. Withhold repair when an unsupported index conflicts with an unexplained match. Include recorded matches that predate the ten retained saves but followed the backup.

A correction or second repair uses only the [receipt revisions in its own journal](../../../../../server/src/lib/campaign/battle/campaignBattleCorrection.ts). The repaired campaign records which pending battles already contributed salvage to its first snapshot and which pilots brought paid credit above their starting roster totals. A recount can then change the result without paying for the same wreck or refunding a skill purchase.

## Pilot tallies

- The roster entry holds campaign kills and missions. Each resolved participating pilot can gain a campaign tally, including a roster-only pilot. Award checks read these tallies.
- A vault pilot can receive one career record per match. Career statistics derive from that pilot's battle records across campaigns. A campaign casualty affects campaign availability. The career record reports survival and keeps the vault's independent status.
- The assigned pilot reference determines credit. Session unit IDs identify the after-action report rows for kill attribution. The recorded opening also supplies starting wounds, so carrying an earlier injury into a new battle cannot award it twice.

Unit damage follows [the rules for damage between battles](../battle/battleCondition.RULES.md).

## Browser and day processing

[applyOutcome](postBattleProcessor.ts) reads the browser stores and commits the plan after all calculations succeed. A pilot vault that has never loaded can block an application. The day advance, review page and retry load the vault first. A loaded empty vault is ready. A co-op guest mirror writes no vault records or awards.

The wrapper applies roster patches and [career records](postBattleProcessor.battleRecords.ts) and records any unattributed deltas through the existing quarantine path. The day pipeline saves the pilot changes once the day stands and rolls them back with a failed day. Manual application requests persistence immediately.

## Solo settlement

[applySoloBattle](../../../../../server/src/lib/campaign/battle/soloSettlement.ts) reads the local vault and campaign on the same database handle. [The solo planner](../../../../../server/src/lib/campaign/battle/planSoloSettlement.ts) requires every deployed player unit and pilot to match the saved opening. Missing or conflicting credit, an unattributed player delta or an unsupported settlement aborts the entire transaction. The source commits pilot changes with the campaign, journal checkpoint when applicable, review closure and application receipt. An interrupted transaction leaves the battle available to apply. An authorized retry after a committed write returns the original receipt.

## Awards

[The award planner](../awards/planAutoAwards.ts) owns eligibility and grant stacking. It evaluates the updated campaign and roster for the trigger's categories. A scenario uses `post_scenario` and another battle uses `post_mission`. Only participating pilots are considered. An empty list awards nobody. The monthly browser processor checks the full roster and every category.

The browser's [award processor](autoAwardsProcessor.ts) updates the in-memory vault and marks changes for saving. Solo settlement folds the grants into the same pilot writes as the career records. An award ID has one vault entry. A permitted repeat increments its count and retains the original date and context.
