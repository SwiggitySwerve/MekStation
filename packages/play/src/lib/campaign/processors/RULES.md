# Battle outcome application

@spec openspec/specs/campaign-combat-loop/spec.md
@spec openspec/specs/awards/spec.md

[planBattleOutcome](planBattleOutcome.ts) owns the calculation for one match. It takes the campaign, outcome, roster, vault pilots, time and vault-write permission as data. It reads no browser store. An applied match produces no effects. A failed calculation throws before any caller commits. The launch manifest maps session units back to campaign instances. The resulting plan contains the campaign, roster patches, career records, events and proposed effects.

## Pilot tallies

- The roster entry holds campaign kills and missions. Each resolved participating pilot can gain a campaign tally, including a roster-only pilot. Award checks read these tallies.
- A vault pilot can receive one career record per match. Career statistics derive from that pilot's battle records across campaigns. A campaign casualty affects campaign availability. The career record reports survival and keeps the vault's independent status.
- The assigned pilot reference determines credit. Session unit IDs identify the after-action report rows for kill attribution. The recorded opening also supplies starting wounds, so carrying an earlier injury into a new battle cannot award it twice.

Unit damage follows [the rules for damage between battles](../battle/battleCondition.RULES.md).

## Browser and day processing

[applyOutcome](postBattleProcessor.ts) reads the browser stores and commits the plan after all calculations succeed. A pilot vault that has never loaded can block an application. The day advance, review page and retry load the vault first. A loaded empty vault is ready. A co-op guest mirror writes no vault records or awards.

The wrapper applies roster patches and [career records](postBattleProcessor.battleRecords.ts), publishes contract fulfillment and records any unattributed deltas through the existing quarantine path. The day pipeline saves the pilot changes once the day stands and rolls them back with a failed day. Manual application requests persistence immediately.

## Solo settlement

[applySoloBattle](../../../../../server/src/lib/campaign/battle/soloSettlement.ts) reads the local vault and campaign on the same database handle. [The solo planner](../battle/planSoloSettlement.ts) requires every deployed player unit and pilot to match the saved opening. Missing or conflicting credit, an unattributed player delta or an unsupported settlement aborts the entire transaction. The source commits pilot changes with the campaign, journal checkpoint when applicable, review closure and application receipt. An interrupted transaction leaves the battle available to apply. An authorized retry after a committed write returns the original receipt.

## Awards

[The award planner](../awards/planAutoAwards.ts) owns eligibility and grant stacking. It evaluates the updated campaign and roster for the trigger's categories. A scenario uses `post_scenario` and another battle uses `post_mission`. Only participating pilots are considered. An empty list awards nobody. The monthly browser processor checks the full roster and every category.

The browser's [award processor](autoAwardsProcessor.ts) updates the in-memory vault and marks changes for saving. Solo settlement folds the grants into the same pilot writes as the career records. An award ID has one vault entry. A permitted repeat increments its count and retains the original date and context.
