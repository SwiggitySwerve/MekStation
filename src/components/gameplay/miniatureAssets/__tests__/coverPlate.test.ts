/**
 * The plate over the face a printed barrel was cut from.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import type {
  IChassisHardpointTable,
  ISeatHardpoint,
} from '../../miniatureHierarchy/hardpoints';
import type { IMiniatureMount } from '../../miniatureWorkshop/loadout/types';
import type { IMiniatureSurface } from '../format';

import { IDENTITY_FRAME } from '../../miniatureHierarchy/frames';
import {
  ChassisSource,
  HardpointAnchorKind,
  HardpointFacing,
  HEEL_INSET,
} from '../../miniatureHierarchy/hardpoints';
import { SectionId } from '../../miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '../../tabletop/mechKitParts';
import { assembleCustomMount } from '../assembleCustomMount';
import { measureCoverPlate, withCoverPlates } from '../coverPlate';
import { partsFromSurfaces } from '../decode';
import { seatHardware } from '../seatHardware';
import { groupBounds, surfaceDigest } from '../surfaces';
import { LEVELS } from '../weaponGeometry';

const sizing = { tonnage: 55 };
const origin: readonly [number, number, number] = [4, 2, 30];
/** Where the printed barrel met the body of a seat of scale 2. */
const cut = origin[1] + HEEL_INSET * 2;

function seat(more: Partial<ISeatHardpoint> = {}): ISeatHardpoint {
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

/** A printed barrel 6 body units wide and high on this seat. */
const barrel = { width: 3, height: 3, front: 3 };
const measured = seat({ barrelFit: barrel });

type Point = readonly [number, number, number];
/** A corner as [x, z] from the barrel axis, and its y off the cut plane. */
type Corner = readonly [number, number, number?];

/** Triangles of the body facing +Y. */
function patch(
  ...triangles: readonly (readonly Corner[])[]
): IMiniatureSurface {
  const corners: Point[] = triangles.flatMap((triangle) =>
    triangle.map(([x, z, y = cut]): Point => [origin[0] + x, y, origin[2] + z]),
  );
  return {
    group: G.Upper,
    material: M.Armor,
    positions: Float32Array.from(corners.flat()),
    normals: Float32Array.from(corners.flatMap(() => [0, 1, 0])),
    indices: Uint32Array.from(corners, (_, i) => i),
  };
}

/** A rectangle of body facing +Y, from x0..x1 and z0..z1 around the axis. */
function rectangle(
  [x0, x1]: readonly [number, number],
  [z0, z1]: readonly [number, number],
  y = cut,
): IMiniatureSurface {
  return patch(
    [
      [x0, z0, y],
      [x1, z1, y],
      [x1, z0, y],
    ],
    [
      [x0, z0, y],
      [x0, z1, y],
      [x1, z1, y],
    ],
  );
}

const face = (half: number, y = cut): IMiniatureSurface =>
  rectangle([-half, half], [-half, half], y);

const table = (...hardpoints: ISeatHardpoint[]): IChassisHardpointTable => ({
  version: 1,
  chassisId: 'probe',
  source: ChassisSource.GALLERY_CANDIDATE,
  configuration: MechConfiguration.BIPED,
  sections: Object.values(SectionId),
  joints: [],
  hardpoints,
});

const plate = (...body: IMiniatureSurface[]) =>
  withCoverPlates(table(measured), body).hardpoints[0] as ISeatHardpoint;

/** Extents of the outline of a measured plate across the barrel. */
function outline(...body: IMiniatureSurface[]) {
  const { points } = measureCoverPlate(measured, body)!;
  return [0, 2].flatMap((axis) => {
    const values = points.filter((_, i) => i % 3 === axis);
    return [Math.min(...values), Math.max(...values)];
  });
}

const laser: IMiniatureMount = {
  instanceId: 'a',
  equipmentId: 'medium-laser',
  name: 'Medium Laser',
  location: MechLocation.RIGHT_ARM,
};

describe('cover plate', () => {
  const plated = plate(face(3));

  it('takes the outline of the face under the printed barrel', () => {
    const got = measureCoverPlate(measured, [face(3)])!;
    expect(got.points).toHaveLength(12);
    expect(got.triangles).toHaveLength(6);
    expect(measureCoverPlate(seat(), [face(3)])).toBeUndefined();
    const estimated = { ...barrel, estimated: true as const };
    expect(
      measureCoverPlate(seat({ barrelFit: estimated }), [face(3)]),
    ).toBeUndefined();
  });

  it.each(LEVELS)('closes the face in front of it on %s', (level) => {
    const { supports } = seatHardware(plated, ['laser.s2'], level, sizing);
    const { lo, hi } = groupBounds(supports, G.Upper);
    expect([lo[0], hi[0], lo[2], hi[2]]).toEqual([1, 7, 27, 33]);
    expect(hi[1]).toBeCloseTo(cut + 0.22, 5);
    expect(lo[1]).toBeLessThan(cut);
  });

  it.each(LEVELS)('survives a sliver triangle in the face on %s', (level) => {
    // Two corners of the sliver are one point once rounded.
    const sliver = patch([
      [3, -3],
      [3, 3],
      [3.0002, -3],
    ]);
    const got = plate(face(3), sliver);
    const { supports } = seatHardware(got, ['laser.s2'], level, sizing);
    expect(supports).toHaveLength(1);
    expect(() => partsFromSurfaces('probe', supports)).not.toThrow();
  });

  it('draws a stored plate with a collapsed triangle', () => {
    const stored = {
      ...measured,
      coverPlate: {
        points: [-3, 0.88, -3, 3, 0.88, -3, 3, 0.88, 3],
        triangles: [0, 2, 1, 0, 0, 1],
      },
    };
    const { supports } = seatHardware(stored, ['laser.s2'], LEVELS[0], sizing);
    expect(() => partsFromSurfaces('probe', supports)).not.toThrow();
  });

  it('covers the cut face, not the larger armour face behind it', () => {
    expect(outline(face(3), face(4, cut - 1.2))).toEqual([-3, 3, -3, 3]);
  });

  it('draws nothing where only an armour face behind or ahead is flat', () => {
    for (const y of [cut - 1.2, cut + 0.6])
      expect(measureCoverPlate(measured, [face(3, y)])).toBeUndefined();
  });

  it('draws nothing where the face is far larger than the barrel', () => {
    // Nothing was cut open: the barrel stood on flat armour.
    expect(measureCoverPlate(measured, [face(7)])).toBeUndefined();
    for (const long of [
      rectangle([-3, 3], [-3, 9]),
      rectangle([-2.4, 2.4], [-5, 5]),
    ])
      expect(measureCoverPlate(measured, [long])).toBeUndefined();
  });

  it('draws nothing from a broad face only a little longer each way', () => {
    // Each side is within reach of the barrel, the whole face is not.
    expect(measureCoverPlate(measured, [face(4.3)])).toBeUndefined();
  });

  it('draws nothing from a scrap of face beside or inside the barrel', () => {
    for (const scrap of [
      rectangle([-3, 3], [-3, 0]),
      face(1),
      rectangle([-2, 2], [-3, 3]),
      rectangle([0.5, 6.5], [-3, 3]),
      rectangle([-2, 4], [-3, 3]),
    ])
      expect(measureCoverPlate(measured, [scrap])).toBeUndefined();
  });

  it('draws nothing from a thin rim about the barrel', () => {
    const rim = [
      rectangle([-3, 3], [-3, -2.5]),
      rectangle([-3, 3], [2.5, 3]),
      rectangle([-3, -2.5], [-2.5, 2.5]),
      rectangle([2.5, 3], [-2.5, 2.5]),
    ];
    expect(measureCoverPlate(measured, rim)).toBeUndefined();
  });

  it('takes only the face itself from its plane', () => {
    // A separate strip of armour in the same plane stays bare.
    const strip = rectangle([3.5, 4.5], [-3, 3]);
    expect(outline(face(3), strip)).toEqual([-3, 3, -3, 3]);
  });

  it('is not drawn around a gun about as thick as the printed one', () => {
    const slim = { ...plated, barrelFit: { width: 1, height: 1, front: 3 } };
    expect(
      seatHardware(slim, ['laser.s2'], LEVELS[0], sizing).supports,
    ).toEqual([]);
  });

  it('goes with its section', () => {
    const input = {
      assetId: 'probe',
      level: 'studio' as const,
      bodySurfaces: [],
      table: table(plated),
      loadout: [laser],
      tonnage: 55,
    };
    const intact = assembleCustomMount(input);
    const bare = assembleCustomMount({ ...input, table: table(measured) });
    expect(surfaceDigest(intact.surfaces)).not.toBe(
      surfaceDigest(bare.surfaces),
    );
    expect(
      assembleCustomMount({
        ...input,
        omittedSections: [SectionId.RIGHT_FOREARM],
      }).surfaces,
    ).toEqual([]);
  });
});
