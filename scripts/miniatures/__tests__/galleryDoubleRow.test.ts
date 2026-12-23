/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { BodyRegion } from '@/components/gameplay/miniatureAssets/weapons/layout';
import { profileCells } from '@/components/gameplay/miniatureAssets/weapons/podProfile';
import { IDENTITY_FRAME } from '@/components/gameplay/miniatureHierarchy/frames';
import { isPodProfile } from '@/components/gameplay/miniatureHierarchy/podProfile';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { ILauncherOutline } from '../gallery/launcherOutline';
import type { IRemoval } from '../gallery/types';

import { readGalleryJobs } from '../gallery/inputs';
import { pairedBoardSocket } from '../gallery/pods';
import { prepareBody } from '../gallery/prepare';
import { expectListedGaps } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const outline = [
  [-2, -9.5],
  [-1.5, -10],
  [1.5, -10],
  [2, -9.5],
  [2, 9.5],
  [1.5, 10],
  [-1.5, 10],
  [-2, 9.5],
] as const;
const wells = Array.from({ length: 20 }, (_, i) => ({
  x: i % 2 ? 1 : -1,
  z: 2 * Math.floor(i / 2) - 9,
  radius: 0.72,
}));
const high = { frame: IDENTITY_FRAME, width: 4, height: 20, outline, wells };
const low = {
  ...high,
  outline: [[-2, -9.2], ...outline.slice(1)] as const,
  wells: wells
    .map((w, i) => ({ ...w, x: w.x * 0.94, radius: i ? 0.64 : 0.35 }))
    .reverse(),
};
function socket(
  face: ILauncherOutline,
  kind: IRemoval['kind'] = 'shell',
): IRemoval {
  return {
    location: L.RIGHT_ARM,
    rear: false,
    center: [0, -4, 0],
    width: face.width,
    height: face.height,
    reach: 4,
    kind,
    openings: 20,
    removedTriangles: 800,
    capTriangles: 0,
    face,
  };
}

it('pairs a complete double row in either orientation while preserving each raw measurement', () => {
  const turn = (f: ILauncherOutline) => ({
    ...f,
    width: f.height,
    height: f.width,
    outline: f.outline.map(([x, z]) => [-z, x] as const),
    wells: f.wells!.map((w) => ({ ...w, x: -w.z, z: w.x })),
  });
  for (const [board, studio] of [
    [socket(low), socket(high)],
    [socket(turn(low)), socket(turn(high))],
  ]) {
    const original = board.face!;
    expect(isPodProfile(original)).toBe(true);
    expect(pairedBoardSocket(board, studio).face === studio.face).toBe(true);
    expect(board.face).toBe(original);
    expect(original.wells!.at(-1)!.radius).toBe(0.35);
  }
});

it('keeps the measured board plate when a shared outline or bore pattern is unproven', () => {
  const reject = (a: IRemoval, b: IRemoval = socket(high)) =>
    expect(pairedBoardSocket(a, b)).toBe(a);
  reject(socket(low, 'wells'));
  reject(socket(low), socket(high, 'trim'));
  reject(socket({ ...low, projected: true }));
  reject(socket({ ...low, wells: low.wells.slice(1) }));
  reject(
    socket({
      ...low,
      wells: low.wells.map((w, i) => (i === 2 ? { ...w, extension: 1 } : w)),
    }),
  );
  reject(socket({ ...low, frame: { ...low.frame, up: [0, 0, -1] } }));
  const different: ILauncherOutline[] = [
    { ...low, outline: [...low.outline.slice(0, 7), [-2, 9.2]] },
    {
      ...low,
      wells: low.wells.map((w, i) => (i === 4 ? { ...w, x: w.x * 0.5 } : w)),
    },
    {
      ...low,
      wells: low.wells.map((w, i) => (i === 6 ? { ...w, radius: 0.32 } : w)),
    },
    {
      ...low,
      wells: low.wells.map((w, i) => (i === 19 ? { ...w, radius: 0.15 } : w)),
    },
  ];
  for (const face of different) {
    expect(isPodProfile(face)).toBe(true);
    reject(socket(face));
  }
  for (const changed of [{ x: 0.86 }, { radius: 0.6 }]) {
    const irregular = {
      ...high,
      wells: wells.map((w, i) => (i === 5 ? { ...w, ...changed } : w)),
    };
    expect(isPodProfile(irregular)).toBe(true);
    reject(socket(low), socket(irregular));
  }
});

itWithModels(
  'keeps the Blackjack arm racks open and at the same pitch on both gallery meshes',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs(['blackjack-bj2-o']);
    const { record } = await prepareBody(job, recipes, directory, false);
    expect(record.modelId).toBe('blackjack-bj2-oa');
    const { studio, board } = record.levels;
    const observed = board.removals.find((r) => r.location === L.RIGHT_ARM)!
      .face!.wells!;
    expect(Math.min(...observed.map((w) => w.radius))).toBeLessThan(0.3);
    for (const arm of [L.LEFT_ARM, L.RIGHT_ARM]) {
      const diameters = [studio, board].map((level) => {
        const seat = level.table.hardpoints.find(
          (h) => h.location === arm && h.podFace,
        )!;
        const placement = level.stockPlacements.find(
          (p) => p.hardpointId === seat.id,
        )!;
        expect(placement.style).toBe('missile.lrm.s3.r20');
        const { forward, scale } = seat.anchor.rest;
        expect((Math.asin(forward[2]) * 180) / Math.PI).toBeCloseTo(15, 1);
        const cells = profileCells(
          seat.podFace!.profile!,
          placement.style,
          BodyRegion.Arm,
        );
        expect(cells).toHaveLength(20);
        return Math.min(...cells.map((w) => 2 * w.radius * scale));
      });
      expect(diameters[1]).toBeCloseTo(diameters[0], 4);
      expect(diameters[1]).toBeGreaterThan(1.45);
    }
    expect(record.checks).toMatchObject({
      removals: true,
      sections: true,
      custom: true,
      registration: true,
    });
    expect(record.review).toEqual([]);
    // This also measures every drawn tube of the stock racks.
    await expectListedGaps(record);
    expect(record.approved).toBe(false);
  },
  90000,
);
