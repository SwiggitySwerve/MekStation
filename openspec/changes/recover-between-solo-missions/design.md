# Between Solo missions

## Decision boundary

Only a player with an enrolled workspace can accept orders. Reading the desk has no side effects. While a review, active mission or unapplied battle is pending, the source withholds recovery and refuses new orders. Cancel a review or settle a completed mission first.

The [source](../../../src/lib/campaign/authority/soloRecovery.ts) verifies the owner, current campaign, pilots and assigned copies. The [planner](../../../src/lib/campaign/recovery/planSoloRecovery.ts) projects the effects of each available order. The browser confirms a quote ID at the head it saw. At acceptance the source derives the same terms again. A later library edit cannot substitute a new design for a fielded machine.

## One decision per order

The [rules](../../../src/lib/campaign/recovery/RULES.md) define prices and elapsed time. A player can leave eligible machines damaged, order a single repair or reload, or choose full service. Only selected tickets progress. Every elapsed day counts toward ordinary wound recovery, including days spent repairing or training. Other units cool at no extra charge.

The Solo clock advances directly to the quoted completion date. The broader day pipeline can run unrelated personnel, market and financial processors. Running it here would let a confirmation change more than the quoted order. Solo advances the fields it owns and recalculates offers on the new date. The development workspace still has no general day-advance command.

## Failure and retry

One immediate SQLite transaction saves campaign condition, calendar, stock, roster, pilot skills, expense and any journal checkpoint. A failure at any write rolls back all of them. The expense ID binds the authenticated owner, campaign and exact command, including the expected head. Free rest records a zero expense. A verified retry resolves before checking the current head or pending mission, so it remains safe after a later order or deployment. A different stale order is refused.

A missing reply leaves the confirmation available to retry. A changed quote clears the old selection. If the optional preview cannot be built, the desk shows a notice and keeps deployment and history available.

## Verification boundary

The browser follows real combat results. Repeatable SQLite scenarios supply known damage, ammunition use and wounds under both storage modes. They check independent library revisions, fresh database handles, training in a second opening, two settlements and unchanged earlier battle histories. The [audit](../../../docs/audits/2026-12-19-solo-two-missions.md) records scope and checks.
