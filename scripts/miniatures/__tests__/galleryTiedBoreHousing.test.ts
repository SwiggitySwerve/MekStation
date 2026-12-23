/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { createGalleryVerifier } from '../gallery/verify';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const LARGE = ['Large Laser', 'large-laser', 5] as const;
const MEDIUM = ['Medium Laser', 'medium-laser', 1] as const;
const TONNAGE = 65;

function guns(
  location: L,
  ...weapons: readonly (readonly [string, string, number])[]
): IMiniatureMount[] {
  return weapons.map(([name, equipmentId, weight]) => ({
    instanceId: location + ':' + equipmentId,
    name,
    equipmentId,
    location,
    weight,
  }));
}

describe('a large and a medium laser on one arm', () => {
  itWithModels(
    'each take their own connection point on the JagerMech, clear of each other',
    async () => {
      const { jobs, recipes, directory } = readGalleryJobs(
        [],
        ['jagermech-jm6-s', 'jagermech-jm6-dd', 'jagermech-jm6-h'],
      );
      const { record } = await prepareBody(jobs[0], recipes, directory, false);
      for (const level of LEVELS) {
        const { table } = record.levels[level];
        for (const [location, seat] of [
          [L.LEFT_ARM, 'la-front'],
          [L.RIGHT_ARM, 'ra-front'],
        ] as const) {
          const loadout = guns(location, LARGE, MEDIUM);
          const { placements } = assembleCustomMount({
            assetId: table.chassisId,
            level,
            table,
            bodySurfaces: [],
            loadout,
            tonnage: TONNAGE,
          });
          expect(placements.map((p) => [p.hardpointId, p.style])).toEqual([
            [seat, 'laser.s3'],
            [seat + '-2', 'laser.s2'],
          ]);
          expect(
            createGalleryVerifier([], table, level, TONNAGE)
              .checkLoadout(loadout)
              .filter((issue) => issue.startsWith('collision:')),
          ).toEqual([]);
        }
      }
    },
    600_000,
  );
});
