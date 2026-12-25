/** What the post-battle review page does with a battle's result. */
import type { StoreApi } from 'zustand';

import type { IDayEvent } from '@/lib/campaign/dayPipeline';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import { loadPilotVaultFor } from '@/lib/campaign/processors/pilotVaultReadiness';
import { applyPostBattle } from '@/lib/campaign/processors/postBattleProcessor';
import { writeIfRoom } from '@/stores/utils/clientSafeStorage';

import type { CampaignStore, MaybePromise } from './useCampaignStore.types';

import { applyOrTakeBack, openBeforeApply } from './campaignApplyKeeping';
import { isOutcomeApplied } from './campaignBattleOutcomeState';
import { emitBattleActivityEntries } from './campaignDayActivity';
import { campaignDayStores } from './campaignDayStores';
import { isPromiseLike } from './maybePromise';
import { announceAwardGrants } from './useAwardNoticeStore';

/** Why the outcome does not stand, or whether this call applied it. */
export type ReviewedApplyResult =
  | { readonly failure: string }
  | { readonly applied: boolean };

/**
 * The battle's result: waiting to be applied, or kept by the campaign since
 * it was. Null when neither has it.
 */
export function findOutcome(
  store: StoreApi<CampaignStore>,
  matchId: string,
): ICombatOutcome | null {
  if (!matchId) return null;
  const { campaign, getPendingOutcomes } = store.getState();
  return (
    [
      ...getPendingOutcomes(),
      ...(campaign?.recentlyAppliedOutcomes ?? []),
    ].find((one) => one.matchId === matchId) ?? null
  );
}

/**
 * Apply the outcome to the campaign and mark it reviewed. Uses the
 * processor's `applyPostBattle` so the same idempotency / status
 * mapping logic the day pipeline runs is exercised here too.
 * `markBattleReviewed` stamps the reviewed-at timestamp AND drains
 * the pending queue so the dashboard banner stops surfacing it.
 * Without room in the browser the server's campaign is opened first
 * (openBeforeApply). A pilot vault that never loaded loads first
 * (loadPilotVaultFor); if it fails, the apply is refused like any other.
 */
export function applyReviewedOutcome(
  store: StoreApi<CampaignStore>,
  outcome: ICombatOutcome,
): MaybePromise<ReviewedApplyResult> {
  const apply = () => applyNow(store, outcome);
  const loadVault = (): MaybePromise<ReviewedApplyResult> => {
    const { campaign } = store.getState();
    const load = campaign
      ? loadPilotVaultFor(campaign, [outcome], campaignDayStores)
      : null;
    return load ? load.then(apply) : apply();
  };
  const opening = openBeforeApply();
  return opening ? opening.then(loadVault) : loadVault();
}

function applyNow(
  store: StoreApi<CampaignStore>,
  outcome: ICombatOutcome,
): MaybePromise<ReviewedApplyResult> {
  const { matchId } = outcome;
  const state = store.getState();
  const { campaign } = state;
  if (!campaign) {
    // No campaign loaded: just mark it reviewed so the player isn't stuck. An
    // outcome is only queued against a loaded campaign.
    state.markBattleReviewed(matchId);
    return { applied: false };
  }
  if (isOutcomeApplied(state, campaign, matchId)) return { applied: false };
  let events: readonly IDayEvent[] = [];
  const settle = (failure: string | null): ReviewedApplyResult => {
    if (failure !== null) return { failure };
    announceAwardGrants(events);
    return { applied: true };
  };
  try {
    const failure = applyOrTakeBack(
      store.setState,
      store.getState,
      campaign,
      matchId,
      (write, stores) => {
        const result = applyPostBattle(outcome, campaign, stores);
        events = result.events;
        // The roster change has already updated the forces; keep those.
        const { forces: _before, ...settled } = result.campaign;
        write(() => {
          void state.updateCampaign(settled);
        });
        write(() =>
          emitBattleActivityEntries(
            state.appendActivityLogEntry,
            result.campaign,
            result.events,
          ),
        );
        write(() => state.markBattleReviewed(matchId));
      },
    );
    return isPromiseLike(failure) ? failure.then(settle) : settle(failure);
  } catch (err) {
    // T3: a failed apply commits nothing and leaves the outcome queued, so
    // record the error and offer the retry instead of reviewing it.
    const error = err instanceof Error ? err.message : String(err);
    writeIfRoom(() =>
      store.setState({
        outcomeApplyErrors: {
          ...store.getState().outcomeApplyErrors,
          [matchId]: error,
        },
      }),
    );
    return { failure: error };
  }
}
