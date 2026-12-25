/**
 * Correcting a battle that has already counted, from the browser: save, let
 * the server go back to the save before the battle, load that save and count
 * the corrected result. The rules are in
 * `packages/play/src/lib/campaign/battle/battleCorrection.ts`.
 */
import type {
  IBattleCorrection,
  ICorrectableBattlesResponse,
} from '@/types/campaign/BattleCorrection';

import { usePilotStore } from '@/stores/usePilotStore';
import { pilotAwardsSaved } from '@/stores/usePilotStore.api';

import { syncCampaignPilotRecords } from './campaignPilotRecords';
import { saveBeforeTrade } from './saveBeforeTrade';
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

async function request<T>(campaignId: string, body?: unknown): Promise<T> {
  const { campaign } = getCampaignStore().getState();
  const response = await fetch(
    `/api/campaigns/${encodeURIComponent(campaignId)}/battle-corrections`,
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
  const unsaved = await saveBeforeTrade();
  if (unsaved) throw new Error(unsaved);
  return request(campaignId);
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
  // What the pilots got from the lost battles must not arrive after going back.
  await usePilotStore.getState().loadPilots();
  if (!(await syncCampaignPilotRecords()) || !(await pilotAwardsSaved()))
    throw new Error("The pilots' records could not be saved. Try again.");
  await request(campaignId, correction);
  if (!(await useCampaignPersistenceStore.getState().loadCampaign(campaignId)))
    return 'The campaign went back, but this page could not load it. Reload the page.';
  forgetLostDays();
  await usePilotStore.getState().loadPilots();
  try {
    await settleQueuedBattles();
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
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
        (entry.campaignId ?? campaign.id) !== campaign.id ||
        !entry.campaignDate ||
        entry.campaignDate <= today,
    ),
  });
}
