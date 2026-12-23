import fs from 'node:fs';
import path from 'node:path';

import type { IEditableMech } from '@/services/construction/editableMech.types';
import type { IRawSerializedUnit } from '@/services/units/unitLoaderService/types';

import { CalculationService } from '@/services/construction/CalculationService';
import { calculateEditableArmorWeight } from '@/services/construction/CalculationService.calculations';
import {
  buildEditableMechProjectionInput,
  projectEditableMech,
} from '@/services/construction/editableMechProjection';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';
import { UnitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { createUnitStore } from '@/stores/useUnitStore';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { Era } from '@/types/temporal/Era';
import { serializeCustomUnitState } from '@/utils/serialization/CustomUnitSerializer';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      fs.readFileSync(
        path.join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));

describe('CalculationService.calculations — uniform paid armor vs patchwork allocated armor', () => {
  beforeAll(async () => {
    await getEquipmentRegistry().initialize();
    await getEquipmentLookupService().initialize();
  });

  it('uses reopened bvContext.source.armor.paidTonnage (including 0) and drops it when armorType changes', () => {
    const raw = JSON.parse(
      fs.readFileSync(
        path.join(
          process.cwd(),
          'public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json',
        ),
        'utf8',
      ),
    ) as IRawSerializedUnit;
    const loader = new UnitLoaderService();
    const store = createUnitStore(loader.mapToUnitState(raw, true));
    // Lower CT to 0/0 (243 pts = 15.5 t allocated), paid remains 19 t.
    store.getState().setLocationArmor(MechLocation.CENTER_TORSO, 0, 0);
    const saved = serializeCustomUnitState(store.getState(), {
      id: 'atlas-calc-reopen',
      chassis: store.getState().chassis,
      variant: store.getState().model,
      era: Era.STAR_LEAGUE,
    });
    const reopened = loader.mapToUnitState(
      parseUnit(JSON.parse(JSON.stringify(saved))),
      false,
    );

    // A legacy projection can omit the live budget and still retain its source.
    const projected = projectEditableMech(
      buildEditableMechProjectionInput(reopened),
      3,
    );
    expect(projected.armorTonnage).toBe(19);
    const legacyProjection = { ...projected, armorTonnage: undefined };
    expect(calculateEditableArmorWeight(legacyProjection)).toBe(19);
    expect(calculateEditableArmorWeight(projected)).toBe(19);

    // Changing armorType away from loaded baseline drops stale source paidTonnage when live armorTonnage is absent.
    const changedType: IEditableMech = {
      ...legacyProjection,
      armorType: ArmorTypeEnum.HARDENED,
    };
    // 243 pts Hardened (8 pts/t) = 30.375 -> 30.5 t.
    expect(calculateEditableArmorWeight(changedType)).toBe(30.5);

    // Explicit 0 t paid reopened through bvContext:
    store.getState().setArmorTonnage(0);
    const savedZero = serializeCustomUnitState(store.getState(), {
      id: 'atlas-calc-zero',
      chassis: store.getState().chassis,
      variant: store.getState().model,
      era: Era.STAR_LEAGUE,
    });
    const reopenedZero = loader.mapToUnitState(
      parseUnit(JSON.parse(JSON.stringify(savedZero))),
      false,
    );
    const projectedZero = projectEditableMech(
      buildEditableMechProjectionInput(reopenedZero),
      3,
    );
    expect(projectedZero.armorTonnage).toBe(0);
    expect(calculateEditableArmorWeight(projectedZero)).toBe(0);
    expect(
      calculateEditableArmorWeight({
        ...projectedZero,
        armorTonnage: undefined,
      }),
    ).toBe(0);
  });
});
