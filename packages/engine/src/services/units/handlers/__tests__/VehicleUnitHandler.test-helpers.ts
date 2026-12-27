import type { IBlkDocument } from '@/types/formats/BlkFormat';

import { UnitType } from '@/types/unit/BattleMechInterfaces';

/**
 * Create a mock BLK document for testing
 */
export function createMockBlkDocument(
  overrides: Partial<IBlkDocument> = {},
): IBlkDocument {
  return {
    blockVersion: 1,
    version: 'MAM0',
    unitType: 'Tank',
    mappedUnitType: UnitType.VEHICLE,
    name: 'Scorpion',
    model: 'Light Tank',
    year: 2807,
    type: 'IS Level 1',
    tonnage: 25,
    cruiseMP: 4,
    armor: [16, 12, 12, 10, 8],
    equipmentByLocation: {
      'Front Equipment': ['Medium Laser'],
      'Turret Equipment': ['AC/5', 'Ammo AC/5'],
    },
    rawTags: {},
    ...overrides,
  };
}
