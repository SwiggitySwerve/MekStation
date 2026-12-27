/**
 * The committed connection points of a body, and the named weapon size check.
 * @spec docs/miniature-weapon-mounts.md
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type {
  IChassisHardpointTable,
  IEmptyCoverSpec,
  ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  MountLevel,
  transformByFrame,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { cabLaserLayout } from '@/components/gameplay/miniatureHierarchy/cabLaserLayout';
import {
  IDENTITY_FRAME,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  ChassisSource,
  HardpointAnchorKind,
  HardpointFacing,
  hardpointTableErrors,
  HEEL_INSET,
  SeatRole,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { PREPARED_HARDPOINTS } from '@/components/gameplay/miniatureHierarchy/preparedHardpointRegistry';
import {
  SectionId,
  sectionTreeForConfiguration,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import { readBodyRecipes } from '../mounts/bodies';
import {
  buildPreparedHardpointTables,
  readBodyCuts,
  readReleasedSurfaces,
  readSeatSections,
} from '../mounts/hardpoints';
import {
  checkPointsSurface,
  mergePoints,
  movedSeats,
  readPointsFile,
  type IPointsFile,
  type ISeatPoint,
} from '../mounts/points';
import { weaponSizeFailures } from '../weaponSizeCheck';

const rest = { ...IDENTITY_FRAME, origin: [4, 2, 30] as const, scale: 2 };
const seat: ISeatHardpoint = {
  id: 'arm',
  section: SectionId.RIGHT_FOREARM,
  location: MechLocation.RIGHT_ARM,
  facing: HardpointFacing.FRONT,
  group: G.Upper,
  barrelFit: { width: 3, height: 3, front: 3 },
  saddle: { center: [-2, 1, 0], size: [0.5, 2, 1.5] },
  anchor: { kind: HardpointAnchorKind.SEAT, seatId: 'arm', rest },
};
const table: IChassisHardpointTable = {
  version: 1,
  chassisId: 'probe',
  source: ChassisSource.GALLERY_CANDIDATE,
  configuration: MechConfiguration.BIPED,
  sections: sectionTreeForConfiguration(MechConfiguration.BIPED).map(
    (node) => node.id,
  ),
  joints: [],
  hardpoints: [seat],
};

/** The seat as a points file writes it, at another origin. */
function point(
  origin: readonly [number, number, number],
  more: Partial<ISeatPoint> = {},
): ISeatPoint {
  const { barrelFit: _, saddle: __, ...plain } = seat;
  return {
    ...plain,
    existing: true,
    anchor: {
      ...plain.anchor,
      kind: HardpointAnchorKind.SEAT,
      seatId: 'arm',
      rest: { ...rest, origin, scale: 1 },
    },
    ...more,
  };
}
const extra: ISeatPoint = {
  ...point([7, 2, 30]),
  id: 'arm-extra-1',
  existing: false,
  anchor: {
    kind: HardpointAnchorKind.SEAT,
    seatId: 'arm-extra-1',
    rest: { ...rest, origin: [7, 2, 30], scale: 1 },
  },
  extraPoint: { width: 9, height: 9, length: 20 },
};
const file = (...seats: ISeatPoint[]): IPointsFile => ({
  body: 'probe',
  surfaceHash: { studio: 'aa', board: 'bb' },
  seats,
});
const why = { from: [4, 2, 30], why: 'centred' };

describe('points file', () => {
  it('fits a split weapon on a moved seat only when the point names its owner', () => {
    const splitWith = MechLocation.RIGHT_TORSO;
    const housing = point([8, 2, 30], { moved: why, splitWith });
    const merged = mergePoints(table, file(housing));
    expect(merged.hardpoints[0].splitWith).toBe(splitWith);
    expect(hardpointTableErrors(merged)).toEqual([]);
    expect(() => mergePoints(table, file({ ...extra, splitWith }))).toThrow(
      /splitWith/,
    );
  });

  it('moves a seat and drops what was measured at the old place', () => {
    const merged = mergePoints(table, file(point([8, 2, 30], { moved: why })));
    const [got] = merged.hardpoints as ISeatHardpoint[];
    expect(got.anchor.rest).toEqual({ ...rest, origin: [8, 2, 30] });
    expect(got.barrelFit).toBeUndefined();
    expect(got.saddle).toBeUndefined();
    expect(got.moved?.was).toEqual(seat);
    expect(movedSeats(merged)).toEqual([
      'probe arm: moved from 4.00, 2.00, 30.00 to 8.00, 2.00, 30.00; dropped barrelFit, saddle; new muzzle',
    ]);
    expect(hardpointTableErrors(merged)).toEqual([]);
  });

  describe('the section of a moved seat', () => {
    const place = [8, 2, 30] as const;
    const onto = (section: unknown, more: Partial<ISeatPoint> = {}) =>
      file(
        point(place, {
          moved: why,
          ...more,
          section: section as SectionId,
        }),
      );

    it('is the one the file states', () => {
      const merged = mergePoints(table, onto(SectionId.RIGHT_UPPER_ARM));
      const [got] = merged.hardpoints;
      expect(got.section).toBe(SectionId.RIGHT_UPPER_ARM);
      expect(got.moved?.was).toEqual(seat);
      expect(movedSeats(merged)).toEqual([
        'probe arm: moved from 4.00, 2.00, 30.00 to 8.00, 2.00, 30.00; from right-forearm to right-upper-arm; dropped barrelFit, saddle; new muzzle',
      ]);
      expect(hardpointTableErrors(merged)).toEqual([]);
    });

    it('stays that of the seat when the file states none', () => {
      const { section: _, ...bare } = point(place, { moved: why });
      for (const omitted of [bare, { ...bare, section: undefined }]) {
        const merged = mergePoints(table, file(omitted));
        expect(merged).toEqual(
          mergePoints(table, file(point(place, { moved: why }))),
        );
        expect(merged.hardpoints[0].section).toBe(SectionId.RIGHT_FOREARM);
        expect(movedSeats(merged)[0]).not.toContain('forearm');
      }
      const { section: __, ...still } = point([4, 2, 30]);
      expect(mergePoints(table, file(still)).hardpoints).toEqual([seat]);
    });

    it('must belong to the location of the seat', () => {
      for (const section of [
        SectionId.RIGHT_TORSO,
        SectionId.RIGHT_SHOULDER,
        SectionId.LEFT_FOREARM,
        'right-wing',
        null,
      ])
        expect(() => mergePoints(table, onto(section))).toThrow(
          `probe seat arm: section ${section} is not one of Right Arm`,
        );
    });

    it('must exist on the body', () => {
      const handless = {
        ...table,
        sections: table.sections.filter((s) => s !== SectionId.RIGHT_HAND),
      };
      expect(
        mergePoints(table, onto(SectionId.RIGHT_HAND)).hardpoints[0].section,
      ).toBe(SectionId.RIGHT_HAND);
      expect(() => mergePoints(handless, onto(SectionId.RIGHT_HAND))).toThrow(
        'probe seat arm: section right-hand is not one of Right Arm',
      );
    });

    it('cannot change without a move', () => {
      const still = point([4, 2, 30], { section: SectionId.RIGHT_UPPER_ARM });
      expect(() => mergePoints(table, file(still))).toThrow(
        'probe seat arm: section differs from the seat of the body',
      );
    });

    it('must be stated by an extra point', () => {
      const { section: _, ...bare } = extra;
      expect(() => mergePoints(table, file(bare))).toThrow(
        'probe seat arm-extra-1: section undefined is not one of Right Arm',
      );
    });
  });

  it('gives a bay a face for small launchers without moving it', () => {
    const { barrelFit: _, saddle: __, ...plain } = seat;
    const bay: ISeatHardpoint = {
      ...plain,
      podFace: { width: 4, height: 3, front: 0.5 },
      emptyCover: { width: 4, height: 3, depth: 1 },
    };
    const center = [0, 0] as const;
    const foot = { center, width: 3, height: 2 };
    const own = { most: 6, center, roll: 0, foot };
    const add = (launcherFace: ISeatPoint['launcherFace'], hardpoint = bay) =>
      mergePoints(
        { ...table, hardpoints: [hardpoint] },
        file(point([4, 2, 30], { launcherFace })),
        MountLevel.Board,
      );
    expect(add(own).hardpoints).toEqual([{ ...bay, launcherFace: own }]);
    expect(movedSeats(add(own))).toEqual([]);
    expect(hardpointTableErrors(add(own))).toEqual([]);
    const refused = [expect.stringContaining('launcherFace needs')];
    const flat = { ...foot, width: 0 };
    expect(hardpointTableErrors(add({ ...own, foot: flat }))).toEqual(refused);
    expect(hardpointTableErrors(add({ ...own, most: 0 }))).toEqual(refused);
    expect(hardpointTableErrors(add(own, plain as ISeatHardpoint))).toEqual(
      refused,
    );
  });

  it('keeps what the file carries for the new place', () => {
    const kept = point([8, 2, 30], { moved: why, saddle: seat.saddle });
    const [got] = mergePoints(table, file(kept)).hardpoints;
    expect(got.saddle).toEqual(seat.saddle);
    expect(got.barrelFit).toBeUndefined();
  });

  it('keeps a bearing block measured for an extra point', () => {
    const supported = { ...extra, saddle: seat.saddle };
    const merged = mergePoints(table, file(supported));
    expect(merged.hardpoints[1].saddle).toEqual(seat.saddle);
    expect(hardpointTableErrors(merged)).toEqual(hardpointTableErrors(table));
  });

  it('splits a prepared twin only when its location gains a second seat', () => {
    const single = {
      slots: [{ style: 'laser.s1' as const, frame: IDENTITY_FRAME }],
    };
    const twin = { style: 'laser.s2' as const, frame: IDENTITY_FRAME };
    const pair = { slots: [twin, twin] };
    const prepared = {
      ...table,
      source: ChassisSource.PREPARED_BODY,
      hardpoints: [
        { ...seat, barrelFit: undefined, weaponLayouts: [single, pair] },
      ],
    };
    const origin = [0, -0.5, 0.25] as const;
    const split = { ...file(extra), splitPairs: { arm: origin } };
    const at = mergePoints(prepared, split).hardpoints[0];
    expect(at.weaponLayouts).toEqual([
      single,
      { slots: [{ ...twin, frame: { ...IDENTITY_FRAME, origin } }] },
    ]);
    expect(
      mergePoints(prepared, file(extra)).hardpoints[0].weaponLayouts,
    ).toEqual([single, pair]);
    expect(() => mergePoints(prepared, { ...split, seats: [] })).toThrow(
      /arm.*extra/,
    );
    expect(() =>
      mergePoints(prepared, {
        ...split,
        seats: [{ ...extra, facing: HardpointFacing.REAR }],
      }),
    ).toThrow(/arm.*extra/);
    expect(() =>
      mergePoints(prepared, { ...split, splitPairs: { absent: origin } }),
    ).toThrow(/absent.*pair/);
    expect(() =>
      mergePoints(prepared, { ...split, splitPairs: { arm: [NaN, 0, 0] } }),
    ).toThrow(/arm.*origin/);
    expect(() =>
      mergePoints(
        {
          ...prepared,
          hardpoints: [
            { ...seat, weaponLayouts: [{ slots: [twin, ...single.slots] }] },
          ],
        },
        split,
      ),
    ).toThrow(/arm.*pair/);
  });

  it('adds extra points beside the seats', () => {
    const merged = mergePoints(table, file(point([4, 2, 30]), extra));
    expect(merged.hardpoints.map((s) => s.id)).toEqual(['arm', 'arm-extra-1']);
    expect(merged.hardpoints[0]).toEqual(seat);
    // The extra point adds no error of its own.
    expect(hardpointTableErrors(merged)).toEqual(hardpointTableErrors(table));
  });

  it.each([
    [
      'a stale from',
      point([8, 2, 30], { moved: { ...why, from: [5, 2, 30] } }),
    ],
    ['no "moved"', point([8, 2, 30])],
    ['an unknown seat', point([4, 2, 30], { id: 'leg' })],
    ['another section', point([4, 2, 30], { section: SectionId.HEAD })],
    ['another barrel', point([4, 2, 30], { barrelFit: undefined, muzzle: 3 })],
    ['an extra with a role', { ...extra, collarFront: 1 }],
    ['an extra which exists', { ...extra, id: 'arm' }],
  ])('refuses %s', (_name, bad) => {
    expect(() => mergePoints(table, file(bad))).toThrow(/probe seat/);
  });

  it('applies only to the surfaces it was measured on, naming the body', () => {
    expect(() =>
      checkPointsSurface(file(), 'probe', { [MountLevel.Board]: 'bb' }),
    ).not.toThrow();
    expect(() =>
      checkPointsSurface(file(point([8, 2, 30], { moved: why })), 'probe', {
        [MountLevel.Board]: 'cc',
      }),
    ).toThrow(/Stale points file for probe.* arm\b/);
    expect(readPointsFile('no-such-body')).toBeUndefined();
  });

  it('is merged into a prepared table only while the body matches', () => {
    const directory = mkdtempSync(join(tmpdir(), 'points-'));
    try {
      const released = readReleasedSurfaces();
      const id = 'wasp-wsp-1l';
      const build = (surface: IPointsFile['surfaceHash']) => {
        writeFileSync(
          join(directory, id + '.json'),
          JSON.stringify({
            body: id,
            surfaceHash: surface,
            seats: [
              {
                ...extra,
                id: 'left-chest-extra-1',
                section: 'left-torso',
                location: 'Left Torso',
              },
            ],
          }),
        );
        return buildPreparedHardpointTables(
          readBodyRecipes(),
          readSeatSections(),
          readBodyCuts(),
          directory,
        );
      };
      const wasp = build(released[id].surface).find((t) => t.chassisId === id)!;
      expect(wasp.hardpoints.map((s) => s.id)).toContain('left-chest-extra-1');
      expect(() => build({ studio: 'aa', board: 'bb' })).toThrow(id);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});

describe('weapon size check', () => {
  const laser = (instanceId: string): IMiniatureMount => ({
    instanceId,
    equipmentId: 'medium-laser',
    name: 'Medium Laser',
    location: MechLocation.RIGHT_ARM,
  });
  const check = (loadout: IMiniatureMount[], hardpoints = [seat]) =>
    weaponSizeFailures({
      variant: 'probe-1',
      table: { ...table, hardpoints },
      loadout,
      tonnage: 55,
    });

  it('passes a variant whose guns each have a point', () => {
    expect(check([laser('a')])).toEqual([]);
  });

  it('names the variant and the gun left off', () => {
    expect(check([laser('a'), laser('b')])).toEqual([
      'probe-1: left off Medium Laser (Right Arm)',
    ]);
  });

  it('names two guns on one point', () => {
    const slot = (x: number) => ({
      style: 'laser.s2' as const,
      frame: { ...IDENTITY_FRAME, origin: [x, 0, 0] as const },
    });
    const shared = {
      ...seat,
      barrelFit: undefined,
      weaponLayouts: [{ slots: [slot(-4), slot(4)] }],
    };
    expect(check([laser('a'), laser('b')], [shared])).toEqual([
      'probe-1: two guns on one point arm: Medium Laser (Right Arm), Medium Laser (Right Arm)',
    ]);
  });
});

/** A points file entry which only moves a seat of a body. */
function movedPoint(
  from: ISeatHardpoint,
  origin: readonly [number, number, number],
  more: Partial<ISeatPoint> = {},
): ISeatPoint {
  const { id, section, location, facing, group, anchor } = from;
  return {
    id,
    section,
    location,
    facing,
    group,
    anchor: { ...anchor, rest: { ...anchor.rest, origin, scale: 1 } },
    moved: { from: anchor.rest.origin, why: 'centred' },
    ...more,
  };
}

/** The probe table with one seat in place of the arm, moved by the file. */
function moveOne(
  from: ISeatHardpoint,
  more: Partial<ISeatPoint> = {},
  on: IChassisHardpointTable = table,
) {
  const [x, y, z] = from.anchor.rest.origin;
  const before = { ...on, hardpoints: [from] };
  const merged = mergePoints(
    before,
    file(movedPoint(from, [x + 0.5, y, z], more)),
  );
  return { before, merged, now: merged.hardpoints[0] as ISeatHardpoint };
}

describe('a seat which keeps its place', () => {
  // The Archer's right torso: the board seat lies a little elsewhere.
  const studio = [4, 1.462, 47.183] as const;
  const board: ISeatHardpoint = {
    ...seat,
    anchor: {
      ...seat.anchor,
      rest: {
        ...rest,
        origin: [4, 1.434, 47.267],
        forward: [0, 0.9995, 0.0316],
        up: [0, -0.0316, 0.9995],
      },
    },
  };
  const at = (level: MountLevel, origins?: ISeatPoint['origins']) =>
    mergePoints(
      { ...table, hardpoints: [board] },
      file(point(studio, { origins })),
      level,
    ).hardpoints;

  it('stays the board seat when the file gives no board origin', () => {
    expect(at(MountLevel.Board)).toEqual([board]);
    expect(at(MountLevel.Board, { studio })).toEqual([board]);
  });

  it('is compared with the board origin the file gives', () => {
    expect(() => at(MountLevel.Board, { board: [4, 1.434, 48] })).toThrow(
      /another place/,
    );
  });

  it('is still compared at studio level', () => {
    expect(() => at(MountLevel.Studio)).toThrow(/another place/);
  });
});

describe('a moved seat', () => {
  const gallery = { ...seat, customOnly: true, saddle: undefined };

  it.each([
    ['wasp-wsp-1l', 'left-chest', 'machine-gun.s1', 20],
    ['wasp-wsp-1l', 'left-chest', 'flamer.s1', 20],
    ['wasp-wsp-1l', 'left-chest', 'missile.mml.s1.r5', 20],
    ['wasp-wsp-1l', 'left-chest', 'laser.er.s2', 20],
    ['panther-alley-cat-1', 'right-forearm', 'laser.s3', 35],
    ['panther-alley-cat-1', 'right-forearm', 'laser.er.s3', 35],
    ['panther-alley-cat-1', 'right-forearm', 'ppc.plasma.s2', 35],
  ] as const)(
    'draws %s %s %s exactly at the frame the file gives',
    (body, id, style, tonnage) => {
      const released = PREPARED_HARDPOINTS.table(body)!;
      const old = released.hardpoints.find(
        (s) => s.id === id,
      ) as ISeatHardpoint;
      const [x, y, z] = old.anchor.rest.origin;
      const now = mergePoints(released, {
        body,
        surfaceHash: {},
        seats: [movedPoint(old, [x + 0.5, y + 0.5, z + 0.5])],
      }).hardpoints.find((s) => s.id === id) as ISeatHardpoint;
      const box = (at: ISeatHardpoint) => {
        const frame = { ...at.anchor.rest, scale: 1 };
        const [gun] = seatHardware(at, [style], MountLevel.Studio, {
          tonnage,
          chassisId: body,
        }).weapons;
        return groupBounds(transformByFrame(gun, invertFrame(frame)), at.group);
      };
      const bare = box({ ...now, weaponLayouts: undefined });
      for (const corner of ['lo', 'hi'] as const)
        box(now)[corner].forEach((v, i) =>
          expect(v).toBeCloseTo(bare[corner][i], 4),
        );
    },
  );

  it('drops single-gun layouts and keeps the pair brackets', () => {
    const slot = (x: number) => ({
      style: 'laser.s2' as const,
      frame: { ...IDENTITY_FRAME, origin: [x, 0, 0] as const },
    });
    const pair = { slots: [slot(-4), slot(4)] };
    const from = {
      ...seat,
      barrelFit: undefined,
      weaponLayouts: [{ slots: [slot(1)] }, pair],
    };
    expect(moveOne(from).now.weaponLayouts).toEqual([pair]);
    const stated = [{ slots: [slot(0.25)] }];
    expect(moveOne(from, { weaponLayouts: stated }).now.weaponLayouts).toEqual(
      stated,
    );
  });

  it('drops a wrist layout together with its barrel', () => {
    const frame = { ...IDENTITY_FRAME, origin: [0, 0, -1] as const };
    const from: ISeatHardpoint = {
      ...gallery,
      weaponLayouts: [{ slots: [{ style: 'laser.s2', frame }] }],
    };
    const { before, merged, now } = moveOne(from);
    expect(hardpointTableErrors(before)).toEqual([]);
    expect(hardpointTableErrors(merged)).toEqual([]);
    expect(now.weaponLayouts).toBeUndefined();
    expect(now.barrelFit).toBeUndefined();
  });

  it('keeps the collar which the quad cab bracket needs', () => {
    const quad: IChassisHardpointTable = {
      ...table,
      configuration: MechConfiguration.QUAD,
      rigid: true,
      sections: sectionTreeForConfiguration(MechConfiguration.QUAD).map(
        (node) => node.id,
      ),
    };
    const cab: ISeatHardpoint = {
      id: 'arm',
      section: SectionId.RIGHT_TORSO,
      location: MechLocation.RIGHT_TORSO,
      facing: HardpointFacing.FRONT,
      group: G.Lower,
      role: SeatRole.PRIMARY,
      customOnly: true,
      collarFront: 1,
      weaponLayouts: [cabLaserLayout(0.5, HEEL_INSET)],
      anchor: {
        ...seat.anchor,
        rest: { ...IDENTITY_FRAME, origin: [4, 2, 30] },
      },
    };
    const { before, merged, now } = moveOne(cab, {}, quad);
    expect(hardpointTableErrors(before)).toEqual([]);
    expect(hardpointTableErrors(merged)).toEqual([]);
    expect(now.collarFront).toBe(1);
  });

  const bay = (cover: Partial<IEmptyCoverSpec> = {}): ISeatHardpoint => ({
    id: 'arm',
    section: SectionId.RIGHT_TORSO,
    location: MechLocation.RIGHT_TORSO,
    facing: HardpointFacing.FRONT,
    group: G.Upper,
    customOnly: true,
    collarFront: 0.65,
    anchor: {
      ...seat.anchor,
      rest: { ...IDENTITY_FRAME, origin: [4, 2, 30] },
    },
    podFace: { width: 2.8, height: 4.9, front: 0.65 },
    emptyCover: { width: 2.8, height: 4.9, depth: 1.09, ...cover },
  });

  it('keeps a printed bay with its cover and lip', () => {
    const from = bay({ retainDoor: true });
    const { before, merged, now } = moveOne(from);
    expect(hardpointTableErrors(before)).toEqual([]);
    expect(hardpointTableErrors(merged)).toEqual([]);
    expect(now.podFace).toEqual(from.podFace);
    expect(now.emptyCover).toEqual(from.emptyCover);
    expect(now.collarFront).toBe(0.65);
    expect(movedSeats(merged)[0]).toContain(
      '; kept podFace, collarFront, emptyCover',
    );
  });

  it('keeps the collar of a bay which is not its lip', () => {
    const { now } = moveOne({ ...bay(), collarFront: 0.5 });
    expect(now.collarFront).toBe(0.5);
  });

  it('takes another bay when the file states one, lip and all', () => {
    const podFace = { width: 2.8, height: 4.9, front: 0.8 };
    const { merged, now } = moveOne(bay({ retainDoor: true }), { podFace });
    expect(now.podFace).toEqual(podFace);
    expect(now.collarFront).toBe(0.8);
    expect(hardpointTableErrors(merged)).toEqual([]);
  });

  it('keeps both racks of a reviewed pair in a moved bay', () => {
    // Two rows of five wells in a tall insert.
    const from: ISeatHardpoint = {
      ...bay(),
      podFace: {
        width: 2.8,
        height: 4.9,
        front: 0.65,
        profile: {
          outline: [
            [-1.5, -2.3],
            [1.3, -2.3],
            [1.3, 2.6],
            [-1.5, 2.6],
          ],
          wells: Array.from({ length: 10 }, (_, i) => ({
            x: i % 2 ? 0.5 : -0.7,
            z: 0.15 + (Math.floor(i / 2) - 2) * 0.9,
            radius: 0.235,
          })),
        },
      },
    };
    const rack = (instanceId: string): IMiniatureMount => ({
      instanceId,
      equipmentId: 'lrm-5',
      name: 'LRM 5',
      location: MechLocation.RIGHT_TORSO,
    });
    const run = (on: IChassisHardpointTable) =>
      assembleCustomMount({
        assetId: 'probe',
        level: 'studio',
        bodySurfaces: [],
        table: on,
        loadout: [rack('a'), rack('b')],
        tonnage: 40,
      });
    const { before, merged } = moveOne(from);
    expect(run(before).leftOff).toEqual([]);
    expect(run(merged).leftOff).toEqual([]);
  });

  it("keeps the artist's length when nothing measures the new place", () => {
    const { merged, now } = moveOne(seat);
    // The barrel front, in body units from the seat origin.
    expect(now.muzzle).toBe(seat.barrelFit!.front * rest.scale);
    expect(movedSeats(merged)[0]).toContain('; dropped barrelFit, saddle');
    expect(movedSeats(merged)[0]).toContain('; new muzzle');
  });

  it('lets a length already on the seat follow', () => {
    const from = { ...seat, barrelFit: undefined, muzzle: 11 };
    const { merged, now } = moveOne(from);
    expect(now.muzzle).toBe(11);
    expect(movedSeats(merged)[0]).toContain('; kept muzzle');
  });

  it('takes the length or the barrel the file states', () => {
    expect(moveOne(seat, { muzzle: 3 }).now.muzzle).toBe(3);
    const fit = { width: 3, height: 3, front: 5 };
    const { now } = moveOne(seat, { barrelFit: fit });
    expect(now.barrelFit).toEqual(fit);
    expect(now.muzzle).toBeUndefined();
  });

  it('leaves behind which lengths were covered at the old place', () => {
    const from = { ...seat, coveredLengths: ['ra-front'] };
    expect(moveOne(from).now.coveredLengths).toBeUndefined();
    const { now } = moveOne(from, { coveredLengths: ['la-front'] });
    expect(now.coveredLengths).toEqual(['la-front']);
  });

  it('leaves behind which lenses suited the old place', () => {
    const from = { ...seat, lensLengths: { 'ra-front': ['laser.s2'] } };
    expect(moveOne(from).now.lensLengths).toBeUndefined();
    const lensLengths = { 'la-front': ['laser.s2'] };
    expect(moveOne(from, { lensLengths }).now.lensLengths).toEqual(lensLengths);
  });

  it('gives no length from an estimated barrel', () => {
    const barrelFit = { ...seat.barrelFit!, estimated: true as const };
    expect(moveOne({ ...seat, barrelFit }).now.muzzle).toBeUndefined();
    // A recorded muzzle and a flush lens are no estimates of a length.
    const recorded = { ...seat, barrelFit, muzzle: 11 };
    expect(moveOne(recorded).now.muzzle).toBe(11);
    const lens = { ...barrelFit, front: 0.5 };
    expect(moveOne({ ...seat, barrelFit: lens }).now.muzzle).toBe(
      0.5 * rest.scale,
    );
  });

  it.each([
    ['no reason', { moved: { from: [4, 2, 30] } as never }],
    ['an empty reason', { moved: { from: [4, 2, 30], why: ' ' } }],
    [
      'the anchor of another seat',
      { anchor: { ...point([4.5, 2, 30]).anchor, seatId: 'leg' } },
    ],
  ])('is refused with %s', (_name, more) => {
    expect(() => moveOne(seat, more)).toThrow(/probe seat arm/);
  });

  it.each([Number.NaN, 0, -2, Number.POSITIVE_INFINITY, '3' as never])(
    'makes an invalid table with a muzzle of %p',
    (muzzle) => {
      expect(hardpointTableErrors(moveOne(seat, { muzzle }).merged)).toEqual([
        'Hardpoint arm: muzzle must be a positive finite number',
      ]);
    },
  );
});
