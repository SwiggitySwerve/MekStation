/**
 * Which gun leaves a crowded seat for an extra connection point.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import type {
  IChassisHardpointTable,
  ICrowding,
  ISeatHardpoint,
} from '../../miniatureHierarchy/hardpoints';
import type { IMiniatureMount } from '../../miniatureWorkshop/loadout/types';
import type { ISeatRequest } from '../extraPointFit';
import type { ModuleStyle } from '../weapons';

import {
  ChassisSource,
  HardpointAnchorKind,
  HardpointFacing,
  hardpointTableErrors,
  SeatRole,
} from '../../miniatureHierarchy/hardpoints';
import { SectionId } from '../../miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '../../tabletop/mechKitParts';
import { assembleCustomMount } from '../assembleCustomMount';
import { isCrowded, relieve } from '../crowdedSeats';
import { MountLevel } from '../weaponGeometry';
import { gunBox, gunExtents } from '../weaponSize';

// A medium mech: its medium laser is 1.9% taller on the map model.
const TONNAGE = 40;
const sizing = { tonnage: TONNAGE };
const { FRONT } = HardpointFacing;

function seat(
  id: string,
  x: number,
  more: Partial<ISeatHardpoint> = {},
): ISeatHardpoint {
  return {
    id,
    section: SectionId.RIGHT_FOREARM,
    location: MechLocation.RIGHT_ARM,
    facing: FRONT,
    group: G.Upper,
    role: SeatRole.PRIMARY,
    anchor: {
      kind: HardpointAnchorKind.SEAT,
      seatId: id,
      rest: {
        origin: [x, 2, 28],
        forward: [0, 1, 0],
        up: [0, 0, 1],
        scale: 1,
      },
    },
    ...more,
  };
}

const HUGE = { width: 100, height: 100, length: 100 };
const extra = (
  id: string,
  x: number,
  room = HUGE,
  more: Partial<ISeatHardpoint> = {},
): ISeatHardpoint => seat(id, x, { extraPoint: room, ...more });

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

const size = (style: ModuleStyle, level = MountLevel.Studio) =>
  gunExtents(style, level, sizing);
const LASER = size('laser.s2');
const CANNON = size('autocannon.s3.r20');

/** Passed by any two guns. */
const ANY = { width: 0.01, height: 0.01 };
/** Passed by a cannon beside a laser and by two cannons, not by two lasers. */
const BIG = { width: LASER.width * 1.05, height: LASER.height * 1.05 };

const crowded = (
  id: string,
  x: number,
  ...limits: readonly ICrowding[]
): ISeatHardpoint => seat(id, x, { crowded: limits });

const tableOf = (
  hardpoints: readonly ISeatHardpoint[],
): IChassisHardpointTable => ({
  version: 1,
  chassisId: 'probe',
  source: ChassisSource.PREPARED_BODY,
  configuration: MechConfiguration.BIPED,
  sections: [SectionId.RIGHT_UPPER_ARM, SectionId.RIGHT_FOREARM],
  joints: [],
  hardpoints,
});

function build(
  hardpoints: readonly ISeatHardpoint[],
  loadout: readonly IMiniatureMount[],
  level: 'board' | 'studio' = 'studio',
  omittedSections?: readonly SectionId[],
) {
  return assembleCustomMount({
    assetId: 'probe',
    level,
    bodySurfaces: [],
    table: tableOf(hardpoints),
    loadout,
    tonnage: TONNAGE,
    omittedSections,
  });
}

const where = (result: ReturnType<typeof build>) =>
  Object.fromEntries(
    result.placements.map((p) => [p.instanceId, p.hardpointId]),
  );

const orders = <T>(list: readonly T[]): T[][] =>
  list.length < 2
    ? [[...list]]
    : list.flatMap((first, i) =>
        orders([...list.slice(0, i), ...list.slice(i + 1)]).map((rest) => [
          first,
          ...rest,
        ]),
      );

const a = seat('a', 12);
const b = crowded('b', 14, { with: 'a', ...BIG });
const point = extra('a-extra-1', 18);

describe('the limit of two seats', () => {
  it('is passed only when both the width and the height pass it', () => {
    const box = { width: 2, height: 2 };
    expect(isCrowded({ width: 1.9, height: 1.9 }, box, box)).toBe(true);
    expect(isCrowded({ width: 2.1, height: 1.9 }, box, box)).toBe(false);
    expect(isCrowded({ width: 1.9, height: 2.1 }, box, box)).toBe(false);
  });

  it('takes the mean of two guns, and one gun by itself', () => {
    const limit = { width: 2, height: 2 };
    const small = { width: 1, height: 1 };
    const large = { width: 4, height: 4 };
    expect(isCrowded(limit, small, large)).toBe(true);
    expect(isCrowded(limit, small)).toBe(false);
    expect(isCrowded(limit, large)).toBe(true);
  });
});

describe('a crowded seat', () => {
  it('sends the second large gun to the free extra point', () => {
    const result = build([a, b, point], [cannon('1'), cannon('2')]);
    expect(where(result)).toEqual({ 1: 'a', 2: 'a-extra-1' });
    expect(result.crowdedOut).toBeUndefined();
  });

  it('keeps two small guns where they are', () => {
    const result = build([a, b, point], [laser('1'), laser('2')]);
    expect(where(result)).toEqual({ 1: 'a', 2: 'b' });
  });

  it('lets the small gun leave, whatever the order of the loadout', () => {
    for (const loadout of orders([laser('s'), cannon('big')])) {
      const at = where(build([a, b, point], loadout));
      expect(at.s).toBe('a-extra-1');
      // The big one stays on the ordinary seat it had.
      expect(at.big).toBe(loadout[0].instanceId === 'big' ? 'a' : 'b');
    }
  });

  it('empties the same seat whatever the order of the table', () => {
    const loadout = [cannon('1'), cannon('2')];
    for (const seats of orders([a, b, point])) {
      const held = build(seats, loadout).placements.map((p) => p.hardpointId);
      expect(held.sort()).toEqual(['a', 'a-extra-1']);
    }
  });

  const triple = [
    seat('a', 12),
    crowded('b', 14, { with: 'a', ...ANY }),
    crowded('c', 16, { with: 'a', ...ANY }, { with: 'b', ...ANY }),
  ];
  const three = [cannon('big'), mount('mid', 'large-laser', 'Large Laser', 5)];
  three.push(laser('small'));

  it('keeps one of three and parts two, in every order', () => {
    const seats = [...triple, extra('a-extra-1', 18), extra('a-extra-2', 20)];
    for (const loadout of orders(three)) {
      const { big, mid, small } = where(build(seats, loadout));
      expect(['a', 'b', 'c']).toContain(big);
      expect([mid, small]).toEqual(['a-extra-1', 'a-extra-2']);
    }
  });

  it('parts one with one extra point and names the gun which stays', () => {
    const result = build([...triple, extra('a-extra-1', 18)], three);
    expect(where(result)).toEqual({ big: 'a', mid: 'a-extra-1', small: 'c' });
    expect(result.leftOff).toEqual([]);
    expect(result.crowdedOut).toEqual(['small']);
  });

  it('leaves the guns where they were when no extra point holds one', () => {
    const tiny = { width: 0.1, height: 0.1, length: 0.1 };
    const seats = [...triple, extra('a-extra-1', 18, tiny)];
    const plain = seats.map(({ crowded: _, ...s }) => s);
    for (const loadout of orders(three)) {
      const result = build(seats, loadout);
      expect(where(result)).toEqual(where(build(plain, loadout)));
      expect(result.surfaces).toEqual(build(plain, loadout).surfaces);
      expect(result.crowdedOut).toEqual(
        loadout.map((m) => m.instanceId).filter((id) => id !== 'big'),
      );
    }
  });

  it('chooses alike at both levels between the sizes of two models', () => {
    const board = size('laser.s2', MountLevel.Board);
    expect(board.height).toBeGreaterThan(LASER.height);
    const between = {
      with: 'a',
      width: 0.01,
      height: (LASER.height + board.height) / 2,
    };
    const seats = [a, crowded('b', 14, between), point];
    for (const level of ['studio', 'board'] as const)
      expect(where(build(seats, [laser('1'), laser('2')], level))).toEqual({
        1: 'a',
        2: 'b',
      });
  });

  it('gives a gun without a seat the point first, then parts no more', () => {
    const loadout = [cannon('1'), cannon('2'), cannon('3')];
    const result = build([a, b, point], loadout);
    expect(where(result)).toEqual({ 1: 'a', 2: 'b', 3: 'a-extra-1' });
    expect(result.leftOff).toEqual([]);
    expect(result.crowdedOut).toEqual(['2']);
  });

  it('leaves the larger of two tied bores to the heavier gun', () => {
    const bore = (width: number) => ({
      barrelFit: { width, height: width, front: 3 },
    });
    const seats = [
      seat('small', 12, bore(2)),
      seat('large', 14, {
        ...bore(3),
        crowded: [{ with: 'small', ...ANY }],
      }),
      point,
    ];
    const ac5 = mount('ac5', 'ac-5', 'AC/5', 8);
    for (const loadout of orders([laser('ml'), ac5]))
      expect(where(build(seats, loadout))).toEqual({
        ac5: 'large',
        ml: 'a-extra-1',
      });
  });

  it('reads the limit of the place a moved seat stands at', () => {
    const was = seat('b', 30);
    const moved = crowded('b', 14, { with: 'a', ...BIG });
    const seats = [
      a,
      { ...moved, moved: { from: [30, 2, 28] as const, why: 'centred', was } },
      point,
    ];
    expect(where(build(seats, [cannon('1'), cannon('2')]))).toEqual({
      1: 'a',
      2: 'a-extra-1',
    });
  });

  it('sends a gun away which alone is larger than the seat takes', () => {
    const seats = [crowded('a', 12, BIG), point];
    expect(where(build(seats, [cannon('1')]))).toEqual({ 1: 'a-extra-1' });
    expect(where(build(seats, [laser('1')]))).toEqual({ 1: 'a' });
  });

  it('loses the gun with the section of its point and moves no other', () => {
    const away = extra('a-extra-1', 18, HUGE, {
      section: SectionId.RIGHT_UPPER_ARM,
    });
    const loadout = [cannon('1'), cannon('2')];
    expect(where(build([a, b, away], loadout))).toEqual({
      1: 'a',
      2: 'a-extra-1',
    });
    // The forearm goes with its arm, so only the gun on the point is left.
    const forearm = build([a, b, away], loadout, 'studio', [
      SectionId.RIGHT_FOREARM,
    ]);
    expect(where(forearm)).toEqual({ 2: 'a-extra-1' });
  });
});

describe('a shared bracket beside a crowded seat', () => {
  const request = (
    id: string,
    style: ModuleStyle,
    extras: readonly ISeatHardpoint[],
  ): ISeatRequest => ({
    mount: laser(id),
    style,
    ranked: [],
    fallback: false,
    aft: [],
    extras,
    seat: a,
  });

  it('is neither split nor measured against', () => {
    const pair = [
      request('1', 'autocannon.s3.r20', [point]),
      request('2', 'autocannon.s3.r20', [point]),
      request('3', 'autocannon.s3.r20', [point]),
    ];
    const at = new Map([
      [pair[0], a],
      [pair[1], a],
      [pair[2], b],
    ]);
    const limits = new Map([['b', [{ with: 'a', ...ANY }]]]);
    expect(relieve(pair, at, sizing, limits)).toEqual([]);
    expect([...at.values()].map((s) => s.id)).toEqual(['a', 'a', 'b']);
  });
});

describe('a table without limits', () => {
  // Recorded from the assembler as it was before limits existed.
  const seats = [
    seat('first', 12),
    seat('second', 14),
    extra('first-extra-1', 18),
  ];

  it('keeps the order of the loadout on the seats', () => {
    const loadout = [laser('s'), cannon('big'), laser('t')];
    const result = build(seats, loadout);
    expect(where(result)).toEqual({
      s: 'first',
      big: 'second',
      t: 'first-extra-1',
    });
    expect(Object.keys(result)).not.toContain('crowdedOut');
  });
});

describe('a table with limits', () => {
  const errors = (...seats: ISeatHardpoint[]) =>
    hardpointTableErrors(tableOf(seats)).filter((e) => e.includes('crowded'));
  const limit = { with: 'a', ...BIG };

  it('is valid with a limit of two seats and one of a gun alone', () => {
    expect(errors(a, crowded('b', 14, limit, BIG), point)).toEqual([]);
  });

  it.each([
    ['an empty list', [a, seat('b', 14, { crowded: [] })]],
    ['no width', [a, crowded('b', 14, { ...limit, width: 0 })]],
    ['an endless height', [a, crowded('b', 14, { ...limit, height: 1 / 0 })]],
    [
      'an unknown key',
      [a, crowded('b', 14, { ...limit, deep: 1 } as ICrowding)],
    ],
    ['an unknown seat', [a, crowded('b', 14, { ...limit, with: 'z' })]],
    ['the seat itself', [a, crowded('b', 14, { ...limit, with: 'b' })]],
    ['an extra point', [point, crowded('b', 14, { ...limit, with: point.id })]],
    [
      'a seat of another location',
      [
        seat('a', 12, {
          location: MechLocation.RIGHT_TORSO,
          section: SectionId.RIGHT_TORSO,
        }),
        crowded('b', 14, limit),
      ],
    ],
    ['the same pair twice', [a, crowded('b', 14, limit, limit)]],
    [
      'the same pair from both sides',
      [crowded('a', 12, { ...limit, with: 'b' }), crowded('b', 14, limit)],
    ],
    ['two limits of one gun alone', [crowded('b', 14, BIG, ANY)]],
    ['a limit on an extra point', [extra('b', 14, HUGE, { crowded: [BIG] })]],
  ])('refuses %s', (_, seats) => {
    expect(errors(...seats).length).toBeGreaterThan(0);
  });
});

describe('the sizes of the probe guns', () => {
  it('differ enough for these cases', () => {
    expect(CANNON.width).toBeGreaterThan(LASER.width * 1.15);
    expect(CANNON.height).toBeGreaterThan(LASER.height * 1.15);
    expect(gunBox('laser.s2', sizing).width).toBeLessThan(HUGE.width);
  });
});
