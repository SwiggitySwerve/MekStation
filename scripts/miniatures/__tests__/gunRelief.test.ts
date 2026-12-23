/**
 * What the search does about guns which touch or are blocked: the limit it
 * measures, the group it moves apart, the guns it asks a point for, and two
 * prints from end to end.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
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

import type { IMech } from '../gunPoints/mech';

import { findPoints } from '../findGunPoints';
import { chooseLimit, type ISample } from '../gunPoints/crowding';
import { createJudge } from '../gunPoints/judge';
import { clusters, spreadOf } from '../gunPoints/moves';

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

  it('waits for a point, and does not stand in the way of one', () => {
    const tables = { studio: table, board: table };
    const judge = createJudge({
      printId: 'probe',
      tonnage: 50,
      stockId: 'probe-1',
      rows: [{ stockId: 'probe-1', loadout: [] }],
      tables,
      surfaces: { studio: [], board: [] },
      paired: { studio: [], board: [] },
    } as unknown as IMech);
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
});

/** Run the finder on a print; its report and the seats it wrote. */
async function find(printId: string, seconds: number) {
  const out = mkdtempSync(join(tmpdir(), 'gun-relief-test-'));
  try {
    const report = await findPoints(printId, out, seconds);
    const file = JSON.parse(
      readFileSync(join(out, printId + '.points.json'), 'utf8'),
    ) as { seats: Record<string, unknown>[] };
    return { report, seats: file.seats };
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}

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
      expect(seats.some((s) => s.crowded)).toBe(true);
      expect(
        seats.some((s) => s.extraPoint && s.location === 'Left Torso'),
      ).toBe(true);
    },
    300_000,
  );
});
