/**
 * Which campaigns on this page take no more changes, and the two calls of the
 * repair: what is wrong, and the new campaign from the last good save.
 */
import { create } from 'zustand';

import type {
  ICampaignRepairInfo,
  ICampaignRepairResponse,
  IRepairSave,
} from '@/types/campaign/CampaignRepair';

import { CAMPAIGN_DAMAGED_HEADER } from '@/types/campaign/CampaignRepair';

interface ICampaignDamageStore {
  readonly damaged: Readonly<Record<string, boolean>>;
}

export const useCampaignDamageStore = create<ICampaignDamageStore>(() => ({
  damaged: {},
}));

function note(campaignId: string, isDamaged: boolean): void {
  const { damaged } = useCampaignDamageStore.getState();
  if ((damaged[campaignId] ?? false) === isDamaged) return;
  useCampaignDamageStore.setState({
    damaged: { ...damaged, [campaignId]: isDamaged },
  });
}

/** Called with the answer a campaign was opened from. */
export function noteCampaignDamage(
  campaignId: string,
  opened: Pick<Response, 'headers'>,
): void {
  // Test doubles of a response often have no headers.
  note(campaignId, !!opened.headers?.get?.(CAMPAIGN_DAMAGED_HEADER));
}

/** Called when the server takes no save of the campaign as it is stored. */
export function noteCampaignBlocked(campaignId: string): void {
  note(campaignId, true);
}

async function request<T>(campaignId: string, body?: unknown): Promise<T> {
  const response = await fetch(
    `/api/campaigns/${encodeURIComponent(campaignId)}/repair`,
    body === undefined
      ? undefined
      : {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        },
  ).catch(() => null);
  const answer = (await response?.json().catch(() => null)) as
    | (T & { readonly error?: string })
    | null
    | undefined;
  if (!response?.ok || !answer)
    throw new Error(answer?.error ?? 'The server did not answer. Try again.');
  return answer;
}

/** What is wrong with the campaign and its last good save; null if sound. */
export async function loadCampaignRepair(
  campaignId: string,
): Promise<ICampaignRepairInfo | null> {
  return (await request<ICampaignRepairResponse>(campaignId)).repair;
}

/** Makes the repaired campaign and answers its id. */
export async function repairCampaign(
  campaignId: string,
  { source, version }: IRepairSave,
): Promise<string> {
  return (
    await request<{ readonly campaignId: string }>(campaignId, {
      source,
      version,
    })
  ).campaignId;
}
