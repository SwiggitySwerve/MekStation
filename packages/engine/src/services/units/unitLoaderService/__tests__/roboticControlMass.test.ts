import { renderHook } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { useUnitCalculations } from '@/hooks/useUnitCalculations';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { applyTonnageChange } from '@/stores/unit/useUnitStructureStore.helpers';
import { Era } from '@/types/temporal/Era';
import { createCalculatedEquipment } from '@/unit-editor/unitEquipmentAddition';
import {
  getEquipmentSlotIssues,
  getSlotPlacementSummary,
} from '@/utils/construction/slotOperations/placement';
import { getEquipmentPayloadWeight } from '@/utils/equipment/equipmentWeightAccounting';
import { serializeCustomUnitState } from '@/utils/serialization/CustomUnitSerializer';

import revenant from '../../../../../../../public/data/units/battlemechs/5-civil-war/experimental/Revenant UBM-1A.json';
import { parseUnit } from '../unitContractAdapter';
import { UnitLoaderService } from '../unitLoader';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      readFileSync(
        join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));
beforeAll(async () => {
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
});

const id = 'smartroboticcontrolsystem';
const loader = new UnitLoaderService();

// mm-data 50f7efef Revenant UBM-1A.mtf:40. MegaMek 48fcb2f64
// MiscType.java:745-767,5161-5170 charges 5% with no critical slots.
it('counts exactly one unlocated 1.5 t control before and after saving', () => {
  const original = loader.mapToUnitState(revenant, true);
  const saved = serializeCustomUnitState(original, {
    id: 'revenant-mass',
    chassis: revenant.chassis,
    variant: revenant.model,
    era: Era.CIVIL_WAR,
  });
  expect(saved.equipment.filter((item) => item.id === id)).toEqual([
    expect.objectContaining({ id, location: 'Unallocated' }),
  ]);
  for (const state of [
    original,
    loader.mapToUnitState(parseUnit(saved), false),
  ]) {
    const controls = state.equipment.filter((item) => item.equipmentId === id);
    expect(controls).toHaveLength(1);
    expect(controls[0].weight).toBe(1.5);
    expect(controls[0].criticalSlots).toBe(0);
    expect(controls[0].location).toBeUndefined();
    expect(controls[0].slots).toBeUndefined();
    expect(getSlotPlacementSummary(controls).unplacedItems).toBe(0);
    expect(
      getEquipmentSlotIssues(
        controls,
        state.configuration,
        state.engineType,
        state.gyroType,
      ),
    ).toEqual([]);
    const { result } = renderHook(() =>
      useUnitCalculations(
        state.tonnage,
        state,
        state.armorTonnage,
        state.configuration,
      ),
    );
    expect(
      result.current.totalStructuralWeight +
        getEquipmentPayloadWeight(state.equipment),
    ).toBe(30);
  }
});

it('prices an added control and resizes it across half-ton steps', () => {
  const state = loader.mapToUnitState(revenant, true);
  const definition = getEquipmentLookupService().getById(id);
  if (!definition) throw new Error('Missing standard SRCS definition');
  const added = createCalculatedEquipment(definition, 'test-control', state);
  expect(added.weight).toBe(1.5);
  const resized = applyTonnageChange({
    ...state,
    equipment: [added],
    oldTonnage: state.tonnage,
    newTonnage: 35,
    enhancement: null,
  });
  expect(
    resized.equipment.find((item) => item.equipmentId === id)?.weight,
  ).toBe(2);
});
