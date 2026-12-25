/** Reads the seats of older 'Mechs and small craft, which no page load did on the server. */
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';
import type { IUnitMaxState } from '@/types/campaign/UnitCombatState';

import { lacksSeats, rememberSeats } from '@/lib/campaign/personnel/knownSeats';
import { designSeats } from '@/lib/campaign/personnel/vehicleCrewSize';
import { readAssignedDesign } from '@/services/campaignPersistence/readAssignedDesign';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';

/**
 * Remembers whom each of these units seats when its limits do not say, so that
 * its named crew fight and are counted. Call it before a launch reads the crew.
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
    if (copy.kind === 'bound') rememberSeats(own, designSeats(copy.design));
    else if (
      copy.kind === 'unbound' &&
      unit.unitRef &&
      unit.unitSource !== 'custom'
    )
      rememberSeats(
        own,
        designSeats(getNodeCanonicalUnitService().getByIdSync(unit.unitRef)),
      );
  }
}
