/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import {
  applyFrame,
  IDENTITY_FRAME,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { ILauncherOutline } from '../gallery/launcherOutline';

import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { matchingColumn } from '../gallery/torsoBattery';
import { expectListedGaps } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

itWithModels(
  'seats both Titan PPCs below the paired shoulder rows and keeps the square launcher under the visor',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs(['titan-ti-1a']);
    const { record } = await prepareBody(job, recipes, directory, false);
    expect(record.modelId).toBe('titan-ti-1aj');
    expect(record.checks).toMatchObject({
      paired: 14,
      requested: 14,
      registration: true,
      custom: false,
      sections: true,
      removals: true,
    });
    expect(record.approved).toBe(false);
    expect(record.variants).toHaveLength(4);
    await expectListedGaps(record);
    // A table-size arm gun is wider than the artist's short muzzle.
    const blocked = {
      studio: ['blocked:la-front[0]', 'blocked:ra-front[0]'],
      board: ['blocked:la-front[0]'],
    };
    for (const level of ['studio', 'board'] as const) {
      const fit = record.levels[level];
      expect(fit.warnings).toEqual([]);
      expect(fit.customIssues).toEqual(blocked[level]);
      expect(fit.probeIssues).toEqual(blocked[level]);
      const seats = fit.table.hardpoints;
      const laser = seats.find((s) => s.id === 'hd-front')!;
      expect(laser.barrelFit).toBeDefined();
      expect(laser.barrelFit?.estimated).toBeFalsy();
      expect(laser.anchor.rest.forward[2]).toBeCloseTo(-0.0842, 3);
      expect(laser.anchor.rest.origin[1]).toBeLessThan(0);
      for (const side of [L.LEFT_TORSO, L.RIGHT_TORSO]) {
        const mounts = fit.stockPlacements.filter((p) =>
          p.instanceId.includes(':' + side + ':'),
        );
        expect(mounts).toHaveLength(3);
        expect(new Set(mounts.map((m) => m.hardpointId)).size).toBe(3);
        for (const mount of mounts) {
          const seat = seats.find((s) => s.id === mount.hardpointId)!;
          expect(seat.location).toBe(side);
          if (mount.instanceId.includes(':er-ppc:')) {
            const { rest } = seat.anchor;
            const gun = seat.barrelFit!;
            expect(gun).toBeDefined();
            expect(gun.estimated).toBeFalsy();
            const [x, y, z] = applyFrame(rest, [0, gun.front, 0]);
            const left = side === L.LEFT_TORSO;
            expect(x).toBeCloseTo(left ? -5.639 : 5.415, 2);
            expect(y).toBeCloseTo(left ? 14.446 : 14.465, 2);
            expect(z).toBeCloseTo(left ? 35.045 : 35.287, 2);
            expect(rest.forward[2]).toBeCloseTo(-0.084, 2);
            expect(gun.width * rest.scale).toBeCloseTo(2.126, 2);
          } else {
            expect(seat.podFace?.profile?.wells).toHaveLength(4);
            expect(seat.podFace!.height / seat.podFace!.width).toBeGreaterThan(
              3,
            );
          }
        }
      }
      const center = seats.find(
        (s) => s.location === L.CENTER_TORSO && s.podFace,
      )!;
      expect(center.podFace?.profile?.wells).toHaveLength(4);
      expect(Math.abs(center.anchor.rest.origin[0])).toBeLessThan(0.3);
      expect(center.anchor.rest.origin[1]).toBeGreaterThan(7);
      expect(
        fit.removals.filter(
          (r) => r.kind === 'wells' && r.cappedRack?.holes.length === 4,
        ),
      ).toHaveLength(1);
    }
  },
  60000,
);
function column(): ILauncherOutline {
  const outline: ILauncherOutline['outline'] = [
    [-0.5, -4],
    [0.5, -4],
    [1, -3.5],
    [1, 3.5],
    [0.5, 4],
    [-0.5, 4],
    [-1, 3.5],
    [-1, -3.5],
  ];
  return {
    width: 2,
    height: 8,
    frame: IDENTITY_FRAME,
    outline,
    wells: [-3, -1, 1, 3].map((z) => ({ x: 0, z, radius: 0.4 })),
  };
}

it('requires actual corners and all four individual mouths before sharing a tall insert across detail levels', () => {
  const high = column();
  const low = {
    ...column(),
    outline: high.outline.filter((_, i) => i !== 0 && i !== 5),
  };
  expect(matchingColumn(low, high)).toBe(true);
  expect(matchingColumn({ ...low, outline: low.outline.slice(1) }, high)).toBe(
    false,
  );
  expect(
    matchingColumn(
      { ...low, frame: { ...low.frame, origin: [0, 0.01, 0] } },
      high,
    ),
  ).toBe(false);
  const shifted = high.wells!.map((w, i) =>
    i === 1 ? { ...w, z: w.z + 0.4 } : w,
  );
  expect(matchingColumn({ ...low, wells: shifted }, high)).toBe(false);
  expect(matchingColumn({ ...low, wells: high.wells!.slice(1) }, high)).toBe(
    false,
  );
});
