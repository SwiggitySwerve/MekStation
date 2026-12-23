/**
 * The Mongoose II has one shallow lens, tilted down in its chest ring. At
 * table size its stock medium and large lasers do not clear the ring on the
 * board mesh, so they are listed. Small lasers and plain launchers do.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { HEEL_INSET } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { verifyGalleryResult } from '../gallery/results';
import { galleryPrintFixture } from './galleryPrint.test-support';
import { expectListedGaps, listedVariants } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const id = 'mongoose-ii-mon-266';
const print = galleryPrintFixture(id);

itWithModels(
  'measures the tilted Mongoose II chest lens and lists the lasers its ring blocks',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs([id]);
    const result = await prepareBody(job, recipes, directory, false);
    verifyGalleryResult(job, result, false);
    const { record } = result;
    expect(record.approved).toBe(false);
    expect(record.checks).toMatchObject({
      paired: 1,
      requested: 1,
      removals: true,
    });
    expect(record.review).toEqual([]);
    await expectListedGaps(record);
    expect(listedVariants(record)).toEqual([
      id,
      'mongoose-ii-mon-267',
      'mongoose-ii-mon-268',
    ]);
    const selected = await print();
    for (const level of LEVELS) {
      const { table, surfaceHash, customIssues, probeIssues } =
        record.levels[level];
      expect(surfaceDigest(selected[level].strip.surfaces)).toBe(surfaceHash);
      const seat = table.hardpoints.find((s) => s.id === 'ct-front')!;
      if (seat.anchor.kind !== 'seat') throw Error('No seat anchor');
      const { scale, forward } = seat.anchor.rest;
      expect((seat.barrelFit!.front - HEEL_INSET) * scale).toBeCloseTo(
        0.21893,
        4,
      );
      expect(forward[2]).toBeCloseTo(-0.08716, 4);
      expect(customIssues).toEqual([]);
      expect(probeIssues).toEqual(
        level === 'board' ? ['blocked:ct-front[0]'] : [],
      );
    }
  },
  90000,
);
