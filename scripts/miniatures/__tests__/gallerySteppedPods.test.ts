import type { ModuleStyle } from '@/components/gameplay/miniatureAssets/weapons';

/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  launcherRegion,
  podCellGeometry,
} from '@/components/gameplay/miniatureAssets/weapons/podCellGeometry';
import { CELL_DEPTH } from '@/components/gameplay/miniatureAssets/weapons/rackCells';
import { gunFactors } from '@/components/gameplay/miniatureAssets/weaponSize';
import { IDENTITY_FRAME } from '@/components/gameplay/miniatureHierarchy/frames';
import { validateSeatGeometry } from '@/components/gameplay/miniatureHierarchy/hardpointGeometry';
import {
  HardpointAnchorKind,
  HardpointFacing,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { isPodProfile } from '@/components/gameplay/miniatureHierarchy/podProfile';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IRemoval } from '../gallery/types';

import { pairedBoardSocket } from '../gallery/pods';
import { detailComparison } from '../gallery/registration';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 75;
const SIZING = { tonnage: TONNAGE };

const flat = {
  outline: [
    [-5, -3],
    [5, -3],
    [5, 3],
    [-5, 3],
  ] as const,
  wells: Array.from({ length: 15 }, (_, i) => ({
    x: ((i % 5) - 2) * 2,
    z: (Math.floor(i / 5) - 1) * 2,
    radius: 0.6,
  })),
};
const style = 'missile.lrm.s2.r15';
const steps = {
  ...flat,
  raisedStyle: style as ModuleStyle,
  wells: flat.wells.map((w) =>
    w.z === 0 && Math.abs(w.x) < 3
      ? { ...w, extension: w.x === 0 ? 0.9 : 0.65 }
      : w,
  ),
};
const seat: ISeatHardpoint = {
  id: 'ra-front',
  location: L.RIGHT_ARM,
  section: S.RIGHT_UPPER_ARM,
  group: G.Upper,
  facing: HardpointFacing.FRONT,
  anchor: {
    kind: HardpointAnchorKind.SEAT,
    seatId: 'ra-front',
    rest: IDENTITY_FRAME,
  },
  podFace: { width: 10, height: 6, front: 1.3, profile: steps },
  emptyCover: { width: 10, height: 6, depth: 1.8 },
};
const plain = { ...seat, podFace: { ...seat.podFace!, profile: flat } };
it('requires the same measured stepped mouths even for an identical outer silhouette', () => {
  const root: IRemoval = {
    kind: 'shell',
    location: L.RIGHT_ARM,
    rear: false,
    center: [0, 0, 0],
    width: 10,
    height: 6,
    reach: 1.8,
    openings: 15,
    removedTriangles: 512,
    capTriangles: 0,
    face: {
      frame: IDENTITY_FRAME,
      width: 10,
      height: 6,
      outline: steps.outline,
      wells: steps.wells,
    },
  };
  const match = {
    ...root,
    face: { ...root.face!, wells: [...steps.wells].reverse() },
  };
  expect(pairedBoardSocket(match, root).face).toBe(root.face);
  for (const wells of [
    undefined,
    flat.wells,
    steps.wells.map((w, i) => (i === 7 ? { ...w, extension: 0.2 } : w)),
    steps.wells.map((w, i) => (i === 1 ? { ...w, x: w.x + 0.38 } : w)),
    steps.wells.map((w, i) => (i === 3 ? { ...w, radius: 0.15 } : w)),
    steps.wells.map((w, i) => (i === 6 ? { ...w, extension: undefined } : w)),
  ]) {
    const altered = { ...root, face: { ...root.face!, wells } };
    expect(pairedBoardSocket(altered, root)).toBe(altered);
    expect(pairedBoardSocket(root, altered)).toBe(root);
  }
});
it('rejects shifted single-row bores even when the outlines are identical', () => {
  const face = {
    frame: IDENTITY_FRAME,
    width: 1.2,
    height: 10,
    outline: [
      [-0.6, -5],
      [0.6, -5],
      [0.6, 5],
      [-0.6, 5],
    ] as const,
    wells: Array.from({ length: 6 }, (_, i) => ({
      x: 0,
      z: (i - 2.5) * 1.6,
      radius: 0.45,
    })),
  };
  const row: IRemoval = {
    kind: 'shell',
    location: L.RIGHT_TORSO,
    rear: false,
    center: [0, 0, 0],
    width: 1.2,
    height: 10,
    reach: 0.56,
    openings: 6,
    removedTriangles: 512,
    capTriangles: 0,
    face,
  };
  const board = { ...row, face: { ...face, wells: [...face.wells].reverse() } };
  expect(pairedBoardSocket(board, row).face).toBe(face);
  for (const changed of [
    {
      ...face,
      wells: face.wells.map((w, i) => (i === 2 ? { ...w, z: w.z + 0.25 } : w)),
    },
    { ...face, frame: { ...face.frame, origin: [0, NaN, 0] as const } },
  ]) {
    const altered = { ...board, face: changed };
    expect(pairedBoardSocket(altered, row)).toBe(altered);
  }
});
it('validates any specified launcher style before exposing a measured profile', () => {
  expect(isPodProfile(steps)).toBe(true);
  expect(isPodProfile({ ...steps, raisedStyle: undefined })).toBe(true);
  for (const raisedStyle of [null, 'ppc.s2', 'missile.lrm.s2.r10', 'invalid'])
    expect(isPodProfile({ ...steps, raisedStyle })).toBe(false);
  expect(isPodProfile({ ...flat, raisedStyle: style })).toBe(false);
  expect(isPodProfile({ outline: flat.outline, raisedStyle: style })).toBe(
    false,
  );
  expect(
    isPodProfile({
      ...steps,
      wells: flat.wells.map((w) => ({ ...w, extension: 0.75 })),
    }),
  ).toBe(false);
});
it('accepts only finite positive measured extensions bound to a matching launcher', () => {
  const validate = (profile: unknown) => {
    const issues: string[] = [];
    validateSeatGeometry(
      { ...seat, podFace: { ...seat.podFace, profile } },
      'raised',
      issues,
    );
    return issues;
  };
  expect(validate(steps)).toEqual([]);
  for (const raisedStyle of [
    undefined,
    'ppc.s2',
    'missile.lrm.s2.r10',
    'invalid',
  ])
    expect(validate({ ...steps, raisedStyle })).toHaveLength(1);
  expect(validate({ ...flat, raisedStyle: style })).toHaveLength(1);
  for (const extension of [0, -0.01, Infinity, NaN, 1e42])
    expect(
      validate({
        ...steps,
        wells: [{ ...steps.wells[0], extension }, ...steps.wells.slice(1)],
      }),
    ).toHaveLength(1);
  expect(validate({ ...steps, ramp: { grade: 0.5, bend: 0 } })).toHaveLength(1);
  expect(detailComparison([seat], [plain])[0].issue).toBeDefined();
});
it.each([MountLevel.Board, MountLevel.Studio])(
  'extends only the matching stock tubes from the fixed plate at %s',
  (level) => {
    const rack = seatHardware(seat, [style], level, SIZING).weapons[0];
    const sleeve = rack.find((s) => s.material === M.Weapon)!;
    const byTube = steps.wells.map((w) => {
      const ys = [];
      for (let i = 0; i < sleeve.positions.length; i += 3) {
        const [x, y, z] = sleeve.positions.subarray(i, i + 3);
        if (Math.hypot(x - w.x, z - w.z) < 0.95) ys.push(y);
      }
      return [Math.min(...ys), Math.max(...ys)];
    });
    // Each tube is as deep as a tube of the table size.
    const { diameter } = podCellGeometry(
      seat.podFace!,
      seat.emptyCover!.depth,
      style,
      launcherRegion(seat.location),
      gunFactors(style, SIZING).mouth,
    )!;
    for (const [i, [rear, front]] of byTube.entries()) {
      expect(rear).toBeCloseTo(byTube[0][0], 5);
      expect(rear).toBeCloseTo(1.3 - diameter * CELL_DEPTH, 5);
      const w = steps.wells[i];
      expect(front).toBeCloseTo(
        1.3 + ('extension' in w ? Number(w.extension) : 0),
        5,
      );
    }
    const replacements: ModuleStyle[][] = [
      [],
      ['missile.lrm.s2.r10'],
      ['rocket.s2.r15'],
      ['missile.lrm.s3.r20'],
      ['laser.s2'],
    ];
    for (const alternative of replacements)
      expect(seatHardware(seat, alternative, level, SIZING)).toEqual(
        seatHardware(plain, alternative, level, SIZING),
      );
  },
);
