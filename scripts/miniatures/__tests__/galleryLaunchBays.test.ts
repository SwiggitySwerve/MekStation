/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import {
  applyFrame,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { readGalleryJobs } from '../gallery/inputs';
import { pairedLaunchBays } from '../gallery/launchBays';
import { prepareBody } from '../gallery/prepare';
import {
  readGalleryRoster,
  rosterStatus,
  type IGalleryRoster,
} from '../gallery/rosters';
import { distance } from '../gallery/seats';
import { selectGalleryPrint } from '../gallery/selection';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const id = 'yeoman-ymn-6y';

itWithModels(
  'seats all four Yeoman cassettes on their original armor without leaving a bank of printed missiles',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs([id]);
    const { record: r } = await prepareBody(job, recipes, directory, false);
    expect(r.modelId).toBe(id);
    expect(r.approved).toBe(false);
    expect(r.checks).toMatchObject({
      geometry: true,
      registration: true,
      custom: true,
      sections: true,
      removals: true,
      paired: 4,
      requested: 4,
    });
    expect(r.variants.filter((v) => v.clear)).toHaveLength(2);
    const high = r.levels.studio.removals;
    expect(high.reduce((sum, s) => sum + (s.face?.wells?.length ?? 0), 0)).toBe(
      50,
    );
    // A simplified three-column panel loses its contour. Its separately
    // probed mouths must agree before using the high resolution pattern.
    expect(r.levels.board.removals.filter((s) => !s.face?.wells)).toHaveLength(
      1,
    );
    for (const level of [r.levels.studio, r.levels.board]) {
      expect(level.warnings).toEqual([]);
      expect(level.registrationIssues).toEqual([]);
      expect(level.stockPlacements).toHaveLength(4);
      expect(
        new Set(level.stockPlacements.map((p) => p.hardpointId)).size,
      ).toBe(4);
      for (const side of [L.LEFT_TORSO, L.RIGHT_TORSO]) {
        const seats = level.table.hardpoints.filter(
          (s) => s.location === side && s.podFace,
        );
        expect(seats).toHaveLength(2);
        const sorted = seats.sort(
          (a, b) =>
            Math.abs(a.anchor.rest.origin[0]) -
            Math.abs(b.anchor.rest.origin[0]),
        );
        for (const [i, seat] of sorted.entries()) {
          const count = i === 0 ? 15 : 10;
          const printed = high.find(
            (s) => s.openings === count && s.location === side,
          )!.face!;
          const pod = seat.podFace!;
          expect(pod.profile?.wells).toHaveLength(count);
          expect(seat.anchor.rest.forward).toEqual(printed.frame.forward);
          expect(
            level.stockPlacements
              .filter((p) => p.hardpointId === seat.id)
              .map((p) => p.style),
          ).toEqual(['missile.lrm.s2.r' + count]);
          for (const [j, w] of pod.profile!.wells!.entries()) {
            const ref = printed.wells![j];
            expect(
              distance(
                applyFrame(printed.frame, [ref.x, 0, ref.z]),
                applyFrame(seat.anchor.rest, [w.x, pod.front, w.z]),
              ),
            ).toBeLessThan(1e-5);
          }
        }
      }
    }
  },
  120000,
);

itWithModels(
  'keeps every original bay if one coarse tube is blocked or its stock request is missing',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs([id]);
    const rosters = new Map<string, IGalleryRoster>();
    for (const variant of job.body.variantIds)
      rosters.set(variant, await readGalleryRoster(variant, C.BIPED));
    const { geometry, studio, board } = selectGalleryPrint(
      job,
      recipes,
      rosters,
      directory,
    );
    const status = rosterStatus(rosters.get(id)!, false);
    const low = board.original;
    const missing = { ...status, weapons: status.weapons.slice(1) };
    expect(
      pairedLaunchBays(studio.original, low, geometry, missing)?.pairs.size,
    ).toBeUndefined();
    const noLeftTorso = {
      ...geometry,
      sections: geometry.sections.filter((s) => s !== S.LEFT_TORSO),
    };
    expect(
      pairedLaunchBays(studio.original, low, noLeftTorso, status)?.pairs.size,
    ).toBeUndefined();
    const bank = studio.strip.removals.find(
      (r) => r.location === L.RIGHT_TORSO && r.openings === 15,
    )!.face!;
    const local = invertFrame(bank.frame);
    const w = bank.wells![0];
    let lifted = 0;
    const blocked = low.map((s) => {
      const positions = s.positions.slice();
      for (let i = 0; i < positions.length; i += 3) {
        const [x, y, z] = applyFrame(local, [
          positions[i],
          positions[i + 1],
          positions[i + 2],
        ]);
        if (
          Math.hypot(x - w.x, z - w.z) < 1.25 * w.radius &&
          y < -w.radius / 2 &&
          y > -1.17 * w.radius
        ) {
          positions[i + 1] -= y * 0.9;
          lifted++;
        }
      }
      return { ...s, positions };
    });
    expect(lifted).toBeGreaterThan(0);
    expect(
      pairedLaunchBays(studio.original, blocked, geometry, status)?.pairs.size,
    ).toBeUndefined();
    expect(
      pairedLaunchBays(studio.original, low, geometry, status)?.pairs.size,
    ).toBe(4);
  },
  60000,
);
