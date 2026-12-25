import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { UnitState } from '@/unit-editor/unitState';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { EngineType } from '@/types/construction/EngineType';
import { GyroType } from '@/types/construction/GyroType';
import { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import { TechBase } from '@/types/enums/TechBase';
import { compactEquipmentSlots } from '@/utils/construction/slotOperations/assignment';
import { getEquipmentSlotIssues } from '@/utils/construction/slotOperations/placement';
import { getFixedSlotNames } from '@/utils/construction/slotOperations/topology';
import { serializeCustomUnitState } from '@/utils/serialization/CustomUnitSerializer';
import { buildSlotsByLocation } from '@/utils/validation/slotValidationUtils';

import type { IRawSerializedUnit } from '../types';

import omega from '../../../../../../../public/data/units/battlemechs/6-dark-age/experimental/Omega SHP-5R.json';
import { mapMechLocation } from '../componentMappers';
import { restoreCriticalSlotEquipmentWithDiagnostics } from '../criticalSlotEquipment';
import { mapEquipmentWithDiagnostics } from '../equipmentMapping';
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

// MtfFile.java:1044-1049 and 1130-1150 mount both halves (MegaMek 48fcb2f64).
it('weighs every bin of Orca OC-1X once, both halves of a shared slot included', () => {
  const orca: IRawSerializedUnit = JSON.parse(
    readFileSync(
      join(
        process.cwd(),
        'public/data/units/battlemechs/6-dark-age/standard/Orca OC-1X.json',
      ),
      'utf8',
    ),
  );
  const listed = Object.values(orca.criticalSlots ?? {})
    .flat()
    .flatMap((text) => (/ammo/i.test(text ?? '') ? text!.split('|') : []));
  const bins = new UnitLoaderService()
    .mapToUnitState(orca, true)
    .equipment.filter((item) => /ammo/i.test(item.name));
  expect(bins).toHaveLength(listed.length);
  expect(bins.reduce((tons, bin) => tons + bin.weight, 0)).toBe(listed.length);
});

// MegaMek 48fcb2f64: Mek.java:3484-3492 halves critical entries (round up);
// TestMek.java:438-477 checks the mounted equipment's complete allocation.
it('restores Omega SHP-5R weapons into their native superheavy entries', () => {
  const state = new UnitLoaderService().mapToUnitState(omega, true);
  const cannons = state.equipment.filter(
    (item) => item.equipmentId === 'lb-10-x-ac',
  );
  expect(cannons).toHaveLength(2);
  for (const item of cannons) {
    expect(item.criticalSlots).toBe(3);
    expect(item.slots).toEqual([3, 4, 5]);
    expect(item.weight).toBe(11);
  }
  expect(
    getEquipmentSlotIssues(
      state.equipment,
      state.configuration,
      state.engineType,
      state.engineRating,
      state.gyroType,
      state.armActuators,
      state.cockpitType,
      state.tonnage,
    ),
  ).toEqual([]);
});

it.each([
  [100, 6],
  [105, 3],
])('uses native critical demand at %i tons', (tonnage, count) => {
  const slots = Array.from({ length: count }, (_, i) => i + 4);
  const [item] = mapEquipmentWithDiagnostics(
    [{ id: 'lb-10-x-ac', location: 'LEFT_ARM', slots, isRearMounted: true }],
    TechBase.INNER_SPHERE,
    TechBaseMode.INNER_SPHERE,
    undefined,
    tonnage,
  ).equipment;
  expect(item.criticalSlots).toBe(count);
  expect(item.slots).toEqual(slots);
  expect(item.isRearMounted).toBe(true);
  expect(item.weight).toBe(11);
});

it('rounds an odd seven-critical Gauss rifle up to four entries', () => {
  const [item] = mapEquipmentWithDiagnostics(
    [{ id: 'gauss-rifle', location: 'RIGHT_TORSO' }],
    TechBase.INNER_SPHERE,
    TechBaseMode.INNER_SPHERE,
    { RIGHT_TORSO: Array(4).fill('ISGaussRifle') },
    150,
  ).equipment;
  expect(item.criticalSlots).toBe(4);
  expect(item.slots).toEqual([0, 1, 2, 3]);
  expect(item.weight).toBe(15);
});

it('recovers a superheavy double heat sink in two entries', () => {
  const slots = { LEFT_TORSO: ['ISDoubleHeatSink', 'ISDoubleHeatSink'] };
  const items = restoreCriticalSlotEquipmentWithDiagnostics(
    [],
    [],
    TechBase.INNER_SPHERE,
    TechBaseMode.INNER_SPHERE,
    slots,
    105,
  ).equipment;
  expect(items).toHaveLength(1);
  expect(items[0]).toMatchObject({
    criticalSlots: 2,
    slots: [0, 1],
    weight: 1,
  });
  expect(
    restoreCriticalSlotEquipmentWithDiagnostics(
      [],
      [],
      TechBase.INNER_SPHERE,
      TechBaseMode.INNER_SPHERE,
      slots,
      100,
    ).equipment,
  ).toEqual([]);
});

it('uses the same entries for recovered variable physical mounts', () => {
  const items = restoreCriticalSlotEquipmentWithDiagnostics(
    [],
    [],
    TechBase.INNER_SPHERE,
    TechBaseMode.INNER_SPHERE,
    { LEFT_ARM: Array(6).fill('Mace') },
    105,
  ).equipment;
  expect(items).toHaveLength(1);
  expect(items[0]).toMatchObject({
    equipmentId: 'mace',
    criticalSlots: 6,
    slots: [0, 1, 2, 3, 4, 5],
    weight: 11,
  });
});

// Engine.java:609-641,653-696 and Mek.java:5940-5949 reserve three CT engine
// entries and two superheavy gyro entries; XL side-torso demand is paired too.
it('reserves native superheavy system entries while retaining standard systems', () => {
  expect([
    ...getFixedSlotNames(
      MechLocation.CENTER_TORSO,
      EngineType.XL_IS,
      250,
      GyroType.SUPERHEAVY,
    ).keys(),
  ]).toEqual([0, 1, 2, 3, 4]);
  expect([
    ...getFixedSlotNames(
      MechLocation.LEFT_TORSO,
      EngineType.XL_IS,
      250,
      GyroType.SUPERHEAVY,
    ).keys(),
  ]).toEqual([0, 1]);
  expect([
    ...getFixedSlotNames(
      MechLocation.LEFT_TORSO,
      EngineType.XL_CLAN,
      250,
      GyroType.SUPERHEAVY,
    ).keys(),
  ]).toEqual([0]);
  expect([
    ...getFixedSlotNames(
      MechLocation.CENTER_TORSO,
      EngineType.XL_IS,
      250,
      GyroType.STANDARD,
    ).keys(),
  ]).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
});

/**
 * MegaMek reads two mounts from `X Ammo|X Ammo` (MtfFile.java:1044-1049 and
 * 1130-1150, 48fcb2f64) and writes the pair back (Mek.java:5562-5563).
 */
describe('ammunition bins sharing a superheavy slot', () => {
  const BATTLEMECHS = 'public/data/units/battlemechs';
  const read = (file: string): IRawSerializedUnit =>
    JSON.parse(readFileSync(join(process.cwd(), BATTLEMECHS, file), 'utf8'));
  const load = (source: IRawSerializedUnit) =>
    new UnitLoaderService().mapToUnitState(source, true);
  const save = (state: UnitState): IRawSerializedUnit =>
    JSON.parse(
      JSON.stringify(
        serializeCustomUnitState(state, {
          id: 'custom',
          chassis: 'Custom',
          variant: 'Pair',
          era: '',
        }),
      ),
    );
  const pairs = (unit: IRawSerializedUnit) =>
    Object.entries(unit.criticalSlots ?? {})
      .flatMap(([location, slots]) =>
        slots.flatMap((text, slot) =>
          text?.includes('|')
            ? [`${mapMechLocation(location)} ${slot} ${text}`]
            : [],
        ),
      )
      .sort();
  const shared = (state: UnitState) =>
    state.equipment.filter((item) =>
      state.equipment.some(
        (other) =>
          other !== item &&
          other.location === item.location &&
          other.slots?.[0] === item.slots?.[0],
      ),
    );
  const issues = (state: UnitState) =>
    getEquipmentSlotIssues(
      state.equipment,
      state.configuration,
      state.engineType,
      state.engineRating,
      state.gyroType,
      state.armActuators,
      state.cockpitType,
      state.tonnage,
    );
  const OMEGA = '5-civil-war/standard/Omega SHP-4X.json';

  it.each([
    [OMEGA, 7],
    ['6-dark-age/experimental/Omega SHP-5R.json', 2],
    ['6-dark-age/experimental/Ares ARS-V1 Zeus.json', 2],
    ['6-dark-age/experimental/Ares ARS-V1A Hera.json', 3],
    ['6-dark-age/experimental/Ares ARS-V1B Hades.json', 2],
    ['6-dark-age/experimental/Ares ARS-V1C Aphrodite.json', 3],
    ['6-dark-age/experimental/Ares ARS-V1E Apollo.json', 4],
    ['6-dark-age/standard/Orca OC-1X.json', 4],
  ])('mounts, keeps and saves both bins of %s', (file, count) => {
    const source = read(file);
    const state = load(source);
    expect(pairs(source)).toHaveLength(count);
    expect(shared(state)).toHaveLength(count * 2);
    expect(new Set(state.equipment.map((item) => item.instanceId)).size).toBe(
      state.equipment.length,
    );
    expect(issues(state)).toEqual([]);
    for (const { used, max } of Object.values(
      buildSlotsByLocation(state.equipment, state.configuration),
    ))
      expect(used).toBeLessThanOrEqual(max);
    expect(state.unrecoveredCriticalSlots ?? []).not.toContainEqual(
      expect.objectContaining({ text: expect.stringContaining('|') }),
    );

    const saved = save(state);
    expect(pairs(saved)).toEqual(pairs(source));
    expect(shared(load(saved))).toHaveLength(count * 2);
  });

  it('saves the bin that stays when the other is removed', () => {
    const state = load(read(OMEGA));
    const [first] = shared(state);
    const saved = save({
      ...state,
      equipment: state.equipment.filter((item) => item !== first),
    });
    expect(pairs(saved)).toHaveLength(6);
    expect(load(saved).equipment).toHaveLength(state.equipment.length - 1);
  });

  it('moves both bins of a slot together when the location is compacted', () => {
    const state = load(read(OMEGA));
    const { assignments, unassigned } = compactEquipmentSlots(
      state.equipment,
      state.engineType,
      state.engineRating,
      state.gyroType,
      state.configuration,
      state.isOmni,
      state.armActuators,
      state.cockpitType,
    );
    expect(unassigned).toEqual([]);
    const moved = state.equipment.map((item) => ({
      ...item,
      slots:
        assignments.find((next) => next.instanceId === item.instanceId)
          ?.slots ?? item.slots,
    }));
    expect(shared({ ...state, equipment: moved })).toHaveLength(14);
  });

  it('refuses a shared slot on a 100-ton chassis', () => {
    const state = load(read(OMEGA));
    expect(issues({ ...state, tonnage: 100 }).length).toBeGreaterThan(0);
  });
});
