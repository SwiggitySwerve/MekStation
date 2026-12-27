import type { IRepairTicket } from '@/types/campaign/RepairTicket';

import { buildTicketsFromUnitState } from '@/lib/campaign/repair/repairQueueBuilder';

export const UNIT = 'roster-1';
export const NOW = '3025-06-01T00:00:00.000Z';

/** The names a battle records are the critical-slot texts of the unit file. */
export function componentTicket(name: string): IRepairTicket {
  const [ticket] = buildTicketsFromUnitState({
    state: {
      unitId: UNIT,
      currentArmorPerLocation: { CT: 10 },
      currentStructurePerLocation: { CT: 6 },
      destroyedLocations: [],
      destroyedComponents: [
        {
          location: 'unknown',
          slot: -1,
          componentType: 'unknown',
          name,
          destroyedAt: 'match-1',
        },
      ],
      heatEnd: 0,
      ammoRemaining: {},
      combatReady: true,
      lastCombatOutcomeId: 'match-1',
      lastUpdated: NOW,
    },
    maxState: {
      unitId: UNIT,
      maxArmorPerLocation: { CT: 10 },
      maxStructurePerLocation: { CT: 6 },
      maxAmmoPerBin: {},
    },
    matchId: 'match-1',
    createdAt: NOW,
  });
  return ticket;
}
