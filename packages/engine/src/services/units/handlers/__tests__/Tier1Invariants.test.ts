/**
 * Tier 1 Handler Invariants — Parity-Style Golden Tests
 *
 * Each block locks down a handler's calculate*() output against a hand-derived
 * exact value computed from the production formula. Tests assert RULE INVARIANTS
 * (BV must be a non-negative integer, BV scales linearly with armor, etc.) plus
 * exact golden values for canonical fixtures, NOT internal call shapes.
 *
 * When a handler's BV/weight/cost formula changes intentionally, update the
 * golden value in the relevant block. When it changes UNINTENTIONALLY, the
 * golden trips and surfaces the regression.
 *
 * Capital ships (JumpShip, SpaceStation, WarShip) get extra coverage because
 * they're BV-load-bearing and were recently refactored (#423).
 *
 * @see src/services/units/handlers/__tests__/PR-C2 plan
 */

import type { IBlkDocument } from '@/types/formats/BlkFormat';

import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { calculateVehicleBVFromUnit } from '@/utils/construction/vehicle/vehicleBVAdapter';

import { createSupportVehicleHandler } from '../SupportVehicleUnitHandler';
import { createVehicleHandler } from '../VehicleUnitHandler';
import { createVTOLHandler } from '../VTOLUnitHandler';

// ============================================================================
// Shared invariant assertions
// ============================================================================

/**
 * BV is a non-negative integer (Math.round'd in production).
 * Every Tier 1 handler MUST satisfy this — broken if a handler returns NaN,
 * negative, or non-integer BV.
 */
function assertBVInvariants(bv: number, label: string): void {
  expect(Number.isFinite(bv)).toBe(true);
  expect(Number.isInteger(bv)).toBe(true);
  expect(bv).toBeGreaterThanOrEqual(0);
  // BV should be useful, not microscopic — if a unit returns BV<10 it usually
  // means a missing input was zeroed. Skip this for ProtoMech/Infantry which
  // delegate to external calc and may yield small values for stub fixtures.
  if (label !== 'ProtoMech' && label !== 'Infantry') {
    expect(bv).toBeGreaterThan(0);
  }
}

// ============================================================================
// VehicleUnitHandler — invariants
// ============================================================================
//
// BV delegates to `calculateVehicleBVFromUnit` (see
// GroundVehicleHandlerBV.pinned.test.ts); the rules are not restated here.
//

describe('VehicleUnitHandler Tier 1 Invariants', () => {
  const handler = createVehicleHandler();

  function makeDoc(overrides: Partial<IBlkDocument> = {}): IBlkDocument {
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
      armor: [16, 12, 12, 10, 8], // 58 total
      equipmentByLocation: {},
      rawTags: {},
      ...overrides,
    };
  }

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

  it('BV invariants hold for canonical fixture', () => {
    const result = handler.parse(makeDoc());
    assertBVInvariants(handler.calculateBV(result.data!.unit), 'Vehicle');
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

  function makeDoc(overrides: Partial<IBlkDocument> = {}): IBlkDocument {
    return {
      blockVersion: 1,
      version: 'MAM0',
      unitType: 'VTOL',
      mappedUnitType: UnitType.VTOL,
      name: 'Warrior',
      model: 'H-7',
      year: 2957,
      type: 'IS Level 1',
      tonnage: 21,
      cruiseMP: 10,
      armor: [16, 10, 10, 8, 2], // 46 total
      equipmentByLocation: {},
      rawTags: {},
      ...overrides,
    };
  }

  it('matches calculateVehicleBVFromUnit for the Warrior H-7 chassis', () => {
    const result = handler.parse(makeDoc());
    expect(result.success).toBe(true);
    const unit = result.data!.unit;
    const expected = calculateVehicleBVFromUnit(unit).final;
    expect(expected).toBe(169);
    expect(handler.calculateBV(unit)).toBe(expected);
  });

  it('BV invariants hold for canonical fixture', () => {
    const result = handler.parse(makeDoc());
    assertBVInvariants(handler.calculateBV(result.data!.unit), 'VTOL');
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

  function makeDoc(overrides: Partial<IBlkDocument> = {}): IBlkDocument {
    return {
      blockVersion: 1,
      version: 'MAM0',
      unitType: 'SupportTank',
      mappedUnitType: UnitType.SUPPORT_VEHICLE,
      name: 'Cargo Truck',
      model: 'Standard',
      year: 3025,
      type: 'IS Level 1',
      tonnage: 20,
      cruiseMP: 4,
      armor: [8, 6, 6, 4], // 24 total
      equipmentByLocation: {},
      rawTags: {
        bar: '5',
        cargo: '5',
      },
      ...overrides,
    };
  }

  it('matches calculateVehicleBVFromUnit for the Cargo Truck chassis', () => {
    const result = handler.parse(makeDoc());
    expect(result.success).toBe(true);
    const unit = result.data!.unit;
    const expected = calculateVehicleBVFromUnit(unit).final;
    expect(expected).toBe(52);
    expect(handler.calculateBV(unit)).toBe(expected);
  });

  it('BV invariants hold for canonical fixture', () => {
    const result = handler.parse(makeDoc());
    assertBVInvariants(
      handler.calculateBV(result.data!.unit),
      'SupportVehicle',
    );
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

// ============================================================================
// BattleArmorUnitHandler — invariants
// ============================================================================
//
// See Tier1Invariants.personnel.test.ts for pinned Java defensive aggregates.
// Full squad/offensive totals are pending BA BV part 2; no placeholder golden.
//
