/**
 * Installed combat-vehicle engine weights.
 * Independent arithmetic: MegaMek 48fcb2f64a1b Engine.java:396-460.
 * These fixtures are combat vehicles, not support vehicles.
 */

import {
  EngineType,
  isFusionEngineType,
  VehicleOnlyEngineType,
} from '@/types/construction/EngineType';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';

import {
  computeSupportVehicleEngineWeight,
  computeVehicleEngineWeight,
  validateVehicleEngine,
} from '../engine';
import { requiresPowerAmplifiers } from '../powerAmplifier';

const TRACKED = { tonnage: 50, motionType: GroundMotionType.TRACKED };

describe('computeVehicleEngineWeight', () => {
  it.each([
    [EngineType.STANDARD, 13],
    [EngineType.XL_IS, 7],
    [EngineType.XL_CLAN, 7],
    [EngineType.LIGHT, 10],
    [EngineType.XXL, 4.5],
    [EngineType.COMPACT, 19.5],
    [EngineType.ICE, 17],
    [EngineType.FUEL_CELL, 10.5],
    [EngineType.FISSION, 22.5],
    // No case in Java's combat switch: base weight, unshielded.
    [VehicleOnlyEngineType.STEAM, 8.5],
    [VehicleOnlyEngineType.BATTERY, 8.5],
    [VehicleOnlyEngineType.NONE, 0],
  ])('installs rating 200 %s at %s tons', (engineType, expected) => {
    expect(computeVehicleEngineWeight(200, engineType, TRACKED)).toBe(expected);
  });

  it('enforces the 5-ton fission minimum before shielding', () => {
    expect(computeVehicleEngineWeight(25, EngineType.FISSION, TRACKED)).toBe(
      7.5,
    );
  });

  it('looks up a rating between table entries at the next multiple of 5', () => {
    // 52 t at cruise 3 = 156, treated as 160: 6 * 1.5 = 9.
    expect(computeVehicleEngineWeight(156, EngineType.STANDARD, TRACKED)).toBe(
      9,
    );
    expect(computeVehicleEngineWeight(160, EngineType.STANDARD, TRACKED)).toBe(
      9,
    );
  });

  it('preserves the minimum lookup rating of 10 before shielding', () => {
    expect(computeVehicleEngineWeight(7, EngineType.STANDARD, TRACKED)).toBe(1);
  });

  it('matches the loaded Tamerlane Magna 155 installed engine term', () => {
    // Pinned runtime-reference/pinned-results/Tamerlane Strike Sled (Flamer).json:
    // engineRating 155, engineWeight 8.5. This does not prove its total weight.
    expect(
      computeVehicleEngineWeight(155, EngineType.STANDARD, {
        tonnage: 20,
        motionType: GroundMotionType.HOVER,
      }),
    ).toBe(8.5);
  });

  it.each([EngineType.STANDARD, EngineType.ICE, EngineType.FUEL_CELL])(
    'enforces the rounded hover minimum for %s',
    (engineType) => {
      expect(
        computeVehicleEngineWeight(25, engineType, {
          tonnage: 52,
          motionType: GroundMotionType.HOVER,
        }),
      ).toBe(10.5);
    },
  );

  it('does not apply the hover minimum to VTOL combat vehicles', () => {
    expect(
      computeVehicleEngineWeight(25, EngineType.STANDARD, {
        tonnage: 30,
        motionType: GroundMotionType.VTOL,
      }),
    ).toBe(1);
  });
});

describe('computeSupportVehicleEngineWeight', () => {
  const M = GroundMotionType;

  it.each([
    // 0.013 * (4 + 1) * multiplier * 20 t, before minima (Engine.java:464-468)
    [EngineType.STANDARD, 2, 5],
    [EngineType.FISSION, 2, 5],
    [EngineType.STANDARD, 3, 1.5],
  ] as const)(
    'applies the %s minimum at tech rating %s',
    (engine, tech, tons) => {
      const context = { tonnage: 20, motionType: M.TRACKED, cruiseMP: 1 };
      expect(
        computeSupportVehicleEngineWeight(0, engine, {
          ...context,
          engineTechRating: tech,
        }),
      ).toBe(tons);
    },
  );

  it('defaults to tech rating D and sends non-support engines to the combat formula', () => {
    const context = { tonnage: 50, motionType: M.WHEELED, cruiseMP: 3 };
    expect(
      computeSupportVehicleEngineWeight(
        0,
        VehicleOnlyEngineType.BATTERY,
        context,
      ),
    ).toBe(6);
    expect(
      computeSupportVehicleEngineWeight(150, EngineType.XL_IS, context),
    ).toBe(computeVehicleEngineWeight(150, EngineType.XL_IS, context));
  });
});

it.each(Object.values(VehicleOnlyEngineType))(
  'treats %s as non-fusion, needing power amplifiers (Engine.isFusion)',
  (engineType) => {
    expect(isFusionEngineType(engineType)).toBe(false);
    expect(requiresPowerAmplifiers(engineType)).toBe(true);
  },
);

it('validates a NONE engine as engineless (TestSupportVehicle.java:1015)', () => {
  const none = VehicleOnlyEngineType.NONE;
  expect(
    validateVehicleEngine(10, 0, none, GroundMotionType.HOVER),
  ).toMatchObject({ isValid: true, engineRating: 0, engineWeight: 0 });
  expect(
    validateVehicleEngine(10, 1, none, GroundMotionType.TRACKED).errors,
  ).toEqual([
    expect.objectContaining({
      message: 'An absent engine (NONE) cannot provide positive cruise MP',
    }),
  ]);
});

// Java has no motion-type engine rule (Engine.isValidEngine, TestTank,
// CVChassisView.getAvailableEngines); the corpus has ICE, Fuel Cell and
// Fission hovers, ICE VTOLs and ICE WiGEs. Support vehicles are checked by
// SVEngine.isValidFor, which is not about fusion either.
it.each([
  GroundMotionType.HOVER,
  GroundMotionType.VTOL,
  GroundMotionType.WIGE,
  GroundMotionType.HYDROFOIL,
])('reports no fusion error for non-fusion engines on %s', (motionType) => {
  for (const engineType of [
    EngineType.ICE,
    EngineType.FUEL_CELL,
    EngineType.FISSION,
    VehicleOnlyEngineType.BATTERY,
    VehicleOnlyEngineType.STEAM,
  ]) {
    expect(validateVehicleEngine(20, 4, engineType, motionType).errors).toEqual(
      [],
    );
  }
});

describe('the slow-vehicle warning', () => {
  const warningsAt = (cruiseMP: number, engine: EngineType) =>
    validateVehicleEngine(20, cruiseMP, engine, GroundMotionType.WHEELED)
      .warnings;

  it('is given to a vehicle that cruises at 1 MP', () => {
    expect(warningsAt(1, EngineType.STANDARD)).toEqual([
      'Cruise MP of 1 is legal but results in a very slow vehicle',
    ]);
  });

  it('is not given to a trailer that does not move', () => {
    expect(warningsAt(0, EngineType.STANDARD)).toEqual([]);
  });
});
