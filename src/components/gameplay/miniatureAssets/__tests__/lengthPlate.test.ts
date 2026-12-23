/**
 * The artist's length on a measured barrel, the plate over a cut face and a
 * seat moved by a points file.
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
import type { ModuleStyle } from '../weapons';

import { boardScaleFactor } from '../../battleMiniatures/boardScale';
import { IDENTITY_FRAME, invertFrame } from '../../miniatureHierarchy/frames';
import {
  ChassisSource,
  HardpointAnchorKind,
  HardpointFacing,
} from '../../miniatureHierarchy/hardpoints';
import { PREPARED_HARDPOINTS } from '../../miniatureHierarchy/preparedHardpointRegistry';
import { SectionId } from '../../miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '../../tabletop/mechKitParts';
import { assembleCustomMount } from '../assembleCustomMount';
import { measureCoverPlate, withCoverPlates } from '../coverPlate';
import { seatHardware } from '../seatHardware';
import { groupBounds, surfaceDigest } from '../surfaces';
import { LEVELS, transformByFrame, type MountLevel } from '../weaponGeometry';
import { gunExtents } from '../weaponSize';

const sizing = { tonnage: 55 };
const origin: readonly [number, number, number] = [4, 2, 30];

function seat(more: Partial<ISeatHardpoint> = {}, at = origin): ISeatHardpoint {
  return {
    id: 'arm',
    section: SectionId.RIGHT_FOREARM,
    location: MechLocation.RIGHT_ARM,
    facing: HardpointFacing.FRONT,
    group: G.Upper,
    anchor: {
      kind: HardpointAnchorKind.SEAT,
      seatId: more.id ?? 'arm',
      rest: { ...IDENTITY_FRAME, origin: at, scale: 2 },
    },
    ...more,
  };
}

/** Extents of the single gun of a seat, from the seat origin. */
function drawn(
  at: ISeatHardpoint,
  style: ModuleStyle,
  level: MountLevel = LEVELS[0],
) {
  const { weapons } = seatHardware(at, [style], level, sizing);
  const inverse = invertFrame({ ...at.anchor.rest, scale: 1 });
  const { lo, hi } = groupBounds(
    transformByFrame(weapons[0], inverse),
    at.group,
  );
  return { width: hi[0] - lo[0], height: hi[2] - lo[2], muzzle: hi[1] };
}

const barrel = (front: number) => ({ width: 3, height: 3, front });

describe('length', () => {
  it.each(LEVELS)(
    'keeps the muzzle of a measured barrel, longer or shorter, on %s',
    (level) => {
      for (const front of [1.2, 3, 9])
        for (const style of ['laser.s2', 'autocannon.s1.r5'] as const) {
          const got = drawn(seat({ barrelFit: barrel(front) }), style, level);
          const table = gunExtents(style, level, sizing);
          expect(got.muzzle / (front * 2)).toBeCloseTo(1, 2);
          expect(got.width / table.width).toBeCloseTo(1, 2);
          expect(got.height / table.height).toBeCloseTo(1, 2);
        }
    },
  );

  it('keeps a flush lens flush', () => {
    const got = drawn(seat({ barrelFit: barrel(0.3) }), 'laser.s2');
    expect(got.muzzle).toBeCloseTo(0.6, 2);
  });

  it('takes the table length from an estimated barrel', () => {
    const estimated = { ...barrel(9), estimated: true as const };
    expect(drawn(seat({ barrelFit: estimated }), 'laser.s2')).toEqual(
      drawn(seat(), 'laser.s2'),
    );
  });

  it('takes no length from a barrel on an extra point or a launcher', () => {
    const extra = { extraPoint: { width: 9, height: 9, length: 99 } };
    for (const [style, more] of [
      ['laser.s2', extra],
      ['missile.srm.s1.r4', {}],
    ] as const) {
      const got = drawn(seat({ barrelFit: barrel(9), ...more }), style);
      expect(got.muzzle).toBeLessThan(10);
    }
  });

  it('takes a muzzle recorded on the seat, as the Panther PPC does', () => {
    expect(drawn(seat({ muzzle: 17 }), 'ppc.s2').muzzle).toBeCloseTo(17, 2);
    const panther = PREPARED_HARDPOINTS.table('panther-alley-cat-1')!;
    const arm = panther.hardpoints.find((s) => s.id === 'right-forearm')!;
    expect(arm.muzzle! * boardScaleFactor(35)).toBeCloseTo(16.83, 2);
  });
});

/** A square cut face of the given half width, facing +Y at the seat. */
function face(half: number): IMiniatureSurface[] {
  const [x, y, z] = origin;
  return [
    {
      group: G.Upper,
      material: M.Armor,
      positions: Float32Array.from([
        x - half,
        y,
        z - half,
        x + half,
        y,
        z - half,
        x + half,
        y,
        z + half,
        x - half,
        y,
        z + half,
      ]),
      normals: Float32Array.from([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]),
      indices: Uint32Array.from([0, 2, 1, 0, 3, 2]),
    },
  ];
}

const table = (...hardpoints: ISeatHardpoint[]): IChassisHardpointTable => ({
  version: 1,
  chassisId: 'probe',
  source: ChassisSource.GALLERY_CANDIDATE,
  configuration: MechConfiguration.BIPED,
  sections: Object.values(SectionId),
  joints: [],
  hardpoints,
});

const laser: IMiniatureMount = {
  instanceId: 'a',
  equipmentId: 'medium-laser',
  name: 'Medium Laser',
  location: MechLocation.RIGHT_ARM,
};

describe('cover plate', () => {
  const wide = seat({ barrelFit: barrel(3) });
  const [plated] = withCoverPlates(table(wide), face(3))
    .hardpoints as ISeatHardpoint[];

  it('takes the outline of the face under the printed barrel', () => {
    const plate = measureCoverPlate(wide, face(3))!;
    expect(plate.points).toHaveLength(12);
    expect(plate.triangles).toHaveLength(6);
    expect(measureCoverPlate(seat(), face(3))).toBeUndefined();
    const estimated = { ...barrel(3), estimated: true as const };
    expect(
      measureCoverPlate(seat({ barrelFit: estimated }), face(3)),
    ).toBeUndefined();
  });

  it.each(LEVELS)('closes the face in front of it on %s', (level) => {
    const { supports } = seatHardware(plated, ['laser.s2'], level, sizing);
    const { lo, hi } = groupBounds(supports, G.Upper);
    expect([lo[0], hi[0], lo[2], hi[2]]).toEqual([1, 7, 27, 33]);
    expect(hi[1]).toBeCloseTo(origin[1] + 0.22, 5);
    expect(lo[1]).toBeLessThan(origin[1]);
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
    const without = assembleCustomMount({ ...input, table: table(wide) });
    expect(surfaceDigest(intact.surfaces)).not.toBe(
      surfaceDigest(without.surfaces),
    );
    expect(
      assembleCustomMount({
        ...input,
        omittedSections: [SectionId.RIGHT_FOREARM],
      }).surfaces,
    ).toEqual([]);
  });
});

describe('a moved seat', () => {
  const saddle = { center: [-2, 1, 0], size: [0.5, 2, 1.5] } as const;
  const old = seat({ id: 'first', barrelFit: barrel(3), saddle });
  const spare = seat({ id: 'second' }, [14, 2, 30]);
  const moved: ISeatHardpoint = {
    ...seat({ id: 'first' }, [8, 2, 30]),
    moved: { from: origin, why: 'centred', was: old },
  };
  const assemble = (
    seats: readonly ISeatHardpoint[],
    level: 'board' | 'studio' = 'studio',
  ) =>
    assembleCustomMount({
      assetId: 'probe',
      level,
      bodySurfaces: [],
      table: table(...seats),
      loadout: [laser],
      tonnage: 55,
    });

  it('takes the gun it took before the move, and draws it there', () => {
    // Without the measured barrel the plain second seat would rank equal.
    const got = assemble([spare, moved]);
    expect(got.placements.map((p) => p.hardpointId)).toEqual(['first']);
    const { lo, hi } = groupBounds(got.surfaces, G.Upper);
    expect((lo[0] + hi[0]) / 2).toBeCloseTo(8, 1);
  });

  it('takes its saddle along when the points file keeps it', () => {
    const middle = (at: ISeatHardpoint) => {
      const { supports } = seatHardware(at, ['laser.s2'], LEVELS[0], sizing);
      const { lo, hi } = groupBounds(supports, G.Upper);
      return (lo[0] + hi[0]) / 2;
    };
    // The same seat before and after a move of four units to the side.
    expect(middle({ ...moved, saddle }) - middle(old)).toBeCloseTo(4, 5);
  });

  it('uses the origin of the level it is drawn at', () => {
    const apart = {
      ...moved,
      anchor: { ...moved.anchor, origins: { board: [20, 2, 30] as const } },
    };
    const x = (level: 'board' | 'studio') => {
      const { lo, hi } = groupBounds(
        assemble([apart], level).surfaces,
        G.Upper,
      );
      return (lo[0] + hi[0]) / 2;
    };
    expect(x('studio')).toBeCloseTo(8, 1);
    expect(x('board')).toBeCloseTo(20, 1);
  });
});
