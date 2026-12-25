import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import { calculateBattleValueForUnit } from '../../battleValueCalculations';
import { contractUnitToBVUnit } from '../../contractBVUnitAdapter';
import { calculateVehicleOffensiveBV } from '../vehicleBV';
import { baseInput } from './vehicleBV.test.helpers';

describe('Pinned MegaMek vehicle offensive mass contribution', () => {
  it('Ferret VTOL (Cargo): unarmed offense includes mass before speed', () => {
    // Pinned source vehicles/3039u/Ferret Light Scout VTOL (Cargo).blk:
    // 5 tons, cruise 15, flank 23, no armor or equipment; Java offense 8.6.
    const result = calculateBattleValueForUnit(
      contractUnitToBVUnit({
        id: 'ferret-light-scout-vtol-cargo',
        unitType: UnitType.VTOL,
        tonnage: 5,
        motionType: GroundMotionType.VTOL,
        movement: { cruiseMP: 15, flankMP: 23 },
        armor: { type: 'STANDARD', byLocation: { ROTOR: 0 } },
        equipment: [],
      }),
    );
    if (result?.kind !== 'vehicle') throw new Error('Expected vehicle BV');
    expect(result.breakdown.weaponBV).toBe(0);
    expect(result.breakdown.offensive).toBeCloseTo(8.6, 8);
  });

  it.each([0, 0.06, 4.5, 200])(
    'uses raw tonnage %s without rounding or a weapon requirement',
    (tonnage) => {
      const result = calculateVehicleOffensiveBV(
        baseInput({ tonnage, flankMP: 5, barRating: 5 }),
      );
      expect(result.total).toBe(tonnage / 2);
    },
  );
});
