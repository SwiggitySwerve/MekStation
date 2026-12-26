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
import { gunExtents, gunFactors } from '../weaponSize';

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

describe('a point which asks for a round housing', () => {
  const style: ModuleStyle = 'missile.lrm.s2.r10';
  const round = seat('ra-top', 18, {
    extraPoint: { ...room, side: GunSide.Bottom, drum: style },
  });
  /** The farthest corner of the gun from its middle axis, in half widths. */
  const spread = (gun: ModuleStyle, level: (typeof LEVELS)[number]) => {
    const [mesh] = seatHardware(round, [gun], level, sizing).weapons;
    const { lo, hi } = groupBounds(mesh, G.Upper);
    const [x, , z] = [0, 1, 2].map((i) => (lo[i] + hi[i]) / 2);
    let far = 0;
    for (const { positions } of mesh)
      for (let i = 0; i < positions.length; i += 3)
        far = Math.max(far, Math.hypot(positions[i] - x, positions[i + 2] - z));
    return { far: far / ((hi[0] - lo[0]) / 2), lo, hi };
  };

  it.each(LEVELS)('draws only its own launcher round on %s', (level) => {
    const { far, lo, hi } = spread(style, level);
    const { width, length } = gunExtents(style, level, sizing);
    expect(far).toBeLessThan(1.06);
    expect(hi[0] - lo[0]).toBeCloseTo(width, 3);
    expect(hi[2] - lo[2]).toBeCloseTo(width, 3);
    expect(hi[1] - lo[1]).toBeCloseTo(length, 3);
    for (const other of ['missile.lrm.s1.r5', 'missile.srm.s1.r6'] as const)
      expect(spread(other, level).far).toBeGreaterThan(1.15);
  });

  it.each(LEVELS)('lies in a cradle narrower than the drum on %s', (level) => {
    const { supports, weapons } = seatHardware(round, [style], level, sizing);
    const drum = groupBounds(weapons[0], G.Upper);
    const cradle = groupBounds(supports.flat(), G.Upper);
    expect(cradle.lo[2]).toBeLessThan(drum.lo[2]);
    expect(cradle.hi[2]).toBeGreaterThan(drum.lo[2]);
    expect(cradle.hi[2]).toBeLessThan((drum.lo[2] + drum.hi[2]) / 2);
    expect(cradle.lo[0]).toBeGreaterThan(drum.lo[0]);
    expect(cradle.hi[0]).toBeLessThan(drum.hi[0]);
  });

  it('opens ten round tubes of the table size in an armored shell', () => {
    const [mesh] = seatHardware(
      round,
      [style],
      MountLevel.Studio,
      sizing,
    ).weapons;
    const of = (material: MechPartMaterial) =>
      mesh.filter((s) => s.material === material);
    const shell = groupBounds(of(MechPartMaterial.Armor), G.Upper);
    const steel = groupBounds(of(MechPartMaterial.Weapon), G.Upper);
    expect(shell.hi[0]).toBeGreaterThan(steel.hi[0]);
    expect(shell.hi[1]).toBeGreaterThan(steel.hi[1]);
    // The dark bottoms of the tubes stand in front of the plate, each a ring
    // of corners with a wide gap to the next.
    const mouth = gunFactors(style, sizing).mouth!;
    const rings: number[][][] = [];
    for (const { positions } of of(MechPartMaterial.Frame))
      for (let i = 0; i < positions.length; i += 3) {
        if (Math.abs(shell.hi[1] - 0.5 - positions[i + 1]) > 0.01) continue;
        const p = [positions[i], positions[i + 2]];
        const near = rings.filter((ring) =>
          ring.some((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < mouth * 0.2),
        );
        for (const ring of near) rings.splice(rings.indexOf(ring), 1);
        rings.push([...near.flat(), p]);
      }
    // A ring closes around one corner in its middle.
    const tubes = rings.filter((ring) => ring.length > 1);
    expect(tubes).toHaveLength(10);
    for (const ring of tubes)
      for (const axis of [0, 1]) {
        const at = ring.map((p) => p[axis]);
        expect(Math.max(...at) - Math.min(...at)).toBeCloseTo(
          mouth * 0.9 * Math.cos(Math.PI / 16),
          3,
        );
      }
  });

  it('holds the drum by its round height and refuses any other use', () => {
    const { width, height } = gunExtents(style, MountLevel.Studio, sizing);
    const low = { ...room, height: (width + height) / 2, side: GunSide.Bottom };
    const boxed = seat('ra-top', 18, { extraPoint: low });
    const drum = seat('ra-top', 18, { extraPoint: { ...low, drum: style } });
    const load = [mount('a', 'lrm-10', 'LRM 10')];
    expect(placed([wrist, boxed], load)).toEqual({ a: 'ra-top' });
    expect(placed([wrist, drum], load)).toEqual({ a: 'ra-front' });
    expect(hardpointTableErrors(table([round]))).toEqual([]);
    for (const extraPoint of [
      { ...room, drum: style },
      { ...room, side: GunSide.Left, drum: style },
      { ...room, side: GunSide.Bottom, drum: 'laser.s2' as const },
      { ...room, side: GunSide.Bottom, drum: 'toString' as ModuleStyle },
    ])
      expect(
        hardpointTableErrors(
          table([seat('ra-top', 18, { extraPoint })]),
        ).join(),
      ).toMatch(/round housing/);
  });
});

describe('a raised point on a post', () => {
  const saddle = { center: [0.01, 2, -3], size: [2, 1.5, 6.2] } as const;
  const raised = seat('ra-top', 18, {
    extraPoint: { ...room, side: GunSide.Bottom },
    saddle,
  });
  for (const level of LEVELS)
    it.each(styles)('carries %s on one joined support on ' + level, (style) => {
      const { supports, weapons } = seatHardware(
        raised,
        [style],
        level,
        sizing,
      );
      expect(supports).toHaveLength(1);
      const local = invertFrame(raised.anchor.rest);
      const { lo, hi } = groupBounds(
        transformByFrame(supports, local),
        G.Upper,
      );
      const gun = groupBounds(transformByFrame(weapons[0], local), G.Upper);
      // From the foot of the post to the bracket under the gun.
      expect(lo[2]).toBeCloseTo(-6.1, 3);
      expect(lo[1]).toBeCloseTo(1.25, 3);
      expect(hi[2]).toBeGreaterThan(gun.lo[2] + 0.25);
      expect(hi[1]).toBeGreaterThan(gun.lo[1] + 0.25);
      // Above the top of the post there is only the bracket, which reaches back
      // over it, also from a gun ending in front of it.
      const above = transformByFrame(supports, local).flatMap(
        ({ positions: p }) =>
          Array.from({ length: p.length / 3 }, (_, i) => i * 3)
            .filter((i) => p[i + 2] > 0.15)
            .map((i) => p[i + 1]),
      );
      expect(Math.min(...above)).toBeLessThan(2.75);
      // Where the bracket meets the post by itself, it keeps its length.
      const near = LENGTH - 0.85 * (gun.hi[1] - gun.lo[1]);
      const short = seatHardware(
        {
          ...raised,
          saddle: { center: [0.01, near, -3], size: [2, 0.2, 6.2] },
        },
        [style],
        level,
        sizing,
      );
      const plain = seatHardware(
        { ...raised, saddle: undefined },
        [style],
        level,
        sizing,
      );
      const bracket = (h: typeof plain) =>
        groupBounds(transformByFrame(h.supports, local), G.Upper);
      expect(bracket(short).hi[1]).toBeCloseTo(bracket(plain).hi[1], 5);
      expect(bracket(short).lo[1]).toBeGreaterThan(bracket(plain).lo[1] - 0.11);
    });
});
