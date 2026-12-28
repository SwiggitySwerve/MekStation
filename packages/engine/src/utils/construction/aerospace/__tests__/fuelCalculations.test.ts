import {
  AerospaceEngineType,
  AerospaceSubType,
} from '@/types/unit/AerospaceInterfaces';

import {
  calculateFuelPoints,
  FUEL_MINIMUM_TONS,
  FUEL_POINTS_PER_TON,
  minFuelTons,
} from '../fuelCalculations';

describe('fuel minima (subtype contract)', () => {
  it.each([
    [AerospaceSubType.AEROSPACE_FIGHTER, 5],
    [AerospaceSubType.CONVENTIONAL_FIGHTER, 2],
    [AerospaceSubType.SMALL_CRAFT, 20],
  ])('publishes and looks up the %s minimum of %i t', (subType, tons) => {
    expect(FUEL_MINIMUM_TONS[subType]).toBe(tons);
    expect(minFuelTons(subType)).toBe(tons);
  });
});

describe('FUEL_POINTS_PER_TON (engine contract)', () => {
  it('uses 80 pts/ton for Fusion family (Fusion, XL, CompactFusion)', () => {
    expect(FUEL_POINTS_PER_TON[AerospaceEngineType.FUSION]).toBe(80);
    expect(FUEL_POINTS_PER_TON[AerospaceEngineType.XL]).toBe(80);
    expect(FUEL_POINTS_PER_TON[AerospaceEngineType.COMPACT_FUSION]).toBe(80);
  });

  it('uses 40 pts/ton for ICE and 60 for fuel cell', () => {
    expect(FUEL_POINTS_PER_TON[AerospaceEngineType.ICE]).toBe(40);
    expect(FUEL_POINTS_PER_TON[AerospaceEngineType.FUEL_CELL]).toBe(60);
  });
});

describe('calculateFuelPoints (tons × pts-per-ton, floored)', () => {
  it('multiplies fuel tons by engine rate and floors', () => {
    expect(calculateFuelPoints(5, AerospaceEngineType.FUSION)).toBe(400);
    expect(calculateFuelPoints(2, AerospaceEngineType.ICE)).toBe(80);
    expect(calculateFuelPoints(20, AerospaceEngineType.FUEL_CELL)).toBe(1200);
  });

  it('floors fractional fuel tonnage results', () => {
    // 0.5 × 80 = 40 (exact, no flooring)
    expect(calculateFuelPoints(0.5, AerospaceEngineType.FUSION)).toBe(40);
    // 0.51 × 80 = 40.8 → floor → 40
    expect(calculateFuelPoints(0.51, AerospaceEngineType.FUSION)).toBe(40);
  });

  it('round-trips catalog fuel points through tons without losing a point', () => {
    // The loader stores fuelTons = fuelPoints / rate; 123 / 60 * 60 is
    // 122.99999999999999 in floating point. Pinned MegaMek floors with a
    // 0.001 tolerance (Aero.java:1082 at 48fcb2f64:
    // `fuel = (int) Math.floor(pointsPerTon * fuelTons + 0.001)`).
    expect(calculateFuelPoints(123 / 60, AerospaceEngineType.FUEL_CELL)).toBe(
      123,
    );
    for (const engine of Object.values(AerospaceEngineType)) {
      const rate = FUEL_POINTS_PER_TON[engine];
      for (let points = 0; points <= 3000; points++) {
        if (calculateFuelPoints(points / rate, engine) !== points) {
          throw new Error(`${engine}: ${points} points round-trip lost`);
        }
      }
    }
  });

  it('tolerates only float noise, not a real fraction of a point', () => {
    // 0.998 points + 0.001 stays below 1; a 0.01 tolerance would round it up.
    expect(calculateFuelPoints(0.998 / 80, AerospaceEngineType.FUSION)).toBe(0);
  });
});
