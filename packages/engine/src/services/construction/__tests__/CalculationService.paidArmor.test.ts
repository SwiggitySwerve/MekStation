/**
 * Focused paid-armor tests for CalculationService.calculations, CalculationService,
 * and ValidationService weight checks.
 *
 * Pinned upstream authority (`config/reference-policy/derivation.json` `goalPins`):
 * - `megamek` `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `verifier/TestEntity.java:584-586,600-616,1017-1021` (`getWeightArmor` =
 *     `getLabArmorTonnage` for uniform armor; `getWeightAllocatedArmor` for patchwork)
 */

import fs from 'node:fs';
import path from 'node:path';

import type { IEditableMech } from '@/services/construction/editableMech.types';
import type { IRawSerializedUnit } from '@/services/units/unitLoaderService/types';

import { CalculationService } from '@/services/construction/CalculationService';
import {
  calculateEditableArmorWeight,
  calculateEditableComponentWeight,
} from '@/services/construction/CalculationService.calculations';
import {
  buildEditableMechProjectionInput,
  projectEditableMech,
} from '@/services/construction/editableMechProjection';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { UnitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { CockpitType } from '@/types/construction/CockpitType';
import { EngineType } from '@/types/construction/EngineType';
import { GyroType } from '@/types/construction/GyroType';
import { HeatSinkType } from '@/types/construction/HeatSinkType';
import { InternalStructureType } from '@/types/construction/InternalStructureType';
import { TechBase } from '@/types/enums/TechBase';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      fs.readFileSync(
        path.join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));

/**
 * 50 t BattleMech with fixed non-armor/non-sink mass of 18.5 t:
 * structure (5.0) + standard 200 engine (8.5) + standard gyro (2.0) + cockpit (3.0) = 18.5 t.
 * Allocated armor = 128 pts Standard = 8.0 t (total 26.5 t if allocated weight is used).
 */
function createMech(overrides: Partial<IEditableMech> = {}): IEditableMech {
  return {
    id: 'paid-armor-calc-mech',
    chassis: 'Hunchback',
    variant: 'HBK-4G',
    tonnage: 50,
    techBase: TechBase.INNER_SPHERE,
    engineType: EngineType.STANDARD,
    engineRating: 200,
    walkMP: 4,
    structureType: InternalStructureType.STANDARD,
    gyroType: GyroType.STANDARD,
    cockpitType: CockpitType.STANDARD,
    armorType: ArmorTypeEnum.STANDARD,
    armorAllocation: {
      head: 8,
      centerTorso: 20,
      centerTorsoRear: 6,
      leftTorso: 14,
      leftTorsoRear: 4,
      rightTorso: 14,
      rightTorsoRear: 4,
      leftArm: 14,
      rightArm: 14,
      leftLeg: 15,
      rightLeg: 15,
    },
    heatSinkType: HeatSinkType.SINGLE,
    heatSinkCount: 10,
    equipment: [],
    isDirty: false,
    ...overrides,
  };
}

describe('CalculationService.calculations — uniform paid armor vs patchwork allocated armor', () => {
  const calculationService = new CalculationService();

  beforeAll(async () => {
    await getEquipmentRegistry().initialize();
    await getEquipmentLookupService().initialize();
  });

  it('uses explicit live armorTonnage (including 0) for uniform BattleMechs in mass', () => {
    // Under-allocated: 128 pts (8 t allocated), but 32.0 t paid -> 18.5 + 32.0 = 50.5 t (OVERWEIGHT).
    const underAllocatedOverweight = createMech({ armorTonnage: 32 });
    expect(calculateEditableArmorWeight(underAllocatedOverweight)).toBe(32);
    expect(calculateEditableComponentWeight(underAllocatedOverweight)).toBe(
      50.5,
    );
    expect(
      calculationService.calculateTotals(underAllocatedOverweight).totalWeight,
    ).toBe(50.5);

    // Explicit 0 t paid with 128 allocated pts -> armor weight is 0 t (total 18.5 t), NOT 8.0 t.
    const zeroPaid = createMech({ armorTonnage: 0 });
    expect(calculateEditableArmorWeight(zeroPaid)).toBe(0);
    expect(calculateEditableComponentWeight(zeroPaid)).toBe(18.5);
    expect(calculationService.calculateTotals(zeroPaid).totalWeight).toBe(18.5);

    // Over-allocated non-zero paid: 5.0 t paid with 128 pts -> armor weight is 5.0 t (total 23.5 t).
    const overAllocatedPaid = createMech({ armorTonnage: 5 });
    expect(calculateEditableArmorWeight(overAllocatedPaid)).toBe(5);
    expect(calculateEditableComponentWeight(overAllocatedPaid)).toBe(23.5);
  });

  it('ignores paidTonnage and live armorTonnage on patchwork BattleMechs (Victor VTR-9K2 St. James)', () => {
    const raw = JSON.parse(
      fs.readFileSync(
        path.join(
          process.cwd(),
          'public/data/units/battlemechs/5-civil-war/standard/Victor VTR-9K2 (St. James).json',
        ),
        'utf8',
      ),
    ) as IRawSerializedUnit;
    const loader = new UnitLoaderService();
    const state = loader.mapToUnitState(raw, true);
    const projected = projectEditableMech(
      buildEditableMechProjectionInput(state),
      4,
    );

    const withOverride: IEditableMech = {
      ...projected,
      armorTonnage: 99,
    };
    expect(calculateEditableArmorWeight(withOverride)).toBe(14.5);
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, -1])(
    'fails closed on invalid explicit live armorTonnage (%s)',
    (bad) => {
      const mech = createMech({ armorTonnage: bad });
      expect(Number.isNaN(calculateEditableArmorWeight(mech))).toBe(true);
      expect(
        Number.isNaN(calculationService.calculateTotals(mech).totalWeight),
      ).toBe(true);
    },
  );
});
