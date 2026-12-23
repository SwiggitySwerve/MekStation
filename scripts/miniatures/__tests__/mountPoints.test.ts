/**
 * The committed connection points of a body, and the named weapon size check.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type {
  IChassisHardpointTable,
  ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { IDENTITY_FRAME } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  ChassisSource,
  HardpointAnchorKind,
  HardpointFacing,
  hardpointTableErrors,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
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
      'probe arm: moved from 4.00, 2.00, 30.00 to 8.00, 2.00, 30.00',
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
      checkPointsSurface(file(), 'probe', { [MountLevel.Board]: 'cc' }),
    ).toThrow(/Stale points file for probe/);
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
