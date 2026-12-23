/**
 * Two equal launchers on one plain printed bay.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';

import type { ISeatHardpoint } from '../../miniatureHierarchy/hardpoints';
import type { IMiniatureSurface } from '../format';
import type { ModuleStyle } from '../weapons';

import { IDENTITY_FRAME } from '../../miniatureHierarchy/frames';
import {
  HardpointAnchorKind,
  HardpointFacing,
} from '../../miniatureHierarchy/hardpoints';
import { SectionId } from '../../miniatureHierarchy/sectionHierarchy';
import { MechPartGroup } from '../../tabletop/mechKitParts';
import { seatHardware } from '../seatHardware';
import { groupBounds, surfaceDigest } from '../surfaces';
import { LEVELS, type MountLevel } from '../weaponGeometry';
import { FACE_RIM } from '../weapons/layout';
import { cellGrid, MIN_PITCH } from '../weapons/rackCells';
import { gunFactors } from '../weaponSize';

const SIZING = { tonnage: 65 };
const FRONT = 0.65;
const srm6 = 'missile.srm.s1.r6';
const srm4 = 'missile.srm.s1.r4';
/** The distance between tube centers that the table size needs. */
const PITCH = gunFactors(srm6, SIZING).mouth! / MIN_PITCH;

function bay(
  width: number,
  height: number,
  more: Partial<ISeatHardpoint> = {},
): ISeatHardpoint {
  return {
    id: 'bay',
    group: MechPartGroup.Upper,
    section: SectionId.RIGHT_FOREARM,
    location: MechLocation.RIGHT_ARM,
    facing: HardpointFacing.FRONT,
    customOnly: true,
    anchor: {
      kind: HardpointAnchorKind.SEAT,
      seatId: 'bay',
      rest: IDENTITY_FRAME,
    },
    podFace: { width, height, front: FRONT },
    emptyCover: { width: 5.5, height: 5.5, depth: 0.8 },
    ...more,
  };
}

/** A plain bay of the Catapult's arm pods. */
const pods = bay(7.92, 5.9);

describe.each(LEVELS)('two equal launchers on a plain bay, %s', (level) => {
  const draw = (seat: ISeatHardpoint, styles: readonly ModuleStyle[]) =>
    seatHardware(seat, styles, level as MountLevel, SIZING);
  const bounds = (mesh: readonly IMiniatureSurface[]) =>
    groupBounds(mesh, MechPartGroup.Upper);
  const middle = (mesh: readonly IMiniatureSurface[], axis: number) =>
    (bounds(mesh).lo[axis] + bounds(mesh).hi[axis]) / 2;

  /** Width of the tube opening at each center, read on the face plane. */
  function openings(
    mesh: readonly IMiniatureSurface[],
    centres: readonly { readonly x: number; readonly z: number }[],
  ) {
    const rim = mesh.flatMap(({ positions: v }) =>
      Array.from({ length: v.length / 3 }, (_, i) => [
        v[3 * i],
        v[3 * i + 1],
        v[3 * i + 2],
      ]).filter((p) => Math.abs(p[1] - FRONT) < 1e-4),
    );
    return centres.map(
      ({ x, z }) =>
        2 * Math.min(...rim.map((p) => Math.hypot(p[0] - x, p[2] - z))),
    );
  }

  it('stands them side by side in the room one launcher fills', () => {
    const [alone] = draw(pods, [srm6]).weapons;
    const { supports, weapons } = draw(pods, [srm6, srm6]);
    expect(supports).toEqual([]);
    expect(weapons).toHaveLength(2);
    const [left, right] = weapons.map(bounds);
    // Mirror images about the middle of the bay, which never overlap.
    expect(left.hi[0]).toBeLessThan(right.lo[0]);
    expect(left.lo[0]).toBeCloseTo(-right.hi[0], 5);
    expect(left.hi[0]).toBeCloseTo(-right.lo[0], 5);
    for (const axis of [1, 2]) {
      expect(left.lo[axis]).toBeCloseTo(right.lo[axis], 5);
      expect(left.hi[axis]).toBeCloseTo(right.hi[axis], 5);
    }
    const joint = bounds(weapons.flat());
    const one = bounds(alone);
    for (const axis of [0, 2]) {
      expect(joint.lo[axis]).toBeCloseTo(one.lo[axis], 2);
      expect(joint.hi[axis]).toBeCloseTo(one.hi[axis], 2);
    }
    expect(joint.hi[1]).toBeCloseTo(one.hi[1], 5);
    expect(joint.lo[1]).toBeGreaterThanOrEqual(one.lo[1] - 1e-5);
    // Each has two columns of three tubes of the table size.
    const { at } = cellGrid({
      n: 6,
      cols: 2,
      width: 7.92 / 2 - 2 * FACE_RIM,
      height: 5.9 - 2 * FACE_RIM,
    });
    for (const [i, mesh] of weapons.entries()) {
      const centres = Array.from({ length: 6 }, (_, n) => ({
        x: at(n).x + ((i ? 1 : -1) * 7.92) / 4,
        z: at(n).z,
      }));
      for (const width of openings(mesh, centres))
        expect(width).toBeCloseTo(gunFactors(srm6, SIZING).mouth!, 3);
    }
  });

  it('stacks them where only that fits, the first on top', () => {
    // Half the width has no room for one column; half the height holds two
    // columns of two.
    const seat = bay(2 * PITCH + 0.4, 4 * PITCH + 0.8);
    const { weapons } = draw(seat, [srm4, srm4]);
    expect(weapons).toHaveLength(2);
    const [top, bottom] = weapons.map(bounds);
    expect(top.lo[2]).toBeGreaterThan(bottom.hi[2]);
    expect(top.lo[2]).toBeCloseTo(-bottom.hi[2], 5);
    for (const mesh of weapons) expect(middle(mesh, 0)).toBeCloseTo(0, 2);
  });

  it('pairs none that has too little room for its tubes', () => {
    // Two columns in half the width, and too low to stack.
    const limit = 4 * PITCH + 4 * FACE_RIM;
    const height = 3 * PITCH + 0.4;
    expect(() => draw(bay(limit - 0.02, height), [srm6, srm6])).toThrow(
      'One gun per connection point: bay',
    );
    expect(draw(bay(limit + 0.02, height), [srm6, srm6]).weapons).toHaveLength(
      2,
    );
  });

  it('shares a plain bay between two equal launchers only', () => {
    const refused = (seat: ISeatHardpoint, styles: readonly ModuleStyle[]) =>
      expect(() => draw(seat, styles)).toThrow(
        'One gun per connection point: bay',
      );
    refused(pods, [srm6, srm4]);
    refused(pods, [srm6, srm6, srm6]);
    refused(pods, ['laser.s2', 'laser.s2']);
    const outline = [
      [-3.96, -2.95],
      [3.96, -2.95],
      [3.96, 2.95],
      [-3.96, 2.95],
    ] as const;
    refused({ ...pods, podFace: { ...pods.podFace!, profile: { outline } } }, [
      srm6,
      srm6,
    ]);
    refused({ ...pods, podFace: undefined }, [srm6, srm6]);
    // A tilted launcher stands on its own contact, which a pair has not.
    refused({ ...pods, launcherGrade: 0.2 }, [srm6, srm6]);
  });

  it('draws a reviewed layout where the bay has one for the pair', () => {
    const slot = (x: number) => ({
      style: srm6 as ModuleStyle,
      frame: { ...IDENTITY_FRAME, origin: [x, FRONT, 0] as const },
    });
    const seat = bay(7.92, 5.9, {
      weaponLayouts: [{ slots: [slot(-6), slot(6)] }],
    });
    const { weapons, slotFrames } = draw(seat, [srm6, srm6]);
    expect(slotFrames).toHaveLength(2);
    expect(weapons.map((mesh) => middle(mesh, 0))).toEqual([
      expect.closeTo(-6, 1),
      expect.closeTo(6, 1),
    ]);
    expect(surfaceDigest(weapons.flat())).not.toBe(
      surfaceDigest(draw(pods, [srm6, srm6]).weapons.flat()),
    );
  });
});
