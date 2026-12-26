/**
 * An extra point on the side or the top of a limb: the gun lies on the armor
 * with that side, whatever its size, and ends at one muzzle plane.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import type { IMiniatureMount } from '../../miniatureWorkshop/loadout/types';
import type { ModuleStyle } from '../weapons';

import { invertFrame } from '../../miniatureHierarchy/frames';
import {
  ChassisSource,
  GunSide,
  HardpointAnchorKind,
  HardpointFacing,
  hardpointTableErrors,
  SeatRole,
  type IChassisHardpointTable,
  type ISeatHardpoint,
} from '../../miniatureHierarchy/hardpoints';
import {
  SectionId,
  sectionTreeForConfiguration,
} from '../../miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial,
} from '../../tabletop/mechKitParts';
import { assembleCustomMount } from '../assembleCustomMount';
import { seatHardware } from '../seatHardware';
import { groupBounds } from '../surfaces';
import { LEVELS, MountLevel, transformByFrame } from '../weaponGeometry';
import { gunExtents } from '../weaponSize';

const TONNAGE = 75;
const sizing = { tonnage: TONNAGE };
const LENGTH = 11;
const room = { width: 9, height: 8, length: LENGTH };

function seat(
  id: string,
  x: number,
  more: Partial<ISeatHardpoint> = {},
): ISeatHardpoint {
  return {
    id,
    section: SectionId.RIGHT_FOREARM,
    location: MechLocation.RIGHT_ARM,
    facing: HardpointFacing.FRONT,
    group: G.Upper,
    role: SeatRole.PRIMARY,
    customOnly: true,
    anchor: {
      kind: HardpointAnchorKind.SEAT,
      seatId: id,
      rest: { origin: [x, 6, 29], forward: [0, 1, 0], up: [0, 0, 1], scale: 1 },
    },
    ...more,
  };
}
const wrist = seat('ra-front', 18, {
  barrelFit: { width: 2, height: 2, front: 1 },
});
const beside = seat('ra-side', 20, {
  extraPoint: { ...room, side: GunSide.Left },
});
const above = seat('ra-top', 18, {
  extraPoint: { ...room, side: GunSide.Bottom },
});
const table = (
  hardpoints: readonly ISeatHardpoint[],
): IChassisHardpointTable => ({
  version: 1,
  chassisId: 'probe',
  source: ChassisSource.GALLERY_CANDIDATE,
  configuration: MechConfiguration.BIPED,
  sections: sectionTreeForConfiguration(MechConfiguration.BIPED).map(
    (node) => node.id,
  ),
  joints: [],
  hardpoints,
});

const mount = (
  instanceId: string,
  equipmentId: string,
  name: string,
): IMiniatureMount => ({
  instanceId,
  equipmentId,
  name,
  weight: 5,
  location: MechLocation.RIGHT_ARM,
});
const laser = (id: string) => mount(id, 'medium-laser', 'Medium Laser');
const rack = (id: string) => mount(id, 'lrm-15', 'LRM 15');

function placed(
  hardpoints: readonly ISeatHardpoint[],
  loadout: readonly IMiniatureMount[],
) {
  const { placements, leftOff } = assembleCustomMount({
    assetId: 'probe',
    level: 'board',
    bodySurfaces: [],
    table: table(hardpoints),
    loadout,
    tonnage: TONNAGE,
  });
  expect(leftOff).toEqual([]);
  return Object.fromEntries(
    placements.map((p) => [p.instanceId, p.hardpointId]),
  );
}

const styles: readonly ModuleStyle[] = [
  'rocket.grenade.s1',
  'missile.srm.s1.r2',
  'missile.lrm.s3.r20',
  'missile.mrm.s3.r40',
  'laser.s2',
];

describe('an extra point which names the side a gun lies on', () => {
  for (const level of LEVELS)
    it.each(styles)(
      'lays %s on the armor at full size on ' + level,
      (style) => {
        for (const [point, side] of [
          [beside, GunSide.Left],
          [
            seat('p', -20, { extraPoint: { ...room, side: GunSide.Right } }),
            GunSide.Right,
          ],
          [above, GunSide.Bottom],
        ] as const) {
          const { weapons, supports } = seatHardware(
            point,
            [style],
            level,
            sizing,
          );
          const local = invertFrame(point.anchor.rest);
          const { lo, hi } = groupBounds(
            transformByFrame(weapons[0], local),
            G.Upper,
          );
          const size = gunExtents(style, level, sizing);
          expect(hi[0] - lo[0]).toBeCloseTo(size.width, 3);
          expect(hi[1] - lo[1]).toBeCloseTo(size.length, 3);
          expect(hi[2] - lo[2]).toBeCloseTo(size.height, 3);
          // The side lies on the armor, the middle is level with the point.
          const middle = (axis: 0 | 2) => (lo[axis] + hi[axis]) / 2;
          if (side === GunSide.Bottom) {
            expect(lo[2]).toBeCloseTo(0, 3);
            expect(middle(0)).toBeCloseTo(0, 3);
          } else {
            expect(side === GunSide.Left ? lo[0] : hi[0]).toBeCloseTo(0, 3);
            expect(middle(2)).toBeCloseTo(0, 3);
          }
          expect(hi[1]).toBeCloseTo(LENGTH, 3);
          // The bracket reaches into the armor and hides behind the gun.
          const brace = groupBounds(transformByFrame(supports, local), G.Upper);
          const into =
            side === GunSide.Bottom
              ? -brace.lo[2]
              : side === GunSide.Left
                ? -brace.lo[0]
                : brace.hi[0];
          expect(into).toBeGreaterThan(0.25);
          expect(into).toBeLessThan(0.5);
          expect(brace.lo[1]).toBeGreaterThanOrEqual(lo[1] - 1e-3);
          expect(brace.hi[1]).toBeLessThan((lo[1] + hi[1]) / 2 + 1e-3);
        }
      },
    );

  it('takes a launcher before a spare gun bore, and leaves guns their bore', () => {
    const seats = [wrist, beside, above];
    expect(placed(seats, [rack('a')])).toEqual({ a: 'ra-side' });
    expect(placed(seats, [laser('a')])).toEqual({ a: 'ra-front' });
    for (const loadout of [
      [rack('a'), laser('b')],
      [laser('b'), rack('a')],
    ])
      expect(placed(seats, loadout)).toEqual({ a: 'ra-side', b: 'ra-front' });
    expect(placed(seats, [rack('a'), rack('b'), laser('c')])).toEqual({
      a: 'ra-side',
      b: 'ra-top',
      c: 'ra-front',
    });
    expect(placed(seats, [rack('a'), rack('b'), rack('c')])).toEqual({
      a: 'ra-side',
      b: 'ra-top',
      c: 'ra-front',
    });
    expect(placed(seats, [laser('a'), laser('b')])).toEqual({
      a: 'ra-front',
      b: 'ra-side',
    });
  });

  it('puts the taller of two launchers on top in any order', () => {
    const tall = mount('tall', 'mrm-40', 'MRM 40');
    for (const loadout of [
      [tall, rack('low')],
      [rack('low'), tall],
    ])
      expect(placed([wrist, beside, above], loadout)).toEqual({
        low: 'ra-side',
        tall: 'ra-top',
      });
  });

  it('takes a launcher before a plain plate, but not before a printed bay', () => {
    const plate = seat('ra-front', 18);
    const bay = seat('ra-front', 18, {
      podFace: { width: 6, height: 5, front: 1 },
    });
    expect(placed([plate, above], [rack('a')])).toEqual({ a: 'ra-top' });
    expect(placed([bay, above], [rack('a')])).toEqual({ a: 'ra-front' });
    expect(placed([plate, above], [laser('a')])).toEqual({ a: 'ra-front' });
  });

  it('lays the taller of two launchers on the only point of the armor', () => {
    const tall = mount('tall', 'mrm-40', 'MRM 40');
    for (const front of [wrist, seat('ra-front', 18)])
      for (const loadout of [
        [tall, rack('low')],
        [rack('low'), tall],
      ])
        expect(placed([front, above], loadout)).toEqual({
          tall: 'ra-top',
          low: 'ra-front',
        });
  });

  it('leaves a launcher on its bore where the point is too small or plain', () => {
    const small = seat('ra-side', 20, {
      extraPoint: { width: 1, height: 1, length: 1, side: GunSide.Left },
    });
    const plain = seat('ra-side', 20, { extraPoint: room });
    for (const point of [small, plain])
      expect(placed([wrist, point], [rack('a')])).toEqual({ a: 'ra-front' });
  });

  it('refuses an unknown side', () => {
    expect(hardpointTableErrors(table([wrist, beside, above]))).toEqual([]);
    const wrong = seat('ra-side', 20, {
      extraPoint: { ...room, side: 'front' as GunSide },
    });
    expect(hardpointTableErrors(table([wrong])).join()).toMatch(/side/);
  });
});

describe('the paint of a support', () => {
  const saddle = { center: [0, -0.2, 0], size: [4, 0.6, 3] } as const;
  it.each([undefined, MechPartMaterial.Armor])(
    'is %s on the saddle and the bracket, and not on the gun',
    (supportMaterial) => {
      const paint = supportMaterial ? { supportMaterial } : {};
      for (const more of [
        { saddle, ...paint },
        { extraPoint: { ...room, side: GunSide.Bottom }, ...paint },
      ]) {
        const { supports, weapons } = seatHardware(
          seat('ra-top', 18, more),
          ['laser.s2'],
          MountLevel.Studio,
          sizing,
        );
        expect(supports.map((s) => s.material)).toEqual([
          supportMaterial ?? MechPartMaterial.Frame,
        ]);
        expect(new Set(weapons[0].map((s) => s.material)).size).toBeGreaterThan(
          1,
        );
      }
    },
  );
});
