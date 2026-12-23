import fs from 'fs';

import { exportAerospace } from '@/services/conversion/BlkExportServiceCore.exporters';
import { BlkParserService } from '@/services/conversion/BlkParserService';
import { AerospaceLocation } from '@/types/construction/UnitLocation';
import { UnitContract } from '@/types/contracts';
import { TechBase } from '@/types/enums/TechBase';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { BayType } from '@/types/unit/CapitalShipInterfaces';
import { createDefaultAerospaceState } from '@/unit-editor/aerospaceState';
import { serializeCustomAerospaceState } from '@/utils/serialization/CustomUnitSerializer';

import { mapAerospaceDefinitionToState } from '../aerospaceDefinitionMapper';
import { isDefinitionForFamily } from '../definitionTypes';
import {
  definition,
  groups,
  semantic,
  identity,
  nativeSmallCraft,
} from './aerospaceSave.test-helpers';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: jest.requireActual(
    '@/__tests__/helpers/officialEquipmentDiskReader.test-helpers',
  ).readOfficialEquipmentJson,
}));
jest.mock('@/services/units/CustomUnitApiService', () => ({
  customUnitApiService: {
    getById: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
  },
}));
it.each([...groups])(
  'round trips real %s designs through the unit contract',
  (subtype, rows) => {
    const selected = process.env.UL25B_ALL
      ? rows
      : rows
          .filter((_, i) => i % Math.max(1, Math.floor(rows.length / 8)) === 0)
          .slice(0, 8);
    const results = selected.map((row) => {
      try {
        const original = mapAerospaceDefinitionToState(definition(row));
        const saved = JSON.parse(
          JSON.stringify(
            serializeCustomAerospaceState(original, identity(original)),
          ),
        );
        expect(saved.family).toBe('aerospace');
        const parsed = UnitContract.parse(saved);
        if (!isDefinitionForFamily('aerospace', parsed))
          throw new Error('Saved wrong family');
        expect(semantic(mapAerospaceDefinitionToState(parsed))).toEqual(
          semantic(original),
        );
        return { id: row.id, result: 'pass' };
      } catch (error) {
        return { id: row.id, result: 'fail', error: String(error) };
      }
    });
    if (process.env.UL25B_REPORT)
      fs.writeFileSync(
        `${process.env.UL25B_REPORT}/${subtype}.json`,
        JSON.stringify(results, null, 2),
      );
    expect(results.filter((row) => row.result === 'fail')).toEqual([]);
  },
);

it('retains optional fields on a new draft and rejects invalid mount metadata and arcs', () => {
  const state = createDefaultAerospaceState({
    name: 'New Fighter',
    tonnage: 30,
    techBase: TechBase.INNER_SPHERE,
  });
  state.equipment = [
    {
      id: 'a',
      equipmentId: 'r-test',
      name: '(R) literal',
      location: AerospaceLocation.FUSELAGE,
      isRearMounted: false,
      linkedAmmoId: 'mount-0',
    },
  ];
  state.bays = [{ type: BayType.CARGO, capacity: 1, doors: NaN, bayNumber: 1 }];
  const saved = JSON.parse(
    JSON.stringify(serializeCustomAerospaceState(state, identity(state))),
  );
  const parse = (value: unknown) => {
    const result = UnitContract.parse(value);
    if (!isDefinitionForFamily('aerospace', result))
      throw new Error('Wrong family');
    return mapAerospaceDefinitionToState(result);
  };
  expect(semantic(parse(saved))).toEqual(semantic(state));
  const blank = createDefaultAerospaceState({
    name: 'Blank Fighter',
    tonnage: 30,
    techBase: TechBase.INNER_SPHERE,
  });
  expect(
    semantic(
      parse(
        JSON.parse(
          JSON.stringify(serializeCustomAerospaceState(blank, identity(blank))),
        ),
      ),
    ),
  ).toEqual(semantic(blank));
  expect(() =>
    parse({
      ...saved,
      aerospaceEditor: { ...saved.aerospaceEditor, mounts: [] },
    }),
  ).toThrow();
  expect(() =>
    parse({
      ...saved,
      aerospaceEditor: {
        ...saved.aerospaceEditor,
        mounts: [{ name: 'a', linkedAmmoIndex: 1 }],
      },
    }),
  ).toThrow();
  expect(() =>
    serializeCustomAerospaceState(
      { ...state, armorAllocation: { invalid: 1 } } as never,
      identity(state),
    ),
  ).toThrow(/Unknown aerospace location/);
});

it('exports small craft as SmallCraft and reopens the BLK discriminator (follow-up 64)', () => {
  const state = mapAerospaceDefinitionToState(
    definition(groups.get('SmallCraft')![0]),
  );
  const exported = exportAerospace(state);
  expect(exported.success).toBe(true);
  if (!exported.success || !exported.content)
    throw new Error(JSON.stringify(exported));
  const parsed = new BlkParserService().parse(exported.content);
  expect(parsed.success).toBe(true);
  if (!parsed.success) throw new Error(JSON.stringify(parsed));
  expect(parsed.data.document.unitType).toBe('SmallCraft');
  expect(parsed.data.document.mappedUnitType).toBe(UnitType.SMALL_CRAFT);
});
it.each(nativeSmallCraft)(
  'retains native small-craft armor identity across a saved reload: $id',
  (row) => {
    const source = definition(row);
    const original = mapAerospaceDefinitionToState(source);
    const saved = serializeCustomAerospaceState(original, identity(original));
    expect(saved.armor?.type).toBe(source.armor!.type);
    if (!isDefinitionForFamily('aerospace', saved))
      throw new Error('Saved wrong family');
    const reopened = mapAerospaceDefinitionToState(saved);
    expect(reopened.armorAllocation).toEqual(original.armorAllocation);
    expect(
      serializeCustomAerospaceState(reopened, identity(reopened)).armor,
    ).toEqual(saved.armor);
  },
);
