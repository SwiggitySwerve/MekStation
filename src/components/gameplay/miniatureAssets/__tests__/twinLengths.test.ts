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

import { IDENTITY_FRAME, invertFrame } from '../../miniatureHierarchy/frames';
import {
  ChassisSource,
  HardpointAnchorKind,
  HardpointFacing,
} from '../../miniatureHierarchy/hardpoints';
import { SectionId as S } from '../../miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '../../tabletop/mechKitParts';
import { assembleCustomMount } from '../assembleCustomMount';
import { loadoutSizing } from '../loadoutSizing';
import { seatHardware } from '../seatHardware';
import { groupBounds } from '../surfaces';
import { LEVELS, transformByFrame, type MountLevel } from '../weaponGeometry';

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
      rest: { ...IDENTITY_FRAME, origin: [x, 2, 30], scale: 2 },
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

  it('takes nothing from a flush lens, a face of ports or a recorded muzzle', () => {
    for (const more of [
      measured(0.4),
      estimated(0.4),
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
