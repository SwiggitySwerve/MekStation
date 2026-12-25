/**
 * Asks the server to give an old campaign a shared log when it is opened, and
 * remembers the backup made before it for the page to show.
 */
import { create } from 'zustand';

import type {
  ICampaignBackupInfo,
  ICampaignBackupResponse,
} from '@/types/campaign/CampaignBackup';

import { NO_SHARED_LOG_HEADER } from '@/types/campaign/CampaignBackup';

interface ICampaignSharedLogStore {
  /** The backup made on this page, by campaign. */
  readonly made: Readonly<Record<string, ICampaignBackupInfo>>;
}

export const useCampaignSharedLogStore = create<ICampaignSharedLogStore>(
  () => ({ made: {} }),
);

/** The backup's sentence has done its work, or the campaign went back to it. */
export function forgetMadeBackup(campaignId: string): void {
  useCampaignSharedLogStore.setState(({ made }) => {
    const { [campaignId]: _gone, ...rest } = made;
    return { made: rest };
  });
}

/**
 * Called with the answer a campaign was opened from. The campaign is usable
 * all the while; when nothing could be added it stays as it was, and the next
 * opening asks again.
 */
export async function addMissingSharedLog(
  campaignId: string,
  opened: Pick<Response, 'headers'>,
): Promise<void> {
  // Test doubles of a response often have no headers.
  if (!opened.headers?.get?.(NO_SHARED_LOG_HEADER)) return;
  try {
    const response = await fetch(
      `/api/campaigns/${encodeURIComponent(campaignId)}/shared-log`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'add' }),
      },
    );
    if (!response.ok) return;
    const { backup } = (await response.json()) as ICampaignBackupResponse;
    if (backup)
      useCampaignSharedLogStore.setState(({ made }) => ({
        made: { ...made, [campaignId]: backup },
      }));
  } catch {
    // The server logs why; the next opening asks again.
  }
}
