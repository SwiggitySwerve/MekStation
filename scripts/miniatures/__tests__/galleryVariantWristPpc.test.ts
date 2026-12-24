/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  transformByFrame,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { gunExtents } from '@/components/gameplay/miniatureAssets/weaponSize';
import { invertFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  sectionSubtree,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { readGalleryJobs } from '../gallery/inputs';
import { galleryBodyProblems, removalNotes } from '../gallery/packRules';
import { prepareBody } from '../gallery/prepare';
import { measuredSeat } from '../gallery/registration';
import { verifyGalleryResult } from '../gallery/results';
import reviewedPrints from '../gallery/reviewedPrints.json';
import { readGalleryRoster } from '../gallery/rosters';
import { expectListedGaps } from './listedGaps.test-support';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 65;
const SIZING = { tonnage: TONNAGE };

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const target = 'thunderbolt-tdr-10s';
async function read() {
  const ids = [
    'thunderbolt-tdr-5s',
    target,
    'thunderbolt-tdr-17s',
    'thunderbolt-tdr-7s',
  ];
  const {
    jobs: [job],
    recipes,
    directory,
  } = readGalleryJobs([], ids);
  const result = await prepareBody(job, recipes, directory, false);
  verifyGalleryResult(job, result, false);
  const { loadout } = await readGalleryRoster(
    target,
    result.record.configuration,
  );
  return { result, loadout };
}
let cached: ReturnType<typeof read> | undefined;
const load = () => (cached ??= read());

for (const level of LEVELS) {
  itWithModels(
    'packs the full-size 10S ER PPC on the ordinary forward wrist mount on ' +
      level,
    async () => {
      const { result, loadout } = await load();
      const { record } = result;
      const variant = record.variants.find((v) => v.stockId === target)!;
      expect(variant.clear).toBe(true);
      expect(variant[level]).toEqual([]);
      await expectListedGaps(record);
      const review = reviewedPrints['thunderbolt-tdr-5s'];
      expect(record.sourceHash).toBe(review.sourceHash);
      expect(
        galleryBodyProblems(
          { ...record, review: removalNotes(record) },
          new Set(),
          { notes: review.notes },
        ),
      ).toEqual([]);

      const { table } = record.levels[level];
      const input = {
        tonnage: TONNAGE,
        assetId: record.modelId,
        level,
        bodySurfaces: result.surfaces[level],
        table,
        loadout,
      };
      const assembled = assembleCustomMount(input);
      expect(assembled.placements.map((p) => p.instanceId)).toEqual(
        variant.weapons.map((w) => w.instanceId),
      );
      const wrist = assembled.placements.find((p) => p.style === 'ppc.er.s2')!;
      expect(wrist.hardpointId).toBe('la-front');
      const seat = table.hardpoints.find((s) => s.id === wrist.hardpointId)!;
      expect(seat.location).toBe(L.LEFT_ARM);
      expect(seat.section).toBe(S.LEFT_FOREARM);
      const frame = seat.anchor.rest;
      const [x, y] = frame.forward;
      expect(Math.atan2(Math.abs(x), y)).toBeLessThanOrEqual(Math.PI / 36);
      const gun = seatHardware(seat, [wrist.style], level, SIZING).weapons[0];
      const { lo, hi } = groupBounds(
        transformByFrame(gun, invertFrame({ ...frame, scale: 1 })),
        seat.group,
      );
      const box = gunExtents(wrist.style, level, SIZING);
      expect(hi[0] - lo[0]).toBeCloseTo(box.width, 3);
      expect(hi[2] - lo[2]).toBeCloseTo(box.height, 3);
      // The table fixes the cross section. A replacement on a measured
      // sleeve keeps the original muzzle reach from its new seat.
      const sleeve = measuredSeat(seat);
      expect(hi[1]).toBeCloseTo(
        sleeve.barrelFit!.front * sleeve.anchor.rest.scale,
        3,
      );
      expect(frame.forward).toEqual(sleeve.anchor.rest.forward);
      expect(hi[0] + lo[0]).toBeCloseTo(0, 3);
      for (const section of [
        S.LEFT_HAND,
        S.LEFT_FOREARM,
        S.LEFT_UPPER_ARM,
        S.LEFT_TORSO,
      ]) {
        const omittedSections = sectionSubtree(section, record.configuration);
        const damaged = assembleCustomMount({ ...input, omittedSections });
        expect(damaged.placements.some((p) => p.hardpointId === seat.id)).toBe(
          section === S.LEFT_HAND,
        );
      }
    },
    120_000,
  );
}
