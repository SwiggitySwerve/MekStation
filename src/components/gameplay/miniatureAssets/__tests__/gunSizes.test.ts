/**
 * Every drawn gun has its table size, and every gun its own point.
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

import { applyFrame, invertFrame } from '../../miniatureHierarchy/frames';
import {
  ChassisSource,
  HardpointAnchorKind,
  HardpointFacing,
  SeatRole,
} from '../../miniatureHierarchy/hardpoints';
import { SectionId } from '../../miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '../../tabletop/mechKitParts';
import { assembleCustomMount } from '../assembleCustomMount';
import { seatHardware } from '../seatHardware';
import { groupBounds } from '../surfaces';
import {
  LEVELS,
  MountLevel,
  sculpt,
  surfaces,
  transformByFrame,
} from '../weaponGeometry';
import { sculptModule } from '../weapons';
import { gunBox, gunExtents, gunFactors } from '../weaponSize';

const rest = {
  origin: [12, 2, 28],
  forward: [0, 1, 0],
  up: [0, 0, 1],
  scale: 1.7,
} as const;

function seat(
  id: string,
  more: Partial<ISeatHardpoint> = {},
  origin: readonly [number, number, number] = rest.origin,
  scale: number = rest.scale,
): ISeatHardpoint {
  return {
    id,
    section: SectionId.RIGHT_FOREARM,
    location: MechLocation.RIGHT_ARM,
    facing: HardpointFacing.FRONT,
    group: G.Upper,
    role: SeatRole.PRIMARY,
    anchor: {
      kind: HardpointAnchorKind.SEAT,
      seatId: id,
      rest: { ...rest, origin, scale },
    },
    ...more,
  };
}

const extra = (id: string, x: number, room = 100) =>
  seat(
    id,
    { extraPoint: { width: room, height: room, length: room } },
    [x, 2, 28],
    1,
  );

const table = (...hardpoints: ISeatHardpoint[]): IChassisHardpointTable => ({
  version: 1,
  chassisId: 'probe',
  source: ChassisSource.PREPARED_BODY,
  configuration: MechConfiguration.BIPED,
  sections: [SectionId.RIGHT_FOREARM],
  joints: [],
  hardpoints,
});

const mount = (
  instanceId: string,
  equipmentId: string,
  name: string,
  weight: number,
): IMiniatureMount => ({
  instanceId,
  equipmentId,
  name,
  weight,
  location: MechLocation.RIGHT_ARM,
});
const laser = (id: string) => mount(id, 'medium-laser', 'Medium Laser', 1);
const cannon = (id: string) => mount(id, 'ac-20', 'AC/20', 14);

/** Extents of a weapon in the seat's own axes, in body units. */
function extents(weapon: ReturnType<typeof surfaces>, at: ISeatHardpoint) {
  const inverse = invertFrame({ ...at.anchor.rest, scale: 1 });
  const { lo, hi } = groupBounds(transformByFrame(weapon, inverse), at.group);
  return [hi[0] - lo[0], hi[2] - lo[2], hi[1] - lo[1]];
}
function wanted(style: ModuleStyle, level: (typeof LEVELS)[number], t: number) {
  const { lo, hi } = groupBounds(
    surfaces(sculpt(level, (f) => sculptModule(f, style))),
    G.Upper,
  );
  const { across, along } = gunFactors(style, { tonnage: t });
  return [
    (hi[0] - lo[0]) * across,
    (hi[2] - lo[2]) * across,
    (hi[1] - lo[1]) * along,
  ];
}

const narrow = { width: 0.3, height: 0.3, front: 6 };
const SEATS: readonly (readonly [string, ISeatHardpoint])[] = [
  ['a plain plug', seat('s')],
  ['a printed barrel', seat('s', { barrelFit: narrow })],
  ['a printed collar', seat('s', { collarFront: 0.2 })],
  [
    'a backed pod',
    seat('s', {
      podFace: { width: 0.5, height: 0.5, front: 1 },
      emptyCover: { width: 0.5, height: 0.5, depth: 1, material: M.Armor },
    }),
  ],
  [
    'a scaled hand fit',
    seat('s', {
      weaponLayouts: [
        {
          slots: [
            {
              style: 'laser.s3',
              frame: {
                origin: [0, 0, -0.4],
                forward: [0, 1, 0],
                up: [0, 0, 1],
                scale: 0.4,
              },
            },
          ],
        },
      ],
    }),
  ],
];

describe('a drawn gun has its table size', () => {
  it.each(SEATS)('on %s, at both levels', (_name, at) => {
    for (const level of LEVELS)
      for (const style of ['laser.s3', 'autocannon.s3.r20'] as const) {
        const { weapons } = seatHardware(at, [style], level, { tonnage: 55 });
        const got = extents(weapons[0], at);
        const [width, height, length] = wanted(style, level, 55);
        expect(got[0] / width).toBeCloseTo(1, 2);
        expect(got[1] / height).toBeCloseTo(1, 2);
        // A measured barrel keeps the artist's length: see lengthPlate.
        if (!at.barrelFit) expect(got[2] / length).toBeCloseTo(1, 2);
      }
  });

  it('draws a launcher on a plain plug at its table size', () => {
    const at = seat('s');
    for (const level of LEVELS) {
      const style = 'missile.srm.s1.r4';
      const { weapons } = seatHardware(at, [style], level, { tonnage: 30 });
      const got = extents(weapons[0], at);
      wanted(style, level, 30).forEach((size, i) =>
        expect(got[i] / size).toBeCloseTo(1, 2),
      );
    }
  });
});

describe('a launcher of one round has the table opening', () => {
  // Where the face of each module stands at scale 1.
  const FACE: readonly (readonly [ModuleStyle, number])[] = [
    ['missile.thunderbolt.s1.r5', 5.9],
    ['missile.thunderbolt.s2.r10', 6.45],
    ['missile.thunderbolt.s2.r15', 7],
    ['missile.thunderbolt.s3.r20', 7.55],
    ['missile.narc.s1', 4.25],
    ['rocket.grenade.s1', 3.55],
  ];
  const flat = (more: Partial<ISeatHardpoint> = {}) =>
    seat('s', more, [0, 0, 0], 1);
  const bay = (size: number, profile: boolean): ISeatHardpoint => {
    const half = size / 2;
    const outline = [
      [-half, -half],
      [half, -half],
      [half, half],
      [-half, half],
    ] as const;
    return flat({
      podFace: {
        width: size,
        height: size,
        front: 1,
        ...(profile ? { profile: { outline } } : {}),
      },
      emptyCover: { width: size, height: size, depth: 1, material: M.Armor },
    });
  };
  const layout = (style: ModuleStyle) =>
    flat({
      weaponLayouts: [
        {
          slots: [
            {
              style,
              frame: {
                origin: [0, 0, 0],
                forward: [0, 1, 0],
                up: [0, 0, 1],
                scale: 1,
              },
              plate: { columns: 1, width: 4, height: 4, front: 1 },
            },
          ],
        },
      ],
    });

  /** Twice the radius of the round lip on a face plane about the bore. */
  function opening(mesh: ReturnType<typeof surfaces>, face: number) {
    let radius = Infinity;
    for (const { positions: p } of mesh)
      for (let i = 0; i < p.length; i += 3)
        if (Math.abs(p[i + 1] - face) < 1e-4)
          radius = Math.min(radius, Math.hypot(p[i], p[i + 2]));
    return 2 * radius;
  }

  it.each(FACE)(
    'draws %s alike on a plug and in bays of any size',
    (style, face) => {
      // 65 t: one class, one opening.
      const { along, mouth } = gunFactors(style, { tonnage: 65 });
      expect(mouth).toBeGreaterThan(0);
      for (const level of LEVELS) {
        const drawn = (at: ISeatHardpoint, front: number) =>
          opening(
            seatHardware(at, [style], level, { tonnage: 65 }).weapons[0],
            front,
          );
        expect(drawn(flat(), face * along)).toBeCloseTo(mouth!, 2);
        // The smallest bay is narrower than the tube: it is overflowed.
        for (const size of [1, 3, 8])
          for (const profile of [false, true])
            expect(drawn(bay(size, profile), 1)).toBeCloseTo(mouth!, 2);
        expect(drawn(layout(style), 1)).toBeCloseTo(mouth!, 2);
      }
    },
  );
});

describe('one gun per connection point', () => {
  const assemble = (
    seats: readonly ISeatHardpoint[],
    loadout: readonly IMiniatureMount[],
    tonnage = 55,
  ) =>
    assembleCustomMount({
      assetId: 'probe',
      level: 'board',
      bodySurfaces: [],
      table: table(...seats),
      loadout,
      tonnage,
    });
  const points = (r: ReturnType<typeof assemble>) =>
    r.placements.map((p) => p.hardpointId);

  const seats = [seat('first'), extra('first-extra-1', 14)];
  const both = [...seats, extra('first-extra-2', 16)];

  it('leaves a build alone while every gun has an ordinary seat', () => {
    const loadout = [laser('a')];
    expect(assemble(both, loadout).surfaces).toEqual(
      assemble([seats[0]], loadout).surfaces,
    );
    const two = [seat('first'), seat('second', {}, [14, 2, 28])];
    const pair = [laser('a'), laser('b')];
    expect(
      points(assemble([...two, extra('first-extra-1', 16)], pair)),
    ).toEqual(['first', 'second']);
  });

  it('uses extra points nearest first, one gun each', () => {
    const got = assemble(both, [laser('a'), laser('b'), laser('c')]);
    expect(points(got)).toEqual(['first', 'first-extra-1', 'first-extra-2']);
    expect(got.leftOff).toEqual([]);
  });

  it('names the guns that have no point left', () => {
    const got = assemble(seats, [laser('a'), laser('b'), laser('c')]);
    expect(points(got)).toEqual(['first', 'first-extra-1']);
    expect(got.leftOff).toEqual(['c']);
  });

  it('never puts a gun on a point that is too small for it', () => {
    const box = gunBox('autocannon.s3.r20', { tonnage: 55 });
    // A point may be up to 2% short of the studio model, never 3%.
    const studio = gunExtents('autocannon.s3.r20', MountLevel.Studio, {
      tonnage: 55,
    });
    const small = (axis: 'width' | 'height' | 'length') =>
      seat(
        'first-extra-1',
        { extraPoint: { ...box, [axis]: studio[axis] * 0.97 } },
        [14, 2, 28],
        1,
      );
    for (const axis of ['width', 'height', 'length'] as const) {
      const got = assemble(
        [seat('first'), small(axis)],
        [cannon('a'), cannon('b')],
      );
      expect(points(got)).toEqual(['first']);
      expect(got.leftOff).toEqual(['b']);
    }
    const fits = seat('first-extra-1', { extraPoint: box }, [14, 2, 28], 1);
    expect(
      assemble([seat('first'), fits], [cannon('a'), cannon('b')]).leftOff,
    ).toEqual([]);
  });

  it('names a gun whose location has no point at all', () => {
    const got = assemble(seats, [
      { ...laser('a'), location: MechLocation.HEAD },
    ]);
    expect(got.leftOff).toEqual(['a']);
  });

  it('draws the same map size for a 20 t and a 35 t mech', () => {
    const at = seat('s');
    const size = (t: number) =>
      extents(
        seatHardware(at, ['ppc.s2'], LEVELS[0], { tonnage: t }).weapons[0],
        at,
      ).map((v) => v * 1.02 * (t / 100) ** 0.25);
    size(20).forEach((v, i) => expect(size(35)[i]).toBeCloseTo(v, 4));
  });
});
