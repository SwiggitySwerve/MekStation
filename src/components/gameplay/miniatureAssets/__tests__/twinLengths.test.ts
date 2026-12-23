/**
 * The same weapon on the same mech has one length.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import type {
  IBarrelFit,
  ISeatHardpoint,
} from '../../miniatureHierarchy/hardpoints';
import type { IMiniatureMount } from '../../miniatureWorkshop/loadout/types';
import type { ModuleStyle } from '../weapons';

import { IDENTITY_FRAME, invertFrame } from '../../miniatureHierarchy/frames';
import {
  ChassisSource,
  HardpointAnchorKind,
  HardpointFacing,
  HEEL_INSET,
} from '../../miniatureHierarchy/hardpoints';
import { SectionId as S } from '../../miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '../../tabletop/mechKitParts';
import { assembleCustomMount } from '../assembleCustomMount';
import { loadoutSizing } from '../loadoutSizing';
import { seatHardware } from '../seatHardware';
import { groupBounds } from '../surfaces';
import { LEVELS, transformByFrame, type MountLevel } from '../weaponGeometry';
import { gunBox, standsOut } from '../weaponSize';

const TONNAGE = 55;
const PLACES = {
  ra: [L.RIGHT_ARM, S.RIGHT_FOREARM, 14],
  la: [L.LEFT_ARM, S.LEFT_FOREARM, -14],
  rt: [L.RIGHT_TORSO, S.RIGHT_TORSO, 6],
  lt: [L.LEFT_TORSO, S.LEFT_TORSO, -6],
} as const;
type Place = keyof typeof PLACES;

function seat(
  place: Place,
  more: Partial<ISeatHardpoint> = {},
  { scale = 2 } = {},
): ISeatHardpoint {
  const [location, section, x] = PLACES[place];
  return {
    id: place,
    section,
    location,
    facing: HardpointFacing.FRONT,
    group: G.Upper,
    anchor: {
      kind: HardpointAnchorKind.SEAT,
      seatId: place,
      rest: { ...IDENTITY_FRAME, origin: [x, 2, 30], scale },
    },
    ...more,
  };
}

const measured = (front: number, more: Partial<IBarrelFit> = {}) => ({
  barrelFit: { width: 3, height: 3, front, ...more },
});
const estimated = (front: number) => measured(front, { estimated: true });

const LASER = 'Medium Laser';

/** The muzzle of the gun on each seat, from its seat, as the assembler draws
 * it with these guns. */
function muzzles(
  seats: readonly ISeatHardpoint[],
  guns: readonly (readonly [Place, string])[],
  level: MountLevel = LEVELS[0],
  omittedSections: readonly S[] = [],
): Record<string, number> {
  const result: Record<string, number> = {};
  assembleCustomMount(
    {
      assetId: 'probe',
      level,
      bodySurfaces: [],
      table: {
        version: 1,
        chassisId: 'probe',
        source: ChassisSource.GALLERY_CANDIDATE,
        configuration: MechConfiguration.BIPED,
        sections: Object.values(S),
        joints: [],
        hardpoints: seats,
      },
      loadout: guns.map(
        ([place, name], i): IMiniatureMount => ({
          instanceId: 'gun-' + i,
          equipmentId: name.toLowerCase().replace(' ', '-'),
          name,
          location: PLACES[place][0],
        }),
      ),
      tonnage: TONNAGE,
      omittedSections,
    },
    (at, styles, detail, sizing) => {
      const built = seatHardware(at, styles, detail, sizing);
      const inverse = invertFrame({ ...at.anchor.rest, scale: 1 });
      if (styles.length === 1)
        result[at.id] = groupBounds(
          transformByFrame(built.weapons[0], inverse),
          at.group,
        ).hi[1];
      return built;
    },
  );
  return result;
}

const pair = (name: string) =>
  [
    ['ra', name],
    ['la', name],
  ] as const;
const plainLength = () => muzzles([seat('ra')], [['ra', LASER]]).ra;

describe('the same weapon on one mech', () => {
  it.each(LEVELS)('takes the length of a measured barrel on %s', (level) => {
    const got = muzzles(
      [seat('ra'), seat('la', measured(4))],
      pair(LASER),
      level,
    );
    expect(got.la).toBeCloseTo(8, 2);
    expect(got.ra).toBeCloseTo(8, 2);
  });

  it('takes a measured length over its own estimate, both ways round', () => {
    for (const [ra, la] of [
      [measured(4), estimated(9)],
      [estimated(9), measured(4)],
    ]) {
      const got = muzzles([seat('ra', ra), seat('la', la)], pair(LASER));
      expect(got.ra).toBeCloseTo(8, 2);
      expect(got.la).toBeCloseTo(8, 2);
    }
  });

  it('takes an estimated length where nothing was measured', () => {
    const got = muzzles([seat('ra'), seat('la', estimated(4))], pair(LASER));
    expect(got.la).toBeCloseTo(8, 2);
    expect(got.ra).toBeCloseTo(8, 2);
  });

  it('keeps each barrel the artist measured differently', () => {
    const got = muzzles(
      [seat('ra', measured(4)), seat('la', measured(6))],
      pair(LASER),
    );
    expect(got.ra).toBeCloseTo(8, 2);
    expect(got.la).toBeCloseTo(12, 2);
  });

  it('takes a measured twin before a nearer estimated one', () => {
    const got = muzzles(
      [seat('ra'), seat('la', estimated(3)), seat('rt', measured(6))],
      [...pair(LASER), ['rt', LASER]],
    );
    expect(got).toEqual({
      ra: expect.closeTo(12, 2),
      rt: expect.closeTo(12, 2),
      la: expect.closeTo(12, 2),
    });
  });

  it('follows the mirrored gun when several were measured', () => {
    for (const order of [
      ['rt', 'la', 'ra'],
      ['ra', 'la', 'rt'],
    ] as const) {
      const got = muzzles(
        [seat('rt', measured(3)), seat('la', measured(6)), seat('ra')],
        order.map((place) => [place, LASER] as const),
      );
      expect(got.ra).toBeCloseTo(12, 2);
    }
  });

  it('follows a gun at its own location before the mirrored one', () => {
    const got = muzzles(
      [
        seat('la', measured(6)),
        { ...seat('ra', measured(3)), id: 'ra-2' },
        seat('ra'),
      ],
      [...pair(LASER), ['ra', LASER]],
    );
    expect(got['ra-2']).toBeCloseTo(6, 2);
    expect(got.ra).toBeCloseTo(6, 2);
  });

  it('follows the arm on its own side, whatever the meshes measured', () => {
    const guns = [...pair(LASER), ['rt', LASER]] as const;
    for (const nudge of [-0.01, 0, 0.01]) {
      const right = seat('ra', measured(3));
      const { rest } = right.anchor;
      const moved = {
        ...right,
        anchor: {
          ...right.anchor,
          rest: { ...rest, origin: [14 + nudge, 2, 30] as const },
        },
      };
      const seats = [seat('la', measured(6)), moved, seat('rt')];
      expect(muzzles(seats, guns).rt).toBeCloseTo(6, 2);
    }
  });

  it('counts the length in body units when the seats differ in scale', () => {
    const got = muzzles(
      [seat('ra', {}, { scale: 0.8 }), seat('la', measured(4))],
      pair(LASER),
    );
    expect(got.la).toBeCloseTo(8, 2);
    expect(got.ra).toBeCloseTo(8, 2);
  });

  it('gives a gun on a face of ports the length of its twin', () => {
    const ports = measured(1, { sleeveWells: 5 });
    const got = muzzles(
      [seat('ra', ports), seat('la', measured(4))],
      pair(LASER),
    );
    expect(got.ra).toBeCloseTo(8, 2);
  });

  it('keeps each of two estimated barrels', () => {
    const got = muzzles(
      [seat('ra', estimated(4)), seat('la', estimated(6))],
      pair(LASER),
    );
    expect(got.ra).toBeCloseTo(8, 2);
    expect(got.la).toBeCloseTo(12, 2);
  });

  it('takes nothing from an estimate whose muzzle is covered', () => {
    const covered = { ...estimated(2), coveredLengths: ['la'] };
    const alone = muzzles([seat('ra'), seat('la', covered)], pair(LASER));
    expect(alone.la).toBeCloseTo(plainLength(), 4);
    expect(alone.ra).toBeCloseTo(plainLength(), 4);
    const led = muzzles(
      [seat('ra', measured(6)), seat('la', covered)],
      pair(LASER),
    );
    expect(led.la).toBeCloseTo(12, 2);
    // A usable estimate farther away counts, for both.
    const far = muzzles(
      [seat('ra'), seat('la', covered), seat('rt', estimated(5))],
      [...pair(LASER), ['rt', LASER]],
    );
    expect(far.ra).toBeCloseTo(10, 2);
    expect(far.la).toBeCloseTo(10, 2);
  });

  it('takes the next length where the nearest twin is too short to show', () => {
    const seats = (coveredLengths?: string[]) => [
      seat('rt', { coveredLengths }),
      seat('ra', measured(2)),
      seat('la', measured(4)),
    ];
    const guns = [...pair(LASER), ['rt', LASER]] as const;
    expect(muzzles(seats(), guns).rt).toBeCloseTo(4, 2);
    expect(muzzles(seats(['ra']), guns).rt).toBeCloseTo(8, 2);
    const none = muzzles(seats(['ra', 'la']), guns);
    expect(none.rt).toBeCloseTo(plainLength(), 4);
    // The others keep theirs.
    expect(none.ra).toBeCloseTo(4, 2);
    expect(none.la).toBeCloseTo(8, 2);
  });

  it('never drops the length of a measured barrel', () => {
    const own = { ...measured(2), coveredLengths: ['ra'] };
    expect(muzzles([seat('ra', own)], [['ra', LASER]]).ra).toBeCloseTo(4, 2);
  });

  it('takes nothing from another weapon', () => {
    const got = muzzles(
      [seat('ra'), seat('la', measured(9))],
      [
        ['ra', LASER],
        ['la', 'PPC'],
      ],
    );
    expect(got.ra).toBeCloseTo(plainLength(), 4);
  });

  it('takes nothing from a lens it was not measured with, a face of ports or a recorded muzzle', () => {
    for (const more of [
      measured(1.8),
      estimated(1.8),
      measured(1, { sleeveWells: 5 }),
      { muzzle: 21 },
      { ...measured(9), muzzle: 21 },
    ]) {
      const got = muzzles([seat('ra'), seat('la', more)], pair(LASER));
      expect(got.ra).toBeCloseTo(plainLength(), 4);
    }
  });

  it('leaves a flush lens and a recorded muzzle where they are', () => {
    const got = muzzles(
      [
        seat('ra', measured(6)),
        seat('la', estimated(0.4)),
        seat('lt', { muzzle: 5 }),
      ],
      [...pair(LASER), ['lt', LASER]],
    );
    expect(got.la).toBeCloseTo(0.8, 2);
    expect(got.lt).toBeCloseTo(5, 2);
  });

  it('gives a launcher and an extra point no length', () => {
    const alone = muzzles([seat('ra')], [['ra', 'SRM 4']]).ra;
    expect(
      muzzles([seat('ra'), seat('la', measured(9))], pair('SRM 4')).ra,
    ).toBeCloseTo(alone, 4);
    const room = { width: 9, height: 9, length: 99 };
    const got = muzzles(
      [
        seat('la', measured(9)),
        seat('ra', { ...measured(3) }),
        { ...seat('ra'), id: 'ra-extra-1', extraPoint: room },
      ],
      [...pair(LASER), ['ra', LASER]],
    );
    expect(got['ra-extra-1']).toBeCloseTo(plainLength(), 4);
  });

  // As on the Blackjack: the twin's muzzle, measured from the seat, would lie
  // behind the plate of the rack this gun stands on.
  it.each(LEVELS)('stands on the plate of a rack at full length on %s', (l) => {
    const outline = [
      [-2, -2],
      [2, -2],
      [2, 2],
      [-2, 2],
    ] as const;
    const rack: Partial<ISeatHardpoint> = {
      collarFront: 4,
      podFace: { width: 4, height: 4, front: 4, profile: { outline } },
      emptyCover: { width: 4, height: 4, depth: 5, material: M.Armor },
    };
    const got = muzzles(
      [seat('ra', rack), seat('la', measured(2))],
      pair(LASER),
      l,
    );
    // 4 long from the plate, which is 4 seat units of 2 in front.
    expect(got.ra).toBeGreaterThan(8 + 3.5);
    expect(got.ra).toBeLessThan(8 + 4.01);
  });

  it('comes out of a collar as a gun of that length', () => {
    const got = muzzles(
      [seat('ra', { collarFront: 3 }), seat('la', measured(2))],
      pair(LASER),
    );
    expect(got.ra).toBeCloseTo((3 + 0.65) * 2, 2);
  });

  it('leaves guns which share a bracket out', () => {
    const [shared, alone] = [seat('ra', measured(9)), seat('la')];
    const lone = seat('rt', measured(4));
    const sizing = { tonnage: TONNAGE };
    const pairOnly = loadoutSizing(
      [
        [shared, ['laser.s2', 'laser.s2']],
        [alone, ['laser.s2']],
      ],
      sizing,
    );
    expect(pairOnly(alone)).toBe(sizing);
    const plain = seat('la');
    const both = loadoutSizing(
      [
        [plain, ['laser.s2', 'laser.s2']],
        [lone, ['laser.s2']],
      ],
      sizing,
    );
    expect(both(plain)).toBe(sizing);
  });

  it('keeps its length when the arm it follows is lost', () => {
    const seats = [seat('ra'), seat('la', measured(4))];
    const got = muzzles(seats, pair(LASER), LEVELS[0], [
      S.LEFT_FOREARM,
      S.LEFT_UPPER_ARM,
    ]);
    expect(got).toEqual({ ra: expect.closeTo(8, 2) });
  });
});

describe('a gun which would follow a flush lens', () => {
  const inset = (scale: number) => HEEL_INSET * scale;
  /** The thickness of a gun: the larger of both levels, then the smaller side. */
  const thickness = (style: ModuleStyle) => {
    const { width, height } = gunBox(style, { tonnage: TONNAGE });
    return Math.min(width, height);
  };
  /** A lens which reaches so far from its seat, in body units. */
  const lens = (reach: number, scale = 2) =>
    measured(reach / scale, { width: 9, height: 9 });
  /** Leave to take the lens on a seat, as preparation stores it. */
  const suits = (id: string, ...styles: ModuleStyle[]) => ({
    lensLengths: { [id]: styles },
  });
  /** Whether the gun on a plain seat may take its twin's lens length. Where it
   * may, it is drawn so. */
  function follows(
    reach: number,
    {
      name = LASER,
      style = 'laser.s2' as ModuleStyle,
      lensScale = 2,
      scale = 2,
      collarFront = undefined as number | undefined,
      level = LEVELS[0] as MountLevel,
    } = {},
  ): boolean {
    const plain = seat('ra', { collarFront }, { scale });
    if (!standsOut(plain, style, reach, { tonnage: TONNAGE })) return false;
    const taker = { ...plain, ...suits('la', style) };
    const giver = seat('la', lens(reach, lensScale), { scale: lensScale });
    const got = muzzles([taker, giver], pair(name), level).ra;
    // A collar moves a short gun forward until its muzzle shows.
    const lip = collarFront === undefined ? 0 : (collarFront + 0.65) * scale;
    expect(got).toBeCloseTo(Math.max(reach, lip), 2);
    return true;
  }

  it.each(LEVELS)('stands out by a quarter of its thickness on %s', (level) => {
    const limit = inset(2) + thickness('laser.s2') / 4;
    expect(follows(limit + 0.01, { level })).toBe(true);
    expect(follows(limit - 0.01, { level })).toBe(false);
  });

  it('counts from the seat which takes the length, not from the lens', () => {
    const limit = inset(1) + thickness('laser.s2') / 4;
    for (const lensScale of [0.5, 1, 3]) {
      expect(follows(limit + 0.01, { lensScale, scale: 1 })).toBe(true);
      expect(follows(limit - 0.01, { lensScale, scale: 1 })).toBe(false);
    }
  });

  // The studio's fluid gun is 7 percent thicker than the board's.
  it('is decided alike where the levels draw different thicknesses', () => {
    const limit = inset(2) + thickness('flamer.fluid.s1') / 4;
    for (const level of LEVELS) {
      const gun = {
        name: 'Fluid Gun',
        style: 'flamer.fluid.s1',
        level,
      } as const;
      expect(follows(limit + 0.01, gun)).toBe(true);
      expect(follows(limit - 0.01, gun)).toBe(false);
    }
  });

  it('keeps its back in the armor where a collar moves it forward', () => {
    const gun = {
      name: 'Machine Gun',
      style: 'machine-gun.s1',
      collarFront: 1,
    } as const;
    // Shorter than this, the collar pushes the back out of the armor.
    const attached = (1 + 0.65 - HEEL_INSET) * 2;
    const visible = inset(2) + thickness('machine-gun.s1') / 4;
    expect(visible).toBeLessThan(attached - 0.01);
    expect(follows(attached + 0.01, gun)).toBe(true);
    expect(follows(attached - 0.01, gun)).toBe(false);
  });

  it.each([measured(6), estimated(6)])(
    'takes a barrel before a nearer lens (%o)',
    (barrel) => {
      const got = muzzles(
        [
          { ...seat('ra', lens(4)), id: 'ra-0' },
          seat('ra', suits('ra-0', 'laser.s2')),
          seat('la', barrel),
        ],
        [['ra', LASER], ...pair(LASER)],
      );
      expect(got).toEqual({
        'ra-0': expect.closeTo(4, 2),
        ra: expect.closeTo(12, 2),
        la: expect.closeTo(12, 2),
      });
    },
  );

  it('reads only its own list, whatever the lens is called', () => {
    const named = { ...seat('la', lens(4)), id: 'constructor' };
    const { anchor } = named;
    const giver = { ...named, anchor: { ...anchor, seatId: 'constructor' } };
    const got = muzzles(
      [seat('ra', suits('lt', 'laser.s2')), giver],
      pair(LASER),
    );
    expect(got.ra).toBeCloseTo(plainLength(), 4);
  });

  it('passes over a lens for a farther one it was measured with', () => {
    const got = muzzles(
      [
        seat('ra', suits('lt', 'laser.s2')),
        seat('la', lens(3)),
        seat('lt', lens(4)),
      ],
      [...pair(LASER), ['lt', LASER]],
    );
    expect(got.ra).toBeCloseTo(4, 2);
  });

  // As on a Preta with two guns swapped: its head laser hung 0.8 in the air.
  it.each([
    ['nothing was measured', {}],
    ['another weapon was measured', suits('la', 'pulse.s2', 'laser.er.s2')],
    ['another lens was measured', suits('lt', 'laser.s2')],
  ])('has the length of the table where %s', (_name, more) => {
    const got = muzzles([seat('ra', more), seat('la', lens(4))], pair(LASER));
    expect(got.ra).toBeCloseTo(plainLength(), 4);
    expect(got.la).toBeCloseTo(4, 2);
  });

  it('is never a lens or a gun on an estimated barrel', () => {
    const got = muzzles(
      [
        seat('ra', { ...lens(4), ...suits('la', 'laser.s2') }),
        seat('la', lens(3)),
        seat('lt', { ...estimated(6), ...suits('la', 'laser.s2') }),
      ],
      [...pair(LASER), ['lt', LASER]],
    );
    expect(got).toEqual({
      ra: expect.closeTo(4, 2),
      la: expect.closeTo(3, 2),
      lt: expect.closeTo(12, 2),
    });
  });

  // From the prints: the reach of the lens, the scale of the other seat, the
  // tonnage and the style of the gun. Those which keep the table's length are
  // the known mechs with two lengths for one weapon because of a flat lens.
  it.each([
    ['Mantis', 1.026, 0.361, 30, 'laser.er.s2', true],
    ['Rifleman', 1.187, 0.847, 50, 'laser.s2', true],
    ['Pouncer', 1.108, 0.744, 40, 'laser.er.s2', true],
    ['Orion, left lens', 1.138, 0.89, 75, 'pulse.s2', true],
    ['Preta', 1.089, 0.838, 45, 'pulse.s2', true],
    ['Thorn', 0.977, 0.768, 20, 'laser.s2', false],
    ['Orion, right lens', 0.997, 0.89, 75, 'pulse.s2', false],
    ['Sunder', 0.775, 0.549, 90, 'laser.er.s2', false],
    ['Firestarter', 0.665, 0.384, 45, 'pulse.s2', false],
    ['Bandersnatch', 0.896, 1.027, 75, 'laser.s2', false],
    ['Tundra Wolf', 0.603, 0.448, 75, 'laser.er.s2', false],
    ['Juggernaut', 0.691, 0.572, 100, 'pulse.x-pulse.s2', false],
    ['Dervish', 0.73, 1.065, 55, 'laser.er.s2', false],
    ['Mongoose II', 0.584, 0.802, 40, 'laser.er.s2', false],
    ['Hauptmann', 0.627, 0.924, 95, 'ppc.plasma.s2', false],
    ['Titan II', 0.652, 1.166, 100, 'laser.s2', false],
    ['Ares', 0.41, 0.876, 60, 'pulse.s3', false],
  ] as const)('on the %s', (_name, reach, scale, tonnage, style, gives) => {
    const taker = seat('ra', {}, { scale });
    expect(standsOut(taker, style, reach, { tonnage })).toBe(gives);
  });
});
