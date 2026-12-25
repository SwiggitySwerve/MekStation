import type { IDayEvent } from '@/lib/campaign/dayPipeline';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import { reconcileCoopOutcomeForCampaign } from '@/lib/campaign/coop/reconcileCoopOutcome';
import { loadPilotVaultFor } from '@/lib/campaign/processors/pilotVaultReadiness';
import { applyPostBattle } from '@/lib/campaign/processors/postBattleProcessor';
import { isStorageFull, writeIfRoom } from '@/stores/utils/clientSafeStorage';

import type {
  CampaignSet,
  CampaignStore,
  MaybePromise,
} from './useCampaignStore.types';

import { applyOrTakeBack, openBeforeApply } from './campaignApplyKeeping';
import {
  isOutcomeApplied,
  mergeBattleOutcomeState,
} from './campaignBattleOutcomeState';
import { emitBattleActivityEntries } from './campaignDayActivity';
import { campaignDayStores } from './campaignDayStores';
import { syncCampaignPilotRecords } from './campaignPilotRecords';
import { isResultOnServer, sendResultToServer } from './campaignResultKeeping';
import { lacksStoredResult } from './campaignStorageFull';
import { isPromiseLike } from './maybePromise';
import { announceAwardGrants } from './useAwardNoticeStore';
import { useCampaignRosterStore } from './useCampaignRosterStore';
import { emitPendingOutcomeAddedEvent } from './useCampaignStore.persistence';

type GetCampaignStore = () => CampaignStore;
type SetCampaignStore = CampaignSet;

/**
 * Per `add-campaign-combat-loop` D7: an outcome is "campaign-linked"
 * when its originating session carried campaign linkage — i.e. the
 * `ICombatOutcome` records a `contractId` and/or `scenarioId`. A
 * standalone skirmish leaves both null and is ignored by the automatic
 * enqueue trigger.
 */
export function isCampaignLinkedOutcome(outcome: ICombatOutcome): boolean {
  const hasContract =
    typeof outcome.contractId === 'string' &&
    outcome.contractId.trim().length > 0;
  const hasScenario =
    typeof outcome.scenarioId === 'string' &&
    outcome.scenarioId.trim().length > 0;
  return hasContract || hasScenario;
}

/** Queues a result in the store, in one write with the campaign that holds it. */
function queueOutcome(
  get: GetCampaignStore,
  set: SetCampaignStore,
  outcome: ICombatOutcome,
): void {
  const { campaign, pendingBattleOutcomes } = get();
  const nextPending = [...pendingBattleOutcomes, outcome];
  set({
    pendingBattleOutcomes: nextPending,
    campaign: campaign
      ? { ...campaign, pendingBattleOutcomes: nextPending }
      : null,
  });
}

/**
 * A result that did not fit goes to the server at once. It counts once: it is
 * queued again only in a campaign that neither holds nor has applied it.
 */
function keepOnServer(
  get: GetCampaignStore,
  set: SetCampaignStore,
  outcome: ICombatOutcome,
): void {
  const { matchId } = outcome;
  const isApplied = () => isOutcomeApplied(get(), get().campaign, matchId);
  const queueAgain = (): void => {
    if (isApplied() || get().reviewReady(matchId)) return;
    writeIfRoom(() => queueOutcome(get, set, outcome));
  };
  sendResultToServer(outcome, queueAgain, isApplied);
}

/**
 * Queue a battle result for the next day. When it does not fit in the browser
 * storage it is queued in this page and sent to the server, and the call
 * throws, so the battle keeps its result and offers it again; it is taken once
 * the browser has stored it or the server has confirmed it. A co-op host
 * shares the battle all the same: a later write may store it unnoticed, and the
 * server takes each battle once (CampaignMatchHostOutcomeInbox).
 */
export function enqueueCampaignOutcome(
  get: GetCampaignStore,
  set: SetCampaignStore,
  outcome: ICombatOutcome,
): void {
  const { campaign, pendingBattleOutcomes } = get();
  if (pendingBattleOutcomes.some((o) => o.matchId === outcome.matchId)) {
    if (isResultOnServer(outcome.matchId) || !lacksStoredResult(get())) return;
    try {
      // Offered again after it did not fit: any write stores the queue.
      set({});
    } catch (error) {
      if (isStorageFull(error)) keepOnServer(get, set, outcome);
      throw error;
    }
    return;
  }
  if (isOutcomeApplied(get(), campaign, outcome.matchId)) return;
  let refused: unknown;
  try {
    queueOutcome(get, set, outcome);
  } catch (error) {
    if (!isStorageFull(error)) throw error;
    keepOnServer(get, set, outcome);
    refused = error;
  }
  emitPendingOutcomeAddedEvent(
    campaign,
    outcome,
    pendingBattleOutcomes.length + 1,
  );
  // D-4 remediation (2026-06-09 audit): a co-op HOST campaign reconciles
  // the battle's campaign-facing consequences (salvage, roster changes)
  // into the shared CO1 event log the moment the outcome lands — this is
  // the production caller `reconcileCoopBattle` shipped without. Runs
  // AFTER the dedup guards above so a re-published matchId can never
  // double-reconcile. Fire-and-forget: the gate never throws, and it
  // resolves null for single-player campaigns, guest mirrors, or when no
  // live CampaignMatchHost is registered for this campaign.
  void reconcileCoopOutcomeForCampaign(
    campaign,
    outcome,
    buildRosterDesignations(),
  );
  if (refused) throw refused;
}

/**
 * Unit id -> display name lookup for the reconciliation's
 * `RosterUnitChanged` events. Read off the roster store (the campaign's
 * unit-name source of truth); `deriveCoopBattleConsequences` falls back
 * to the raw unit id for any unit missing here.
 */
function buildRosterDesignations(): Record<string, string> {
  const units = useCampaignRosterStore.getState().units;
  return Object.fromEntries(units.map((u) => [u.unitId, u.unitName]));
}

export function markCampaignBattleReviewed(
  get: GetCampaignStore,
  set: SetCampaignStore,
  matchId: string,
): void {
  if (!matchId) return;
  const { campaign } = get();
  const ledgers = mergeBattleOutcomeState(campaign, get());
  const reviewedBattleIds = {
    ...ledgers.reviewedBattleIds,
    [matchId]: Date.now(),
  };
  const nextPending = ledgers.pendingBattleOutcomes.filter(
    (o) => o.matchId !== matchId,
  );
  // Reviewing is acknowledgement, not evidence that battle effects ran.
  const nextProcessed = ledgers.processedBattleIds;
  const nextLedgers = {
    pendingBattleOutcomes: nextPending,
    processedBattleIds: nextProcessed,
    reviewedBattleIds,
  };
  const nextErrors = { ...get().outcomeApplyErrors };
  delete nextErrors[matchId];
  const nextCampaign = campaign ? { ...campaign, ...nextLedgers } : null;
  set({
    ...nextLedgers,
    campaign: nextCampaign,
    outcomeApplyErrors: nextErrors,
  });
}

/**
 * Re-apply a queued outcome, which then stands in this browser or on the
 * server, or changes nothing (applyOrTakeBack). When it needs the pilot vault and the vault never
 * loaded, the vault loads first (loadPilotVaultFor); a load that fails leaves
 * the outcome queued with its error.
 */
export function retryCampaignOutcomeApplication(
  get: GetCampaignStore,
  set: SetCampaignStore,
  matchId: string,
): MaybePromise<boolean> {
  const opening = matchId ? openBeforeApply() : null;
  if (opening) return opening.then(() => loadVaultAndRetry(get, set, matchId));
  return loadVaultAndRetry(get, set, matchId);
}

function loadVaultAndRetry(
  get: GetCampaignStore,
  set: SetCampaignStore,
  matchId: string,
): MaybePromise<boolean> {
  const { campaign, pendingBattleOutcomes } = get();
  const outcome = pendingBattleOutcomes.find((o) => o.matchId === matchId);
  const vaultLoad =
    campaign && outcome
      ? loadPilotVaultFor(campaign, [outcome], campaignDayStores)
      : null;
  return vaultLoad
    ? vaultLoad.then(() => retryLoadedOutcome(get, set, matchId))
    : retryLoadedOutcome(get, set, matchId);
}

function retryLoadedOutcome(
  get: GetCampaignStore,
  set: SetCampaignStore,
  matchId: string,
): MaybePromise<boolean> {
  if (!matchId) return false;
  const { campaign, pendingBattleOutcomes, outcomeApplyErrors } = get();
  if (!campaign) return false;
  if (isOutcomeApplied(get(), campaign, matchId)) return false;
  const outcome = pendingBattleOutcomes.find((o) => o.matchId === matchId);
  if (!outcome) return false;

  let events: readonly IDayEvent[] = [];
  const settle = (failure: string | null): boolean => {
    if (failure === null) {
      void syncCampaignPilotRecords();
      announceAwardGrants(events);
      return true;
    }
    writeIfRoom(() =>
      set({
        outcomeApplyErrors: {
          ...get().outcomeApplyErrors,
          [matchId]: failure,
        },
      }),
    );
    return false;
  };
  try {
    const failure = applyOrTakeBack(
      set,
      get,
      campaign,
      matchId,
      (write, stores) => {
        const result = applyPostBattle(
          outcome,
          {
            ...campaign,
            ...mergeBattleOutcomeState(campaign, get()),
          },
          stores,
        );
        events = result.events;
        const remaining = pendingBattleOutcomes.filter(
          (o) => o.matchId !== matchId,
        );
        const nextErrors: Record<string, string> = {};
        for (const [key, value] of Object.entries(outcomeApplyErrors)) {
          if (key !== matchId) nextErrors[key] = value;
        }
        write(() =>
          set({
            campaign: result.campaign,
            pendingBattleOutcomes: remaining,
            processedBattleIds: mergeBattleOutcomeState(result.campaign, get())
              .processedBattleIds,
            outcomeApplyErrors: nextErrors,
          }),
        );
        write(() =>
          emitBattleActivityEntries(
            get().appendActivityLogEntry,
            result.campaign,
            result.events,
          ),
        );
        write(() => get().saveCampaign());
      },
    );
    return isPromiseLike(failure) ? failure.then(settle) : settle(failure);
  } catch (err) {
    return settle(err instanceof Error ? err.message : String(err));
  }
}
