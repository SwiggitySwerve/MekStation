/**
 * What the search does about guns which touch or are blocked: the limit it
 * measures, the group it moves apart, the guns it asks a point for, and two
 * prints from end to end.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { customMountSeats } from '@/components/gameplay/miniatureAssets/seatHardware';
import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  ChassisSource,
  HardpointAnchorKind,
  HardpointFacing,
  type IChassisHardpointTable,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import type { ISeatPoint } from '../mounts/points';

import { findPoints, type IReviewInputs } from '../findGunPoints';
import { chooseLimit, type ISample } from '../gunPoints/crowding';
import { gunShape } from '../gunPoints/gunShape';
import {
  createJudge,
  loadoutGroups,
  noWorse,
  type IOutcome,
} from '../gunPoints/judge';
import { prepareMech, type IMech } from '../gunPoints/mech';
import { clusters, separateTouching, spreadOf } from '../gunPoints/moves';
import { limitsBeside } from '../gunPoints/relief';
import { searchPoints } from '../gunPoints/search';
import { createSpots } from '../gunPoints/spots';
import { createState, REFUSED, type ISearchState } from '../gunPoints/state';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

describe('the limit of two seats', () => {
  const box = (size: number) => ({ width: size, height: size });
  const sample = (a: number, b: number, clash: boolean, stock = true) =>
    ({ a: box(a), b: box(b), clash, stock }) as ISample;

  it('flags no clean stock pair, however many clashes it then misses', () => {
    const limit = chooseLimit(2, 0, [
      sample(3, 3, false),
      sample(2.8, 2.8, true, false),
      sample(2.8, 2.8, true, false),
      sample(4, 4, true),
    ])!;
    expect(limit.width).toBeGreaterThanOrEqual(3);
    expect(limit.width).toBeLessThan(4);
  });

  it('catches the stock clashes before it counts the other pairs', () => {
    const limit = chooseLimit(2, 0, [
      sample(3, 3, true),
      sample(3.5, 3.5, false, false),
      sample(3.6, 3.6, false, false),
    ])!;
    expect(limit.width).toBeLessThan(3);
  });

  it('passes no guns which stay where they are', () => {
    const samples = [sample(3, 3, true), sample(4, 4, true)];
    expect(chooseLimit(2, 0, samples)!.width).toBeLessThan(3);
    const limit = chooseLimit(2, 0, [
      { ...samples[0], held: true },
      samples[1],
    ])!;
    expect(limit.width).toBeGreaterThanOrEqual(3);
  });

  it('takes the larger limit where two tell the pairs as well', () => {
    const limit = chooseLimit(2, 0, [
      sample(2.5, 2.5, false),
      sample(4, 4, true),
    ])!;
    expect(limit).toEqual({ width: 3.99, height: 1.99 });
  });

  it('keeps a positive height between seats side by side', () => {
    const limit = chooseLimit(3, 0, [sample(1, 1, false), sample(4, 4, true)])!;
    expect(limit.height).toBeGreaterThan(0);
  });

  it('gives none where the clash cannot be told from a clean pair', () => {
    expect(
      chooseLimit(2, 0, [sample(3, 3, false), sample(3, 3, true)]),
    ).toBeUndefined();
  });

  it('measures one gun by its own size', () => {
    const limit = chooseLimit(0, 0, [
      { a: box(2), clash: false, stock: true },
      { a: box(3), clash: true, stock: true },
    ])!;
    expect(limit.width).toBeGreaterThanOrEqual(2);
    expect(limit.width).toBeLessThan(3);
  });
});

describe('a group of seats which touch', () => {
  it('is three or more, joined through any of them', () => {
    expect(clusters([['a', 'b'], ['c', 'd'], ['b', 'e'], ['f']])).toEqual([
      ['a', 'b', 'e'],
    ]);
    expect(
      clusters([
        ['a', 'b'],
        ['c', 'd'],
        ['b', 'c'],
      ]),
    ).toEqual([['a', 'b', 'c', 'd']]);
  });

  it('is moved out evenly about its middle', () => {
    const places = [
      [0, 0],
      [2, 0],
      [1, 3],
    ] as const;
    const moves = spreadOf(places, 1.5);
    expect(moves).toEqual([
      [-0.5, -0.5],
      [0.5, -0.5],
      [0, 1],
    ]);
  });
});

describe('a seat which a limit names', () => {
  it('is not moved, for the limit was measured at its place', () => {
    const at = (id: string, crowded?: ISeatHardpoint['crowded']) => ({
      id,
      location: MechLocation.RIGHT_TORSO,
      anchor: { rest: { forward: [0, 1, 0], up: [0, 0, 1] } },
      ...(crowded ? { crowded } : {}),
    });
    const stuck = new Map<string, string>();
    // Seat b is kept and states a limit with a, so neither of them moves.
    const state = {
      stuck,
      seats: [at('a'), at('b', [{ with: 'a', width: 1, height: 1 }])],
      points: [],
      keptSeats: new Set(['b']),
      groups: [{}],
      outcome: () => ({
        issues: { studio: ['collision:a[0]/b[0]'], board: [] },
      }),
      having: () => [{}],
      standing: () => [],
      spots: { face: () => undefined },
      late: () => false,
    } as unknown as ISearchState;
    separateTouching(state);
    expect(stuck.get('a')).toContain('not moved');
  });
});

describe('a gun which should leave its seat', () => {
  const seat = (id: string, x: number): ISeatHardpoint => ({
    id,
    section: SectionId.RIGHT_TORSO,
    location: MechLocation.RIGHT_TORSO,
    facing: HardpointFacing.FRONT,
    group: G.Upper,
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
  });
  const table: IChassisHardpointTable = {
    version: 1,
    chassisId: 'probe',
    source: ChassisSource.GALLERY_CANDIDATE,
    configuration: MechConfiguration.BIPED,
    sections: [SectionId.RIGHT_TORSO],
    joints: [],
    hardpoints: [
      seat('a', 4),
      { ...seat('b', 6), crowded: [{ with: 'a', width: 0.01, height: 0.01 }] },
    ],
  };
  const loadout = ['1', '2'].map((instanceId) => ({
    instanceId,
    equipmentId: 'medium-laser',
    name: 'Medium Laser',
    location: MechLocation.RIGHT_TORSO,
  }));

  const tables = { studio: table, board: table };
  const probe = {
    printId: 'probe',
    tonnage: 50,
    stockId: 'probe-1',
    rows: [{ stockId: 'probe-1', loadout: [] }],
    tables,
    surfaces: { studio: [], board: [] },
    paired: { studio: [], board: [] },
  } as unknown as IMech;

  it('waits for a point, and does not stand in the way of one', () => {
    const judge = createJudge(probe);
    const guns = loadout.map((mount) => ({
      mount,
      style: 'laser.s2' as const,
    }));
    const { placed, open } = judge.arrange(tables, {
      loadout,
      guns,
      variants: ['probe-1'],
    });
    expect(placed.map((p) => p.seatId)).toEqual(['a']);
    expect(open.map((g) => g.mount.instanceId)).toEqual(['2']);
  });

  it('leaves a seat whose gun should go to line up with', () => {
    const judge = createJudge(probe);
    const state = createState(probe, 1);
    const [gun] = loadout.map((mount) => ({
      mount: { ...mount, location: MechLocation.RIGHT_TORSO },
      style: 'laser.s2' as const,
    }));
    const alone: IChassisHardpointTable = {
      ...table,
      hardpoints: [
        {
          ...(table.hardpoints[0] as ISeatHardpoint),
          crowded: [{ width: 0.01, height: 0.01 }],
        },
      ],
    };
    const group = { loadout: [gun.mount], guns: [gun], variants: ['probe-1'] };
    const only = { studio: alone, board: alone };
    expect(judge.arrange(only, group).leaving.map((p) => p.seatId)).toEqual([
      'a',
    ]);
    state.accept([], only, new Map());
    expect(state.standing([group])).toMatchObject([
      { seat: { id: 'a' }, leaving: true },
    ]);
  });

  it('lets a refused spot stop a new place, not a limit of a seat there', () => {
    const [first, second] = table.hardpoints as readonly ISeatHardpoint[];
    // Only a flush lens takes a new muzzle.
    const kept = { ...first, barrelFit: { width: 9, height: 9, front: 1 } };
    const lens = { ...table, hardpoints: [kept, second] };
    const { origin } = kept.anchor.rest;
    const { judge } = createState(
      { ...probe, tables: { studio: lens, board: lens } },
      1,
      [{ origin, location: kept.location, why: 'test' }],
    );
    const stated = { ...kept, existing: true } as ISeatPoint;
    expect(judge.tables([{ ...stated, muzzle: 2 }])).not.toBe(REFUSED);
    expect(
      judge.tables([{ ...stated, moved: { from: origin, why: 'test' } }]),
    ).toBe(REFUSED);
  });

  it('has its limit stated by the neighbor of a seat a person kept', () => {
    const limit = { width: 1, height: 2 };
    const limits = new Map([
      ['a', [limit]],
      ['b', [{ with: 'a', ...limit }]],
    ]);
    expect(limitsBeside(limits, new Set())).toEqual(limits);
    // Alone a kept seat states nothing; a pair is stated from the other side.
    expect(limitsBeside(limits, new Set(['b']))).toEqual(
      new Map([['a', [limit, { with: 'b', ...limit }]]]),
    );
    expect(limitsBeside(limits, new Set(['a', 'b']))).toEqual(new Map());
  });
});

describe('the quick comparison of two judged sets', () => {
  const pair = 'collision:a[0]/b[0]';
  const judged = (second: string, leaving = false): IOutcome => {
    const on = (seatId: string, name: string) =>
      ({ seatId, gun: { mount: { name } } }) as IOutcome['placed'][number];
    const other = on('b', second);
    return {
      placed: [on('a', 'Laser'), ...(leaving ? [] : [other])],
      leaving: leaving ? [other] : [],
      open: [],
      shared: [],
      issues: { studio: [pair], board: [] },
    };
  };

  it('sees another gun on a seat which already had a fault', () => {
    expect(noWorse(judged('Gauss'), judged('Gauss'))).toBe(true);
    expect(noWorse(judged('Gauss'), judged('Gauss', true))).toBe(true);
    expect(noWorse(judged('Gauss'), judged('SRM 6'))).toBe(false);
  });
});

/** Run the finder on a print; its report and the seats it wrote. */
async function find(
  printId: string,
  seconds: number,
  inputs: IReviewInputs = {},
) {
  const out = mkdtempSync(join(tmpdir(), 'gun-relief-test-'));
  try {
    const report = await findPoints(printId, out, seconds, inputs);
    const file = JSON.parse(
      readFileSync(join(out, printId + '.points.json'), 'utf8'),
    ) as { seats: Record<string, unknown>[] };
    return { report, seats: file.seats };
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}

describe('a gun which takes a point searched for others', () => {
  itWithModels(
    'does not sit in the armor there (locust-primitive)',
    async () => {
      const mech = await prepareMech('locust-primitive');
      const { tables } = searchPoints(mech, 600);
      const spots = createSpots(mech);
      const judge = createJudge(mech);
      const sizing = { tonnage: mech.tonnage, chassisId: mech.printId };
      const buried = new Set<string>();
      let measured = 0;
      for (const group of loadoutGroups(mech))
        for (const { seatId, gun } of judge.arrange(tables, group).placed)
          for (const level of LEVELS) {
            const seat = customMountSeats(tables[level]).find(
              (s) => s.id === seatId,
            )!;
            if (!seat.extraPoint) continue;
            const { forward, up, origin } = seat.anchor.rest;
            const face = spots.face(level, { forward, up, angle: 0 })!;
            const [x, depth, z] = face.local(origin);
            const shape = gunShape([gun.style], sizing);
            const { clear } = spots.bearing(
              level,
              face,
              seat,
              shape,
              x,
              depth,
              z,
            );
            measured++;
            if (clear < 0.9)
              buried.add(
                `${seatId} ${gun.style} ${level} ${clear.toFixed(2)} clear`,
              );
          }
      expect(measured).toBeGreaterThan(0);
      expect([...buried]).toEqual([]);
    },
    600_000,
  );
});

describe('two prints', () => {
  itWithModels(
    'a flush lens under a lip only needs its muzzle carried out',
    async () => {
      const { report, seats } = await find('shootist-st-9c', 120);
      expect(report.entriesBefore).toBe(6);
      expect(report.entriesAfter).toBe(0);
      expect(seats.map((s) => s.id).sort()).toEqual(['ra-front', 'rt-front']);
      for (const seat of seats) {
        expect(seat.muzzle).toBeGreaterThan(0);
        expect(seat.moved).toBeUndefined();
        expect(seat.extraPoint).toBeUndefined();
      }
    },
    240_000,
  );

  itWithModels(
    'a seat a person kept is not moved, lengthened or limited',
    async () => {
      const printId = 'shootist-st-9c';
      const mech = await prepareMech(printId);
      const seat = customMountSeats(mech.tables.studio).find(
        (s) => s.id === 'ra-front',
      )!;
      const { id, section, location, facing, group, anchor } = seat;
      const kept = {
        id,
        section,
        location,
        facing,
        group,
        anchor: {
          kind: HardpointAnchorKind.SEAT,
          seatId: id,
          rest: anchor.rest,
        },
        existing: true,
      };
      const keep = mkdtempSync(join(tmpdir(), 'gun-relief-keep-'));
      try {
        writeFileSync(
          join(keep, printId + '.points.json'),
          JSON.stringify({
            body: printId,
            surfaceHash: mech.surfaceHash,
            seats: [kept],
          }),
        );
        const { seats } = await find(printId, 120, { keep });
        expect(seats.find((s) => s.id === 'ra-front')).toEqual(kept);
        expect(seats.find((s) => s.id === 'rt-front')!.muzzle).toBeGreaterThan(
          0,
        );
      } finally {
        rmSync(keep, { recursive: true, force: true });
      }
    },
    300_000,
  );

  itWithModels(
    'a crowded torso sends guns to points of their own',
    async () => {
      const { report, seats } = await find('thunderbolt-primitive', 170);
      expect(report.entriesBefore).toBe(123);
      const collisions = report.unsolved.filter((u) =>
        u.entry.startsWith('collision:'),
      );
      // Moving seats alone leaves over 100; the print's own variant keeps its
      // three lasers in their printed sockets, so not all of them part.
      expect(collisions.length).toBeLessThan(90);
      // The sockets are of the left torso: no other location is held by them.
      const held = report.unsolved.filter((u) =>
        u.reason.includes('printed socket'),
      );
      expect(held.length).toBeGreaterThan(0);
      for (const { entry } of held) expect(entry).toContain('Left Torso');
      expect(seats.some((s) => s.crowded)).toBe(true);
      expect(
        seats.some((s) => s.extraPoint && s.location === 'Left Torso'),
      ).toBe(true);
    },
    300_000,
  );
});
