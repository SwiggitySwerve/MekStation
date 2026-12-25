/**
 * Applies one battle outcome outside the day advance so that it either stands,
 * in this browser or on the server, or changes nothing.
 */
import type { ICampaignDayStores } from '@/lib/campaign/campaignDayStores';
import type { ICampaign } from '@/types/campaign/Campaign';

import { hasRoomFor, writeIfRoom } from '@/stores/utils/clientSafeStorage';

import type {
  CampaignGet,
  CampaignSet,
  MaybePromise,
} from './useCampaignStore.types';

import { campaignDayStores } from './campaignDayStores';
import {
  openCampaignFromServer,
  RESULT_ROOM,
  saveOpenCampaign,
} from './campaignResultKeeping';
import {
  outcomeNotApplied,
  toastOutcomeOnServerOnly,
} from './campaignStorageFull';
import {
  captureDayAdvanceSnapshot,
  recordPipelineWrites,
  recordStoredCampaign,
  rollbackDayAdvance,
} from './dayAdvanceSnapshot';

/**
 * A page without room in the browser storage may show an older campaign than
 * the server has, and the server is where the outcome will be kept: open that
 * one first. Null when there is nothing to wait for.
 */
export function openBeforeApply(): Promise<unknown> | null {
  return hasRoomFor(RESULT_ROOM) ? null : openCampaignFromServer();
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
  if (stored) return null;
  recordPipelineWrites(snapshot, get().campaign?.missions ?? new Map());
  recordStoredCampaign(snapshot, get().campaign);
  return saveOpenCampaign().then((saved) => {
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
  });
}
