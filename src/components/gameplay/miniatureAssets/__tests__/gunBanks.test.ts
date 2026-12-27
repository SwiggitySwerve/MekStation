/**
 * Guns that fill one opening together, a weapon split over two locations, and
 * the round collar around a sunken cannon.
 * @spec docs/miniature-weapon-mounts.md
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
  GunSide,
  HardpointAnchorKind,
  HardpointFacing,
  hardpointTableErrors,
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
import { gunBox } from '../weaponSize';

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

const tableFor = (hardpoints: readonly ISeatHardpoint[]) =>
  ({
    version: 1,
    chassisId: 'probe',
    source: ChassisSource.GALLERY_CANDIDATE,
    configuration: MechConfiguration.BIPED,
    sections: [S.CENTER_TORSO, S.RIGHT_TORSO],
    joints: [],
    hardpoints,
  }) as const;

function assemble(
  hardpoints: readonly ISeatHardpoint[],
  loadout: readonly IMiniatureMount[],
  omittedSections: readonly S[] = [],
  level: 'board' | 'studio' = 'board',
) {
  const { placements, leftOff } = assembleCustomMount({
    assetId: 'probe',
    level,
    bodySurfaces: [],
    table: tableFor(hardpoints),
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

  it('keeps loadout order and reserves the first complete bank through refitting', () => {
    const first = seat('first', 0, {
      weaponLayouts: [
        bank('laser.s2', 'laser.s2'),
        bank('laser.s2', 'laser.s2', 'laser.s2'),
      ],
    });
    const result = assemble([first, spare(1)], ['z', 'b', 'a', 'c'].map(laser));
    expect(Object.entries(seats(result))).toEqual([
      ['z', 'first'],
      ['b', 'first'],
      ['a', 'spare-1'],
    ]);
    expect(result.leftOff).toEqual(['c']);
  });

  it('leaves ordinary layouts and rear fallback guns out of bank priority', () => {
    const ordinary = seat('plain', 0, {
      weaponLayouts: [{ slots: bank('laser.s2', 'laser.s2').slots }],
    });
    const other = seat('second', 5);
    expect(
      seats(assemble([ordinary, other], [laser('a'), laser('b')])),
    ).toEqual({ a: 'plain', b: 'second' });
    const rear = { ...laser('rear'), isRearMounted: true };
    expect(
      seats(
        assemble([house, spare(1), spare(2)], [rear, laser('a'), laser('b')]),
      ),
    ).toEqual({ a: 'house', rear: 'spare-1', b: 'spare-2' });
  });

  it('validates the gallery bank and its own support on a primary seat', () => {
    expect(hardpointTableErrors(tableFor([house]))).toEqual([]);
    const valid = bank('laser.s2', 'laser.s2');
    for (const layout of [
      { ...valid, bank: false },
      bank('laser.s2'),
      { ...valid, support: undefined },
      { ...valid, support: { ...support, round: 0 } },
    ]) {
      expect(
        hardpointTableErrors({
          ...tableFor([]),
          hardpoints: [{ ...house, weaponLayouts: [layout] }],
        }),
      ).not.toEqual([]);
    }
    for (const change of [
      { role: SeatRole.ALTERNATE },
      { weaponLayouts: [valid, { slots: bank('laser.s1').slots }] },
    ])
      expect(
        hardpointTableErrors(tableFor([{ ...house, ...change }])),
      ).not.toEqual([]);
  });

  it('uses the moved opening and reserves it even when no spare point exists', () => {
    const moved = {
      ...house,
      moved: {
        was: seat('house', 5),
        from: [5, 2, 40] as const,
        why: 'align with housing',
      },
    };
    const result = assemble([moved], ['a', 'b', 'c', 'd'].map(laser));
    expect(seats(result)).toEqual({ a: 'house', b: 'house', c: 'house' });
    expect(result.leftOff).toEqual(['d']);
  });

  it('requires a distinct place for each gun even on a prepared seat', () => {
    const pair = bank('laser.s2', 'laser.s2');
    const duplicate = { ...pair, slots: [pair.slots[0], pair.slots[0]] };
    const table = tableFor([{ ...house, weaponLayouts: [duplicate] }]);
    expect(
      hardpointTableErrors({
        ...table,
        source: ChassisSource.PREPARED_BODY,
      }).join(),
    ).toMatch(/distinct/);
  });

  it('keeps the ordinary clearance check when a complete bank overlaps', () => {
    const pair = bank('laser.s2', 'laser.s2');
    const tight = {
      ...pair,
      slots: [
        pair.slots[0],
        {
          style: 'laser.s2' as const,
          frame: { ...IDENTITY_FRAME, origin: [0, 0, 0.05] as const },
        },
      ],
    };
    const unsafe = seat('tight', 0, { weaponLayouts: [tight] });
    expect(
      seats(assemble([unsafe, spare(1)], [laser('a'), laser('b')])),
    ).toEqual({ a: 'tight', b: 'spare-1' });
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

  describe.each(['board', 'studio'] as const)(
    'bank priority at %s detail',
    (level) => {
      describe('a tied single before a second bank', () => {
        const plain = seat('first', 0);
        const first = {
          ...plain,
          weaponLayouts: [bank('laser.s2', 'laser.s2')],
        };
        const bay = seat('bay', 14, {
          splitWith: L.RIGHT_ARM,
          weaponLayouts: [bank('autocannon.lb-x.s3.r20', 'laser.er.s2')],
        });
        const split = {
          ...gun('split', 'clan-lb-20-x-ac', L.RIGHT_ARM),
          splitSlots: { location: L.RIGHT_TORSO, slots: [0] },
        };
        const er = gun('er', 'er-medium-laser');
        const standard = laser('standard');
        const fronts = [
          [standard, er, split],
          [er, standard, split],
        ];
        const rear = (id: string, z: number, width = 1.8) => {
          const point = seat(id, 7);
          return seat(id, 7, {
            facing: HardpointFacing.REAR,
            barrelFit: { width, height: width, front: 1 },
            collarFront: 1,
            anchor: {
              ...point.anchor,
              rest: {
                ...point.anchor.rest,
                origin: [7, -4, z],
                forward: [0, -1, 0],
              },
            },
          });
        };
        const aft = (id: string, equipment: string, weight: number) => ({
          ...gun(id, equipment),
          isRearMounted: true,
          weight,
        });

        it('keeps the rear racks apart when the front bank needs a retry', () => {
          const points = [
            first,
            bay,
            rear('base', 35),
            rear('near', 37.27),
            rear('outer', 39.55),
          ];
          expect(hardpointTableErrors(tableFor(points))).toEqual([]);
          for (const front of fronts) {
            const result = assemble(
              points,
              [...front, aft('a', 'srm-6', 3), aft('b', 'srm-6', 3)],
              [],
              level,
            );
            expect(result.leftOff).toEqual([]);
            expect(seats(result)).toEqual({
              standard: 'first',
              er: 'bay',
              split: 'bay',
              a: 'base',
              b: 'outer',
            });
          }
        });

        it('keeps the heavier rear weapon in the larger bore', () => {
          const points = [
            first,
            bay,
            rear('wide', 35, 4),
            rear('narrow', 41, 2),
          ];
          expect(hardpointTableErrors(tableFor(points))).toEqual([]);
          for (const front of fronts) {
            const result = assemble(
              points,
              [
                ...front,
                aft('light', 'medium-laser', 1),
                aft('heavy', 'ac-5', 8),
              ],
              [],
              level,
            );
            expect(result.leftOff).toEqual([]);
            expect(seats(result)).toMatchObject({
              light: 'narrow',
              heavy: 'wide',
            });
          }
        });

        it('keeps the earlier small laser on the only spare point', () => {
          const tiny = seat('tiny', 30, {
            extraPoint: gunBox('laser.s1', { tonnage: TONNAGE }),
          });
          for (const front of fronts) {
            for (const pair of orders([
              gun('a', 'small-laser'),
              gun('b', 'small-laser'),
            ])) {
              const result = assemble(
                [first, bay, tiny],
                [...front, ...pair],
                [],
                level,
              );
              expect(result.leftOff).toEqual([pair[1].instanceId]);
              expect(seats(result)).toEqual({
                standard: 'first',
                er: 'bay',
                split: 'bay',
                [pair[0].instanceId]: 'tiny',
              });
            }
          }
        });

        it('revisits a tie only when it frees a later bank for another gun', () => {
          for (const points of [
            [plain, bay],
            [bay, first],
            [first, bay],
          ]) {
            expect(hardpointTableErrors(tableFor(points))).toEqual([]);
            for (const order of orders([er, standard, split])) {
              const result = assemble(points, order, [], level);
              expect(result.leftOff).toEqual([]);
              expect(seats(result)).toEqual({
                standard: 'first',
                er: 'bay',
                split: 'bay',
              });
            }
          }
          const ample = assemble(
            [first, bay, spare(3)],
            [er, standard, split],
            [],
            level,
          );
          expect(seats(ample)).toEqual({
            er: 'first',
            standard: 'spare-3',
            split: 'bay',
          });
          const blocked = assemble(
            [first, bay],
            [er, standard, { ...split, equipmentId: 'gauss-rifle' }],
            [],
            level,
          );
          expect(seats(blocked)).toEqual({ er: 'first', split: 'bay' });
          expect(blocked.leftOff).toEqual(['standard']);
        });
      });

      it('keeps a split cannon in its only housing when its twin can move', () => {
        const style = 'autocannon.lb-x.s3.r20';
        const bay = seat('bay', 0, {
          splitWith: L.RIGHT_ARM,
          weaponLayouts: [bank(style, 'laser.s2')],
        });
        const extra = {
          ...spare(1),
          extraPoint: gunBox(style, { tonnage: TONNAGE }),
        };
        const whole = gun('whole', 'clan-lb-20-x-ac');
        const split = {
          ...gun('split', whole.equipmentId, L.RIGHT_ARM),
          splitSlots: { location: L.RIGHT_TORSO, slots: [0] },
        };
        const points = [bay, extra];
        expect(hardpointTableErrors(tableFor(points))).toEqual([]);
        for (const companion of [[], [laser('laser')]]) {
          for (const order of orders([whole, split, ...companion])) {
            const result = assemble(points, order, [], level);
            expect(result.leftOff).toEqual([]);
            expect(seats(result)).toEqual({
              whole: 'spare-1',
              split: 'bay',
              ...(companion.length ? { laser: 'bay' } : {}),
            });
          }
        }
        // Without another usable point, loadout order breaks the tie.
        const short = {
          ...extra,
          extraPoint: { ...extra.extraPoint, length: 1 },
        };
        for (const twins of orders([whole, split])) {
          const result = assemble(
            [bay, short],
            [...twins, laser('laser')],
            [],
            level,
          );
          expect(result.leftOff).toEqual([twins[1].instanceId]);
          expect(seats(result)).toEqual({
            [twins[0].instanceId]: 'bay',
            laser: 'bay',
          });
        }
      });

      it('leaves laser-sized spares for the smaller guns when a VSP needs the opening', () => {
        const opening = seat('house', 0, {
          weaponLayouts: [bank('laser.s2', 'laser.s2')],
        });
        const extras = [1, 2].map((i) => ({
          ...spare(i),
          extraPoint: gunBox('laser.s2', { tonnage: TONNAGE }),
        }));
        const vsp = gun('v', 'medium-variable-speed-pulse-laser');
        for (const guns of orders([vsp, laser('a'), laser('b')])) {
          const result = assemble([opening, ...extras], guns, [], level);
          expect(result.leftOff).toEqual([]);
          expect(seats(result).v).toBe('house');
        }
      });

      it('distinguishes ATM and MML racks with the same rating', () => {
        const opening = seat('house', 0, {
          weaponLayouts: [bank('missile.mml.s2.r9', 'laser.er.s2')],
        });
        const load = [
          gun('m', 'mml-9'),
          gun('e', 'er-medium-laser'),
          gun('x', 'atm-9'),
        ];
        for (const guns of orders(load)) {
          const result = assemble(
            [opening, spare(1), spare(2)],
            guns,
            [],
            level,
          );
          expect(seats(result).x).toBe('house');
          expect(result.leftOff).toEqual([]);
        }
      });

      it('keeps the earlier standard or ER twin when no bank is complete', () => {
        for (const guns of orders([laser('a'), gun('e', 'er-medium-laser')])) {
          expect(seats(assemble(table, guns, [], level))).toEqual({
            [guns[0].instanceId]: 'house',
            [guns[1].instanceId]: 'spare-1',
          });
        }
      });

      it('refits tied guns when only the standard fits the spare', () => {
        const short = {
          ...spare(1),
          extraPoint: gunBox('laser.s2', { tonnage: TONNAGE }),
        };
        for (const guns of orders([laser('a'), gun('e', 'er-medium-laser')])) {
          const result = assemble([house, short], guns, [], level);
          expect(result.leftOff).toEqual([]);
          expect(seats(result)).toEqual({ a: 'spare-1', e: 'house' });
        }
      });

      it.each([
        ['medium-laser', 'lrm-5', 'laser.s2', 'missile.lrm.s1.r5'],
        ['ppc', 'lrm-10', 'ppc.s2', 'missile.lrm.s2.r10'],
      ] as const)(
        'gives the ER %s the opening when a rack beats only its standard twin',
        (standard, rackId, style, rackStyle) => {
          const guns = [
            gun('a', standard),
            gun('e', 'er-' + standard),
            gun('r', rackId),
          ];
          const extras = [style, rackStyle].map((key, i) => ({
            ...spare(i + 1),
            extraPoint: gunBox(key, { tonnage: TONNAGE }),
          }));
          for (const order of orders(guns)) {
            for (const points of [table, [house, ...extras]]) {
              const result = assemble(points, order, [], level);
              expect(result.leftOff).toEqual([]);
              expect(seats(result).e).toBe('house');
            }
          }
        },
      );
    },
  );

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

  it.each(['board', 'studio'] as const)(
    'only swaps bores when both guns can move at %s detail',
    (level) => {
      const large = seat('large', 8, {
        splitWith: L.RIGHT_ARM,
        barrelFit: { width: 4, height: 4, front: 4 },
      });
      const small = seat('small', 4, {
        barrelFit: { width: 2, height: 2, front: 4 },
      });
      const bores = [large, small];
      expect(hardpointTableErrors(tableFor(bores))).toEqual([]);
      const split = { ...cannon, location: L.RIGHT_ARM, weight: 14 };
      const heavier = { ...gun('g', 'gauss-rifle'), weight: 15 };
      for (const guns of [
        [split, heavier],
        [heavier, split],
      ]) {
        expect(seats(assemble(bores, guns, [], level))).toEqual({
          x: 'large',
          g: 'small',
        });
      }
      const ordinary = { ...gun('x', 'lb-20-x-ac'), weight: 14 };
      expect(seats(assemble(bores, [ordinary, heavier], [], level))).toEqual({
        x: 'small',
        g: 'large',
      });
    },
  );

  it('stands where the body shows it and goes with that section', () => {
    const table = [chest, seat('other', 4), housing];
    Object.freeze(cannon);
    expect(assemble(table, [cannon]).at).toEqual({
      x: ['housing', S.RIGHT_TORSO],
    });
    expect(cannon.location).toBe(L.CENTER_TORSO);
    expect(assemble(table, [cannon], [S.RIGHT_TORSO])).toEqual({
      at: {},
      leftOff: [],
    });
  });

  it('keeps a split cannon in a moved housing alongside a smaller bank', () => {
    const moved = {
      ...housing,
      moved: {
        was: seat('housing', 3),
        from: [3, 2, 40] as const,
        why: 'align bore',
      },
      weaponLayouts: [bank('laser.s2', 'laser.s2')],
    };
    const table = [chest, moved, spare(1), spare(2)];
    const guns = [laser('a'), cannon, laser('b')];
    expect(seats(assemble(table, guns))).toEqual({
      x: 'housing',
      a: 'spare-1',
      b: 'spare-2',
    });
    expect(assemble(table, guns, [S.RIGHT_TORSO])).toEqual({
      at: {},
      leftOff: [],
    });
  });

  it('requires real slots at the second location and a matching facing', () => {
    for (const mount of [
      { ...cannon, splitSlots: { location: L.LEFT_TORSO, slots: [2] } },
      { ...cannon, splitSlots: { location: L.RIGHT_TORSO, slots: [] } },
      { ...cannon, isRearMounted: true },
    ])
      expect(seats(assemble([chest, housing], [mount]))).toEqual({
        x: 'ct-front',
      });
  });

  it('rejects an unknown or identical owner and a non-primary housing', () => {
    expect(hardpointTableErrors(tableFor([housing]))).toEqual([]);
    for (const change of [
      { splitWith: 'nowhere' },
      { splitWith: L.RIGHT_TORSO },
      { role: SeatRole.ALTERNATE },
    ])
      expect(
        hardpointTableErrors({
          ...tableFor([]),
          hardpoints: [{ ...housing, ...change }],
        }).join(),
      ).toMatch(/splitWith/);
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

  it('allows a collar on a straight extra point while keeping side posts square', () => {
    const point = { ...spare(1), saddle: collar };
    expect(hardpointTableErrors(tableFor([point]))).toEqual([]);
    const side = { ...point, extraPoint: { ...HUGE, side: GunSide.Bottom } };
    expect(hardpointTableErrors(tableFor([side])).join()).toMatch(/saddle/);
  });

  it('keeps a thin collar inside its own rim and depth', () => {
    const thin: ISeatSaddle = {
      center: [0, 0, 0],
      size: [0.2, 0.08, 0.2],
      mouth: [0.09, 0.04],
    };
    expect(errors(thin)).toEqual([]);
    const { supports } = seatHardware(
      { ...seat('a', 0), saddle: thin },
      ['laser.s2'],
      MountLevel.Board,
      { tonnage: TONNAGE },
    );
    const { lo, hi } = groupBounds(supports, G.Upper);
    expect(lo[1]).toBeCloseTo(1.96);
    expect(hi[1]).toBeCloseTo(2.04);
    const { positions } = supports[0];
    const rim: number[] = [];
    for (let i = 0; i < positions.length; i += 3)
      if (Math.abs(positions[i + 1] - 2.04) < 1e-5)
        rim.push(Math.hypot(positions[i], positions[i + 2] - 40));
    expect(Math.min(...rim)).toBeCloseTo(0.09, 5);
    expect(Math.max(...rim)).toBeLessThan(0.1);
  });

  it('stands around the bore with an open mouth', () => {
    expect(errors(collar)).toEqual([]);
    const { supports } = seatHardware(
      { ...seat('a', 0), saddle: collar, supportMaterial: M.Armor },
      ['autocannon.s3.r20'],
      MountLevel.Studio,
      { tonnage: TONNAGE },
    );
    const { lo, hi } = groupBounds(supports, G.Upper);
    expect(supports.map((s) => s.material)).toEqual([M.Armor]);
    const { positions } = supports[0];
    const radii = (y: number) =>
      Array.from({ length: positions.length / 3 }, (_, i) => 3 * i)
        .filter((i) => Math.abs(positions[i + 1] - y) < 1e-5)
        .map((i) => Math.hypot(positions[i], positions[i + 2] - 40));
    expect(Math.min(...radii(8.5))).toBeCloseTo(1.6);
    expect(Math.max(...radii(7.9))).toBeCloseTo(1.6);
    expect(lo[1]).toBeCloseTo(7.5);
    expect(hi[1]).toBeCloseTo(8.5);
    expect(hi[0] - lo[0]).toBeCloseTo(4, 1);
  });

  it.each([
    { mouth: [2, 0.6] },
    { mouth: [1.6, 1] },
    { mouth: [1.6] },
    { mouth: [0, 0.5] },
    { mouth: [1, NaN] },
    { mouth: [1, 0], center: [0, 0, 0] },
    { center: [1, 6, 0] },
    { size: [4, 1, 5] },
    { rake: [0.1, 0] },
  ])('is refused as %j', (change) => {
    expect(errors({ ...collar, ...change })).toHaveLength(1);
  });
});
