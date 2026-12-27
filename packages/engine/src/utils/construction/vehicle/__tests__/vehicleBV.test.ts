import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';

import { calculateVehicleSpeedFactor } from '../vehicleBV';
import { baseInput } from './vehicleBV.test.helpers';

describe('Vehicle speed factor', () => {
  it('tracked flank 6 -> sf ~= 1.12', () => {
    const sf = calculateVehicleSpeedFactor(
      baseInput({ motionType: GroundMotionType.TRACKED, flankMP: 6 }),
    );
    expect(sf).toBeCloseTo(1.12, 2);
  });

  it('VTOL flank 15 -> sf ~= 2.30', () => {
    const sf = calculateVehicleSpeedFactor(
      baseInput({ motionType: GroundMotionType.VTOL, flankMP: 15 }),
    );
    expect(sf).toBeCloseTo(2.3, 2);
  });

  it('flank 5 -> sf = 1.00 (baseline)', () => {
    const sf = calculateVehicleSpeedFactor(
      baseInput({ motionType: GroundMotionType.TRACKED, flankMP: 5 }),
    );
    expect(sf).toBeCloseTo(1.0, 2);
  });
});
