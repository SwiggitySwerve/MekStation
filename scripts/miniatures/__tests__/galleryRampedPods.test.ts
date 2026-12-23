/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { BodyRegion } from '@/components/gameplay/miniatureAssets/weapons/layout';
import { profileCells } from '@/components/gameplay/miniatureAssets/weapons/podProfile';
import { IDENTITY_FRAME } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  HardpointAnchorKind,
  HardpointFacing,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  isPodProfile,
  rimClearance,
} from '@/components/gameplay/miniatureHierarchy/podProfile';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { readGalleryJobs, readGalleryLevel } from '../gallery/inputs';
import { launcherOutline } from '../gallery/launcherOutline';
import { pairedBoardSocket } from '../gallery/pods';
import { prepareBody } from '../gallery/prepare';
import { detailComparison } from '../gallery/registration';
import { stripMesh } from '../gallery/stripMesh';
import { expectListedGaps } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 85;
const SIZING = { tonnage: TONNAGE };

const profile = {
  outline: [
    [-4, -2],
    [4, -2],
    [4, 2],
    [-4, 2],
  ] as const,
  wells: [
    { x: 0, z: -1, radius: 0.4 },
    { x: 0, z: 1, radius: 0.4 },
  ],
  ramp: { bend: -0.5, grade: 0.8 },
};
const seat: ISeatHardpoint = {
  id: 'rt-front',
  location: L.RIGHT_TORSO,
  section: S.RIGHT_TORSO,
  group: G.Upper,
  facing: HardpointFacing.FRONT,
  anchor: {
    kind: HardpointAnchorKind.SEAT,
    seatId: 'rt-front',
    rest: IDENTITY_FRAME,
  },
  podFace: { width: 8, height: 4, front: 1, profile },
  emptyCover: { width: 8, height: 4, depth: 1.5 },
};

it('requires a real bend between distinct rows and rejects flat expansion on a ramp', () => {
  expect(isPodProfile(profile)).toBe(true);
  for (const ramp of [
    null,
    {},
    { bend: NaN, grade: 0.8 },
    { bend: 0, grade: Infinity },
    { bend: 0, grade: 0 },
    { bend: -2, grade: 0.8 },
    { bend: 1.2, grade: 0.8 },
  ]) {
    expect(isPodProfile({ ...profile, ramp })).toBe(false);
  }
  expect(isPodProfile({ ...profile, bayHeight: 5 })).toBe(false);
  expect(isPodProfile({ ...profile, wells: undefined })).toBe(false);
});

it('follows the two casing planes for an empty cover and replacement rack and flags a changed slope', () => {
  const expected = (z: number) => 1 - 0.8 * Math.max(-0.5, z);
  for (const level of [MountLevel.Studio, MountLevel.Board]) {
    const empty = seatHardware(seat, [], level, SIZING).supports;
    const rack = seatHardware(seat, ['missile.srm.s1.r2'], level, SIZING)
      .weapons[0];
    for (const surfaces of [empty, rack]) {
      const lip: number[] = [];
      for (const { positions: p } of surfaces)
        for (let i = 0; i < p.length; i += 3) {
          const z = p[i + 2],
            distance = expected(z) - p[i + 1];
          expect(distance).toBeGreaterThan(-0.00001);
          if (distance < 0.00001) lip.push(z);
        }
      expect(lip.some((z) => z < -0.5)).toBe(true);
      expect(lip.some((z) => z > 0.5)).toBe(true);
      if (surfaces === empty)
        expect(lip.filter((z) => z === -0.5).length).toBeGreaterThanOrEqual(2);
    }
  }
  const altered = {
    ...seat,
    podFace: {
      ...seat.podFace!,
      profile: { ...profile, ramp: { ...profile.ramp, grade: 0.5 } },
    },
  };
  expect(detailComparison([seat], [altered])[0].issue).toBeDefined();
});

itWithModels(
  'measures all 15 horizontal Blood Kite bores through the sloping casing and flat toe on both artist meshes',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs(['blood-kite-unknown']);
    const { record } = await prepareBody(job, recipes, directory, false);
    const asset = job.body.models.find((m) => m.id === record.modelId)!;
    expect(record.modelId).toBe('blood-kite-2');
    expect(record.checks).toMatchObject({
      removals: true,
      sections: true,
      registration: true,
      custom: true,
    });
    expect(record.review).toEqual([]);
    await expectListedGaps(record);
    for (const level of [MountLevel.Studio, MountLevel.Board]) {
      const { removals, table } = record.levels[level];
      // Joining the five pieces at the waist must not swap the inner and
      // outer laser seats or raise either of the original shin sockets.
      const origin = (id: string) =>
        table.hardpoints.find((s) => s.id === id)!.anchor.rest.origin;
      expect(origin('lt-front')[0]).toBeGreaterThan(origin('lt-front-2')[0]);
      expect(origin('ll-front')[2]).toBeCloseTo(9.015, 2);
      expect(origin('rl-front')[2]).toBeCloseTo(7.833, 2);
      const original = readGalleryLevel(asset, level, directory);
      const root = removals.find((r) => r.location === L.RIGHT_TORSO)!;
      expect(root.face?.wells).toHaveLength(15);
      expect(root.face?.frame.forward).toEqual([0, 1, 0]);
      expect(root.face?.ramp?.grade).toBeCloseTo(1, 2);
      expect(root.face?.ramp?.bend).toBeCloseTo(-2.15, 1);
      const mesh = stripMesh(original, G.Upper);
      const shell = mesh.shells.find(
        (s) =>
          s.triangles.length === root.removedTriangles &&
          s.lo[0] < root.center[0] &&
          s.hi[0] > root.center[0],
      )!;
      expect(launcherOutline(mesh, shell.id, 1, 15)?.wells).toHaveLength(15);
      expect(launcherOutline(mesh, shell.id, 1, 14)?.wells).toBeUndefined();
      // A guard across one top bore is outside both measurement slices.
      // Only an unobstructed ray through the source can rule it out.
      const i = mesh.positions.length / 3;
      const positions = new Float32Array(mesh.positions.length + 9);
      positions.set(mesh.positions);
      positions.set(
        [5, 7.6, 37.1, 5.45, 7.6, 37.95, 5.9, 7.6, 37.1],
        mesh.positions.length,
      );
      const indices = new Uint32Array(mesh.indices.length + 3);
      indices.set(mesh.indices);
      indices.set([i, i + 1, i + 2], mesh.indices.length);
      const shells = mesh.shells.slice();
      shells[shell.id] = {
        ...shell,
        triangles: [...shell.triangles, mesh.indices.length / 3],
      };
      const blocked = { ...mesh, positions, indices, shells };
      expect(launcherOutline(blocked, shell.id, 1, 15)?.wells).toBeUndefined();
      const altered = { ...root, face: { ...root.face!, ramp: undefined } };
      expect(pairedBoardSocket(altered, root)).toBe(altered);
      const socket = table.hardpoints.find((s) => s.id === 'rt-front')!;
      expect(socket.anchor.rest.forward).toEqual([0, 1, 0]);
      expect(socket.podFace?.profile?.wells).toHaveLength(15);
      const plate = socket.podFace!.profile!;
      const { scale } = socket.anchor.rest;
      const upgrade = profileCells(
        plate,
        'missile.lrm.s3.r20',
        BodyRegion.Torso,
      );
      expect(upgrade).toHaveLength(20);
      const zs = upgrade.map(({ z }) => z);
      const span = Math.max(...zs) - Math.min(...zs) + 2 * upgrade[0].radius;
      expect(span * scale).toBeGreaterThan(7);
      expect(upgrade[0].radius * scale).toBeGreaterThan(0.46);
      for (const { x, z, radius } of upgrade) {
        expect(rimClearance(plate.outline, x, z)).toBeGreaterThan(radius);
        expect(Math.abs(z - plate.ramp!.bend)).toBeGreaterThan(radius);
      }
      const rack = seatHardware(socket, ['missile.lrm.s2.r15'], level, SIZING)
        .weapons[0];
      const lip: number[][] = [];
      for (const { positions: p } of rack)
        for (let i = 0; i < p.length; i += 3) {
          const x = p[i],
            y = p[i + 1],
            z = p[i + 2];
          // Direct ray intersections with the source carrier give a flat toe at
          // y=12.03 and the broad sloping front y+z=44.325 in model units.
          const distance = Math.min(12.03, 44.325 - z) - y;
          if (distance < -0.055) throw Error('outside the measured casing');
          if (Math.abs(distance) < 0.055) lip.push([x, z]);
        }
      for (const x of [4.13, 5.45, 6.77])
        for (const z of [31.47, 32.96, 34.44, 35.93, 37.41])
          expect(
            lip.filter(([u, v]) => Math.hypot(u - x, v - z) < 0.59).length,
          ).toBeGreaterThanOrEqual(4);
    }
  },
  60000,
);

it('keeps a centered short row on a flat toe only when the ramp has matching columns', () => {
  const outline = [
    [-1.9, 0],
    [1.9, 0],
    [1.9, 7.5],
    [-1.9, 7.5],
  ] as const;
  const ramp = { bend: 1.5, grade: 1 };
  const wells = [0.75, 2.25, 3.75, 5.25, 6.75].flatMap((z) =>
    [-1.3, 0, 1.3].map((x) => ({ x, z, radius: 0.3 })),
  );
  const larger = (bank: typeof wells) =>
    profileCells(
      { outline, wells: bank, ramp },
      'missile.lrm.s3.r20',
      BodyRegion.Torso,
    );
  const cells = larger(wells);
  const toe = cells.filter(({ z }) => z < ramp.bend);
  expect(toe.map(({ x }) => x)).toEqual([-0.65, 0.65]);
  expect(toe.every(({ z }) => z === 0.75)).toBe(true);
  for (const x of [-1.3, 0, 1.3])
    expect(cells.filter((w) => w.x === x)).toHaveLength(6);
  for (const [i, a] of cells.entries())
    for (const b of cells.slice(i + 1))
      expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(
        a.radius + b.radius,
      );
  const interrupted = wells.map((w, i) => (i === 4 ? { ...w, x: 0.5 } : w));
  expect(larger(interrupted)).toEqual(
    profileCells({ outline }, 'missile.lrm.s3.r20', BodyRegion.Torso),
  );
});
