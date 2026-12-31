import type { ICampaign } from '@/types/campaign/Campaign';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import {
  type ReadinessAuthority,
  selectUnitReadiness,
} from '@/lib/campaign/readiness/selectUnitReadiness';

import { useCampaignRosterStore } from './useCampaignRosterStore';

/** Check the sent roster against the current campaign just before launch. */
export function requireUnitsAsSent(
  sent: readonly IRosterUnitProjection[],
  open: ICampaign,
  authority: ReadinessAuthority | undefined,
): void {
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
