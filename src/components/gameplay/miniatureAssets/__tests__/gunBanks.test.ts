/**
 * Guns that fill one opening together, a weapon split over two locations, and
 * the round collar around a sunken cannon.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import type {
  ISeatHardpoint,
  ISeatSaddle,
} from '../../miniatureHierarchy/hardpoints';
import type { IWeaponLayout } from '../../miniatureHierarchy/weaponLayouts';
import type { IMiniatureMount } from '../../miniatureWorkshop/loadout/types';
import type { ModuleStyle } from '../weapons';

import { IDENTITY_FRAME } from '../../miniatureHierarchy/frames';
import { validateSeatGeometry } from '../../miniatureHierarchy/hardpointGeometry';
import {
  ChassisSource,
  HardpointAnchorKind,
  HardpointFacing,
  SeatRole,
} from '../../miniatureHierarchy/hardpoints';
import { SectionId as S } from '../../miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '../../tabletop/mechKitParts';
import { assembleCustomMount } from '../assembleCustomMount';
import { seatHardware } from '../seatHardware';
import { groupBounds } from '../surfaces';
import { MountLevel } from '../weaponGeometry';

const TONNAGE = 50;
const HUGE = { width: 100, height: 100, length: 100 };

const seat = (
  id: string,
  x: number,
  more: Partial<ISeatHardpoint> = {},
): ISeatHardpoint => ({
  id,
  section: S.RIGHT_TORSO,
  location: L.RIGHT_TORSO,
  facing: HardpointFacing.FRONT,
  group: G.Upper,
  role: SeatRole.PRIMARY,
  anchor: {
    kind: HardpointAnchorKind.SEAT,
    seatId: id,
    rest: { ...IDENTITY_FRAME, origin: [x, 2, 40], scale: 1 },
  },
  ...more,
});
const chest = seat('ct-front', 0, {
  section: S.CENTER_TORSO,
  location: L.CENTER_TORSO,
});
const spare = (n: number) =>
  seat('spare-' + n, 10 + 5 * n, { extraPoint: HUGE });

const support = {
  center: [0, 0, 0],
  size: [6, 1, 6],
  material: M.Armor,
  edge: 0.1,
  round: 0.1,
} as const;
const bank = (...styles: ModuleStyle[]): IWeaponLayout => ({
  bank: true,
  support,
  slots: styles.map((style, i) => ({
    style,
    frame: { ...IDENTITY_FRAME, origin: [0, 0, 5 * i] },
  })),
});

const gun = (
  instanceId: string,
  equipmentId: string,
  location = L.RIGHT_TORSO,
): IMiniatureMount => ({
  instanceId,
  equipmentId,
  name: equipmentId,
  location,
});
const laser = (id: string) => gun(id, 'medium-laser');
const rack = (id: string) => gun(id, 'lrm-10');

function assemble(
  hardpoints: readonly ISeatHardpoint[],
  loadout: readonly IMiniatureMount[],
  omittedSections: readonly S[] = [],
) {
  const { placements, leftOff } = assembleCustomMount({
    assetId: 'probe',
    level: 'board',
    bodySurfaces: [],
    table: {
      version: 1,
      chassisId: 'probe',
      source: ChassisSource.PREPARED_BODY,
      configuration: MechConfiguration.BIPED,
      sections: [S.CENTER_TORSO, S.RIGHT_TORSO],
      joints: [],
      hardpoints,
    },
    loadout,
    tonnage: TONNAGE,
    omittedSections,
  });
  return {
    at: Object.fromEntries(
      placements.map((p) => [p.instanceId, [p.hardpointId, p.section]]),
    ),
    leftOff,
  };
}
const seats = (result: ReturnType<typeof assemble>) =>
  Object.fromEntries(Object.entries(result.at).map(([id, [at]]) => [id, at]));

describe('a bank of guns', () => {
  const house = seat('house', 0, {
    weaponLayouts: [
      bank('missile.lrm.s2.r10', 'missile.lrm.s2.r10'),
      bank('laser.s2', 'laser.s2', 'laser.s2'),
    ],
  });
  const table = [house, spare(1), spare(2), spare(3)];

  it.each([
    [[laser('a'), laser('b'), laser('c')]],
    [[laser('a'), laser('b'), laser('c'), laser('d')]],
  ])('stands together in the opening, and the next gun outside', (guns) => {
    const found = assemble(table, guns);
    expect(found.leftOff).toEqual([]);
    expect(seats(found)).toEqual(
      Object.fromEntries(
        guns.map(({ instanceId }, i) => [
          instanceId,
          i < 3 ? 'house' : 'spare-1',
        ]),
      ),
    );
  });

  it.each([
    [[laser('a'), rack('b'), laser('c'), rack('d')]],
    [[rack('b'), rack('d'), laser('a'), laser('c')]],
    [[laser('c'), laser('a'), rack('d'), rack('b')]],
  ])('comes before a single gun in any order of the loadout', (guns) => {
    const { a, b, c, d } = seats(assemble(table, guns));
    expect([b, d]).toEqual(['house', 'house']);
    expect([a, c].sort()).toEqual(['spare-1', 'spare-2']);
  });

  const cannon = gun('x', 'ac-20');
  const orders = <T>(list: readonly T[]): T[][] =>
    list.length < 2
      ? [[...list]]
      : list.flatMap((first, i) =>
          orders([...list.slice(0, i), ...list.slice(i + 1)]).map((rest) => [
            first,
            ...rest,
          ]),
        );

  it('yields to a larger gun of its section, in any order of the loadout', () => {
    for (const guns of orders([cannon, laser('a'), laser('b'), laser('c')])) {
      const { x, ...lasers } = seats(assemble(table, guns));
      expect([guns.map((g) => g.instanceId), x]).toEqual([
        guns.map((g) => g.instanceId),
        'house',
      ]);
      expect(Object.values(lasers).sort()).toEqual([
        'spare-1',
        'spare-2',
        'spare-3',
      ]);
    }
  });

  it('gives a larger gun the opening before a single smaller one', () => {
    for (const guns of orders([cannon, laser('a')]))
      expect(seats(assemble(table, guns))).toEqual({
        x: 'house',
        a: 'spare-1',
      });
  });

  it('keeps the opening for a bank with that gun in it', () => {
    const own = seat('house', 0, {
      weaponLayouts: [
        bank('laser.s2', 'laser.s2'),
        bank('autocannon.s3.r20', 'laser.s2', 'laser.s2'),
      ],
    });
    for (const guns of orders([cannon, laser('a'), laser('b')]))
      expect(seats(assemble([own, spare(1), spare(2)], guns))).toEqual({
        x: 'house',
        a: 'house',
        b: 'house',
      });
  });

  it('does not yield to a gun of its own kind and class, or elsewhere', () => {
    const er = gun('e', 'er-medium-laser');
    const far = gun('f', 'ac-20', L.CENTER_TORSO);
    for (const guns of orders([er, laser('a'), laser('b'), laser('c'), far]))
      expect(seats(assemble([chest, ...table], guns))).toEqual({
        a: 'house',
        b: 'house',
        c: 'house',
        e: 'spare-1',
        f: 'ct-front',
      });
  });

  it('compares two kinds of launcher by size', () => {
    const fives = seat('house', 0, {
      weaponLayouts: [bank('missile.lrm.s1.r5', 'missile.lrm.s1.r5')],
    });
    const six = gun('s', 'srm-6');
    for (const guns of orders([six, gun('a', 'lrm-5'), gun('b', 'lrm-5')]))
      expect(seats(assemble([fives, spare(1), spare(2)], guns)).s).toBe(
        'house',
      );
  });

  it('leaves the opening to one gun when the others are missing', () => {
    expect(seats(assemble(table, [laser('a'), laser('b')]))).toEqual({
      a: 'house',
      b: 'spare-1',
    });
  });

  it('draws every gun at the size it has alone, on the support of the bank', () => {
    const sizing = { tonnage: TONNAGE };
    const styles = Array<ModuleStyle>(3).fill('laser.s2');
    const drawn = seatHardware(
      { ...house, saddle: { center: [0, 0, 0], size: [2, 1, 2] } },
      styles,
      MountLevel.Studio,
      sizing,
    );
    const alone = seatHardware(
      spare(1),
      ['laser.s2'],
      MountLevel.Studio,
      sizing,
    );
    const size = (surfaces: (typeof drawn.weapons)[number]) => {
      const { lo, hi } = groupBounds(surfaces, G.Upper);
      return hi.map((v, i) => +(v - lo[i]).toFixed(4));
    };
    expect(drawn.weapons).toHaveLength(3);
    for (const weapon of drawn.weapons)
      expect(size(weapon)).toEqual(size(alone.weapons[0]));
    expect(drawn.supports).toHaveLength(1);
    expect(size(drawn.supports)).toEqual([6, 1, 6]);
  });
});

describe('a weapon split over two locations', () => {
  const cannon: IMiniatureMount = {
    ...gun('x', 'lb-20-x-ac', L.CENTER_TORSO),
    splitSlots: { location: L.RIGHT_TORSO, slots: [2, 3] },
  };
  const housing = seat('housing', 8, { splitWith: L.CENTER_TORSO });

  it('stands where the body shows it and goes with that section', () => {
    const table = [chest, housing];
    expect(assemble(table, [cannon]).at).toEqual({
      x: ['housing', S.RIGHT_TORSO],
    });
    expect(assemble(table, [cannon], [S.RIGHT_TORSO])).toEqual({
      at: {},
      leftOff: [],
    });
  });

  it('stays in its own location without such a seat, and when it is not split', () => {
    const own = { x: ['ct-front', S.CENTER_TORSO] };
    expect(assemble([chest, seat('housing', 8)], [cannon]).at).toEqual(own);
    const { splitSlots: _, ...whole } = cannon;
    expect(assemble([chest, housing], [whole]).at).toEqual(own);
  });
});

describe('a round collar', () => {
  const collar: ISeatSaddle = {
    center: [0, 6, 0],
    size: [4, 1, 4],
    mouth: [1.6, 0.6],
  };
  const errors = (saddle: object) => {
    const found: string[] = [];
    validateSeatGeometry({ ...seat('a', 0), saddle }, 'a', found);
    return found;
  };

  it('stands around the bore with an open mouth', () => {
    expect(errors(collar)).toEqual([]);
    const { supports } = seatHardware(
      { ...seat('a', 0), saddle: collar },
      ['autocannon.s3.r20'],
      MountLevel.Studio,
      { tonnage: TONNAGE },
    );
    const { lo, hi } = groupBounds(supports, G.Upper);
    expect(lo[1]).toBeCloseTo(7.5);
    expect(hi[1]).toBeCloseTo(8.5);
    expect(hi[0] - lo[0]).toBeCloseTo(4, 1);
  });

  it.each([
    { mouth: [2, 0.6] },
    { mouth: [1.6, 1] },
    { mouth: [1.6] },
    { center: [1, 6, 0] },
    { size: [4, 1, 5] },
    { rake: [0.1, 0] },
  ])('is refused as %j', (change) => {
    expect(errors({ ...collar, ...change })).toHaveLength(1);
  });
});
