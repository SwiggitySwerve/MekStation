/** The saved roster after a battle: its pilots as patched, its units as left. */
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type {
  SerializedCampaignBody,
  SerializedCampaignRosterState,
} from '@/types/campaign/SerializedCampaign';

import { serializeRosterEntry } from '@/lib/campaign/persistence/rosterEntry';
import { settleCrews } from '@/lib/campaign/personnel/vehicleCrew';
import { deriveRosterReadiness } from '@/types/campaign/RosterUnitProjection';

/**
 * `old` with the pilots replaced and the readiness of the units that fought.
 * A vehicle's dead or gone crew leave their seats.
 */
export function settledRoster(
  old: SerializedCampaignRosterState,
  pilots: readonly ICampaignRosterEntry[],
  foughtUnitIds: readonly string[],
  after: Pick<SerializedCampaignBody, 'unitCombatStates' | 'unitMaxStates'>,
): SerializedCampaignRosterState {
  const fought = new Set(foughtUnitIds);
  const crews = settleCrews({ units: old.units, pilots });
  return {
    ...old,
    pilots: crews.pilots.map(serializeRosterEntry),
    units: crews.units.map((unit) =>
      fought.has(unit.unitId)
        ? {
            ...unit,
            readiness: deriveRosterReadiness(
              after.unitCombatStates[unit.unitId],
              after.unitMaxStates?.[unit.unitId],
            ),
          }
        : unit,
    ),
  };
}
