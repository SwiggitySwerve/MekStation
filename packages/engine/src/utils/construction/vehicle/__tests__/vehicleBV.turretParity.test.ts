import type { VehicleTurretKind } from '../vehicleBV';

import { calculateVehicleOffensiveBV } from '../vehicleBV';
import { baseInput } from './vehicleBV.test.helpers';

describe('Pinned MegaMek combat-vehicle turret weapon BV', () => {
  it.each<VehicleTurretKind>(['single', 'dual', 'chin'])(
    '%s turret preserves weapon BV and excludes the rear penalty',
    (kind) => {
      const result = calculateVehicleOffensiveBV(
        baseInput({
          turret: { kind },
          weapons: [
            {
              id: 'ppc',
              location: 'turret',
              bvOverride: 176,
              isTurretMounted: true,
              isRearMounted: true,
            },
          ],
        }),
      );
      expect(result.weaponBV).toBe(176);
      expect(result.turretModifier).toBe(1);
    },
  );
});
