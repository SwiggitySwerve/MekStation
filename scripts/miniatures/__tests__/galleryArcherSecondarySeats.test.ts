/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';

import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { seatContact } from '../gallery/seats';
import { ARCHER_VARIANTS, archerId } from './archerBody.test-support';
import { expectListedGaps } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

itWithModels(
  'seats the Archer secondary weapons below the matched bays on each mesh, including all fourteen ARC-6W weapons',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs([], ARCHER_VARIANTS);
    const { record } = await prepareBody(job, recipes, directory, false);
    expect(record.approved).toBe(false);
    expect(record.checks).toMatchObject({
      removals: false,
      sections: true,
      custom: true,
      registration: true,
      paired: 4,
      requested: 6,
    });
    expect(record.variants.map((v) => v.stockId)).toEqual(ARCHER_VARIANTS);
    await expectListedGaps(record);
    expect(
      record.variants.find((v) => v.stockId === archerId('6w'))?.weapons,
    ).toHaveLength(14);
    for (const level of LEVELS) {
      const { table, warnings, stockPlacements } = record.levels[level];
      expect(warnings).toEqual(['strip-unresolved:Center Torso:rear:0/2']);
      expect(stockPlacements.some((p) => p.hardpointId.endsWith('-2'))).toBe(
        false,
      );
      const [left, right] = ['lt-front-2', 'rt-front-2'].map(
        (id) => table.hardpoints.find((s) => s.id === id)!,
      );
      const [lx, ly, lz] = seatContact(left);
      const [rx, ry, rz] = seatContact(right);
      expect(lx).toBeCloseTo(-rx, 5);
      expect(lz).toBeCloseTo(rz, 5);
      expect(ly).toBeCloseTo(5.22057, 4);
      expect(ry).toBeCloseTo(ly, 5);
      // Both original contacts still come from the level's own chest strip.
      expect(left.moved?.from[1]).toBeCloseTo(5.23174, 4);
      expect(right.moved?.from[1]).toBeCloseTo(
        level === 'studio' ? 5.21332 : 5.199,
        4,
      );
      expect(left.saddle).toBeDefined();
      expect(right.saddle).toBeDefined();
      expect(left.anchor.rest.scale).toBe(right.anchor.rest.scale);
      expect(left.anchor.rest.forward).toEqual([0, 1, 0]);
      expect(left.section).toBe('left-torso');
    }
  },
  120000,
);
