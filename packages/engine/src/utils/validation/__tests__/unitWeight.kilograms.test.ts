import { UnitType } from '@/types/unit/BattleMechInterfaces';

import {
  assessUnitWeight,
  assessWeightCap,
  assessWeightWithAllowance,
  isOverWeightCap,
  unitOverweightContextFromRecord,
  unitOverweightErrors,
} from '../unitWeight';

// MegaMek 48fcb2f64 RoundWeight.java:51-52,90-96 and
// TestBattleArmor.java:1033-1063. The squad allowance is not a suit allowance.
it.each([
  [{ unitType: UnitType.SUPPORT_VEHICLE }, 4.999],
  [{ unitType: 'SupportTank' }, 4.054],
  [{ unitType: 'SupportVTOL' }, 2.263],
  [{ isSupportVehicle: true }, 4.999],
  [{ isFixedWingSupport: true }, 4.999],
  [{ unitType: 'ConvFighter', subType: 'FixedWingSupport' }, 4.999],
  [{ sourceUnitType: 'FixedWingSupport' }, 4.999],
  [{ unitType: UnitType.PROTOMECH }, 2],
  [{ unitType: 'ProtoMek' }, 9],
] as const)('retains a single kg on either side of %j', (context, capacity) => {
  expect(assessUnitWeight(capacity + 0.001, capacity, context)).toEqual({
    design: capacity,
    allocated: Math.round((capacity + 0.001) * 1000) / 1000,
    remaining: -0.001,
    limit: capacity,
    excess: 0.001,
    overweight: true,
  });
  expect(assessUnitWeight(capacity - 0.001, capacity, context).remaining).toBe(
    0.001,
  );
  expect(assessUnitWeight(capacity + 1e-13, capacity, context).remaining).toBe(
    0,
  );
  expect(
    assessWeightWithAllowance(capacity + 0.001, capacity, 0, context)
      .overweight,
  ).toBe(true);
});

it('reports actual kilograms even when both values display as five tons', () => {
  const ctx = unitOverweightContextFromRecord({
    unitType: UnitType.CONVENTIONAL_FIGHTER,
    nativeAerospaceConstruction: { unitType: 'FixedWingSupport' },
  });
  expect(unitOverweightErrors(5, 4.999, ctx)).toEqual([
    'Total weight (5,000 kg) exceeds tonnage (4,999 kg)',
  ]);
  expect(assessUnitWeight(4.995, 4.999, ctx).remaining).toBe(0.004);
});

it.each([UnitType.BATTLE_ARMOR, 'BattleArmor'])(
  'applies the squad allowance once for %s',
  (unitType) => {
    const ctx = { unitType };
    expect(assessUnitWeight(3.25, 3, ctx).overweight).toBe(false);
    expect(assessUnitWeight(3.251, 3, ctx)).toMatchObject({
      limit: 3.25,
      excess: 0.001,
      remaining: -0.251,
      overweight: true,
    });
    expect(assessWeightCap(0.751, 0.75, 'kilogram').overweight).toBe(true);
  },
);

it('uses a whole kilogram at individual equipment limits, including a zero arm limit', () => {
  expect(isOverWeightCap(0.001, 0, 'kilogram')).toBe(true);
  expect(isOverWeightCap(0, 0, 'kilogram')).toBe(false);
  expect(isOverWeightCap(0.004, 0)).toBe(false);
  expect(assessWeightCap(0.750499, 0.75, 'kilogram').overweight).toBe(false);
  expect(assessWeightCap(0.7505, 0.75, 'kilogram').excess).toBe(0.001);
  expect(assessWeightCap(-1e-12, 0.75, 'kilogram').allocated).toBeNaN();
  expect(
    assessWeightCap(Number.MAX_SAFE_INTEGER / 200, 1, 'kilogram').allocated,
  ).toBeNaN();
});

it('preserves hundredths for 5 t support, ordinary light vehicles and Mek designs', () => {
  for (const [ctx, cap] of [
    [{ isSupportVehicle: true }, 5],
    [{ isFixedWingSupport: true }, 5],
    [{ unitType: UnitType.VEHICLE }, 2],
    [{ unitType: UnitType.BATTLEMECH }, 50],
    [{}, 4],
  ] as const) {
    expect(assessUnitWeight(cap + 0.004, cap, ctx).remaining).toBe(0);
    expect(assessUnitWeight(cap + 0.005, cap, ctx).remaining).toBe(-0.01);
  }
});
