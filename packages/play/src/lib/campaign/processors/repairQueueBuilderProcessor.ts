/**
 * Repair Queue Builder Processor — day-pipeline integration
 *
 * Reads `pendingBattleOutcomes` and per-unit `unitCombatStates` from
 * the campaign (Wave 2 owns persistence of both), runs the pure
 * `buildTicketsFromUnitState` helper for every unit/outcome pair that
 * has not been processed yet, and persists the resulting tickets on
 * `campaign.repairQueue`.
 *
 * Idempotency: tickets carry a deterministic `ticketId` based on the
 * `matchId`, `unitId`, ticket kind, and a per-ticket discriminator. We
 * also track processed `(matchId, unitId)` pairs implicitly by checking
 * existing ticket IDs before insertion.
 *
 * Phase: UNITS — runs alongside maintenance/repair work, after the
 * post-battle processor and the salvage processor (Sub-Branch 3a).
 *
 * @module lib/campaign/processors/repairQueueBuilderProcessor
 */

import type { ICampaign } from '@/types/campaign/Campaign';
import type { IRepairTicket } from '@/types/campaign/RepairTicket';
import type { IUnitMaxState } from '@/types/campaign/UnitCombatState';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import { plural } from '@/utils/formatting/plural';

import {
  battleUnitManifestFor,
  resolveDeltaRosterUnit,
} from '../battleUnitManifest';
import {
  DayPhase,
  type IDayEvent,
  type IDayProcessor,
  type IDayProcessorResult,
} from '../dayPipeline';
import {
  buildTicketsFromUnitState,
  matchPartsAgainstSalvage,
  type ISalvagePool,
} from '../repair/repairQueueBuilder';
import {
  cancelSurplusRepairTickets,
  subtractOutstandingRepairWork,
} from '../repair/repairQueueBuilder.reconcile';

// =============================================================================
// Campaign Extension (Wave 2 / 3a / 3b shared)
// =============================================================================

/**
 * Minimal pending-outcome shape — Wave 1 (combat-outcome-model) owns
 * the canonical ICombatOutcome. We declare only the bits we read so
 * the processor compiles independently.
 */
interface IPendingBattleOutcome {
  readonly matchId: string;
  readonly unitIds?: readonly string[];
}

/**
 * Campaign extension fields written by Wave 2 (post-battle processor),
 * Sub-Branch 3a (salvage), and Sub-Branch 3b (this branch).
 *
 * All fields are optional so existing ICampaign consumers are
 * unaffected. The processor narrows when it reads.
 *
 * Per canonicalize-unit-combat-state PR-A: `unitCombatStates` has been
 * promoted to ICampaign and is no longer declared on this extension.
 * Consumers read it via the canonical `campaign.unitCombatStates` slot.
 */
export interface ICampaignWithBattleState extends ICampaign {
  readonly pendingBattleOutcomes?: readonly ICombatOutcome[];
  readonly processedBattleIds?: readonly string[];
  readonly unitMaxStates?: Record<string, IUnitMaxState>;
  readonly salvagePool?: ISalvagePool;
  readonly repairQueue?: readonly IRepairTicket[];
}

// =============================================================================
// Processor Implementation
// =============================================================================

/**
 * Build a Set of existing ticket IDs for fast idempotency lookup.
 */
function existingTicketIds(
  campaign: ICampaignWithBattleState,
): ReadonlySet<string> {
  const queue = campaign.repairQueue ?? [];
  return new Set(queue.map((t) => t.ticketId));
}

/**
 * Process one outcome × unit combination. Returns 0 or more new tickets.
 * Skips tickets whose IDs already exist in the queue (idempotent).
 * Active tickets in `committedWork` are treated as already restoring their
 * share of the deficit, so only uncommitted work is built.
 */
function processOutcomeUnit(
  campaign: ICampaignWithBattleState,
  outcome: IPendingBattleOutcome,
  unitId: string,
  alreadyQueued: ReadonlySet<string>,
  createdAt: string,
  committedWork: readonly IRepairTicket[],
): readonly IRepairTicket[] {
  const state = campaign.unitCombatStates?.[unitId];
  const maxState = campaign.unitMaxStates?.[unitId];

  // Without both current state and max-state we cannot diff — skip.
  if (!state || !maxState) return [];

  const tickets = buildTicketsFromUnitState({
    state: subtractOutstandingRepairWork(state, maxState, committedWork),
    maxState,
    matchId: outcome.matchId,
    createdAt,
  });

  // Apply parts matching against salvage pool, then drop dupes.
  const matchedTickets = tickets.map((t) =>
    matchPartsAgainstSalvage(t, campaign.salvagePool),
  );

  return matchedTickets.filter((t) => !alreadyQueued.has(t.ticketId));
}

/**
 * Day-pipeline processor: walks all pending outcomes, generates
 * tickets per unit, and appends them to `campaign.repairQueue`.
 *
 * Runs in DayPhase.UNITS (alongside repair/maintenance work). Wave 5
 * (final integration) may re-order relative to other Wave 2/3a/3b
 * processors — this processor is order-tolerant as long as
 * `unitCombatStates` and (optionally) `salvagePool` are populated by
 * the time it runs.
 */
export const repairQueueBuilderProcessor: IDayProcessor = {
  id: 'repair-queue-builder',
  // Per `wire-encounter-to-campaign-round-trip` Wave 5 spec
  // ("Day Advancement Applies Pending Outcomes"): repair queue building
  // MUST run before `contractProcessor` so the contract panel can
  // reference the freshly-created tickets when computing closure costs.
  // Sit just after salvage (MISSIONS - 25) and before contracts at
  // MISSIONS so the ordering invariant holds: post-battle → salvage →
  // repair → contracts → (rest of MISSIONS / UNITS).
  phase: DayPhase.MISSIONS - 10,
  displayName: 'Repair Queue Builder',

  process(campaign: ICampaign, date: Date): IDayProcessorResult {
    const repairQueue = cancelSurplusRepairTickets(campaign);
    if (repairQueue === campaign.repairQueue)
      return buildRepairQueue(campaign, date);
    const cancelled = repairQueue!.filter(
      (ticket, index) => ticket !== campaign.repairQueue![index],
    ).length;
    const built = buildRepairQueue({ ...campaign, repairQueue }, date);
    return {
      campaign: built.campaign,
      events: [
        {
          type: 'repair-tickets-cancelled',
          description: `Cancelled ${plural(cancelled, 'repair ticket')} with no damage left to repair`,
          severity: 'info',
          data: { ticketCount: cancelled },
        },
        ...built.events,
      ],
    };
  },
};

/** Solo settlement: the day processor's queue for the battle just applied. */
export function processSettlementRepairQueue(
  campaign: ICampaign,
  date: Date,
): IDayProcessorResult {
  return buildRepairQueue(campaign, date);
}

/**
 * New tickets cover only work that no active ticket for the unit (from an
 * earlier match, a manual or maintenance order, or an earlier outcome in this
 * call) already commits. Completed and cancelled tickets commit nothing, so
 * damage left open by them is queued again.
 */
function buildRepairQueue(
  campaign: ICampaign,
  date: Date,
): IDayProcessorResult {
  // Narrow to extended campaign (all extension fields are optional).
  const extended = campaign as ICampaignWithBattleState & {
    readonly recentlyAppliedOutcomes?: readonly (
      | ICombatOutcome
      | IPendingBattleOutcome
    )[];
  };
  // Per `wire-encounter-to-campaign-round-trip`: the canonical source
  // is `recentlyAppliedOutcomes` (postBattleProcessor stages outcomes
  // here as it drains the pending queue). Fall back to the raw queue
  // for defensive cases where postBattle didn't run first.
  const outcomes = [
    ...(extended.recentlyAppliedOutcomes ?? []),
    ...(extended.pendingBattleOutcomes ?? []),
  ];

  // Fast exit when there's nothing to do.
  if (outcomes.length === 0) {
    return { events: [], campaign };
  }

  const alreadyQueued = existingTicketIds(extended);
  const createdAt = date.toISOString();

  const newTickets: IRepairTicket[] = [];
  const events: IDayEvent[] = [];

  for (const outcome of outcomes) {
    let perOutcomeCount = 0;
    // Real `ICombatOutcome` (Wave 1) carries `unitDeltas` — derive the
    // ROSTER unit ids from there through the launch manifest (T1);
    // opponent, not-on-roster and unmapped deltas have no roster unit
    // to repair. Fall back to the stripped-down
    // `IPendingBattleOutcome.unitIds` when present (legacy callers).
    const outcomeAny = outcome as IPendingBattleOutcome &
      Partial<Pick<ICombatOutcome, 'unitDeltas'>>;
    const manifest = outcomeAny.unitDeltas
      ? battleUnitManifestFor(extended, outcome as ICombatOutcome)?.units
      : undefined;
    const unitIds: readonly string[] =
      outcomeAny.unitDeltas?.flatMap((delta) => {
        const resolution = resolveDeltaRosterUnit(delta, manifest);
        return resolution.kind === 'roster' ? [resolution.rosterUnitId] : [];
      }) ??
      outcomeAny.unitIds ??
      [];
    for (const unitId of unitIds) {
      const ticketsForUnit = processOutcomeUnit(
        extended,
        outcome,
        unitId,
        alreadyQueued,
        createdAt,
        [...(extended.repairQueue ?? []), ...newTickets],
      );
      perOutcomeCount += ticketsForUnit.length;
      for (const ticket of ticketsForUnit) {
        newTickets.push(ticket);
      }
    }

    if (perOutcomeCount > 0) {
      events.push({
        type: 'repair-tickets-created',
        description: `${perOutcomeCount} repair ${perOutcomeCount === 1 ? 'job' : 'jobs'} opened after the battle`,
        severity: 'info',
        data: {
          matchId: outcome.matchId,
          ticketCount: perOutcomeCount,
        },
      });
    }
  }

  // No new tickets — return campaign unchanged so reference equality
  // holds for downstream processors.
  if (newTickets.length === 0) {
    return { events, campaign };
  }

  const existingQueue = extended.repairQueue ?? [];
  const updatedCampaign: ICampaignWithBattleState = {
    ...extended,
    repairQueue: [...existingQueue, ...newTickets],
  };

  return { events, campaign: updatedCampaign };
}
