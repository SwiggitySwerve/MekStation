import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';

import { WeightOverflowValidation } from '@/services/validation/rules/universal/WeightOverflowValidation';
import { Era, RulesLevel, TechBase } from '@/types/enums';
import { EquipmentCategory } from '@/types/equipment/EquipmentCategory';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  UnitCategory,
  type IUnitValidationContext,
} from '@/types/validation/UnitValidationInterfaces';
import { projectMechWeight } from '@/utils/validation/mechValidationProjection';
import {
  assessUnitWeight,
  type IUnitOverweightContext,
} from '@/utils/validation/unitWeight';

function mount(instanceId: string, weight: number): IMountedEquipmentInstance {
  return {
    instanceId,
    equipmentId: instanceId,
    name: instanceId,
    category: EquipmentCategory.ENERGY_WEAPON,
    techBase: TechBase.INNER_SPHERE,
    weight,
    criticalSlots: 1,
    heat: 0,
    isRemovable: true,
    isRearMounted: false,
    isOmniPodMounted: false,
  };
}

function makeOverflowContext(
  allocatedWeight: number,
  maxWeight: number,
): IUnitValidationContext {
  return {
    unitType: UnitType.BATTLEMECH,
    unitCategory: UnitCategory.MECH,
    techBase: TechBase.INNER_SPHERE,
    cache: new Map(),
    options: {},
    unit: {
      id: 'mech-precision',
      name: 'Precision Test Mech',
      unitType: UnitType.BATTLEMECH,
      techBase: TechBase.INNER_SPHERE,
      rulesLevel: RulesLevel.STANDARD,
      introductionYear: 3050,
      era: Era.CLAN_INVASION,
      weight: maxWeight,
      cost: 1000,
      battleValue: 100,
      allocatedWeight,
      maxWeight,
    },
  };
}

describe('projectMechWeight precision and raw-sum preservation', () => {
  it('agrees with assessUnitWeight and WeightOverflowValidation on sub-hundredth drift (50.004 / 50)', () => {
    const result = projectMechWeight(
      {
        tonnage: 50,
        equipment: [mount('item-a', 10.004)],
      },
      40,
    );

    // Raw intermediate sum is preserved before the final decision boundary.
    expect(result.allocatedWeight).toBeCloseTo(50.004, 12);
    expect(result.structuralWeight).toBe(40);
    expect(result.equipmentWeight).toBe(10.004);
    expect(result.remainingWeight).toBe(0);
    expect(Object.is(result.remainingWeight, -0)).toBe(false);
    expect(result.isValid).toBe(true);

    const overflow = WeightOverflowValidation.validate(
      makeOverflowContext(result.allocatedWeight, result.maxWeight),
    );
    expect(overflow.passed).toBe(true);
  });

  it('preserves raw item weights when summing many small contributions instead of rounding per item', () => {
    // 15 items * 0.0004 t = 0.006 t -> rounds to 0.01 t over 50 t cap.
    // Rounding each item individually would lose all 15 contributions to 0.
    const smallItems = Array.from({ length: 15 }, (_, index) =>
      mount('micro-' + index, 0.0004),
    );

    const result = projectMechWeight(
      { tonnage: 50, equipment: smallItems },
      50,
    );

    expect(result.equipmentWeight).toBeCloseTo(0.006, 12);
    expect(result.allocatedWeight).toBeCloseTo(50.006, 12);
    expect(result.remainingWeight).toBe(-0.01);
    expect(result.isValid).toBe(false);
  });

  it('keeps empty tonnage=0 defaulting to 20t while detecting NaN and Infinity as invalid', () => {
    const empty = projectMechWeight({ tonnage: 0, equipment: [] }, 10);
    expect(empty.maxWeight).toBe(20);
    expect(empty.remainingWeight).toBe(10);
    expect(empty.isValid).toBe(true);

    const nanTonnage = projectMechWeight(
      { tonnage: Number.NaN, equipment: [] },
      10,
    );
    expect(nanTonnage.maxWeight).toBeNaN();
    expect(nanTonnage.remainingWeight).toBeNaN();
    expect(nanTonnage.isValid).toBe(false);

    const nanStructural = projectMechWeight(
      { tonnage: 50, equipment: [] },
      Number.NaN,
    );
    expect(nanStructural.allocatedWeight).toBeNaN();
    expect(nanStructural.remainingWeight).toBeNaN();
    expect(nanStructural.isValid).toBe(false);

    const infStructural = projectMechWeight(
      { tonnage: 50, equipment: [] },
      Number.POSITIVE_INFINITY,
    );
    expect(infStructural.remainingWeight).toBeNaN();
    expect(infStructural.isValid).toBe(false);
  });
});

const getRemainingWeight = (maxWeight: number, used: number): number =>
  assessUnitWeight(used, maxWeight).remaining;
const isWithinWeightLimit = (
  maxWeight: number,
  used: number,
  context?: IUnitOverweightContext,
): boolean => !assessUnitWeight(used, maxWeight, context).overweight;
const getWeightOverflow = (
  maxWeight: number,
  used: number,
  context?: IUnitOverweightContext,
): number => {
  const { excess } = assessUnitWeight(used, maxWeight, context);
  return Number.isFinite(excess) ? Math.max(0, excess) : Number.NaN;
};

describe('assessUnitWeight hundredths boundary and NaN handling', () => {
  it('treats sub-hundredth drift as within limit with zero overflow and zero remaining', () => {
    expect(getRemainingWeight(50, 50.004)).toBe(0);
    expect(Object.is(getRemainingWeight(50, 50.004), -0)).toBe(false);
    expect(isWithinWeightLimit(50, 50.004)).toBe(true);
    expect(getWeightOverflow(50, 50.004)).toBe(0);

    expect(getRemainingWeight(50, 50.005)).toBe(-0.01);
    expect(isWithinWeightLimit(50, 50.005)).toBe(false);
    expect(getWeightOverflow(50, 50.005)).toBe(0.01);
  });

  it('distinguishes design capacity from family-specific excess when unit context is supplied', () => {
    const aero = { unitType: UnitType.AEROSPACE };
    // Pinned MegaMek 48fcb2f64: TestXMLOption.java:54-55, TestEntity.java:1083 -> +0.25t aero allowance.
    expect(getRemainingWeight(50, 50.25)).toBe(-0.25);
    expect(isWithinWeightLimit(50, 50.25, aero)).toBe(true);
    expect(getWeightOverflow(50, 50.25, aero)).toBe(0);

    expect(getRemainingWeight(50, 50.3)).toBe(-0.3);
    expect(isWithinWeightLimit(50, 50.3, aero)).toBe(false);
    expect(getWeightOverflow(50, 50.3, aero)).toBe(0.05);
  });

  it('fails closed on nonpositive or non-finite whole-unit tonnage while allowing 0 used and tiny positive design', () => {
    for (const [maxWeight, allocatedWeight] of [
      [0, 0],
      [-0, 0],
      [-0.001, 0],
      [50, -0.001],
      [50, Number.NaN],
      [Number.NaN, 50],
      [50, Number.POSITIVE_INFINITY],
      [Number.POSITIVE_INFINITY, 50],
      [50, Number.NEGATIVE_INFINITY],
    ] as const) {
      expect(getRemainingWeight(maxWeight, allocatedWeight)).toBeNaN();
      expect(isWithinWeightLimit(maxWeight, allocatedWeight)).toBe(false);
      expect(getWeightOverflow(maxWeight, allocatedWeight)).toBeNaN();
    }

    expect(getRemainingWeight(50, 0)).toBe(50);
    expect(isWithinWeightLimit(50, 0)).toBe(true);
    expect(getWeightOverflow(50, 0)).toBe(0);

    expect(getRemainingWeight(0.004, 0.004)).toBe(0);
    expect(isWithinWeightLimit(0.004, 0.004)).toBe(true);
    expect(getWeightOverflow(0.004, 0.004)).toBe(0);
  });
});
