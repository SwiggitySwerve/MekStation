/**
 * The artist's length on a printed barrel and a seat moved by a points file.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import type {
  IChassisHardpointTable,
  ISeatHardpoint,
} from '../../miniatureHierarchy/hardpoints';
import type { IMiniatureMount } from '../../miniatureWorkshop/loadout/types';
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
import { MechPartGroup as G } from '../../tabletop/mechKitParts';
import { assembleCustomMount } from '../assembleCustomMount';
import { seatHardware } from '../seatHardware';
import { groupBounds } from '../surfaces';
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

  // The face is 3 by 3, so a flush lens stands out less than 1.5.
  it.each(LEVELS)(
    'keeps the front of an estimated flush lens on %s',
    (level) => {
      const estimated = { ...barrel(1.9), estimated: true as const };
      const got = drawn(seat({ barrelFit: estimated }), 'laser.s2', level);
      const table = gunExtents('laser.s2', level, sizing);
      expect(got.muzzle).toBeCloseTo(3.8, 2);
      expect(got.width / table.width).toBeCloseTo(1, 2);
      expect(got.height / table.height).toBeCloseTo(1, 2);
    },
  );

  it.each([2, 9])(
    'keeps the estimated length of a printed barrel with front %d',
    (front) => {
      const estimated = { ...barrel(front), estimated: true as const };
      const got = drawn(seat({ barrelFit: estimated }), 'laser.s2');
      expect(got.muzzle).toBeCloseTo(front * 2, 2);
      // Everything but the length is as on a seat without a barrel.
      const { width, height } = drawn(seat(), 'laser.s2');
      expect(got).toEqual({ width, height, muzzle: got.muzzle });
    },
  );

  it('takes no length from a shallow face of several ports', () => {
    const face = { ...barrel(1), sleeveWells: 5 };
    expect(drawn(seat({ barrelFit: face }), 'laser.s2')).toEqual(
      drawn(seat(), 'laser.s2'),
    );
  });

  it('keeps the muzzle of a deep sleeve of several ports', () => {
    const sleeve = { ...barrel(9), sleeveWells: 2 };
    expect(drawn(seat({ barrelFit: sleeve }), 'laser.s2').muzzle).toBeCloseTo(
      18,
      2,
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
