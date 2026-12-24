import type { IUnitGameState } from '@/types/gameplay';

import { TerrainType } from '@/types/gameplay/TerrainTypes';

import { isAirborneVTOLOrWiGEForPhysicalAttack } from '../unitState';

const atElevation = (altitude: number) =>
  ({
    combatState: { kind: 'vehicle', state: { altitude } },
  }) as unknown as IUnitGameState;

// MegaMek Entity.java:14133-14143: a VTOL or WiGE on a roof or bridge has
// landed, one above it flies.
describe('melee: VTOL and WiGE on a roof or bridge', () => {
  it.each([TerrainType.Building, TerrainType.Bridge])(
    'is airborne above a %s, not standing on it',
    (type) => {
      const features = [{ type, level: 2 }];
      expect(
        isAirborneVTOLOrWiGEForPhysicalAttack(atElevation(2), 'vtol', features),
      ).toBe(false);
      expect(
        isAirborneVTOLOrWiGEForPhysicalAttack(atElevation(3), 'wige', features),
      ).toBe(true);
    },
  );
});
