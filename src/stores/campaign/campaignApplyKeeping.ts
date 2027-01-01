/**
 * Applies one battle outcome outside the day advance so that it either stands,
 * in this browser or on the server, or changes nothing.
 */
import type { ICampaignDayStores } from '@/lib/campaign/campaignDayStores';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import { dayAdvanceRefusal } from '@/lib/campaign/dayAdvanceRefusal';
import { loadPilotVaultFor } from '@/lib/campaign/processors/pilotVaultReadiness';
import { hasRoomFor, writeIfRoom } from '@/stores/utils/clientSafeStorage';

import type {
  CampaignGet,
  CampaignSet,
  MaybePromise,
} from './useCampaignStore.types';

import { campaignDayStores } from './campaignDayStores';
import { reportsRefusedWrites } from './campaignOnlyHere';
import {
  openCampaignFromServer,
  RESULT_ROOM,
  saveOpenCampaign,
} from './campaignResultKeeping';
import {
  outcomeNotApplied,
  toastOutcomeOnServerOnly,
} from './campaignStorageFull';
import { getCampaignStoreForRoster } from './campaignStoreAccessor';
import { whileOpen } from './campaignVisit';
import {
  captureDayAdvanceSnapshot,
  recordPipelineWrites,
  recordStoredCampaign,
  rollbackDayAdvance,
} from './dayAdvanceSnapshot';
import { useCampaignPersistenceStore } from './useCampaignPersistenceStore';

/**
 * A page that has only the browser's copy, such as a review page opened by its
 * own address, or that has no room to store one, may show an older campaign
 * than the server has: open that one first. Null when there is nothing to wait
 * for. Without an answer the outcome is applied to the campaign on the page.
 */
function openBeforeApply(): Promise<unknown> | null {
  const state = getCampaignStoreForRoster()?.getState();
  const isStoredCopy =
    !!state?.campaign && state.rehydratedCampaignId === state.campaign.id;
  return isStoredCopy || !hasRoomFor(RESULT_ROOM)
    ? openCampaignFromServer()
    : null;
}

/** The server copy is read first because it can change which outcome is
 * waiting. Keep the synchronous path when neither read is needed. */
export function applyWhenReady<T>(
  get: CampaignGet,
  waiting: () => ICombatOutcome | undefined,
  apply: () => MaybePromise<T>,
  left: T,
): MaybePromise<T> {
  const here = whileOpen();
  const loadVault = (): MaybePromise<T> => {
    if (!here()) return left;
    const { campaign } = get();
    const outcome = waiting();
    const load =
      campaign && outcome
        ? loadPilotVaultFor(campaign, [outcome], campaignDayStores)
        : null;
    return load ? load.then(() => (here() ? apply() : left)) : apply();
  };
  const opening = openBeforeApply();
  return opening ? opening.then(loadVault) : loadVault();
}

/**
 * Run `apply`, whose store writes go through `write` and `stores`. When one of
 * them does not fit in the browser storage the campaign is saved on the server
 * at once; when that fails too, everything is put back. Returns why the outcome
 * does not stand, or null. An error `apply` throws is passed on.
 */
export function applyOrTakeBack(
  set: CampaignSet,
  get: CampaignGet,
  campaign: ICampaign,
  matchId: string,
  apply: (write: (run: () => void) => void, stores: ICampaignDayStores) => void,
): MaybePromise<string | null> {
  // A failed day would undo the battle's campaign changes but leave its pilot awards.
  const refusal = dayAdvanceRefusal(get().dayAdvanceInFlight);
  if (refusal) return refusal;
  const snapshot = captureDayAdvanceSnapshot(get, campaign);
  let stored = true;
  const write = (run: () => void): void => {
    if (!writeIfRoom(run)) stored = false;
  };
  const { roster } = campaignDayStores;
  apply(write, {
    ...campaignDayStores,
    roster: {
      getState: () => {
        const state = roster.getState();
        return {
          ...state,
          applyPilotPatches: (patches) =>
            write(() => state.applyPilotPatches(patches)),
        };
      },
    },
  });
  if (stored) {
    // The browser has it; the server gets it now and not with the next edit.
    // A co-op campaign was saved with the change itself.
    if (!campaign.coopSession) {
      const { dirty, markDirty, saveCampaign } =
        useCampaignPersistenceStore.getState();
      if (!dirty) markDirty();
      void saveCampaign();
    }
    return null;
  }
  recordPipelineWrites(snapshot, get().campaign?.missions ?? new Map());
  recordStoredCampaign(snapshot, get().campaign);
  // Its caller shows the reason, or the toast below says where the outcome is.
  const reported = reportsRefusedWrites();
  const settle = (saved: Awaited<ReturnType<typeof saveOpenCampaign>>) => {
    if (
      typeof saved !== 'string' &&
      saved.record.body.processedBattleIds?.includes(matchId)
    ) {
      toastOutcomeOnServerOnly();
      return null;
    }
    const failure = rollbackDayAdvance(set, get, snapshot);
    if (failure)
      return `The outcome was not stored, and taking it back failed (${failure}). Reload the campaign before you go on.`;
    return outcomeNotApplied(
      typeof saved === 'string' ? saved : 'the campaign was replaced meanwhile',
    );
  };
  return saveOpenCampaign()
    .then(settle)
    .finally(() => reported());
}
