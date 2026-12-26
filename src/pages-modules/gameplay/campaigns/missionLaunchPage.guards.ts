/** What every launch checks first, and how the page shows a failure. */
import { classifyLaunchFailure } from '@/lib/campaign/encounter/requestLaunchAuthority';
import { syncCampaignPilotRecords } from '@/stores/campaign/campaignPilotRecords';
import { withRoomAdvice } from '@/stores/campaign/campaignStorageFull';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';

/**
 * Surface a launch failure as the dashboard's typed conflict or a message.
 *
 * Why: a stale head must reach `reportLaunchConflict` so the existing
 * dashboard card can render it. Folding it into a bare string would hide
 * the resync action.
 */
export function surfacePageLaunchFailure(
  error: unknown,
  setLaunchError: (error: string | null) => void,
): void {
  const failure = classifyLaunchFailure(error);
  if (failure.kind === 'conflict') {
    useCampaignPersistenceStore
      .getState()
      .reportLaunchConflict(failure.conflict);
    setLaunchError(
      `Launch refused (${failure.conflict.code}): the campaign has moved on to revision ${failure.conflict.activeHead.revision}.`,
    );
    return;
  }
  setLaunchError(withRoomAdvice(failure.message));
}

/** A battle reads skills from the pilot records, so recruits must be there. */
export async function requirePilotRecords(): Promise<void> {
  if (!(await syncCampaignPilotRecords()))
    throw new Error(
      'The pilot records could not be updated, so nobody was sent out. Try again.',
    );
}
