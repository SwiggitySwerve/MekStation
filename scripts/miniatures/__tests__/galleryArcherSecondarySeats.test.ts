/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';

import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { seatContact } from '../gallery/seats';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

itWithModels(
  'seats the Archer secondary weapons below the matched bays on each mesh, including all fourteen ARC-6W weapons',
  async () => {
    const variants = [
      '2k',
      '2r',
      '2rb',
      '2s',
      '2w',
      '4m',
      '4m2',
      '5r',
      '5s',
      '5w',
      '6s',
      '6w',
      '7l',
      '7s',
      '8m',
      '9k',
      '9m',
      '9r',
    ].map((suffix) => 'archer-arc-' + suffix);
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs([], variants);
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
    expect(
      record.variants.filter((v) => v.clear).map((v) => v.stockId),
    ).toEqual(variants);
    expect(
      record.variants.find((v) => v.stockId === 'archer-arc-6w')?.weapons,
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
      expect(ly).toBeCloseTo(5.62231, 4);
      expect(ry).toBeCloseTo(level === 'studio' ? 5.60389 : 5.58952, 4);
      expect(left.anchor.rest.scale).toBe(right.anchor.rest.scale);
      expect(left.anchor.rest.forward).toEqual([0, 1, 0]);
      expect(left.section).toBe('left-torso');
    }
  },
  120000,
);
