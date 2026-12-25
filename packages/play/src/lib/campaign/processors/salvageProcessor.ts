/**
 * Salvage Processor
 *
 * Day-pipeline plugin that drains the campaign's freshly-processed
 * `processedBattleIds` (populated by `postBattleProcessor`) and computes
 * an `ISalvageAllocation` per outcome via the salvage engine. Persists
 * each allocation onto the campaign's salvage extension and emits a
 * `SalvageAllocated` event the UI surfaces in the day report.
 *
 * Idempotency: each allocation carries a `processed` flag *and* the
 * processor tracks `salvageReportedBattleIds`. Either guard prevents
 * double processing on retry / replay.
 *
 * This processor only owns the compute-and-persist half.
 *
 * @module lib/campaign/processors/salvageProcessor
 */

import type {
  CampaignArtifactUseConsult,
  InvalidatedCampaignArtifactRefusal,
} from '@/lib/interventions/GmCampaignArtifactUseGuard';
import type { ICampaign } from '@/types/campaign/Campaign';
import type {
  ISalvageAllocation,
  ISalvageCandidate,
  ISalvageReport,
} from '@/types/campaign/Salvage';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import { recordTransaction } from '@/lib/finances/FinanceService';
import { isContractInert } from '@/types/campaign/ContractLifecycleRules';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { isContract } from '@/types/campaign/Mission';
import { Money } from '@/types/campaign/Money';
import { logger } from '@/utils/logger';

import type {
  IDayEvent,
  IDayProcessor,
  IDayProcessorResult,
} from '../dayPipeline';
import type { ICampaignWithBattleState } from './postBattleProcessor';

import { contractUnderOptions } from '../contracts/contractTerms';
import { DayPhase } from '../dayPipeline';
import { employerKeepsClanSalvage } from '../salvage/clanSalvageClause';
import {
  computeSalvage,
  summarizeAllocation,
  type SalvageNewPrices,
  type UnitMetadataLookup,
} from '../salvage/salvageEngine';
import { wreckFacts } from '../salvage/wreckDesigns';

/**
 * Optional fields the salvage processor reads / writes on the campaign.
 * Extends the post-battle extension so day pipelines can carry both
 * shapes on the same campaign object without conflict.
 */
export interface ISalvageCampaignExtensions {
  /** Set of matchIds the salvage processor has already touched. */
  readonly salvageReportedBattleIds?: readonly string[];
}

export type ICampaignWithSalvageState = ICampaignWithBattleState &
  ISalvageCampaignExtensions;

/** Per-outcome summary so tests + UI can introspect what happened. */
export interface ISalvageProcessed {
  readonly matchId: string;
  readonly allocationCreated: boolean;
  readonly mercenaryCandidateCount: number;
  readonly employerCandidateCount: number;
  readonly skippedDuplicate: boolean;
  readonly skippedReason: string | null;
}

/**
 * Process one outcome. Returns the updated campaign + a summary + the
 * day events to surface. Idempotent on `(matchId, salvageReportedBattleIds)`.
 *
 * Outcomes without a contractId (standalone skirmish) still get a
 * recorded allocation — but it's empty. We still mark the matchId as
 * processed so reruns are no-ops.
 *
 * What the enemies' designs are called and cost comes from a caller that can
 * read them. A design without a price is valued from an estimate.
 */
function processOutcome(
  campaign: ICampaignWithSalvageState,
  outcome: ICombatOutcome,
  designs: {
    readonly newPrices?: SalvageNewPrices;
    readonly lookup?: UnitMetadataLookup;
  },
): {
  campaign: ICampaignWithSalvageState;
  summary: ISalvageProcessed;
  events: IDayEvent[];
} {
  const reported = campaign.salvageReportedBattleIds ?? [];
  if (
    reported.includes(outcome.matchId) ||
    campaign.salvageAllocations?.[outcome.matchId]?.processed
  ) {
    return {
      campaign,
      summary: {
        matchId: outcome.matchId,
        allocationCreated: false,
        mercenaryCandidateCount: 0,
        employerCandidateCount: 0,
        skippedDuplicate: true,
        skippedReason: 'already-processed',
      },
      events: [],
    };
  }

  // Resolve the contract for this outcome (if any).
  let contract = null;
  if (outcome.contractId) {
    const mission = campaign.missions.get(outcome.contractId);
    if (!mission) {
      logger.warn(
        `[salvageProcessor] Unknown contract id "${outcome.contractId}" — falling back to 0% mercenary.`,
      );
    } else if (isContract(mission)) {
      // Salvage terms of a contract this build cannot process are not
      // applied (S1b); the outcome is left unallocated, not guessed at.
      if (isContractInert(mission)) {
        return {
          campaign,
          summary: {
            matchId: outcome.matchId,
            allocationCreated: false,
            mercenaryCandidateCount: 0,
            employerCandidateCount: 0,
            skippedDuplicate: false,
            skippedReason: 'inert-contract',
          },
          events: [],
        };
      }
      contract = contractUnderOptions(campaign.options, mission);
    }
  }

  let allocation: ISalvageAllocation;
  try {
    allocation = computeSalvage(outcome, contract, {
      priceOptions: campaign.options,
      campaign,
      clanSalvageClause:
        !!contract && employerKeepsClanSalvage(campaign, contract),
      ...designs,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error(
      `[salvageProcessor] Failed to compute salvage for ${outcome.matchId}:`,
      err,
    );
    return {
      campaign,
      summary: {
        matchId: outcome.matchId,
        allocationCreated: false,
        mercenaryCandidateCount: 0,
        employerCandidateCount: 0,
        skippedDuplicate: false,
        skippedReason: `error:${message}`,
      },
      events: [],
    };
  }

  // Even empty allocations (standalone skirmish, no opponent kills) are
  // persisted so the UI can show "no salvage available" instead of
  // having to detect a missing record.
  const persistedAllocation: ISalvageAllocation = {
    ...allocation,
    pool: {
      ...allocation.pool,
      candidates: withoutRecovery(allocation.pool.candidates),
    },
    processed: true,
  };

  const report = toReport(persistedAllocation);

  const nextAllocations: Record<string, ISalvageAllocation> = {
    ...(campaign.salvageAllocations ?? {}),
    [outcome.matchId]: persistedAllocation,
  };
  const nextReports: Record<string, ISalvageReport> = {
    ...(campaign.salvageReports ?? {}),
    [outcome.matchId]: report,
  };

  const updatedCampaign: ICampaignWithSalvageState = {
    ...campaign,
    salvageAllocations: nextAllocations,
    salvageReports: nextReports,
    salvageReportedBattleIds: [...reported, outcome.matchId],
    finances: payExchangedSalvage(campaign, persistedAllocation),
    updatedAt: new Date().toISOString(),
  };

  const events: IDayEvent[] = [
    {
      type: 'salvage_allocated',
      description: persistedAllocation.exchangePaid
        ? `The employer kept the salvage and paid ${new Money(persistedAllocation.exchangePaid).format()} for your share`
        : `Salvage divided: ${persistedAllocation.mercenaryAward.candidates.length} for the company, ${persistedAllocation.employerAward.candidates.length} for the employer`,
      severity: 'info',
      data: {
        matchId: outcome.matchId,
        contractId: outcome.contractId,
        splitMethod: persistedAllocation.splitMethod,
        mercenaryValue: persistedAllocation.mercenaryAward.totalValue,
        employerValue: persistedAllocation.employerAward.totalValue,
      },
    },
  ];

  return {
    campaign: updatedCampaign,
    summary: {
      matchId: outcome.matchId,
      allocationCreated: true,
      mercenaryCandidateCount:
        persistedAllocation.mercenaryAward.candidates.length,
      employerCandidateCount:
        persistedAllocation.employerAward.candidates.length,
      skippedDuplicate: false,
      skippedReason: null,
    },
    events,
  };
}

/** Cash for salvage the employer kept; one ledger entry for each battle. */
function payExchangedSalvage(
  { finances, currentDate }: ICampaign,
  { exchangePaid, pool }: ISalvageAllocation,
): ICampaign['finances'] {
  if (!exchangePaid) return finances;
  return {
    ...finances,
    ...recordTransaction(finances, {
      id: `tx-salvage-exchange-${pool.battleId}`,
      type: TransactionType.Salvage,
      amount: new Money(exchangePaid),
      date: currentDate,
      description: 'Share of the salvage, paid in cash by the employer',
    }),
  };
}

/**
 * The candidates without the wrecks' combat records. A record is large, and
 * only an award's is read (`salvageUnitEnrollment.ts`), so the campaign stores
 * it there and nowhere else. Older saves also hold it in the pool and report.
 */
function withoutRecovery(
  candidates: readonly ISalvageCandidate[],
): readonly ISalvageCandidate[] {
  return candidates.map(({ recovery: _record, ...candidate }) => candidate);
}

/** Turn an allocation into the persisted UI-facing report shape. */
function toReport(allocation: ISalvageAllocation): ISalvageReport {
  const summary = summarizeAllocation(allocation);
  return {
    matchId: summary.matchId,
    contractId: summary.contractId,
    candidates: withoutRecovery(summary.candidates),
    totalValueEmployer: summary.totalValueEmployer,
    totalValueMercenary: summary.totalValueMercenary,
    hostileTerritoryPenalty: summary.hostileTerritoryPenalty,
    ...(summary.exchangePaid !== undefined && {
      exchangePaid: summary.exchangePaid,
    }),
  };
}

/**
 * Apply salvage for one outcome without going through the day pipeline.
 * Useful for tests, REPL, and direct UI-driven flows.
 */
export type ApplySalvageResult =
  | {
      readonly campaign: ICampaignWithSalvageState;
      readonly summary: ISalvageProcessed;
    }
  | InvalidatedCampaignArtifactRefusal;

export function applySalvage(
  outcome: ICombatOutcome,
  campaign: ICampaignWithSalvageState,
  consultArtifactUse: CampaignArtifactUseConsult,
  newPrices?: SalvageNewPrices,
): ApplySalvageResult;
export function applySalvage(
  outcome: ICombatOutcome,
  campaign: ICampaignWithSalvageState,
  consultArtifactUse?: undefined,
  newPrices?: SalvageNewPrices,
): {
  campaign: ICampaignWithSalvageState;
  summary: ISalvageProcessed;
};
export function applySalvage(
  outcome: ICombatOutcome,
  campaign: ICampaignWithSalvageState,
  consultArtifactUse?: CampaignArtifactUseConsult,
  newPrices?: SalvageNewPrices,
): ApplySalvageResult {
  // Refuse before compute-and-persist: an invalidated matchId must not
  // grow salvage allocations or the reported-id set.
  const refused = consultArtifactUse?.({
    artifactKind: 'salvage',
    artifactId: outcome.matchId,
  });
  if (refused) return refused;
  const result = processOutcome(campaign, outcome, { newPrices });
  return { campaign: result.campaign, summary: result.summary };
}

/**
 * Computes salvage for each battle the post-battle processor applied and for
 * any still waiting, once per match id. Runs after post-battle, which fills
 * `recentlyAppliedOutcomes`.
 */
export const salvageProcessor: IDayProcessor = {
  id: 'salvage',
  // Place us shortly AFTER post-battle (which sits at MISSIONS - 50)
  // and well before contractProcessor at MISSIONS, so salvage records
  // are written before contract status final-payments fire.
  phase: DayPhase.MISSIONS - 25,
  displayName: 'Salvage Processing',

  process(campaign: ICampaign): IDayProcessorResult {
    const extended = campaign as ICampaignWithSalvageState;

    // Two sources for outcomes the processor should consider:
    //   - `recentlyAppliedOutcomes` — populated by `postBattleProcessor`
    //     as it drains the queue (staging field, primary source).
    //   - any `pendingBattleOutcomes` still on the queue (defensive — if
    //     postBattle didn't run for some reason).
    const queue: readonly ICombatOutcome[] = [
      ...(extended.recentlyAppliedOutcomes ?? []),
      ...(extended.pendingBattleOutcomes ?? []),
    ];

    if (queue.length === 0) {
      return { events: [], campaign };
    }

    // Dedupe by matchId in case both sources carried the same outcome.
    const seen = new Set<string>();
    const unique = queue.filter((o) => {
      if (seen.has(o.matchId)) return false;
      seen.add(o.matchId);
      return true;
    });

    let working: ICampaignWithSalvageState = extended;
    const events: IDayEvent[] = [];
    for (const outcome of unique) {
      const result = processOutcome(working, outcome, wreckFacts(outcome));
      working = result.campaign;
      events.push(...result.events);
    }

    return { events, campaign: working };
  },
};
