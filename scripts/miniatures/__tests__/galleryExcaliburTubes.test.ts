/**
 * The Excalibur EXC-B1 bay is shorter than its LRM-20 at table size.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';

import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { LEVELS } from '../mounts/geometry';
import { bay, expectOpenTubes, frameOf } from './openTubes.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const lrm20 = 'missile.lrm.s3.r20';

itWithModels(
  'keeps every tube of the Excalibur EXC-B1 LRM-20 open',
  async () => {
    const {
      jobs: [job],
      recipes: prints,
      directory,
    } = readGalleryJobs(['excalibur-exc-b1']);
    const { record } = await prepareBody(job, prints, directory, false);
    const { tonnage } = job.body;
    for (const level of LEVELS) {
      const { table, stockPlacements } = record.levels[level];
      const { hardpointId, style } = stockPlacements.find(
        (p) => p.style === lrm20,
      )!;
      const seat = table.hardpoints.find((s) => s.id === hardpointId)!;
      const { supports, weapons } = seatHardware(
        frameOf(seat).seat,
        [style],
        level,
        { tonnage },
      );
      const drawn = [...supports, ...weapons.flat()];
      // The tubes are taller than the printed bay, so the frame is too.
      expect(bay(seat, style, tonnage).height).toBeGreaterThan(
        seat.podFace!.height,
      );
      expectOpenTubes(drawn, seat, style, tonnage);
    }
  },
  120000,
);
