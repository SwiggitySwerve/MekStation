/**
 * The artist's own cut-out gun is sized with one factor across the bore. It
 * keeps the artist's muzzle plane where the print had a barrel, and takes
 * its twin's where it follows one, like our module on the same seat.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ISeatHardpoint } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { gunExtents } from '@/components/gameplay/miniatureAssets/weaponSize';
import { IDENTITY_FRAME } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  HardpointAnchorKind,
  HardpointFacing,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';

import { tableSized } from '../gallery/tableSized';

const sizing = { tonnage: 55 };
const origin = [4, 2, 30] as const;

/** A print reaching from 1 behind its seat to 5 in front of it. */
const print: IMiniatureSurface[] = [
  {
    group: G.Upper,
    material: M.Frame,
    positions: Float32Array.from([3, 1, 29, 5, 7, 29, 5, 7, 31]),
    normals: Float32Array.from([0, 0, 1, 0, 0, 1, 0, 0, 1]),
    indices: Uint32Array.from([0, 1, 2]),
  },
];

function seat(more: Partial<ISeatHardpoint>): ISeatHardpoint {
  return {
    id: 'arm',
    section: SectionId.RIGHT_FOREARM,
    location: MechLocation.RIGHT_ARM,
    facing: HardpointFacing.FRONT,
    group: G.Upper,
    anchor: {
      kind: HardpointAnchorKind.SEAT,
      seatId: 'arm',
      rest: { ...IDENTITY_FRAME, origin, scale: 2 },
    },
    ...more,
  };
}

/** Muzzle plane and length of the sized print, in the seat's axes. */
function sized(
  at: ISeatHardpoint,
  twinReach?: number,
  closedPod?: true,
): { muzzle: number; length: number } {
  const [{ positions }] = tableSized(
    { surfaces: print, closedPod },
    at,
    'laser.s2',
    MountLevel.Studio,
    { ...sizing, twinReach },
  ).surfaces;
  const along = [1, 4, 7].map((i) => positions[i] - origin[1]);
  const muzzle = Math.max(...along);
  return { muzzle, length: muzzle - Math.min(...along) };
}

const table = gunExtents('laser.s2', MountLevel.Studio, sizing).length;
const fit = { width: 1, height: 1, front: 3 };

it.each([undefined, true] as const)(
  'keeps the muzzle plane of a printed barrel, estimated: %s',
  (estimated) => {
    const at = seat({ barrelFit: { ...fit, estimated } });
    expect(sized(at).muzzle).toBeCloseTo(6, 4);
  },
);

it('ends where its twin does', () => {
  expect(sized(seat({}), 9).muzzle).toBeCloseTo(9, 4);
});

it('keeps the depth of the artist piece on a shallow face of several ports', () => {
  const face = { width: 4, height: 4, front: 1, sleeveWells: 5 };
  for (const twin of [undefined, 9])
    expect(sized(seat({ barrelFit: face }), twin).length).toBeCloseTo(6, 4);
});

it('never stretches a closed pod to the length of a twin', () => {
  const { length } = sized(seat({}), undefined, true);
  expect(sized(seat({}), 9, true).length).toBeCloseTo(length, 4);
});

/** Lowest point of the sized print, which reaches from 29 to 31. */
function underside(standing?: true): number {
  const [{ positions }] = tableSized(
    { surfaces: print, standing },
    seat({}),
    'laser.s2',
    MountLevel.Studio,
    sizing,
  ).surfaces;
  return Math.min(positions[2], positions[5], positions[8]);
}

it('keeps a standing piece on its mounting face', () => {
  expect(underside(true)).toBeCloseTo(29, 4);
});

it('scales another piece about its middle height', () => {
  const { width, height } = gunExtents('laser.s2', MountLevel.Studio, sizing);
  // The square print stays square, with the table's width times height.
  expect(underside()).toBeCloseTo(30 - Math.sqrt(width * height) / 2, 4);
});

it('keeps a muzzle plane stored on the seat', () => {
  expect(sized(seat({ muzzle: 7 })).muzzle).toBeCloseTo(7, 4);
});

it('takes the table length without a barrel', () => {
  expect(sized(seat({})).length).toBeCloseTo(table, 4);
});

/** A print twice as wide as it is high: 4 by 2, and 6 long. */
const flat: IMiniatureSurface = {
  ...print[0],
  positions: Float32Array.from([3, 1, 29, 7, 7, 29, 7, 7, 31]),
};

/** Factors by which width, length and height of the flat print are scaled. */
function factors(closedPod?: true): number[] {
  const [{ positions }] = tableSized(
    { surfaces: [flat], closedPod },
    seat({}),
    'laser.s2',
    MountLevel.Studio,
    sizing,
  ).surfaces;
  return [4, 6, 2].map((size, axis) => {
    const at = [0, 3, 6].map((i) => positions[i + axis]);
    return (Math.max(...at) - Math.min(...at)) / size;
  });
}

const box = gunExtents('laser.s2', MountLevel.Studio, sizing);
// Width times height of the sized print is the table's.
const across = Math.sqrt((box.width * box.height) / (4 * 2));

it('takes one factor across the bore, so a round bore stays round', () => {
  const [wide, long, high] = factors();
  expect(wide).toBeCloseTo(across, 4);
  expect(high).toBeCloseTo(across, 4);
  expect(long).toBeCloseTo(box.length / 6, 4);
});

it('grows a closed pod in depth as much as across, not to the length', () => {
  for (const factor of factors(true)) expect(factor).toBeCloseTo(across, 4);
});
