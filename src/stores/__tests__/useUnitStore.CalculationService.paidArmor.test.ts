import fs from 'node:fs';
import path from 'node:path';

import type { IRawSerializedUnit } from '@/services/units/unitLoaderService/types';

import {
  buildEditableMechProjectionInput,
  projectEditableMech,
} from '@/services/construction/editableMechProjection';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';
import { UnitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { createUnitStore } from '@/stores/useUnitStore';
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

describe('editable mech projection of the uniform paid armor budget', () => {
  beforeAll(async () => {
    await getEquipmentRegistry().initialize();
    await getEquipmentLookupService().initialize();
  });

  it('keeps the reopened paid armor tonnage, including 0', () => {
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

    const projected = projectEditableMech(
      buildEditableMechProjectionInput(reopened),
      3,
    );
    expect(projected.armorTonnage).toBe(19);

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
  });
});
