/**
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  transformByFrame,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { gunExtents } from '@/components/gameplay/miniatureAssets/weaponSize';
import {
  IDENTITY_FRAME,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  ChassisSource,
  HardpointAnchorKind,
  HardpointFacing,
  type ISeatHardpoint,
  type IChassisHardpointTable,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import type * as Rosters from '../gallery/rosters';

import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import {
  atStudioSeats,
  exerciseLoadout,
  movableSeats,
  refineSeats,
  seatPlaces,
} from '../gallery/refine';
import { detailComparison } from '../gallery/registration';
import { readGalleryRoster } from '../gallery/rosters';
import { seatContact } from '../gallery/seats';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

jest.mock('../gallery/rosters', () => {
  const actual = jest.requireActual<typeof Rosters>('../gallery/rosters');
  return {
    ...actual,
    readGalleryRoster: jest.fn(actual.readGalleryRoster),
  };
});

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 75;
const SIZING = { tonnage: TONNAGE };

const moved = (x: number): ISeatHardpoint => ({
  id: 'la-front',
  section: SectionId.LEFT_FOREARM,
  location: L.LEFT_ARM,
  group: MechPartGroup.Upper,
  facing: HardpointFacing.FRONT,
  anchor: {
    kind: HardpointAnchorKind.SEAT,
    seatId: 'la-front',
    rest: { ...IDENTITY_FRAME, origin: [x, 0, 0] },
  },
});
const table = {
  version: 1,
  source: ChassisSource.GALLERY_CANDIDATE,
  configuration: MechConfiguration.BIPED,
  chassisId: 'artist',
  sections: [SectionId.LEFT_FOREARM],
  joints: [],
  hardpoints: [moved(-1)],
} as const;
const sets: IMiniatureMount[][] = ['PPC', 'Medium Laser'].map((name) => [
  { instanceId: name, equipmentId: name, location: L.LEFT_ARM, name },
]);
const xOf = (t: IChassisHardpointTable) =>
  (t.hardpoints[0] as ISeatHardpoint).anchor.rest.origin[0];

/** The seat at another place, scale or both. */
const at = (x: number, scale = 1, id = 'la-front'): ISeatHardpoint => {
  const seat = moved(x);
  return {
    ...seat,
    id,
    anchor: {
      ...seat.anchor,
      seatId: id,
      rest: { ...seat.anchor.rest, scale },
    },
  };
};
const one = (...hardpoints: ISeatHardpoint[]) => ({ ...table, hardpoints });
/** A printed gun whose collar reaches one unit around x = 0. */
const collar = (t: { readonly hardpoints: readonly ISeatHardpoint[] }) =>
  new Map(
    t.hardpoints
      .filter((s) => Math.abs(seatContact(s)[0]) <= 1)
      .map((s) => [s, 'printed gun'] as const),
  );
const xs = (seats: readonly ISeatHardpoint[]) =>
  seats.map((s) => s.anchor.rest.origin[0]);

describe('automatic placement retries', () => {
  it.each(LEVELS)(
    'puts one gun of the table size on the printed collar and leaves a second off on %s',
    (level) => {
      const seat = {
        ...moved(0),
        collarFront: 1,
        barrelFit: { width: 2, height: 1.5, front: 1.2 },
      };
      const guns: IMiniatureMount[] = ['Medium Laser', 'Small Laser'].map(
        (name) => ({
          instanceId: name,
          equipmentId: name,
          location: L.LEFT_ARM,
          name,
        }),
      );
      for (const target of [seat, moved(0)])
        expect(() =>
          seatHardware(target, ['laser.s2', 'laser.s1'], level, SIZING),
        ).toThrow('One gun per connection point: la-front');
      expect(
        assembleCustomMount({
          assetId: 'artist',
          level,
          bodySurfaces: [],
          tonnage: TONNAGE,
          table: one(seat),
          loadout: guns,
        }).placements,
      ).toHaveLength(1);
      const [gun] = seatHardware(seat, ['laser.s2'], level, SIZING).weapons;
      const { lo, hi } = groupBounds(gun, MechPartGroup.Upper);
      const size = gunExtents('laser.s2', level, SIZING);
      expect(hi[0] - lo[0]).toBeCloseTo(size.width, 4);
      expect(hi[2] - lo[2]).toBeCloseTo(size.height, 4);
    },
  );
  it('keeps the size of a moved seat at its new contact', () => {
    const places = seatPlaces(one(at(-1, 0.5)), () => new Map());
    const [found] = places('la-front', [at(-4, 1.25)]);
    expect(found.anchor.rest.scale).toBe(0.5);
    expect(seatContact(found)).toEqual(seatContact(at(-4, 1.25)));
  });
  it('keeps a seat with a printed gun on its collar, and a free one not', () => {
    const paired = seatPlaces(one(at(0)), collar);
    expect(xs(paired('la-front', [at(0.5), at(3)]))).toEqual([
      expect.closeTo(0.5, 9),
    ]);
    const free = seatPlaces(one(at(5)), collar);
    expect(xs(free('la-front', [at(3), at(9)]))).toEqual([3, 9]);
  });
  it('gives the board the studio place first and only places near it', () => {
    const places = seatPlaces(one(at(2.5)), () => new Map(), [at(2)]);
    expect(xs(places('la-front', [at(2.75), at(4)]))).toEqual([2, 2.75]);
    expect(xs(places('la-front', []))).toEqual([2]);
  });
  it('puts the free seats of the board where the studio has them', () => {
    const measured = {
      ...at(-7, 1, 'rt-front'),
      barrelFit: { width: 2, height: 2, front: 1 },
    };
    const studio = [
      at(2),
      { ...at(3, 1, 'la-front-2'), customOnly: true },
      measured,
      at(8, 1, 'ct-front'),
      at(6, 1, 'll-front'),
    ];
    const board = [
      at(6),
      { ...measured, anchor: at(-4, 1, 'rt-front').anchor },
      at(8.5, 1, 'ct-front'),
      at(1, 1, 'll-front'),
    ];
    const seats = atStudioSeats(board, studio, (s) => s.id === 'll-front');
    expect(seats.map((s) => s.id)).toEqual([
      'la-front',
      'la-front-2',
      'rt-front',
      'ct-front',
      'll-front',
    ]);
    // Differing: the studio's. Within the tolerance, measured, or told to
    // stay: the board's own.
    expect(xs(seats)).toEqual([2, 3, -4, 8.5, 1]);
  });
  it('does not move a launcher whose pitch was measured', () => {
    expect(movableSeats(one({ ...moved(0), launcherGrade: 0.5 }))).toEqual([]);
  });
  itWithModels.each(['perseus-p1', 'tundra-wolf-2', 'buccaneer-bcn-3r'])(
    'keeps one set of seats on both levels of %s, its printed guns on their collars',
    async (id) => {
      const {
        jobs: [job],
        recipes,
        directory,
      } = readGalleryJobs([id]);
      const { record } = await prepareBody(job, recipes, directory, false);
      const { studio, board } = record.levels;
      expect(
        detailComparison(
          studio.table.hardpoints,
          board.table.hardpoints,
        ).filter((d) => d.issue),
      ).toEqual([]);
      expect(studio.registrationIssues).toEqual([]);
      expect(board.registrationIssues).toEqual([]);
      expect(record.checks).toMatchObject({
        registration: true,
        sections: true,
      });
    },
    180000,
  );
  // The chest laser takes the length of its longer twin on the left arm.
  itWithModels(
    'keeps the chest laser of the Tenshi on the centre line',
    async () => {
      const {
        jobs: [job],
        recipes,
        directory,
      } = readGalleryJobs(['tenshi-tn-10-o']);
      const { record } = await prepareBody(job, recipes, directory, false);
      const variant = record.variants.find(
        (v) => v.stockId === 'tenshi-tn-10-or',
      )!;
      const roster = await readGalleryRoster(
        variant.stockId,
        MechConfiguration.BIPED,
      );
      for (const level of LEVELS) {
        const { table: seats } = record.levels[level];
        const length: Record<string, number> = {};
        const { placements } = assembleCustomMount(
          {
            assetId: record.modelId,
            level,
            bodySurfaces: [],
            table: seats,
            loadout: roster.loadout,
            tonnage: record.tonnage,
          },
          (seat, ...drawn) => {
            const built = seatHardware(seat, ...drawn);
            const { rest } = seat.anchor;
            if (seat.id === 'ct-front')
              expect(Math.abs(rest.origin[0])).toBeLessThan(0.5);
            const [gun, second] = built.weapons;
            if (gun && !second)
              length[seat.id] = groupBounds(
                transformByFrame(gun, invertFrame({ ...rest, scale: 1 })),
                seat.group,
              ).hi[1];
            return built;
          },
        );
        const styleAt = (id: string) =>
          placements.find((p) => p.hardpointId === id)?.style;
        expect(styleAt('ct-front')).toBe(styleAt('la-front'));
        expect(length['ct-front']).toBeCloseTo(length['la-front'], 2);
        expect(length['ct-front']).toBeGreaterThan(length['ra-front-2'] * 1.5);
        expect(variant[level]).not.toContain('blocked:ct-front[0]');
      }
    },
    180000,
  );
  // The stubs on the right arm are so short that the ridge above the cockpit
  // would cover a chest laser of their length. Without the left arm's twin
  // that must not send the laser aside: it takes the table's length.
  itWithModels(
    'keeps the chest laser of the Tenshi in place when its only twins are too short',
    async () => {
      const actual = jest.requireActual<typeof Rosters>('../gallery/rosters');
      const read = jest.mocked(readGalleryRoster);
      read.mockImplementation(async (...unit) => {
        const roster = await actual.readGalleryRoster(...unit);
        const loadout = roster.loadout.filter((m) => m.location !== L.LEFT_ARM);
        return { ...roster, loadout };
      });
      const {
        jobs: [job],
        recipes,
        directory,
      } = readGalleryJobs(['tenshi-tn-10-o']);
      const { record } = await prepareBody(
        job,
        recipes,
        directory,
        false,
      ).finally(() => read.mockImplementation(actual.readGalleryRoster));
      const variant = record.variants.find(
        (v) => v.stockId === 'tenshi-tn-10-or',
      )!;
      for (const level of LEVELS) {
        const chest = record.levels[level].table.hardpoints.find(
          (s) => s.id === 'ct-front',
        )!;
        expect(Math.abs(chest.anchor.rest.origin[0])).toBeLessThan(0.5);
        expect(chest.coveredLengths).toContain('ra-front-2');
        expect(variant[level]).not.toContain('blocked:ct-front[0]');
      }
    },
    180000,
  );
  it('chooses a better measured patch without moving a blocked gun onto an already good variant', () => {
    const verify = (
      mounts: readonly IMiniatureMount[],
      candidate: IChassisHardpointTable,
    ) => {
      if (xOf(candidate) === -1 && mounts[0].name === 'PPC')
        return ['blocked:la-front[0]', 'twist:la-front@2'];
      if (xOf(candidate) === -2 && mounts[0].name === 'Medium Laser')
        return ['floating:la-front[0]'];
      return [];
    };
    const bad = refineSeats(table, sets, verify, () => [moved(-2)]);
    expect(xOf(bad.table)).toBe(-1);
    expect(bad.issues).toEqual([
      ['blocked:la-front[0]', 'twist:la-front@2'],
      [],
    ]);
    const improved = refineSeats(table, sets, verify, () => [
      moved(-2),
      moved(-3),
      moved(-4),
    ]);
    expect(xOf(improved.table)).toBe(-3);
    expect(improved.issues).toEqual([[], []]);
    expect(xOf(table)).toBe(-1);
    expect(improved.moved).toEqual(['la-front']);
  });
  it('does not run a search on passing hardware or silently accept a missing weapon', () => {
    const next = jest.fn(() => [moved(-2)]);
    expect(refineSeats(table, sets, () => [], next).table).toBe(table);
    expect(
      refineSeats(table, sets, () => ['missing:mount-id'], next).issues[0],
    ).toEqual(['missing:mount-id']);
    expect(next).not.toHaveBeenCalled();
  });
  it('exercises every physical location and real rear-facing head weapons without inventing quad arms', () => {
    const probe = exerciseLoadout(MechConfiguration.QUAD, [
      L.HEAD,
      L.CENTER_TORSO,
    ]);
    expect(
      probe.filter((w) => w.location === L.HEAD).map((w) => w.isRearMounted),
    ).toEqual([false, true]);
    expect(probe.filter((w) => w.location === L.CENTER_TORSO)).toHaveLength(2);
    expect(probe.some((w) => w.location === L.REAR_RIGHT_LEG)).toBe(true);
    expect(probe.some((w) => w.location === L.LEFT_ARM)).toBe(false);
    expect(new Set(probe.map((w) => w.instanceId)).size).toBe(probe.length);
  });
});
