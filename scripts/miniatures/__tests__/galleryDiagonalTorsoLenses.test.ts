/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { seatContact } from '../gallery/seats';
import { expectListedGaps, listedVariants } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

itWithModels(
  'reinstalls the Gallowglas WD chest and wrist pairs in their original sockets on both meshes',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs(['gallowglas-gal-1gls']);
    const { record } = await prepareBody(job, recipes, directory, false);
    expect(record.modelId).toBe('gallowglas-wd');
    expect(record.variants).toHaveLength(6);
    await expectListedGaps(record);
    expect(
      Object.values(record.levels).map((d) => d.registrationIssues),
    ).toEqual([[], []]);
    for (const [level, data] of Object.entries(record.levels)) {
      const roots = data.removals
        .filter((r) => r.location === L.RIGHT_TORSO)
        .sort((a, b) => a.center[0] - b.center[0]);
      const seats = data.table.hardpoints
        .filter((s) => s.section === S.RIGHT_TORSO && s.barrelFit)
        .sort((a, b) => seatContact(a)[0] - seatContact(b)[0]);
      expect(roots).toHaveLength(2);
      expect(seats).toHaveLength(2);
      for (const [i, [x, z]] of [
        [3.974, 31.435],
        [6.1775, 34.965],
      ].entries()) {
        const root = roots[i];
        const seat = seats[i];
        expect(root.center[1]).toBeCloseTo(
          level === 'board' ? 7.514 : 7.501,
          2,
        );
        expect(root.removedTriangles).toBe(
          (level === 'board' ? [72, 77] : [721, 732])[i],
        );
        if (level === 'board' && i === 0) {
          // The worn rim corroborates the studio bore. It cannot establish
          // an independent muzzle or borrow the other barrel's direction.
          expect(root.axis).toBeUndefined();
          expect(root.supportAxis?.frame.forward[2]).toBeCloseTo(-0.0142, 3);
          expect(root.supportAxis?.reach).toBeCloseTo(0.4904, 3);
        }
        expect(
          data.stockPlacements.filter((p) => p.hardpointId === seat.id),
        ).toHaveLength(1);
        expect(seat.barrelFit?.estimated).toBeFalsy();
        expect(seatContact(seat)[0]).toBeCloseTo(x, 2);
        expect(seatContact(seat)[1]).toBeCloseTo(7.501, 2);
        expect(seatContact(seat)[2]).toBeCloseTo(z, 2);
        const { rest } = seat.anchor;
        expect(rest.forward).toEqual([0, 1, 0]);
        expect(rest.up).toEqual([0, 0, 1]);
        expect(seat.barrelFit!.width * rest.scale).toBeCloseTo(1.614, 2);
        expect(applyFrame(rest, [0, seat.barrelFit!.front, 0])[1]).toBeCloseTo(
          8.004,
          2,
        );
      }
      expect(
        data.table.hardpoints.find((s) => s.section === S.RIGHT_FOREARM)?.anchor
          .rest.forward[2],
      ).toBeCloseTo(-0.9, 2);
      const cuts = data.table.sectionCuts ?? [];
      const flank = cuts.filter((c) => c.section === S.RIGHT_TORSO);
      const neck = cuts.find((c) => c.section === S.HEAD)!;
      expect(flank).toHaveLength(2);
      expect(flank[0].plane.point[0]).toBeCloseTo(7.818, 2);
      expect(flank[1].bounds!.lo[1]).toBeGreaterThan(6.6);
      expect(flank[1].bounds!.hi[2]).toBe(neck.plane.point[2]);
      const wrists = data.removals
        .filter((r) => r.location === L.LEFT_ARM)
        .sort((a, b) => a.center[0] - b.center[0]);
      const forearm = data.table.hardpoints
        .filter((s) => s.section === S.LEFT_FOREARM && s.barrelFit)
        .sort((a, b) => seatContact(a)[0] - seatContact(b)[0]);
      expect(wrists.map((r) => r.removedTriangles)).toEqual(
        level === 'board' ? [97, 94] : [804, 820],
      );
      expect(forearm).toHaveLength(2);
      for (const [i, seat] of forearm.entries()) {
        const { rest } = seat.anchor;
        expect(
          data.stockPlacements.filter((p) => p.hardpointId === seat.id),
        ).toHaveLength(1);
        expect(seat.barrelFit?.estimated).toBeFalsy();
        expect(rest.forward[0]).toBeCloseTo(-0.03583, 4);
        expect(rest.forward[2]).toBeCloseTo(0.0076, 4);
        expect(rest.up[0]).toBeCloseTo(0.12373, 4);
        expect(seat.barrelFit!.width * rest.scale).toBeCloseTo(1.771, 3);
        const tip = applyFrame(rest, [0, seat.barrelFit!.front, 0]);
        for (const [j, v] of (i
          ? [-11.927, 15.004, 34.808]
          : [-13.729, 14.937, 35.032]
        ).entries())
          expect(tip[j]).toBeCloseTo(v, 2);
      }
      if (level === 'board') {
        expect(wrists[1].axis).toBeUndefined();
        expect(wrists[1].supportAxis?.frame.forward[0]).toBeCloseTo(
          -0.03247,
          4,
        );
      }
      expect(data.warnings).toEqual([]);
      expect([
        ...data.issues,
        ...data.probeIssues,
        ...data.customIssues,
        ...data.sectionIssues,
      ]).toEqual([]);
    }
    expect(record.checks).toMatchObject({
      registration: true,
      paired: 5,
      requested: 5,
      removals: true,
      sections: true,
      custom: true,
      geometry: listedVariants(record).length === 0,
    });
    expect(record.review).toEqual([]);
    expect(record.approved).toBe(false);
  },
  90000,
);
