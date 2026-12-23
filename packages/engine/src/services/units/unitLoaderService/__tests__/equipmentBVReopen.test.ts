import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { UnitState } from '@/unit-editor/unitState';

import {
  buildEditableMechBVInput,
  buildEditableMechProjectionInput,
  projectEditableMech,
} from '@/services/construction/editableMechProjection';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { Era } from '@/types/temporal/Era';
import { calculateUnitBV } from '@/utils/construction/mechBV/calculator';
import { serializeCustomUnitState } from '@/utils/serialization/CustomUnitSerializer';

import type { IRawSerializedUnit } from '../types';

import { loadUnitDefinition } from '../loadUnitDefinition';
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

type Grid = Record<string, (string | null)[]>;
const loader = new UnitLoaderService();
const catalog = (file: string): IRawSerializedUnit =>
  JSON.parse(
    readFileSync(
      join(process.cwd(), 'public/data/units/battlemechs', `${file}.json`),
      'utf8',
    ),
  );
const save = (state: UnitState) =>
  JSON.parse(
    JSON.stringify(
      serializeCustomUnitState(state, {
        id: 'equipment-reopen',
        chassis: state.chassis,
        variant: state.model,
        era: Era.DARK_AGE,
      }),
    ),
  );
const score = (state: UnitState) => {
  const input = buildEditableMechBVInput(
    projectEditableMech(
      buildEditableMechProjectionInput(state),
      Math.floor(state.engineRating / state.tonnage),
    ),
  );
  const result = calculateUnitBV(input, input.id);
  const { rawWeaponBV, weaponCount, explosivePenalty, armoredComponentBV } =
    result.breakdown!;
  return {
    bv: result.bv,
    rawWeaponBV,
    weaponCount,
    explosivePenalty,
    armoredComponentBV,
  };
};

// Totals from reference-full.jsonl.gz, MegaMek 48fcb2f64, mm-data 50f7efef.
const cases = [
  ['5-civil-war/advanced/Mad Cat F', 2764],
  ['5-civil-war/standard/Great Turtle GTR-2', 2355],
  ['5-civil-war/standard/Prowler PWR-1X', 2019],
  ['5-civil-war/experimental/Icestorm 2', 868],
  ['5-civil-war/experimental/Wyvern IIC 2', 1537],
  ['5-civil-war/experimental/Hellfire 3', 2138],
  ['5-civil-war/experimental/Blue Flame BLF-40', 1195],
  ['5-civil-war/experimental/Vanquisher VQR-7U', 2144],
  ['6-dark-age/experimental/Goshawk II 2', 1767],
  ['5-civil-war/advanced/Shadow Hawk IIC 5', 1614],
  ['6-dark-age/standard/Antlion LK-3D', 859],
  ['6-dark-age/standard/Wendigo-VP A', 2414],
  ['6-dark-age/standard/Yinghuochong YHC-3E', 1401],
  ['6-dark-age/experimental/Yinghuochong YHC-3Y', 1548],
  ['6-dark-age/advanced/Balius E', 2156],
  ['6-dark-age/experimental/Gallant GLT-10-0', 1555],
  ['6-dark-age/experimental/Hellion G', 1614],
  ['6-dark-age/experimental/Venom SDR-9KE', 803],
  ['6-dark-age/standard/Celerity CLR-03-OC', 202],
  ['6-dark-age/standard/Celerity CLR-04-R', 384],
  ['6-dark-age/experimental/Malice MAL-YZ', 2982],
  ['6-dark-age/experimental/Revenant UBM-2R4', 615],
  ['6-dark-age/experimental/Thunderbolt TDR-10M (Salazar)', 1763],
  ['6-dark-age/advanced/Lupus D', 2030],
  ['5-civil-war/standard/Pwwka S-PW-1LAM', 1668],
  ['2-star-league/advanced/Screamer LAM SCR-1X-LAM', 1475],
  ['2-star-league/standard/Shadow Hawk LAM SHD-X2', 994],
  ['5-civil-war/experimental/Waneta S-WN-1LAM', 2198],
  ['2-star-league/experimental/Wasp LAM Mk I WSP-100', 489],
  ['5-civil-war/standard/Wasp LAM WSP-110', 639],
  ['5-civil-war/standard/Yurei S-YR-1LAM', 2106],
  ['5-civil-war/standard/Ursus 3', 1284],
  ['6-dark-age/advanced/Phoenix Hawk C 2', 2187],
  ['5-civil-war/advanced/Hellion F', 1594],
  ['6-dark-age/advanced/Masakari L', 3695],
  ['6-dark-age/advanced/Night Gyr G', 3069],
  ['5-civil-war/experimental/Pouncer F', 1308],
  ['6-dark-age/advanced/BattleMaster BLR-6R', 2181],
  ['5-civil-war/advanced/Star Adder F', 2908],
  ['6-dark-age/experimental/Vixen 9', 1849],
  ['6-dark-age/advanced/Opossum OPO-2 SalvageMech', 240],
  ['2-star-league/advanced/Marco MR-7 ExplorerMech', 295],
  ['5-civil-war/standard/Ursus PR', 1194],
  ['5-civil-war/standard/Hermes II HER-7S', 1525],
  ['6-dark-age/standard/Atlas AS7-00 (Jurn)', 2058],
  ['5-civil-war/standard/Warlord BLR-2XC', 1844],
  ['6-dark-age/standard/Wendigo-XR (Prime)', 1767],
  ['3-succession-wars/experimental/Cataphract CTF-0X', 1258],
] as const;
it.each(cases)(
  'preserves installations and Java BV for %s',
  async (file, bv) => {
    const raw = catalog(file);
    const result = await loadUnitDefinition(
      { read: async () => raw },
      { source: 'canonical', id: raw.id },
    );
    if (!result.success) throw new Error(result.error);
    const loaded = loader.mapToUnitState(
      result.definition as IRawSerializedUnit,
      true,
    );
    const reopened = loader.mapToUnitState(parseUnit(save(loaded)), false);
    const before = score(loaded);
    expect(before.bv).toBe(bv);
    expect(score(reopened)).toStrictEqual(before);
    const mounts = (state: UnitState) =>
      state.equipment.map((item) => [
        item.equipmentId,
        item.location,
        item.slots,
        !!item.isRearMounted,
      ]);
    expect(mounts(reopened)).toEqual(mounts(loaded));
  },
);

it('keeps both rear lasers through a save of a legacy Atlas with default false flags', () => {
  const legacy = JSON.parse(
    readFileSync(
      join(
        process.cwd(),
        'packages/engine/src/types/contracts/__tests__/fixtures/portable-battlemechs-before-ammo-identity.saved',
      ),
      'utf8',
    ),
  );
  const loaded = loader.mapToUnitState(parseUnit(legacy), false);
  const saved = save(loaded);
  expect(saved.criticalSlots['Center Torso'].slice(10, 12)).toEqual([
    'Medium Laser (R)',
    'Medium Laser (R)',
  ]);
  const reopened = loader.mapToUnitState(parseUnit(saved), false);
  expect(score(reopened)).toStrictEqual(score(loaded));
  expect(score(reopened).bv).toBe(1897);
});

it.each([
  [undefined, true],
  [false, false],
  [true, true],
] as const)(
  'uses the rear marker only for omitted facing (%s)',
  (facing, expected) => {
    const source = catalog('5-civil-war/standard/Prowler PWR-1X');
    const equipment = source.equipment!.map((item) =>
      item.id.includes('small-pulse') && facing !== undefined
        ? { ...item, isRearMounted: facing }
        : item,
    );
    const state = loader.mapToUnitState(
      parseUnit({ ...source, equipment }),
      true,
    );
    const pulse = state.equipment.filter((item) =>
      item.equipmentId.includes('small-pulse'),
    );
    expect(pulse.map((item) => item.isRearMounted)).toEqual([
      expected,
      expected,
    ]);
    const document = save(state);
    expect(
      Object.values(document.criticalSlots as Grid)
        .flat()
        .filter(
          (token) => token?.includes('Small Pulse') && token.includes('(R)'),
        ),
    ).toHaveLength(expected ? 2 : 0);
  },
);
