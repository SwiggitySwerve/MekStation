import type { ICampaign } from '@/types/campaign/Campaign';
import type { IUnitPrestige } from '@/types/campaign/Prestige';
import type { IUnitCombatState } from '@/types/campaign/UnitCombatState';
import type {
  IAppliedCombatOutcome,
  ICombatOutcome,
} from '@/types/combat/CombatOutcome';

import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { logger } from '@/utils/logger';

import type { IDayProcessor, IDayProcessorResult } from '../dayPipeline';

import { withAppliedOn } from '../appliedOutcomes';
import {
  planOutcomeUnitWrites,
  withPrunedBattleUnitManifests,
} from '../battleUnitManifest';
import { publishContractFulfilled } from '../contractFulfillmentBus';
import { getDayPipeline } from '../dayPipeline';
import { DayPhase, type IDayEvent } from '../dayPipeline';
import { applyOutcomePrestige } from '../prestige/applyOutcomePrestige';
import {
  quarantineUnappliedDeltas,
  unappliedDeltaEffects,
} from '../quarantineUnappliedDeltas';
import { grantAutoAwards, persistPilotAwards } from './autoAwardsProcessor';
import { applyContractClosure } from './contractClosure';
import {
  outcomesAwaitPilotVault,
  PILOT_VAULT_NOT_LOADED,
  writesPilotVault,
} from './pilotVaultReadiness';
import { commitBattleRecords } from './postBattleProcessor.battleRecords';
import { applyOutcomeDeltas } from './postBattleProcessor.deltas';
import {
  applyContractDelta,
  playerWon,
  type ISkippedNonFiniteUnitLocation,
} from './postBattleProcessor.helpers';
export type { ISkippedNonFiniteUnitLocation } from './postBattleProcessor.helpers';
export interface IPostBattleCampaignExtensions {
  readonly pendingBattleOutcomes?: readonly ICombatOutcome[];
  readonly processedBattleIds?: readonly string[];
  readonly pendingFulfilledContractIds?: readonly string[];
  readonly processedFulfilledContractIds?: readonly string[];
}
export type ICampaignWithBattleState = ICampaign &
  IPostBattleCampaignExtensions;
export interface IPostBattleApplied {
  readonly matchId: string;
  readonly pilotsUpdated: readonly string[];
  readonly unitsUpdated: readonly string[];
  readonly contractUpdated: string | null;
  readonly skippedDuplicate: boolean;
  readonly errors: readonly string[];
  /**
   * Delta locations not written because their value was not a finite
   * number (an engine-side gap; see `applyUnitDelta`). Empty when clean.
   */
  readonly skippedNonFiniteLocations: readonly ISkippedNonFiniteUnitLocation[];
}

function applyOutcome(
  campaign: ICampaignWithBattleState,
  outcome: ICombatOutcome,
): {
  campaign: ICampaignWithBattleState;
  summary: IPostBattleApplied;
  events: IDayEvent[];
  /** The vault pilots this battle has a record for. */
  battleRecordPilotIds: readonly string[];
  /** The vault pilots this battle granted an award to. */
  awardPilotIds: readonly string[];
} {
  const processed = campaign.processedBattleIds ?? [];
  if (processed.includes(outcome.matchId)) {
    return {
      battleRecordPilotIds: [],
      awardPilotIds: [],
      campaign,
      summary: {
        matchId: outcome.matchId,
        pilotsUpdated: [],
        unitsUpdated: [],
        contractUpdated: null,
        skippedDuplicate: true,
        errors: [],
        skippedNonFiniteLocations: [],
      },
      events: [],
    };
  }
  // F1: refused while the vault never loaded, before anything is computed; the
  // outcome stays queued (each caller's catch reports it) and the entry points
  // load the vault first (loadPilotVaultFor).
  if (outcomesAwaitPilotVault(campaign, [outcome])) {
    throw new Error(PILOT_VAULT_NOT_LOADED);
  }
  const missions = new Map(campaign.missions);
  const unitStates: Record<string, IUnitCombatState> = {
    ...(campaign.unitCombatStates ?? {}),
  };
  const wonByPlayer = playerWon(outcome);
  const nowIso = new Date().toISOString();
  // T1: which roster unit each player delta is written under. A delta the
  // launch manifest does not name is written to no unit and flagged.
  const plan = planOutcomeUnitWrites(campaign, outcome);
  const unapplied = unappliedDeltaEffects(campaign, outcome.matchId, plan);
  const writesVault = writesPilotVault(campaign);

  const {
    pilotPatches,
    battleRecords,
    pilotsUpdated,
    unitsUpdated,
    errors,
    skippedNonFiniteLocations,
  } = applyOutcomeDeltas({
    campaign,
    outcome,
    plan,
    wonByPlayer,
    unitStates,
    nowIso,
    writesVault,
  });
  // T3: a per-unit failure fails the whole outcome. Throwing here, before
  // the commit point, keeps it queued and out of `processedBattleIds`
  // with no state, pilot or finance side effects (D-5 ordering below);
  // the processor's catch emits the critical event.
  if (errors.length > 0) {
    throw new Error(errors.join('; '));
  }
  // D-5 remediation (2026-06-09 audit): pilot patches are NOT committed
  // here. Every step that can throw (contract delta, prestige) must run
  // first — the roster-store commit happens at the very end of this
  // function so a partial failure leaves zero side effects and the
  // outcome retained in the retry queue can be re-applied safely. The
  // matchId dedup against processedBattleIds (above) stays the
  // apply-once guard; this ordering makes it sound.
  const battleRecordPilotIds = [...battleRecords.keys()];
  const contractDelta = applyContractDelta(campaign, missions, outcome);
  const updatedContract = contractDelta?.contract ?? null;
  const remainingQueue = (campaign.pendingBattleOutcomes ?? []).filter(
    (o) => o.matchId !== outcome.matchId,
  );
  // `appliedOn` is the campaign's own time for this outcome (the in-game
  // date it is applied on). `capturedAt` is a wall-clock instant and is not
  // a campaign date, so nothing downstream compares it with one.
  // T1: the manifest moves onto the applied record, so later readers of
  // `recentlyAppliedOutcomes` (repair queue) map deltas the same way.
  const appliedRecord: IAppliedCombatOutcome = withAppliedOn(
    { ...outcome, unitManifest: plan.appliedManifest },
    campaign.currentDate,
  );
  const recentlyApplied: readonly IAppliedCombatOutcome[] = [
    ...(campaign.recentlyAppliedOutcomes ?? []),
    appliedRecord,
  ];
  const { [outcome.matchId]: _appliedManifest, ...pendingManifests } =
    campaign.battleUnitManifests ?? {};
  const pendingFulfilled = campaign.pendingFulfilledContractIds ?? [];
  const processedFulfilled = campaign.processedFulfilledContractIds ?? [];
  const terminalContract = contractDelta?.flippedToTerminal
    ? contractDelta.contract
    : null;
  // Per `add-campaign-refit-and-prestige` design D7: the prestige-update
  // step runs when a battle outcome is applied, so per-unit prestige
  // tracks combat results deterministically. The post-battle processor's
  // matchId de-dup (above) guarantees this never double-applies.
  const updatedPrestige: readonly IUnitPrestige[] = applyOutcomePrestige(
    outcome,
    campaign.unitPrestige ?? [],
    nowIso,
    plan.appliedManifest,
  );
  const contractClosure = terminalContract
    ? applyContractClosure(campaign, terminalContract, nowIso)
    : null;
  const updatedCampaign: ICampaignWithBattleState & {
    readonly recentlyAppliedOutcomes: readonly IAppliedCombatOutcome[];
    readonly pendingFulfilledContractIds: readonly string[];
    readonly processedFulfilledContractIds: readonly string[];
  } = {
    ...campaign,
    missions,
    finances: contractClosure
      ? {
          ...campaign.finances,
          balance: contractClosure.balance,
          transactions: contractClosure.transactions,
        }
      : campaign.finances,
    pendingBattleOutcomes: remainingQueue,
    processedBattleIds: [...processed, outcome.matchId],
    unitCombatStates: unitStates,
    unitPrestige: updatedPrestige,
    recentlyAppliedOutcomes: recentlyApplied,
    ...unapplied.campaignFields,
    ...(campaign.battleUnitManifests === undefined
      ? {}
      : { battleUnitManifests: pendingManifests }),
    pendingFulfilledContractIds: pendingFulfilled,
    processedFulfilledContractIds: terminalContract
      ? [...processedFulfilled, terminalContract.id]
      : processedFulfilled,
    updatedAt: nowIso,
  };
  const events: IDayEvent[] = [
    {
      type: 'post_battle_applied',
      description: `Battle ${outcome.matchId} resolved: ${pilotsUpdated.length} pilot(s), ${unitsUpdated.length} unit(s) updated`,
      severity: 'info',
      data: {
        matchId: outcome.matchId,
        contractId: outcome.contractId,
        pilotsUpdated,
        unitsUpdated,
        contractUpdated: updatedContract?.id ?? null,
        skippedNonFiniteLocations,
        // Saved once the day stands (persistDayAwardGrants).
        battleRecordPilotIds,
      },
    },
  ];
  if (contractDelta?.flippedToTerminal) {
    events.push({
      type: 'contract_fulfilled',
      description: `Contract ${contractDelta.contract.id} fulfilled (${contractDelta.contract.status})`,
      severity: 'info',
      data: {
        contractId: contractDelta.contract.id,
        newStatus: contractDelta.contract.status,
        previousStatus: contractDelta.previousStatus,
        matchId: outcome.matchId,
      },
    });
    events.push({
      type: 'contract_payment',
      description: contractClosure!.event.description,
      severity: contractClosure!.event.severity,
      data: contractClosure!.event.data,
    });
  }
  // --- Commit point (D-5) ---------------------------------------------
  // Every throwing computation is complete. The side effects below are
  // non-throwing by contract: the fulfillment bus isolates listener
  // errors, and the roster patch commit is a plain zustand state write.
  // Committing here means a throw anywhere above leaves the roster (and
  // the campaign) untouched while the outcome stays queued for retry —
  // the apply is all-or-nothing from the caller's perspective.
  if (contractDelta?.flippedToTerminal) {
    publishContractFulfilled({
      contractId: contractDelta.contract.id,
      newStatus: contractDelta.contract.status,
      matchId: outcome.matchId,
      playerWon: playerWon(outcome),
      publishedAt: nowIso,
    });
  }
  if (pilotPatches.size > 0) {
    useCampaignRosterStore.getState().applyPilotPatches(pilotPatches);
  }
  // The vault's career records, with the roster patch above.
  commitBattleRecords(battleRecords);
  // The awards this battle earned, evaluated on the tallies just committed
  // (P3(b): only the categories a battle can move), for the roster pilots
  // who fought it (`pilotsUpdated`); the rest wait for the monthly run. A
  // co-op guest grants nothing; its pilots earn through the host's apply
  // (P4(a)).
  const awards = writesVault
    ? grantAutoAwards(
        updatedCampaign,
        outcome.scenarioId ? 'post_scenario' : 'post_mission',
        pilotsUpdated,
      )
    : null;
  if (awards) events.push(...awards.events);
  // R3: an unattributed player delta is written to no unit; it is
  // flagged above and its delta quarantined outside the payload.
  quarantineUnappliedDeltas(campaign.id, unapplied.records);
  return {
    battleRecordPilotIds,
    awardPilotIds: awards?.pilotIds ?? [],
    campaign: updatedCampaign,
    summary: {
      matchId: outcome.matchId,
      pilotsUpdated,
      unitsUpdated,
      contractUpdated: updatedContract?.id ?? null,
      skippedDuplicate: false,
      errors,
      skippedNonFiniteLocations,
    },
    events,
  };
}
export function applyPostBattle(
  outcome: ICombatOutcome,
  campaign: ICampaignWithBattleState,
): {
  campaign: ICampaignWithBattleState;
  summary: IPostBattleApplied;
  events: IDayEvent[];
} {
  const result = applyOutcome(campaign, outcome);
  // Outside the day pipeline nothing persists the vault later: save the
  // records and grants now. Safe even if the campaign save then fails,
  // because a re-apply finds the matchId already recorded and the award held.
  persistPilotAwards([...result.battleRecordPilotIds, ...result.awardPilotIds]);
  return {
    campaign: result.campaign,
    summary: result.summary,
    events: result.events,
  };
}

function battleApplicationErrorEvent(
  outcome: ICombatOutcome,
  error: string,
): IDayEvent {
  return {
    type: 'post_battle_apply_failed',
    description: `Battle ${outcome.matchId} application reported errors: ${error}`,
    severity: 'critical',
    data: { matchId: outcome.matchId, contractId: outcome.contractId, error },
  };
}

export const postBattleProcessor: IDayProcessor = {
  id: 'post-battle',
  phase: DayPhase.MISSIONS - 50,
  displayName: 'Post-Battle Processing',
  process(campaign: ICampaign, date: Date): IDayProcessorResult {
    const queue =
      (campaign as ICampaignWithBattleState).pendingBattleOutcomes ?? [];
    // T1: manifests of battles that never produced an outcome age out on
    // the campaign calendar (the same window as retained outcomes).
    const extended: ICampaignWithBattleState = withPrunedBattleUnitManifests(
      campaign,
      queue,
      date,
    );
    if (queue.length === 0) {
      return { events: [], campaign: extended };
    }
    let working: ICampaignWithBattleState = extended;
    const events: IDayEvent[] = [];
    for (const outcome of queue) {
      try {
        const result = applyOutcome(working, outcome);
        working = result.campaign;
        events.push(...result.events);
        if (result.summary.errors.length > 0) {
          events.push(
            battleApplicationErrorEvent(
              outcome,
              result.summary.errors.join('; '),
            ),
          );
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        logger.error(
          `[postBattleProcessor] Failed to apply outcome ${outcome.matchId}; keeping in queue for retry:`,
          err,
        );
        events.push(battleApplicationErrorEvent(outcome, message));
      }
    }
    return { events, campaign: working };
  },
};
export function registerPostBattleProcessor(): void {
  getDayPipeline().register(postBattleProcessor);
}
