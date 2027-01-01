/** What every launch checks first, and how the page shows a failure. */
import type { ReadinessAuthority } from '@/lib/campaign/readiness/selectUnitReadiness';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import { classifyLaunchFailure } from '@/lib/campaign/encounter/requestLaunchAuthority';
import { syncCampaignPilotRecords } from '@/stores/campaign/campaignPilotRecords';
import { withRoomAdvice } from '@/stores/campaign/campaignStorageFull';
import { CAMPAIGN_LEFT } from '@/stores/campaign/campaignVisit';
import { requireUnitsAsSent } from '@/stores/campaign/requireUnitsAsSent';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { getCoopMatchId } from '@/types/campaign/CoopSession';

/**
 * Throws when the visit a launch was started in is over (`whileStaying`, taken
 * at the click). Asked after a wait, before anything of the campaign changes.
 */
export function requireVisit(isHere: () => boolean): void {
  if (!isHere()) throw new Error(CAMPAIGN_LEFT);
}

/**
 * A launch belongs to the session in which the player clicked. Older local
 * rooms only have a code. A registered match can rotate its code.
 */
export function requireSameSession(
  { coopSession: launched }: Pick<ICampaign, 'coopSession'>,
  { coopSession: open }: Pick<ICampaign, 'coopSession'>,
): void {
  const match = getCoopMatchId(launched);
  if (
    launched?.mode !== open?.mode ||
    match !== getCoopMatchId(open) ||
    (match === undefined && launched?.roomCode !== open?.roomCode)
  )
    throw new Error(
      'The co-op session of this campaign changed while the battle was being prepared. Launch it again.',
    );
}

/**
 * Throws when a unit that a battle was prepared for cannot go, as the `open`
 * campaign and its roster are now, or has another design or pilot by now.
 * Asked before the battle is saved: preparing it takes a while. A campaign
 * `launched` in co-op has the server decide who goes, as long as it is still in
 * that session.
 */
export function requireReadyUnits(
  sent: readonly IRosterUnitProjection[],
  launched: Pick<ICampaign, 'coopSession'>,
  open: ICampaign,
  authority: ReadinessAuthority | undefined,
): void {
  requireSameSession(launched, open);
  if (launched.coopSession) return;
  requireUnitsAsSent(sent, open, 'launch', authority);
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
