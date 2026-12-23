/**
 * Focused tonnage-precision tests for UnitFactoryService.
 *
 * Verifies UnitFactoryService shares the hundredths-of-a-ton overweight owner
 * (packages/engine/src/utils/validation/unitWeight.ts, pinned MegaMek
 * 48fcb2f64a1b3f2d575707ce5653dad64927b587 TestEntity.java:1083) and fails
 * closed on unavailable weights without forging zero.
 */

import { UnitFactoryService } from '@/services/units/UnitFactoryService';
import { MechConfiguration, UnitType } from '@/types/unit/BattleMechInterfaces';
import { ISerializedUnit } from '@/types/unit/UnitSerialization';

let totalWeightOverride: number | undefined;

jest.mock('@/services/units/UnitFactoryService.calculations', () => {
  const actual = jest.requireActual(
    '@/services/units/UnitFactoryService.calculations',
  );
  return {
    ...actual,
    calculateTotalWeight: (...args: unknown[]) =>
      totalWeightOverride !== undefined
        ? totalWeightOverride
        : actual.calculateTotalWeight(...args),
  };
});

jest.mock('@/services/equipment/EquipmentRegistry', () => ({
  getEquipmentRegistry: jest.fn().mockReturnValue({
    isReady: jest.fn().mockReturnValue(false),
    lookup: jest.fn().mockReturnValue({
      found: true,
      equipment: { name: 'Test Equipment' },
    }),
  }),
}));

function createSerializedUnit(
  overrides: Partial<ISerializedUnit> = {},
): ISerializedUnit {
  return {
    id: 'precision-unit-001',
    chassis: 'Hunchback',
    model: 'HBK-4G',
    variant: 'Standard',
    unitType: UnitType.BATTLEMECH,
    configuration: MechConfiguration.BIPED,
    tonnage: 50,
    techBase: 'INNER_SPHERE',
    rulesLevel: 'STANDARD',
    era: 'SUCCESSION_WARS',
    year: 3025,
    engine: { type: 'STANDARD', rating: 200 },
    gyro: { type: 'STANDARD' },
    cockpit: 'STANDARD',
    structure: { type: 'STANDARD' },
    armor: {
      type: 'STANDARD',
      allocation: {
        HEAD: 9,
        CENTER_TORSO: { front: 16, rear: 5 },
        LEFT_TORSO: { front: 12, rear: 4 },
        RIGHT_TORSO: { front: 12, rear: 4 },
        LEFT_ARM: 10,
        RIGHT_ARM: 10,
        LEFT_LEG: 12,
        RIGHT_LEG: 12,
      },
    },
    heatSinks: { type: 'SINGLE', count: 10 },
    movement: { walk: 4, jump: 0 },
    equipment: [],
    criticalSlots: {
      HEAD: [null, null, null, null, null, null],
    },
    quirks: [],
    ...overrides,
  };
}

describe('UnitFactoryService hundredths-of-a-ton precision', () => {
  const factory = new UnitFactoryService();

  afterEach(() => {
    totalWeightOverride = undefined;
  });

  it('accepts floating-point noise at the tonnage limit with zero remaining tonnage', () => {
    totalWeightOverride = 50 + 1e-14;

    const result = factory.createFromSerialized(createSerializedUnit());
    expect(result.success).toBe(true);
    expect(result.unit?.isValid).toBe(true);
    expect(result.unit?.totalWeight).toBe(50);
    expect(result.unit?.remainingTonnage).toBe(0);
  });

  it('rejects a real +0.01 t overage and computes exact hundredths remaining tonnage', () => {
    totalWeightOverride = 50.010000000000005;

    const result = factory.createFromSerialized(createSerializedUnit());
    expect(result.success).toBe(true);
    expect(result.unit?.isValid).toBe(false);
    expect(result.unit?.totalWeight).toBe(50.01);
    expect(result.unit?.remainingTonnage).toBe(-0.01);
  });

  it('shares the half-hundredth rounding boundary with assessUnitWeight', () => {
    totalWeightOverride = 50.004;
    const atLimit = factory.createFromSerialized(createSerializedUnit());
    expect(atLimit.unit?.isValid).toBe(true);
    expect(atLimit.unit?.totalWeight).toBe(50);
    expect(atLimit.unit?.remainingTonnage).toBe(0);

    totalWeightOverride = 50.005;
    const overLimit = factory.createFromSerialized(createSerializedUnit());
    expect(overLimit.unit?.isValid).toBe(false);
    expect(overLimit.unit?.totalWeight).toBe(50.01);
    expect(overLimit.unit?.remainingTonnage).toBe(-0.01);
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
    'fails closed on unavailable total weight (%s) without forging zero',
    (badWeight) => {
      totalWeightOverride = badWeight;

      const result = factory.createFromSerialized(createSerializedUnit());
      expect(result.success).toBe(true);
      expect(result.unit?.isValid).toBe(false);
      expect(Number.isNaN(result.unit?.totalWeight)).toBe(true);
      expect(Number.isNaN(result.unit?.remainingTonnage)).toBe(true);
    },
  );

  it.each([Number.NaN, Number.POSITIVE_INFINITY])(
    'fails closed on unavailable serialized tonnage (%s)',
    (badTonnage) => {
      totalWeightOverride = 30;

      const result = factory.createFromSerialized(
        createSerializedUnit({ tonnage: badTonnage }),
      );
      expect(result.success).toBe(true);
      expect(result.unit?.isValid).toBe(false);
      expect(Number.isNaN(result.unit?.remainingTonnage)).toBe(true);
    },
  );
});
