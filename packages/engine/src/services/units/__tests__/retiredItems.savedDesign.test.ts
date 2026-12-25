/**
 * Records the pickers no longer offer (equipmentFamilyFit.ts) stay on a saved
 * design: it opens with the same items, weight and Battle Value, and its
 * download names what MegaMek does not know.
 */

import type { IFullUnit } from '@/services/units/CanonicalUnitService';
import type { UnitData } from '@/utils/construction/validate-bv-types';

import { VARIABLE_PRICES } from '@/lib/unit-cost/mechVariablePrices';
import {
  buildEditableMechBVInput,
  buildEditableMechProjectionInput,
  projectEditableMech,
} from '@/services/construction/editableMechProjection';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import { hydrateClawStateFromFullUnit } from '@/simulation/runner/UnitHydrationMovement';
import { TechBase } from '@/types/enums/TechBase';
import { Era } from '@/types/temporal/Era';
import { createCalculatedEquipment } from '@/unit-editor/unitEquipmentAddition';
import {
  createDefaultUnitState,
  type UnitState,
} from '@/unit-editor/unitState';
import { calculateUnitBV } from '@/utils/construction/mechBV/calculator';
import { serializeCustomUnitState } from '@/utils/serialization/CustomUnitSerializer';

import { exportSavedUnitDesign } from '../unitDesignExport';
import { UnitLoaderService } from '../unitLoaderService/unitLoader';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: jest.requireActual(
    '@/__tests__/helpers/officialEquipmentDiskReader.test-helpers',
  ).readOfficialEquipmentJson,
}));
jest.mock('@/services/units/CustomUnitApiService', () => ({
  customUnitApiService: { getById: jest.fn() },
}));

const lookup = getEquipmentLookupService();
beforeAll(async () => {
  await lookup.initialize();
  await getEquipmentRegistry().initialize();
});

const PLACES = [
  ['srm-4', 'Right Torso', [0]],
  ['srm-ammo', 'Right Torso', [1]],
  ['srm-inferno-ammo', 'Right Torso', [2]],
  ['lrm-ammo', 'Left Torso', [0]],
  ['claws', 'Left Arm', [4, 5, 6, 7]],
] as const;

function design(): UnitState {
  const state = createDefaultUnitState({
    name: 'Old Hand A',
    tonnage: 60,
    techBase: TechBase.INNER_SPHERE,
    walkMP: 4,
  });
  return {
    ...state,
    chassis: 'Old Hand',
    model: 'A',
    equipment: PLACES.map(([id, location, slots]) => {
      const item = lookup.getById(id);
      if (!item) throw new Error(`not in the catalog: ${id}`);
      return {
        ...createCalculatedEquipment(item, id, state),
        location: location as UnitState['equipment'][number]['location'],
        slots: [...slots],
      };
    }),
  };
}
const save = (state: UnitState) =>
  serializeCustomUnitState(state, {
    id: 'saved-design-1',
    chassis: 'Old Hand',
    variant: 'A',
    era: Era.DARK_AGE,
  });
const facts = (state: UnitState) => ({
  items: state.equipment.map((mount) => [
    mount.equipmentId,
    mount.name,
    mount.weight,
  ]),
  battleValue: calculateUnitBV(
    buildEditableMechBVInput(
      projectEditableMech(buildEditableMechProjectionInput(state), 4),
    ) as unknown as UnitData,
  ).bv,
});

it('opens a saved design with retired items unchanged', () => {
  const state = design();
  const opened = new UnitLoaderService().mapToUnitState(
    save(state) as never,
    false,
  );
  expect(facts(opened)).toEqual(facts(state));
  expect(facts(opened).items).toEqual([
    ['srm-4', 'SRM 4', 2],
    ['srm-ammo', 'SRM Ammo', 1],
    ['srm-inferno-ammo', 'SRM Inferno Ammo', 1],
    ['lrm-ammo', 'LRM Ammo', 1],
    ['claws', 'Claws', 4],
  ]);
  expect(facts(opened).battleValue).toBe(716);
});

it.each(['claw', 'claws'])(
  'gives the 60-ton design with "%s" a Claw in battle and its price',
  (id) => {
    const state = design();
    const saved = save({
      ...state,
      equipment: state.equipment
        .filter((mount) => mount.equipmentId === 'claws')
        .map((mount) => ({
          ...mount,
          equipmentId: id,
          name: lookup.getById(id)!.name,
        })),
    }) as unknown as IFullUnit;
    expect(hydrateClawStateFromFullUnit(saved)).toEqual({
      leftArmHasClaw: true,
      rightArmHasClaw: false,
    });
    expect(
      VARIABLE_PRICES.filter(([slot]) =>
        slot.test(lookup.getById(id)!.name.toLowerCase()),
      ).map(([, price]) => price({ unit: { tonnage: 60 } } as never)),
    ).toEqual([12_000]);
  },
);

it('says in the download which items MegaMek does not know', async () => {
  const definition = save(design());
  jest.mocked(customUnitApiService.getById).mockResolvedValue({
    ...definition,
    currentVersion: 3,
  } as unknown as IFullUnit);
  const result = await exportSavedUnitDesign({
    id: 'saved-design-1',
    chassis: 'Old Hand',
    variant: 'A',
    unitType: definition.unitType,
    currentVersion: 3,
    parsedData: definition as unknown as Record<string, unknown>,
  });
  if (result.status !== 'ready') throw new Error(JSON.stringify(result));
  expect(result.readBackMatches).toBe(false);
  expect(result.caveats).toEqual([
    'MegaMek does not know these items and leaves them out when it opens the file: SRM Ammo, SRM Inferno Ammo, LRM Ammo.',
  ]);
  // The Claw has a name of its own there (MiscType.java:3985).
  expect(result.file.content.split('\n')).toContain('Claw');
});
