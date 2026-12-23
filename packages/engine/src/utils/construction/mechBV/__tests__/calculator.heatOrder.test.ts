import type { UnitData } from '../../validate-bv-types';

import { calculateUnitBV } from '../calculator';

/**
 * A built 50 t 'Mech with ten single heat sinks: heat limit 6 + 10 - 2 = 14.
 * The PPC (BV 176, heat 10) is counted first. The Large Laser (BV 123, heat 8)
 * and the AC/10 (BV 123, heat 3) tie on Battle Value, and the laser is listed
 * first so that list order alone would give the wrong total.
 */
const unit: UnitData = {
  id: 'heat-order-50',
  chassis: 'Heat Order',
  model: 'HO-1',
  unitType: 'BattleMech',
  configuration: 'Biped',
  techBase: 'INNER_SPHERE',
  tonnage: 50,
  engine: { type: 'FUSION', rating: 250 },
  gyro: { type: 'STANDARD' },
  cockpit: 'STANDARD',
  structure: { type: 'STANDARD' },
  armor: { type: 'STANDARD', allocation: {} },
  heatSinks: { type: 'SINGLE', count: 10 },
  movement: { walk: 5, jump: 0 },
  equipment: [
    { id: 'large-laser', location: 'RIGHT_TORSO' },
    { id: 'ac-10', location: 'RIGHT_ARM' },
    { id: 'ppc', location: 'LEFT_ARM' },
  ],
};

// MegaMek 48fcb2f64a1b HeatTrackingBVCalculator.java:128-141 (heatSorter): of
// two weapons with the same Battle Value the cooler one is counted first.
describe("'Mech BV heat order of weapons with equal Battle Value", () => {
  test('counts the cooler weapon first, so both stay at full value', () => {
    const { breakdown, issues } = calculateUnitBV(unit, unit.id);

    expect(issues).toEqual([]);
    expect(breakdown?.heatEfficiency).toBe(14);
    // 10 + 3 = 13 is under the limit, so the laser that crosses it is full too.
    // Hotter first, 10 + 8 = 18 would halve the AC/10 (360.5).
    expect(breakdown?.weaponBV).toBe(422);
    expect(breakdown?.halvedWeaponCount).toBe(0);
  });
});
