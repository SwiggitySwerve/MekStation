/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { BodyRegion } from '@/components/gameplay/miniatureAssets/weapons/layout';
import { profileLayout } from '@/components/gameplay/miniatureAssets/weapons/podProfile';
import { weaponModuleStyle } from '@/components/gameplay/miniatureAssets/weaponStyle';
import { rimClearance } from '@/components/gameplay/miniatureHierarchy/podProfile';

import { prepareBody } from '../gallery/prepare';
import { exactGalleryPrint } from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const replacement = weaponModuleStyle({
  name: 'LRM 20',
  equipmentId: 'lrm-20',
})!;
const region = BodyRegion.Torso;
const both = ['lt-front', 'rt-front'];

// Physical sleeve diameters in print units, just under the measured fit.
// The narrow Bruin slot already fits two complete rows of ten.
itWithModels.each([
  {
    reference: 'lao-hu-lhu-2b',
    print: 'lao-hu-lhu-3b',
    ids: ['lt-front'],
    count: 10,
    minimum: 0.9,
  },
  {
    reference: 'bakeneko-bkn-1k',
    print: 'bakeneko-bkn-1k',
    ids: both,
    count: 3,
    minimum: 0.52,
  },
  {
    reference: 'bruin-unknown',
    print: 'bruin-standard',
    ids: both,
    count: 4,
    minimum: 0.54,
  },
])(
  'uses the full $print torso plate for 20 tubes and keeps the stock mouths',
  async ({ reference, print, ids, count, minimum }) => {
    const { job, recipes, directory } = exactGalleryPrint(reference, print);
    const { record } = await prepareBody(job, recipes, directory, false);
    for (const level of [record.levels.studio, record.levels.board]) {
      expect(level.customIssues).toEqual([]);
      for (const id of ids) {
        const seat = level.table.hardpoints.find((s) => s.id === id)!;
        const profile = seat.podFace!.profile!;
        const stock = level.stockPlacements.find((p) => p.hardpointId === id)!;
        const original = profileLayout(profile, stock.style, region);
        expect(original.plate).toBe(profile);
        expect(original.cells).toHaveLength(count);
        expect(original.cells.map(({ x, z }) => [x, z])).toEqual(
          profile.wells!.map(({ x, z }) => [x, z]),
        );
        const { plate, cells } = profileLayout(profile, replacement, region);
        expect(plate).toBe(profile);
        expect(cells).toHaveLength(20);
        if (print === 'bruin-standard') {
          const heights = new Set(cells.map((p) => p.z));
          expect(heights.size).toBe(2);
          for (const z of heights)
            expect(cells.filter((p) => p.z === z)).toHaveLength(10);
        }
        for (const [i, { x, z, radius }] of cells.entries()) {
          expect(2 * radius * seat.anchor.rest.scale).toBeGreaterThan(minimum);
          expect(rimClearance(plate.outline, x, z)).toBeGreaterThan(radius);
          for (const p of cells.slice(0, i))
            expect(Math.hypot(x - p.x, z - p.z)).toBeGreaterThan(
              radius + p.radius,
            );
        }
      }
    }
  },
  60_000,
);
