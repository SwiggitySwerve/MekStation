import type { IBlkDocument } from '@/types/formats/BlkFormat';

import { calculateVehicleBVFromUnit } from '@/utils/construction/vehicle/vehicleBVAdapter';

import { createSupportVehicleHandler } from '../SupportVehicleUnitHandler';
import { createVehicleHandler } from '../VehicleUnitHandler';
import { createVTOLHandler } from '../VTOLUnitHandler';
import { createMockBlkDocument as supportVehicleDocument } from './SupportVehicleUnitHandler.test-helpers';
import { createMockBlkDocument as vehicleDocument } from './VehicleUnitHandler.test-helpers';
import { createMockBlkDocument as vtolDocument } from './VTOLUnitHandler.test-helpers';

// ============================================================================
// VehicleUnitHandler — invariants
// ============================================================================
//
// BV delegates to `calculateVehicleBVFromUnit` (see
// GroundVehicleHandlerBV.pinned.test.ts); the rules are not restated here.
//

describe('VehicleUnitHandler Tier 1 Invariants', () => {
  const handler = createVehicleHandler();

  // Unarmed, with 58 armor points.
  const makeDoc = (overrides: Partial<IBlkDocument> = {}) =>
    vehicleDocument({ equipmentByLocation: {}, ...overrides });

  it('matches calculateVehicleBVFromUnit for the Scorpion Light Tank chassis', () => {
    const result = handler.parse(makeDoc());
    expect(result.success).toBe(true);
    const unit = result.data!.unit;
    const expected = calculateVehicleBVFromUnit(unit).final;
    expect(expected).toBe(195);
    expect(handler.calculateBV(unit)).toBe(expected);
  });

  it('BV increases monotonically with armor when cruiseMP held constant', () => {
    const lo = handler.parse(makeDoc({ armor: [10, 10, 10, 5, 5] })); // 40 pts
    const hi = handler.parse(makeDoc({ armor: [20, 20, 20, 10, 10] })); // 80 pts
    const bvLo = handler.calculateBV(lo.data!.unit);
    const bvHi = handler.calculateBV(hi.data!.unit);
    expect(bvLo).toBe(calculateVehicleBVFromUnit(lo.data!.unit).final);
    expect(bvHi).toBe(calculateVehicleBVFromUnit(hi.data!.unit).final);
    expect(bvHi).toBeGreaterThan(bvLo);
  });

  it('BV increases monotonically with cruiseMP when armor held constant', () => {
    const slow = handler.parse(makeDoc({ cruiseMP: 2 }));
    const fast = handler.parse(makeDoc({ cruiseMP: 8 }));
    const bvSlow = handler.calculateBV(slow.data!.unit);
    const bvFast = handler.calculateBV(fast.data!.unit);
    expect(bvFast).toBeGreaterThan(bvSlow);
  });
});

// ============================================================================
// VTOLUnitHandler — invariants
// ============================================================================
//
// BV delegates to `calculateVehicleBVFromUnit` (see
// GroundVehicleHandlerBV.pinned.test.ts); the rules are not restated here.
//

describe('VTOLUnitHandler Tier 1 Invariants', () => {
  const handler = createVTOLHandler();

  // Unarmed, with 46 armor points.
  const makeDoc = (overrides: Partial<IBlkDocument> = {}) =>
    vtolDocument({ equipmentByLocation: {}, ...overrides });

  it('matches calculateVehicleBVFromUnit for the Warrior H-7 chassis', () => {
    const result = handler.parse(makeDoc());
    expect(result.success).toBe(true);
    const unit = result.data!.unit;
    const expected = calculateVehicleBVFromUnit(unit).final;
    expect(expected).toBe(169);
    expect(handler.calculateBV(unit)).toBe(expected);
  });

  it('BV increases monotonically with VTOL cruiseMP', () => {
    const slow = handler.parse(makeDoc({ cruiseMP: 1 }));
    const fast = handler.parse(makeDoc({ cruiseMP: 11 }));
    const bvSlow = handler.calculateBV(slow.data!.unit);
    const bvFast = handler.calculateBV(fast.data!.unit);
    expect(bvSlow).toBe(calculateVehicleBVFromUnit(slow.data!.unit).final);
    expect(bvFast).toBe(calculateVehicleBVFromUnit(fast.data!.unit).final);
    expect(bvFast).toBeGreaterThan(bvSlow);
  });
});

// ============================================================================
// SupportVehicleUnitHandler — invariants
// ============================================================================
//
// BV delegates to `calculateVehicleBVFromUnit` (see
// GroundVehicleHandlerBV.pinned.test.ts); the rules are not restated here.
//

describe('SupportVehicleUnitHandler Tier 1 Invariants', () => {
  const handler = createSupportVehicleHandler();

  // No cargo mount, with 24 armor points.
  const makeDoc = (overrides: Partial<IBlkDocument> = {}) =>
    supportVehicleDocument({ equipmentByLocation: {}, ...overrides });

  it('matches calculateVehicleBVFromUnit for the Cargo Truck chassis', () => {
    const result = handler.parse(makeDoc());
    expect(result.success).toBe(true);
    const unit = result.data!.unit;
    const expected = calculateVehicleBVFromUnit(unit).final;
    expect(expected).toBe(52);
    expect(handler.calculateBV(unit)).toBe(expected);
  });

  it('BV increases monotonically with BAR rating', () => {
    const bar5 = handler.parse(
      makeDoc({ armor: [5, 5, 5, 5], rawTags: { bar: '5', cargo: '5' } }),
    );
    const bar10 = handler.parse(
      makeDoc({ armor: [5, 5, 5, 5], rawTags: { bar: '10', cargo: '5' } }),
    );
    const bvLow = handler.calculateBV(bar5.data!.unit);
    const bvHigh = handler.calculateBV(bar10.data!.unit);
    expect(bvLow).toBe(calculateVehicleBVFromUnit(bar5.data!.unit).final);
    expect(bvHigh).toBe(calculateVehicleBVFromUnit(bar10.data!.unit).final);
    expect(bvHigh).toBeGreaterThan(bvLow);
  });

  it('immobile (cruiseMP=0) support vehicles still produce non-negative BV', () => {
    const result = handler.parse(makeDoc({ cruiseMP: 0 }));
    const bv = handler.calculateBV(result.data!.unit);
    expect(bv).toBeGreaterThanOrEqual(0);
    expect(Number.isInteger(bv)).toBe(true);
  });
});

// See Tier1Invariants.personnel.test.ts for pinned Java defensive aggregates.
