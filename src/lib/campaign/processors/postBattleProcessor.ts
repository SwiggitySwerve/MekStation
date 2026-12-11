import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IUnitPrestige } from '@/types/campaign/Prestige';
import type { IUnitCombatState } from '@/types/campaign/UnitCombatState';
import type {
  IAppliedCombatOutcome,
  ICombatOutcome,
} from '@/types/combat/CombatOutcome';
import type { IPilotBattleRecord } from '@/types/pilot';

import { buildPilotLookup } from '@/lib/campaign/utils/pilotLookup';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { usePilotStore } from '@/stores/usePilotStore';
import { logger } from '@/utils/logger';

import type { IDayProcessor, IDayProcessorResult } from '../dayPipeline';

import { withAppliedOn } from '../appliedOutcomes';
import {
  planOutcomeUnitWrites,
  withPrunedBattleUnitManifests,
  type IOutcomeUnitWritePlan,
} from '../battleUnitManifest';
import { publishContractFulfilled } from '../contractFulfillmentBus';
import { getDayPipeline } from '../dayPipeline';
import { DayPhase, type IDayEvent } from '../dayPipeline';
import { applyOutcomePrestige } from '../prestige/applyOutcomePrestige';
import {
  quarantineUnappliedDeltas,
  unappliedDeltaEffects,
} from '../quarantineUnappliedDeltas';
import { persistPilotAwards } from './autoAwardsProcessor';
import { applyContractClosure } from './contractClosure';
import {
  buildBattleRecord,
  commitBattleRecords,
} from './postBattleProcessor.battleRecords';
import {
  applyContractDelta,
  applyPilotDelta,
  applyUnitDelta,
  isLostOnField,
  playerWon,
  recordSkippedLocation,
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

interface IOutcomeDeltaApplicationContext {
  readonly campaign: ICampaignWithBattleState;
  readonly outcome: ICombatOutcome;
  readonly plan: IOutcomeUnitWritePlan;
  readonly wonByPlayer: boolean;
  readonly unitStates: Record<string, IUnitCombatState>;
  readonly nowIso: string;
  /** False on a co-op guest mirror, which must not write host pilots' records. */
  readonly writesVault: boolean;
}

interface IOutcomeDeltaApplicationResult {
  readonly pilotPatches: Map<string, Partial<ICampaignRosterEntry>>;
  readonly battleRecords: Map<string, IPilotBattleRecord>;
  readonly pilotsUpdated: string[];
  readonly unitsUpdated: string[];
  readonly errors: string[];
  readonly skippedNonFiniteLocations: ISkippedNonFiniteUnitLocation[];
}

function applyOutcomeDeltas({
  campaign,
  outcome,
  plan,
  wonByPlayer,
  unitStates,
  nowIso,
  writesVault,
}: IOutcomeDeltaApplicationContext): IOutcomeDeltaApplicationResult {
  const rosterEntries = useCampaignRosterStore.getState().pilots;
  const vault = usePilotStore.getState().pilots;
  const pilotsByPilotId = buildPilotLookup(vault);
  const entriesByPilotId = new Map(rosterEntries.map((e) => [e.pilotId, e]));
  // D-8 remediation (2026-06-09 audit): kill attribution comes from the
  // after-action report's per-unit rows so campaignKills can increment.
  const reportUnitsById = new Map(
    outcome.report.units.map((u) => [u.unitId, u]),
  );
  const pilotPatches = new Map<string, Partial<ICampaignRosterEntry>>();
  const battleRecords = new Map<string, IPilotBattleRecord>();
  const pilotsUpdated: string[] = [];
  const unitsUpdated: string[] = [];
  const errors: string[] = [...plan.errors];
  const skippedNonFiniteLocations: ISkippedNonFiniteUnitLocation[] = [];
  const rosterUnitIdOf = new Map(
    plan.writes.map((write) => [write.delta, write.rosterUnitId]),
  );

  for (const delta of outcome.unitDeltas) {
    // Design D9 (`add-campaign-fast-forward-api`, `campaign-combat-loop`
    // ADDED requirement "Engine-Derived Outcome Pilot Attribution"):
    // prefer the delta's pilot linkage (the session unit's vault
    // `pilotRef`) over the session-scoped `unitId` when resolving roster
    // entries and vault pilots — `unitId` is a composite
    // (`${side}-${slot}-${unitRef}`) and was never actually a pilot id;
    // it only "worked" when a fixture rigged `unitId === pilotId`.
    // Falling back to `unitId` when `pilotRef` is absent (persisted
    // outcomes, hand-built fixtures predating this field) keeps every
    // existing linkage-free outcome resolving byte-for-byte as before.
    // Kill attribution (`reportUnitsById`) stays keyed on `unitId` —
    // after-action report rows are session-scoped and already
    // consistent on that key.
    const resolvedPilotId = delta.pilotRef ?? delta.unitId;
    const entry = entriesByPilotId.get(resolvedPilotId) ?? null;
    const pilot = pilotsByPilotId.get(resolvedPilotId) ?? null;
    const pilotResult = applyPilotDelta({
      campaign,
      pilotId: resolvedPilotId,
      delta,
      outcomeWonByPlayer: wonByPlayer,
      entry,
      pilot,
      killCount: reportUnitsById.get(delta.unitId)?.kills ?? 0,
    });
    if (pilotResult) {
      pilotPatches.set(resolvedPilotId, pilotResult.patch);
      pilotsUpdated.push(resolvedPilotId);
      // The career record goes with the roster patch that moves this pilot's
      // per-campaign counters: one owner of outcome application (RULES.md).
      if (pilot && writesVault) {
        battleRecords.set(
          resolvedPilotId,
          buildBattleRecord(
            campaign,
            outcome,
            delta,
            reportUnitsById.get(delta.unitId),
          ),
        );
      }
    }
    // T1: campaign unit state is keyed by the ROSTER unit the write plan
    // (`planOutcomeUnitWrites`) attributes. Opponent, not-on-roster and
    // unattributed units are not written.
    const rosterUnitId = rosterUnitIdOf.get(delta);
    if (rosterUnitId === undefined) continue;
    try {
      const next = applyUnitDelta(
        unitStates[rosterUnitId],
        { ...delta, unitId: rosterUnitId },
        outcome.matchId,
        nowIso,
        isLostOnField(outcome, delta, wonByPlayer),
        recordSkippedLocation(
          skippedNonFiniteLocations,
          rosterUnitId,
          outcome.matchId,
        ),
      );
      unitStates[rosterUnitId] = next;
      unitsUpdated.push(rosterUnitId);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      errors.push(`unit ${delta.unitId}: ${message}`);
      logger.error(
        `[postBattleProcessor] Failed to apply unit delta for ${delta.unitId}:`,
        err,
      );
    }
  }

  return {
    pilotPatches,
    battleRecords,
    pilotsUpdated,
    unitsUpdated,
    errors,
    skippedNonFiniteLocations,
  };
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
} {
  const processed = campaign.processedBattleIds ?? [];
  if (processed.includes(outcome.matchId)) {
    return {
      battleRecordPilotIds: [],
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
    // 2.3.68 W2.3: a guest mirror cannot save, and the pilots are the host's.
    writesVault: campaign.coopSession?.mode !== 'guest',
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
  // R3: an unattributed player delta is written to no unit; it is
  // flagged above and its delta quarantined outside the payload.
  quarantineUnappliedDeltas(campaign.id, unapplied.records);
  return {
    battleRecordPilotIds,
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
  // records now. Safe even if the campaign save then fails, because a
  // re-apply finds the matchId already recorded.
  persistPilotAwards(result.battleRecordPilotIds);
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
