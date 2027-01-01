import type { ICampaign } from '@/types/campaign/Campaign';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import {
  type ReadinessAuthority,
  selectUnitReadiness,
} from '@/lib/campaign/readiness/selectUnitReadiness';

import { useCampaignRosterStore } from './useCampaignRosterStore';

/**
 * A solo launch must meet every readiness requirement. When opening a saved
 * battle, keep an originally empty seat empty. Every other blocker still
 * applies, even if it was absent when the battle was prepared.
 */
export function requireUnitsAsSent(
  sent: readonly Pick<
    IRosterUnitProjection,
    'unitId' | 'unitName' | 'unitRef' | 'pilotId'
  >[],
  campaign: ICampaign | null,
  stage: 'launch' | 'start',
  authority?: ReadinessAuthority,
): void {
  const { pilots, units } = useCampaignRosterStore.getState();
  const changed =
    stage === 'launch'
      ? 'while the battle was being prepared. Check your units, then launch again.'
      : 'since this battle was prepared. Launch it again from the campaign.';
  for (const { unitId, unitName, unitRef, pilotId } of sent) {
    const unit = units.find((one) => one.unitId === unitId);
    // A saved roster can hold an empty seat as null.
    const sameSeat =
      stage === 'start'
        ? (unit?.pilotId ?? null) === (pilotId ?? null)
        : unit?.pilotId === pilotId;
    if (!unit || unit.unitRef !== unitRef || !sameSeat)
      throw new Error(`${unitName} or its pilot changed ${changed}`);
    const blocker = selectUnitReadiness({
      unit,
      pilots,
      campaign,
      authority,
    }).reasons.find(
      ({ code, severity }) =>
        severity === 'blocker' &&
        (stage === 'launch' || code !== 'pilot_unassigned'),
    );
    if (blocker) throw new Error(`${unitName}: ${blocker.message}`);
  }
}
