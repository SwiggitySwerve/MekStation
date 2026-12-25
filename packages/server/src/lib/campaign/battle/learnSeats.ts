/** Reads the seats and trades of older units, which no page load did on the server. */
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';
import type { IUnitMaxState } from '@/types/campaign/UnitCombatState';

import { crewTradeOf } from '@/lib/campaign/personnel/crewTrade';
import { lacksSeats, rememberSeats } from '@/lib/campaign/personnel/knownSeats';
import { designSeats } from '@/lib/campaign/personnel/vehicleCrewSize';
import { readAssignedDesign } from '@/services/campaignPersistence/readAssignedDesign';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';

const remember = (limits: IUnitMaxState, design: unknown): void =>
  rememberSeats(limits, {
    crewRole: crewTradeOf(design),
    ...designSeats(design),
  });

/**
 * Remembers whom each of these units seats, and which trade it asks for, when
 * its limits do not say, so that its named crew fight, by the skills of that
 * trade, and are counted. Call it before a launch reads the crew.
 */
export function learnSeats(
  campaignId: string,
  units: readonly IRosterUnitProjection[],
  limits: Readonly<Record<string, IUnitMaxState>> | undefined,
): void {
  for (const unit of units) {
    const own = limits?.[unit.unitId];
    if (!own || !lacksSeats(own)) continue;
    const copy = readAssignedDesign(campaignId, unit);
    if (copy.kind === 'bound') remember(own, copy.design);
    else if (
      copy.kind === 'unbound' &&
      unit.unitRef &&
      unit.unitSource !== 'custom'
    )
      remember(own, getNodeCanonicalUnitService().getByIdSync(unit.unitRef));
  }
}
