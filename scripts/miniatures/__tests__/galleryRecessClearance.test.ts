/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import {
  MountLevel,
  transformByFrame,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { BodyRegion } from '@/components/gameplay/miniatureAssets/weapons/layout';
import { profileCells } from '@/components/gameplay/miniatureAssets/weapons/podProfile';
import {
  HardpointAnchorKind,
  HardpointFacing,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { isPodProfile } from '@/components/gameplay/miniatureHierarchy/podProfile';
import { SectionId } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { fitBoreLimits } from '../gallery/recessClearance';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 75;
const SIZING = { tonnage: TONNAGE };

const stock = 'missile.srm.s1.r2';
const replacement = 'missile.mml.s1.r3';
const seat: ISeatHardpoint = {
  id: 'lt-front',
  location: L.LEFT_TORSO,
  section: SectionId.LEFT_TORSO,
  group: G.Upper,
  facing: HardpointFacing.FRONT,
  anchor: {
    kind: HardpointAnchorKind.SEAT,
    seatId: 'lt-front',
    rest: {
      origin: [3, 6, 5],
      forward: [0.6, 0.8, 0],
      up: [0, 0, 1],
      scale: 1.7,
    },
  },
  podFace: {
    width: 4,
    height: 2,
    front: 2,
    profile: {
      outline: [
        [-2, -1],
        [2, -1],
        [2, 1],
        [-2, 1],
      ],
      wells: [
        { x: -1, z: 0, radius: 0.6 },
        { x: 1, z: 0, radius: 0.6 },
      ],
    },
  },
  emptyCover: { width: 4, height: 2, depth: 2.3 },
};

function edge(x: number, z: number, depth: number, span = 0.05) {
  const y = 2 - depth;
  return transformByFrame(
    [
      {
        group: G.Upper,
        material: M.Armor,
        positions: Float32Array.of(
          x - span,
          y,
          z,
          x + span,
          y,
          z,
          x,
          y,
          z + 0.04,
        ),
        indices: Uint32Array.of(0, 1, 2),
        normals: new Float32Array(9),
      },
    ],
    seat.anchor.rest,
  );
}

it.each([MountLevel.Board, MountLevel.Studio])(
  'clears only occupied cavities under the actual %s rim, preserving the contact and every mouth',
  (level) => {
    // No vertex is inside either printed bore. A narrow strip reaches
    // through one dark end, centered off the bore axis.
    const body = edge(-1, 0.2, 0.18, 0.72);
    const fitted = fitBoreLimits(seat, body, level);
    const profile = fitted.podFace!.profile!;
    expect(isPodProfile(profile)).toBe(true);
    expect(fitted.anchor).toBe(seat.anchor);
    expect(fitted.emptyCover).toBe(seat.emptyCover);
    expect(profile.wells).toBe(seat.podFace!.profile!.wells);
    const limits = profileCells(profile, stock, BodyRegion.Torso);
    expect(limits[0].maxBoreDepth).toBeGreaterThan(0.17);
    expect((limits[0].maxBoreDepth! * 0.35516) / 0.448).toBeLessThan(0.18);
    expect(limits[1].maxBoreDepth).toBeUndefined();
    expect(seatHardware(fitted, [], level, SIZING)).toEqual(
      seatHardware(seat, [], level, SIZING),
    );
    expect(seatHardware(fitted, ['laser.s1'], level, SIZING)).toEqual(
      seatHardware(seat, ['laser.s1'], level, SIZING),
    );
    expect(fitBoreLimits(fitted, body, level)).toEqual(fitted);
  },
);

it('accounts for the real taper and checks alternate layouts even when both printed mouths are clear', () => {
  const clear = fitBoreLimits(seat, edge(-1, 0.58, 0.16), MountLevel.Studio);
  const original = (s: ISeatHardpoint) =>
    profileCells(s.podFace!.profile!, stock, BodyRegion.Torso);
  expect(original(clear)).toEqual(original(seat));
  const fitted = fitBoreLimits(seat, edge(0, 0, 0.16), MountLevel.Board);
  expect(original(fitted)).toEqual(original(seat));
  const grid = profileCells(
    fitted.podFace!.profile!,
    replacement,
    BodyRegion.Torso,
  );
  expect(grid[1].maxBoreDepth).toBeGreaterThan(0);
  expect(grid[0].maxBoreDepth).toBeUndefined();
  expect(grid[2].maxBoreDepth).toBeUndefined();
  expect(fitBoreLimits(seat, edge(-1, 0, 2), MountLevel.Board)).toBe(seat);
});

it('leaves a through-lip obstruction for placement review instead of using a zero-depth bore', () => {
  const profile = fitBoreLimits(seat, edge(1, 0, -0.01), MountLevel.Board)
    .podFace!.profile!;
  expect(
    profileCells(profile, stock, BodyRegion.Torso)[1].maxBoreDepth,
  ).toBeUndefined();
});
