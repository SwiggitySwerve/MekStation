/**
 * Aerospace thrust derivation invariants.
 *
 * safeThrust is capped per sub-type.
 * maxThrust = ceil(safeThrust × 1.5).
 * Engine legality is restricted per sub-type (CF: ICE/FuelCell only).
 */

import {
  AerospaceEngineType,
  AerospaceSubType,
} from '@/types/unit/AerospaceInterfaces';

import {
  calculateMaxThrust,
  getMaxSafeThrust,
  isEngineLegalForSubType,
} from '../thrustCalculations';

describe('calculateMaxThrust (safeThrust × 1.5, rounded up)', () => {
  it('returns ceil(safeThrust × 1.5)', () => {
    expect(calculateMaxThrust(4)).toBe(6); // 4×1.5 = 6
    expect(calculateMaxThrust(5)).toBe(8); // 7.5 → ceil → 8
    expect(calculateMaxThrust(6)).toBe(9);
    expect(calculateMaxThrust(8)).toBe(12);
  });

  it('returns 0 for zero safe thrust', () => {
    expect(calculateMaxThrust(0)).toBe(0);
  });
});

describe('isEngineLegalForSubType (sub-type → engine restrictions)', () => {
  it('allows fusion engines on ASF and small craft, but not CF', () => {
    expect(
      isEngineLegalForSubType(
        AerospaceEngineType.FUSION,
        AerospaceSubType.AEROSPACE_FIGHTER,
      ),
    ).toBe(true);
    expect(
      isEngineLegalForSubType(
        AerospaceEngineType.FUSION,
        AerospaceSubType.SMALL_CRAFT,
      ),
    ).toBe(true);
    expect(
      isEngineLegalForSubType(
        AerospaceEngineType.FUSION,
        AerospaceSubType.CONVENTIONAL_FIGHTER,
      ),
    ).toBe(false);
  });

  it('restricts conventional fighters to ICE and fuel cell only', () => {
    expect(
      isEngineLegalForSubType(
        AerospaceEngineType.ICE,
        AerospaceSubType.CONVENTIONAL_FIGHTER,
      ),
    ).toBe(true);
    expect(
      isEngineLegalForSubType(
        AerospaceEngineType.FUEL_CELL,
        AerospaceSubType.CONVENTIONAL_FIGHTER,
      ),
    ).toBe(true);
    expect(
      isEngineLegalForSubType(
        AerospaceEngineType.XL,
        AerospaceSubType.CONVENTIONAL_FIGHTER,
      ),
    ).toBe(false);
  });

  it('forbids ICE on aerospace fighters', () => {
    expect(
      isEngineLegalForSubType(
        AerospaceEngineType.ICE,
        AerospaceSubType.AEROSPACE_FIGHTER,
      ),
    ).toBe(false);
  });
});

describe('getMaxSafeThrust (per-subtype cap)', () => {
  it('returns 12 for ASF and CF, 6 for small craft', () => {
    expect(getMaxSafeThrust(AerospaceSubType.AEROSPACE_FIGHTER)).toBe(12);
    expect(getMaxSafeThrust(AerospaceSubType.CONVENTIONAL_FIGHTER)).toBe(12);
    expect(getMaxSafeThrust(AerospaceSubType.SMALL_CRAFT)).toBe(6);
  });
});
