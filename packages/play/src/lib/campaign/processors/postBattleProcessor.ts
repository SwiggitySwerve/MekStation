import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import { logger } from '@/utils/logger';

import type { ICampaignDayStores } from '../campaignDayStores';
import type { IDayProcessor, IDayProcessorResult } from '../dayPipeline';

import { withPrunedBattleUnitManifests } from '../battleUnitManifest';
import { publishContractFulfilled } from '../contractFulfillmentBus';
import { getDayPipeline } from '../dayPipeline';
import { DayPhase, type IDayEvent } from '../dayPipeline';
import { grantAutoAwards, persistPilotAwards } from './autoAwardsProcessor';
import {
  outcomesAwaitPilotVault,
  PILOT_VAULT_NOT_LOADED,
  writesPilotVault,
} from './pilotVaultReadiness';
import {
  isBattleOutcomeApplied,
  planBattleOutcome,
  type ICampaignWithBattleState,
  type IPostBattleApplied,
} from './planBattleOutcome';
import { commitBattleRecords } from './postBattleProcessor.battleRecords';
export type { ISkippedNonFiniteUnitLocation } from './postBattleProcessor.helpers';
export type {
  ICampaignWithBattleState,
  IPostBattleApplied,
  IPostBattleCampaignExtensions,
} from './planBattleOutcome';

/**
 * The browser apply of one outcome: plan it with the pure core against the
 * live roster and vault stores, then commit the plan's patches, records and
 * effects. The plan throws before anything is committed, so a failure leaves
 * the stores untouched and the outcome queued (D-5).
 */
function applyOutcome(
  campaign: ICampaignWithBattleState,
  outcome: ICombatOutcome,
  stores: ICampaignDayStores,
): {
  campaign: ICampaignWithBattleState;
  summary: IPostBattleApplied;
  events: IDayEvent[];
  /** The vault pilots this battle has a record for. */
  battleRecordPilotIds: readonly string[];
  /** The vault pilots this battle granted an award to. */
  awardPilotIds: readonly string[];
} {
  // F1: refused while the vault never loaded, before anything is computed; the
  // outcome stays queued (each caller's catch reports it) and the entry points
  // load the vault first (loadPilotVaultFor). An already-applied outcome is
  // skipped by the plan without reading the vault.
  if (
    !isBattleOutcomeApplied(campaign, outcome.matchId) &&
    outcomesAwaitPilotVault(campaign, [outcome], stores)
  ) {
    throw new Error(PILOT_VAULT_NOT_LOADED);
  }
  const plan = planBattleOutcome({
    campaign,
    outcome,
    roster: stores.roster.getState().pilots,
    pilots: stores.vault.getState().pilots,
    nowIso: new Date().toISOString(),
    writesVault: writesPilotVault(campaign),
  });
  if (plan.summary.skippedDuplicate) {
    return {
      battleRecordPilotIds: [],
      awardPilotIds: [],
      campaign: plan.campaign,
      summary: plan.summary,
      events: plan.events,
    };
  }
  // --- Commit point (D-5) ---------------------------------------------
  // Every throwing computation is complete. The side effects below are
  // non-throwing by contract: the fulfillment bus isolates listener
  // errors, and the roster patch commit is a plain zustand state write.
  const { effects } = plan;
  const events = [...plan.events];
  if (effects.contractFulfilled) {
    publishContractFulfilled(effects.contractFulfilled);
  }
  if (plan.pilotPatches.size > 0) {
    stores.roster.getState().applyPilotPatches(plan.pilotPatches);
  }
  // The vault's career records, with the roster patch above.
  commitBattleRecords(plan.battleRecords, stores);
  // The awards this battle earned, evaluated on the tallies just committed
  // (P3(b): only the categories a battle can move), for the roster pilots
  // who fought it; the rest wait for the monthly run.
  const awards = effects.awards
    ? grantAutoAwards(
        plan.campaign,
        effects.awards.trigger,
        stores,
        effects.awards.pilotIds,
      )
    : null;
  if (awards) events.push(...awards.events);
  // R3: an unattributed player delta is written to no unit; it is
  // flagged on the campaign and its delta quarantined outside the payload.
  stores.quarantineUnappliedDeltas(campaign.id, effects.quarantineRecords);
  return {
    battleRecordPilotIds: [...plan.battleRecords.keys()],
    awardPilotIds: awards?.pilotIds ?? [],
    campaign: plan.campaign,
    summary: plan.summary,
    events,
  };
}
export function applyPostBattle(
  outcome: ICombatOutcome,
  campaign: ICampaignWithBattleState,
  stores: ICampaignDayStores,
): {
  campaign: ICampaignWithBattleState;
  summary: IPostBattleApplied;
  events: IDayEvent[];
} {
  const result = applyOutcome(campaign, outcome, stores);
  // Outside the day pipeline nothing persists the vault later: save the
  // records and grants now. Safe even if the campaign save then fails,
  // because a re-apply finds the matchId already recorded and the award held.
  persistPilotAwards(
    [...result.battleRecordPilotIds, ...result.awardPilotIds],
    stores,
  );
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

export function createPostBattleProcessor(
  stores: ICampaignDayStores,
): IDayProcessor {
  return {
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
          const result = applyOutcome(working, outcome, stores);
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
}
export function registerPostBattleProcessor(stores: ICampaignDayStores): void {
  getDayPipeline().register(createPostBattleProcessor(stores));
}
