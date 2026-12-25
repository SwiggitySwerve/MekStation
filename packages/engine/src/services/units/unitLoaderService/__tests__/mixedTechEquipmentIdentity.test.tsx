import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import { TechBase } from '@/types/enums/TechBase';

import { mapEquipmentWithDiagnostics } from '../equipmentMapping';
import { resolveEquipmentId } from '../equipmentResolution';
import { nativeLaserArm } from './mixedTechEquipmentIdentity.test-helpers';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: jest.requireActual(
    '@/__tests__/helpers/officialEquipmentDiskReader.test-helpers',
  ).readOfficialEquipmentJson,
}));

beforeAll(async () => {
  await getEquipmentLookupService().initialize();
  await getEquipmentRegistry().initialize();
  expect(getEquipmentLookupService().getDataSource()).toBe('json');
  expect(getEquipmentRegistry().isReady()).toBe(true);
});

// Every explicit Clan ID lost in the 377-unit baseline census.
it.each([
  'clan-er-medium-laser',
  'clan-er-small-laser',
  'clan-er-large-laser',
  'clan-er-ppc',
  'clan-streak-srm-6',
  'clan-medium-pulse-laser',
  'clan-large-pulse-laser',
  'clan-srm-6',
  'clan-streak-srm-4',
  'clan-lrm-15',
  'clan-gauss-rifle',
  'clan-small-pulse-laser',
  'clan-lrm-10',
  'clan-machine-gun',
  'clan-lrm-20',
  'clan-lb-10-x-ac',
  'clan-laser-ams',
  'clan-lb-5-x-ac',
  'clan-lb-20-x-ac',
  'clan-uac-10',
  'clan-lrm-5',
  'clan-rac-5',
  'clan-srm-4',
  'clan-light-tag',
  'clan-uac-5',
  'clan-tag',
  'clan-streak-srm-2',
  'clan-uac-20',
  'clan-flamer',
  'clan-mech-mortar-4',
  'clan-er-flamer',
  'clan-lb-2-x-ac',
  'clan-arrow-iv-launcher',
  'clan-narc',
  'clan-rac-2',
  'clan-uac-2',
  'clan-srm-2',
])('retains %s with and without critical context', (id) => {
  for (const slots of [undefined, [], ['ER Medium Laser (Clan)']]) {
    expect(
      resolveEquipmentId(id, TechBase.INNER_SPHERE, TechBaseMode.MIXED, slots)
        .resolvedId,
    ).toBe(id);
  }
});

it.each([
  [TechBase.INNER_SPHERE, TechBaseMode.INNER_SPHERE, 'er-medium-laser'],
  [TechBase.CLAN, TechBaseMode.CLAN, 'clan-er-medium-laser'],
] as const)(
  'retains pure-mode variant routing for %s',
  (tech, mode, expected) => {
    expect(
      resolveEquipmentId('er-medium-laser', tech, mode, []).resolvedId,
    ).toBe(expected);
  },
);

// MtfFile.java:1210-1212: Mixed equipment lookup has no chassis restriction.
it.each([TechBase.INNER_SPHERE, TechBase.CLAN])(
  'resolves a placed saved IS ID before native neighbours on %s',
  (tech) => {
    for (const slots of [[7], [8], [4], [], [-1], [99], [7, 7]]) {
      const result = resolveEquipmentId(
        'er-medium-laser',
        tech,
        TechBaseMode.MIXED,
        nativeLaserArm,
        undefined,
        slots,
      );
      expect(result.resolvedId).toBe('er-medium-laser');
      expect(result.equipmentDef?.techBase).toBe(TechBase.INNER_SPHERE);
    }
  },
);

it('carries an empty saved placement without borrowing neighbouring hints', () => {
  const mounted = mapEquipmentWithDiagnostics(
    [{ id: 'er-medium-laser', location: 'Left Arm', slots: [] }],
    TechBase.CLAN,
    TechBaseMode.MIXED,
    { LEFT_ARM: nativeLaserArm },
    100,
  ).equipment;
  expect(mounted[0]).toMatchObject({
    equipmentId: 'er-medium-laser',
    techBase: TechBase.INNER_SPHERE,
    slots: [],
  });
});

it.each([
  [['CLERMediumLaser', 'ISERMediumLaser'], [1], 'er-medium-laser'],
  [['ISERMediumLaser', 'CLERMediumLaser'], [1], 'clan-er-medium-laser'],
  [['CLERMediumLaser'], [], 'er-medium-laser'],
  [['CLERMediumLaser'], [-1], 'er-medium-laser'],
  [['CLERMediumLaser'], [99], 'er-medium-laser'],
  [['ISERMediumLaser', 'CLERMediumLaser'], [0, 99], 'er-medium-laser'],
] as const)(
  'uses only owned cells for the unresolved ERMediumLaser alias (%s, %s)',
  (cells, slots, expected) => {
    expect(
      resolveEquipmentId(
        'ERMediumLaser',
        TechBase.CLAN,
        TechBaseMode.MIXED,
        cells,
        undefined,
        slots,
      ).resolvedId,
    ).toBe(expected);
  },
);

it('retains whole-location hints for an unplaced source summary', () => {
  expect(
    resolveEquipmentId(
      'er-medium-laser',
      TechBase.INNER_SPHERE,
      TechBaseMode.MIXED,
      nativeLaserArm,
    ).resolvedId,
  ).toBe('clan-er-medium-laser');
});

it.each([TechBase.INNER_SPHERE, TechBase.CLAN])(
  "retains a display token's own Clan identity on %s",
  (tech) => {
    const result = resolveEquipmentId(
      'LB 20-X AC (Clan)',
      tech,
      TechBaseMode.MIXED,
      ['ISLBXAC20', 'LB 20-X AC (Clan)'],
    );
    expect(result.resolvedId).toBe('clan-lb-20-x-ac');
    expect(result.equipmentDef?.techBase).toBe(TechBase.CLAN);
    expect(result.equipmentDef?.criticalSlots).toBe(9);
  },
);
