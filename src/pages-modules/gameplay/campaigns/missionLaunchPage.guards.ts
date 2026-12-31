/** What every launch checks first, and how the page shows a failure. */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import { classifyLaunchFailure } from '@/lib/campaign/encounter/requestLaunchAuthority';
import {
  type ReadinessAuthority,
  selectUnitReadiness,
} from '@/lib/campaign/readiness/selectUnitReadiness';
import { syncCampaignPilotRecords } from '@/stores/campaign/campaignPilotRecords';
import { withRoomAdvice } from '@/stores/campaign/campaignStorageFull';
import { CAMPAIGN_LEFT } from '@/stores/campaign/campaignVisit';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';

/**
 * Throws when the visit a launch was started in is over (`whileStaying`, taken
 * at the click). Asked after a wait, before anything of the campaign changes.
 */
export function requireVisit(isHere: () => boolean): void {
  if (!isHere()) throw new Error(CAMPAIGN_LEFT);
}

/**
 * Throws when a unit that a battle was prepared for cannot go, as the `open`
 * campaign and its roster are now, or has another design or pilot by now.
 * Asked before the battle is saved: preparing it takes a while. Damage a unit
 * may go out with refuses nothing, since the battle reads it when it starts.
 * In co-op the server decides who goes.
 */
export function requireReadyUnits(
  sent: readonly IRosterUnitProjection[],
  open: ICampaign,
  authority: ReadinessAuthority | undefined,
): void {
  if (open.coopSession) return;
  const { pilots, units } = useCampaignRosterStore.getState();
  for (const { unitId, unitName, unitRef, pilotId } of sent) {
    const unit = units.find((one) => one.unitId === unitId);
    if (!unit || unit.unitRef !== unitRef || unit.pilotId !== pilotId)
      throw new Error(
        `${unitName} or its pilot changed while the battle was being prepared. Check your units, then launch again.`,
      );
    const blocker = selectUnitReadiness({
      unit,
      pilots,
      campaign: open,
      authority,
    }).reasons.find(({ severity }) => severity === 'blocker');
    if (blocker) throw new Error(`${unitName}: ${blocker.message}`);
  }
}

/**
 * Surface a launch failure as the dashboard's typed conflict or a message.
 *
 * Why: a stale head must reach `reportLaunchConflict` so the existing
 * dashboard card can render it. Folding it into a bare string would hide
 * the resync action. That card is about the open campaign, so a launch whose
 * visit is over reports no conflict there.
 */
export function surfacePageLaunchFailure(
  error: unknown,
  setLaunchError: (error: string | null) => void,
  isHere: () => boolean,
): void {
  if (!isHere()) {
    setLaunchError(CAMPAIGN_LEFT);
    return;
  }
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
