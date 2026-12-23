/**
 * The committed connection points of a body, and the named weapon size check.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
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

  it('keeps what the file carries for the new place', () => {
    const kept = point([8, 2, 30], { moved: why, saddle: seat.saddle });
    const [got] = mergePoints(table, file(kept)).hardpoints;
    expect(got.saddle).toEqual(seat.saddle);
    expect(got.barrelFit).toBeUndefined();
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

/** A second seat which a limit of the first one names. */
const partner = (origin: readonly [number, number, number]) => ({
  ...seat,
  id: 'arm-2',
  anchor: {
    kind: HardpointAnchorKind.SEAT,
    seatId: 'arm-2',
    rest: { ...rest, origin },
  },
});

describe('a measured limit and a measured muzzle in a points file', () => {
  const limit = [{ with: 'arm-2', width: 2, height: 1 }];
  const stated = [{ ...limit[0], at: [9, 2, 30] }];
  // A face which stands out little: a flush lens.
  const lens = { ...seat, barrelFit: { width: 9, height: 9, front: 3 } };
  const kept = point([4, 2, 30], { crowded: stated, muzzle: 6.5 });
  const board: ISeatHardpoint = {
    ...lens,
    anchor: { ...seat.anchor, rest: { ...rest, origin: [4, 1.9, 30.1] } },
  };

  it.each([MountLevel.Studio, MountLevel.Board, undefined])(
    'reach a seat which keeps its place at %s level',
    (level) => {
      const from = level === MountLevel.Board ? board : lens;
      const [got] = mergePoints(
        { ...table, hardpoints: [from, partner([9, 2, 30])] },
        file(kept),
        level,
      ).hardpoints;
      expect(got).toEqual({ ...from, crowded: limit, muzzle: 6.5 });
    },
  );

  it('are only those of the file on a moved seat', () => {
    const old = { ...seat, crowded: [{ width: 9, height: 9 }] };
    const before = { ...table, hardpoints: [old, partner([9, 2, 30])] };
    const moved = point([8, 2, 30], { moved: why, crowded: stated });
    const [got] = mergePoints(before, file(moved)).hardpoints;
    expect(got.crowded).toEqual(limit);
    const [bare] = mergePoints(
      before,
      file(point([8, 2, 30], { moved: why })),
    ).hardpoints;
    expect(bare.crowded).toBeUndefined();
    const two = { ...table, hardpoints: [seat, partner([9, 2, 30])] };
    const plain = mergePoints(two, file(moved)).hardpoints[0];
    expect(plain.moved?.was.crowded).toBeUndefined();
  });

  it('fails when the partner of a limit has moved away', () => {
    const merge = (origin: readonly [number, number, number]) => () =>
      mergePoints(
        { ...table, hardpoints: [lens, partner(origin)] },
        file(kept),
      );
    expect(merge([9, 2, 30])).not.toThrow();
    expect(merge([9, 2, 34])).toThrow(
      /probe seat arm: its limit with arm-2 was measured with that seat at 9, 2, 30/,
    );
    expect(() =>
      mergePoints(table, file(point([4, 2, 30], { crowded: stated }))),
    ).toThrow(/probe seat arm: its limit with arm-2/);
    expect(() =>
      mergePoints(
        { ...table, hardpoints: [seat, partner([9, 2, 30])] },
        file(point([4, 2, 30], { crowded: limit })),
      ),
    ).toThrow(/probe seat arm: its limit with arm-2 does not say where/);
  });

  it('takes a new muzzle on a flush lens only', () => {
    const merge = (from: ISeatHardpoint, muzzle: number) => () =>
      mergePoints(
        { ...table, hardpoints: [from] },
        file(point([4, 2, 30], { muzzle })),
      );
    const refused = /probe seat arm: only a flush lens takes a new muzzle/;
    const { barrelFit: _, ...bare } = seat;
    // A measured barrel keeps the length of the artist.
    expect(merge(seat, 2)).toThrow(refused);
    expect(merge(bare, 2)).toThrow(refused);
    expect(merge(lens, 6.5)).not.toThrow();
    // It would no longer be a lens.
    expect(merge(lens, 20)).toThrow(refused);
    // A recorded muzzle may be stated as it is.
    expect(merge({ ...bare, muzzle: 5 }, 5)).not.toThrow();
  });

  it('are refused on an extra point', () => {
    expect(() =>
      mergePoints(table, file({ ...extra, crowded: limit })),
    ).toThrow(/probe seat arm-extra-1: an extra point must not carry crowded/);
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
