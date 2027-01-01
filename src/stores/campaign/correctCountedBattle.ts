/**
 * Going back to an earlier save, from the browser. Correcting a battle that
 * has already counted: save, let
 * the server go back to the save before the battle, load that save and count
 * the corrected result. The rules are in
 * `packages/play/src/lib/campaign/battle/battleCorrection.ts`.
 */
import type {
  IBattleCorrection,
  ICorrectableBattlesResponse,
} from '@/types/campaign/BattleCorrection';
import type {
  ICampaignBackupInfo,
  ICampaignBackupResponse,
} from '@/types/campaign/CampaignBackup';

import { usePilotStore } from '@/stores/usePilotStore';
import { pilotAwardsSaved } from '@/stores/usePilotStore.api';
import { activityBelongsTo } from '@/types/campaign/ActivityLog';

import { syncCampaignPilotRecords } from './campaignPilotRecords';
import { isOpeningAnother, whileOpen } from './campaignVisit';
import { saveFirst } from './saveBeforeTrade';
import { settleQueuedBattles } from './settleQueuedBattles';
import {
  coopRecordAuthHeaders,
  useCampaignPersistenceStore,
} from './useCampaignPersistenceStore';
import { useCampaignStore as getCampaignStore } from './useCampaignStore';

const REQUEST_TIMEOUT_MS = 30_000;

/** Without a clear answer the server may have gone back already. */
const ANSWER_LOST =
  'The server gave no clear answer, so the campaign may have gone back already. Reload the page before you try again.';

async function request<T>(
  campaignId: string,
  route: 'battle-corrections' | 'shared-log',
  body?: unknown,
): Promise<T> {
  const { campaign } = getCampaignStore().getState();
  const response = await fetch(
    `/api/campaigns/${encodeURIComponent(campaignId)}/${route}`,
    {
      headers: {
        // While a co-op session is open the server knows its host by this.
        ...(campaign?.id === campaignId && coopRecordAuthHeaders(campaign)),
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
      },
      ...(body !== undefined && {
        method: 'POST',
        body: JSON.stringify(body),
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    },
  ).catch(() => null);
  const answer = (await response?.json().catch(() => null)) as
    | (T & { readonly error?: string })
    | null
    | undefined;
  if (body !== undefined && (!response || !answer || response.status >= 500))
    throw new Error(ANSWER_LOST);
  if (!response?.ok || !answer)
    throw new Error(answer?.error ?? 'The server did not answer. Try again.');
  return answer;
}

/** The counted battles that can be corrected, as the server stores them now. */
export async function loadCorrectableBattles(
  campaignId: string,
): Promise<ICorrectableBattlesResponse> {
  const unsaved = await saveFirst();
  if (unsaved) throw new Error(unsaved);
  return request(campaignId, 'battle-corrections');
}

/**
 * Go back to the save before the battle and count the corrected result there.
 * Throws with a sentence when nothing was changed, or when the answer was lost
 * and the campaign may have gone back. Once the campaign went
 * back, a result that cannot be counted at once keeps waiting like any
 * finished battle, and the returned sentence says why.
 */
export async function correctCountedBattle(
  campaignId: string,
  correction: {
    readonly matchId: string;
    readonly baseVersion: number;
    readonly reason: string;
    readonly correction: IBattleCorrection;
  },
): Promise<string | null> {
  if (!(await goBack(campaignId, 'battle-corrections', correction)))
    return NOT_LOADED;
  try {
    await settleQueuedBattles();
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

const NOT_LOADED =
  'The campaign went back, but this page could not load it. Reload the page.';

/** Lets the server go back and loads what it went back to; false if it cannot. */
async function goBack(
  campaignId: string,
  route: 'battle-corrections' | 'shared-log',
  body: unknown,
): Promise<boolean> {
  // What the pilots got from the lost battles must not arrive after going back.
  await usePilotStore.getState().loadPilots();
  if (!(await syncCampaignPilotRecords()) || !(await pilotAwardsSaved()))
    throw new Error("The pilots' records could not be saved. Try again.");
  await request(campaignId, route, body);
  // Not over another campaign opened meanwhile: this one is read when it is
  // opened. If it was left and opened again, that read can have come too early.
  const isOpen = whileOpen();
  if (
    getCampaignStore().getState().campaign?.id !== campaignId ||
    isOpeningAnother(campaignId) ||
    !(await useCampaignPersistenceStore.getState().loadCampaign(campaignId)) ||
    !isOpen()
  )
    return false;
  forgetLostDays();
  await usePilotStore.getState().loadPilots();
  return isOpen();
}

/** The backup from before the campaign got its shared log, null without one. */
export async function loadCampaignBackup(
  campaignId: string,
): Promise<ICampaignBackupInfo | null> {
  const unsaved = await saveFirst();
  if (unsaved) throw new Error(unsaved);
  return (await request<ICampaignBackupResponse>(campaignId, 'shared-log'))
    .backup;
}

/** Go back to that backup. Throws with a sentence when it did not work. */
export async function restoreCampaignBackup(
  campaignId: string,
  baseVersion: number,
): Promise<void> {
  const body = { action: 'restore', baseVersion };
  if (!(await goBack(campaignId, 'shared-log', body)))
    throw new Error(NOT_LOADED);
}

/** Take the days that were lost out of this browser's activity log. */
function forgetLostDays(): void {
  const store = getCampaignStore();
  const { campaign, activityLog } = store.getState();
  if (!campaign) return;
  const today = campaign.currentDate.toISOString().slice(0, 10);
  store.setState({
    activityLog: activityLog.filter(
      (entry) =>
        !activityBelongsTo(entry, campaign.id) ||
        !entry.campaignDate ||
        entry.campaignDate <= today,
    ),
  });
}
