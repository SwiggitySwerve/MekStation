/**
 * An extra point on the side or the top of a limb: the gun lies on the armor
 * with that side, whatever its size, and ends at one muzzle plane.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import type { IMiniatureMount } from '../../miniatureWorkshop/loadout/types';
import type { ModuleStyle } from '../weapons';

import { boardScaleFactor } from '../../battleMiniatures/boardScale';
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
import { drumBox, gunExtents, gunFactors } from '../weaponSize';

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

/** Width and length of round housings per weight class, on the battle map. */
const SIZES: readonly (readonly [
  number,
  number,
  readonly (readonly [ModuleStyle, number, number])[],
])[] = [
  [
    20,
    35,
    [
      ['missile.srm.s1.r6', 3.753, 4.857],
      ['missile.lrm.s2.r10', 3.83, 6.409],
      ['missile.lrm.s3.r20', 5.398, 7.477],
    ],
  ],
  [
    40,
    55,
    [
      ['missile.srm.s1.r6', 4.316, 5.586],
      ['missile.lrm.s2.r10', 4.405, 7.37],
      ['missile.lrm.s3.r20', 6.208, 8.598],
    ],
  ],
  [
    60,
    75,
    [
      ['missile.srm.s1.r6', 4.963, 6.424],
      ['missile.lrm.s2.r10', 5.066, 8.476],
      ['missile.lrm.s3.r20', 7.139, 9.888],
    ],
  ],
  [
    80,
    100,
    [
      ['missile.srm.s1.r6', 5.708, 7.387],
      ['missile.lrm.s2.r10', 5.826, 9.747],
      ['missile.lrm.s3.r20', 8.21, 11.371],
    ],
  ],
  [
    105,
    135,
    [
      ['missile.srm.s1.r6', 6.564, 8.495],
      ['missile.lrm.s2.r10', 6.699, 11.209],
      ['missile.lrm.s3.r20', 9.442, 13.077],
    ],
  ],
];

describe('a point which asks for a round housing', () => {
  const wide = { width: 12, height: 12, length: LENGTH };
  const drum = { gap: 6, rise: 4 };
  const round = seat('ra-top', 18, {
    extraPoint: { ...wide, side: GunSide.Bottom, drum },
  });
  const drawn = (gun: ModuleStyle, level: (typeof LEVELS)[number]) =>
    seatHardware(round, [gun], level, sizing).weapons[0];
  /** The farthest corner of the gun from its middle axis, in half widths. */
  const spread = (mesh: ReturnType<typeof drawn>) => {
    const { lo, hi } = groupBounds(mesh, G.Upper);
    const [x, , z] = [0, 1, 2].map((i) => (lo[i] + hi[i]) / 2);
    let far = 0;
    for (const { positions } of mesh)
      for (let i = 0; i < positions.length; i += 3)
        far = Math.max(far, Math.hypot(positions[i] - x, positions[i + 2] - z));
    return { far: far / ((hi[0] - lo[0]) / 2), lo, hi };
  };
  const launchers = [
    ['missile.srm.s1.r2', 2],
    ['missile.lrm.s1.r5', 5],
    ['missile.srm.s1.r6', 6],
    ['missile.lrm.s2.r10', 10],
    ['missile.lrm.s2.r15', 15],
    ['missile.lrm.s3.r20', 20],
    ['missile.thunderbolt.s2.r10', 1],
  ] as const;

  for (const level of LEVELS) {
    it.each(launchers)(
      'draws a round %s at its own size on ' + level,
      (style) => {
        const { far, lo, hi } = spread(drawn(style, level));
        const size = drumBox(style, sizing)!;
        expect(far).toBeLessThan(1.06);
        expect(hi[0] - lo[0]).toBeCloseTo(size.width, 3);
        expect(hi[2] - lo[2]).toBeCloseTo(size.width, 3);
        expect(hi[1] - lo[1]).toBeCloseTo(size.length, 3);
      },
    );
    it(
      'lies between its two edges, or on both when it is wider, on ' + level,
      () => {
        const local = invertFrame(round.anchor.rest);
        const sunk: boolean[] = [];
        for (const [style] of launchers) {
          const { weapons } = seatHardware(round, [style], level, sizing);
          const { lo, hi } = groupBounds(
            transformByFrame(weapons[0], local),
            G.Upper,
          );
          const [radius, axis] = [(hi[2] - lo[2]) / 2, (hi[2] + lo[2]) / 2];
          sunk.push(2 * radius <= drum.gap);
          // The edges stand half the gap to each side of the axis.
          if (2 * radius <= drum.gap) expect(lo[2]).toBeCloseTo(0, 3);
          else
            expect(Math.hypot(drum.gap / 2, axis - drum.rise)).toBeCloseTo(
              radius,
              3,
            );
        }
        expect(new Set(sunk).size).toBe(2);
      },
    );
    it('keeps the shape and size of any other gun on ' + level, () => {
      const { lo, hi } = spread(drawn('laser.s2', level));
      const { width, height } = gunExtents('laser.s2', level, sizing);
      expect(hi[0] - lo[0]).toBeCloseTo(width, 3);
      expect(hi[2] - lo[2]).toBeCloseTo(height, 3);
    });
  }

  it.each(LEVELS)('lies in a cradle narrower than the drum on %s', (level) => {
    const { supports, weapons } = seatHardware(
      round,
      ['missile.lrm.s2.r10'],
      level,
      sizing,
    );
    const drum = groupBounds(weapons[0], G.Upper);
    const cradle = groupBounds(supports.flat(), G.Upper);
    expect(cradle.lo[2]).toBeLessThan(drum.lo[2]);
    expect(cradle.hi[2]).toBeGreaterThan(drum.lo[2]);
    expect(cradle.hi[2]).toBeLessThan((drum.lo[2] + drum.hi[2]) / 2);
    expect(cradle.lo[0]).toBeGreaterThan(drum.lo[0]);
    expect(cradle.hi[0]).toBeLessThan(drum.hi[0]);
  });

  it.each(launchers)(
    'carries %s on a saddle which rises with it and stands on its post',
    (style) => {
      const post = { center: [0, 2, -3], size: [2, 1.5, 6.2] } as const;
      const local = invertFrame(round.anchor.rest);
      for (const level of LEVELS)
        for (const saddle of [undefined, post]) {
          const { supports, weapons } = seatHardware(
            { ...round, saddle },
            [style],
            level,
            sizing,
          );
          const brace = transformByFrame(supports, local);
          const { lo, hi } = groupBounds(brace, G.Upper);
          const gun = groupBounds(transformByFrame(weapons[0], local), G.Upper);
          // From inside the armor to a quarter of the way up the drum.
          const up = (hi[2] - gun.lo[2]) / (gun.hi[2] - gun.lo[2]);
          expect(up).toBeCloseTo(0.24, 2);
          expect(lo[2]).toBeLessThan(-0.5);
          if (!saddle) continue;
          // Above the top of the post there is only the cradle, and it
          // reaches back over the front of the post.
          const above = brace.flatMap(({ positions: p }) =>
            Array.from({ length: p.length / 3 }, (_, i) => i * 3)
              .filter((i) => p[i + 2] > 0.15)
              .map((i) => p[i + 1]),
          );
          expect(Math.min(...above)).toBeLessThan(2.65);
        }
    },
  );

  // Width and length on the battle map, where a class has one size.
  it.each(SIZES)('has one size from %i to %i t', (light, heavy, sizes) => {
    for (const tonnage of [light, heavy])
      for (const [style, width, length] of sizes) {
        const box = drumBox(style, { tonnage })!;
        const scale = boardScaleFactor(tonnage);
        expect(box.width * scale).toBeCloseTo(width, 2);
        expect(box.height * scale).toBeCloseTo(width, 2);
        expect(box.length * scale).toBeCloseTo(length, 2);
      }
  });

  it('gives every launcher its own radius, just wide enough for its tubes', () => {
    const radius = (style: ModuleStyle) => drumBox(style, sizing)!.width / 2;
    const racks = [
      'missile.lrm.s1.r5',
      'missile.lrm.s2.r10',
      'missile.lrm.s2.r15',
      'missile.lrm.s3.r20',
    ] as const;
    // Three rows of 3, 4 and 3 tubes, 1.4 apart, and one rim around them.
    const mouth = gunFactors(racks[1], sizing).mouth!;
    expect(radius(racks[1]) / mouth).toBeCloseTo(1.5 * 1.4 + 0.5 + 0.82, 5);
    for (let i = 1; i < racks.length; i++)
      expect(radius(racks[i])).toBeGreaterThan(radius(racks[i - 1]) * 1.15);
    expect(drumBox('laser.s2', sizing)).toBeUndefined();
    // The room of the point only says which launchers it takes.
    const other = seat('ra-top', 18, {
      extraPoint: { ...wide, width: 9, height: 9, side: GunSide.Bottom, drum },
    });
    for (const [style] of launchers) {
      const [a, b] = [round, other].map((point) =>
        groupBounds(
          seatHardware(point, [style], MountLevel.Studio, sizing).weapons[0],
          G.Upper,
        ),
      );
      expect(a).toEqual(b);
    }
  });

  it.each(launchers)(
    'opens every tube of %s at the table size in an armored shell',
    (style, count) => {
      const mesh = drawn(style, MountLevel.Studio);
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
            ring.some(
              (q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < mouth * 0.2,
            ),
          );
          for (const ring of near) rings.splice(rings.indexOf(ring), 1);
          rings.push([...near.flat(), p]);
        }
      // A ring closes around one corner in its middle.
      const tubes = rings.filter((ring) => ring.length > 1);
      expect(tubes).toHaveLength(count);
      for (const ring of tubes)
        for (const axis of [0, 1]) {
          const at = ring.map((p) => p[axis]);
          expect(Math.max(...at) - Math.min(...at)).toBeCloseTo(
            mouth * 0.9 * Math.cos(Math.PI / 16),
            3,
          );
        }
    },
  );

  it('takes a launcher by the size of its housing and refuses any other use', () => {
    // The box of an LRM 10 fits this room, and its round housing does not.
    const { width } = drumBox('missile.lrm.s2.r10', sizing)!;
    const side = GunSide.Bottom;
    const low = { width: width - 0.2, height: width - 0.2, length: 20, side };
    const load = [mount('a', 'lrm-10', 'LRM 10')];
    const point = (extraPoint: ISeatHardpoint['extraPoint']) =>
      placed([wrist, seat('ra-top', 18, { extraPoint })], load);
    expect(point(low)).toEqual({ a: 'ra-top' });
    expect(point({ ...low, drum })).toEqual({ a: 'ra-front' });
    expect(point({ ...low, width, height: width, drum })).toEqual({
      a: 'ra-top',
    });
    expect(hardpointTableErrors(table([round]))).toEqual([]);
    for (const extraPoint of [
      { ...wide, drum },
      { ...wide, side: GunSide.Left, drum },
      { ...wide, side: GunSide.Bottom, drum: { gap: 0, rise: 4 } },
      { ...wide, side: GunSide.Bottom, drum: true as unknown as typeof drum },
    ])
      expect(
        hardpointTableErrors(
          table([seat('ra-top', 18, { extraPoint })]),
        ).join(),
      ).toMatch(/round housing/);
  });
});

describe('the edges beside a round housing', () => {
  const errors = (drum: object) =>
    hardpointTableErrors(
      table([
        seat('ra-top', 18, {
          extraPoint: {
            ...room,
            side: GunSide.Bottom,
            drum: drum as { gap: number; rise: number },
          },
        }),
      ]),
    ).join();
  it('stand no higher than the widest housing which lies between them', () => {
    for (const drum of [
      { gap: 6, rise: 4 },
      { gap: 6, rise: 6 },
      { gap: 0.5, rise: 0.1 },
    ])
      expect(errors(drum)).toBe('');
    for (const drum of [
      { gap: 6, rise: 6.01 },
      { gap: 6, rise: 500 },
    ])
      expect(errors(drum)).toMatch(/round housing/);
  });
  it('are given by the gap and the rise alone', () => {
    for (const more of [{ width: 5 }, { Rise: 4 }, { style: undefined }])
      expect(errors({ gap: 6, rise: 4, ...more })).toMatch(/round housing/);
  });
});

describe('the paint of a support', () => {
  it.each([undefined, MechPartMaterial.Armor])(
    'as %s leaves a cover the paint it states, with and without a gun',
    (supportMaterial) => {
      const own = MechPartMaterial.Weapon;
      const emptyCover = { width: 4, height: 4, depth: 1, material: own };
      const podFace = { width: 4, height: 4, front: 0.5 };
      for (const more of [{}, { podFace }])
        for (const gun of 'podFace' in more ? [[], ['laser.s2']] : [[]]) {
          const { supports } = seatHardware(
            seat('ra-top', 18, { emptyCover, supportMaterial, ...more }),
            gun as ModuleStyle[],
            MountLevel.Studio,
            sizing,
          );
          expect(supports.map((s) => s.material)).toEqual([own]);
        }
      // A cover without a paint of its own is a support like any other.
      const plain = seat('ra-top', 18, {
        emptyCover: { width: 4, height: 4, depth: 1 },
        supportMaterial: MechPartMaterial.Weapon,
      });
      const { supports } = seatHardware(plain, [], MountLevel.Studio, sizing);
      expect(supports.map((s) => s.material)).toEqual([own]);
    },
  );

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

  it('is one of the known paints', () => {
    const errors = (supportMaterial: unknown) =>
      hardpointTableErrors(
        table([
          seat('ra-top', 18, {
            saddle,
            supportMaterial: supportMaterial as MechPartMaterial,
          }),
        ]),
      );
    expect(errors(MechPartMaterial.Armor)).toEqual([]);
    for (const wrong of ['armour', '', 3, null, ['armor']])
      expect(errors(wrong).join()).toMatch(/supportMaterial/);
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
