/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { fittedBarrelSize } from '@/components/gameplay/miniatureAssets/fitBarrel';
import {
  LEVELS,
  MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  ChassisSource,
  HardpointAnchorKind,
  HardpointFacing,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import { raisedHousingChanges } from '../gallery/gunCluster';
import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { exerciseLoadout, type GalleryTable } from '../gallery/refine';
import { HEEL_INSET } from '../gallery/seats';
import { createGalleryVerifier } from '../gallery/verify';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const AC5 = ['AC/5', 'ac-5', 8] as const;
const AC2 = ['AC/2', 'ac-2', 6] as const;
const LBX = ['LB 2-X AC', 'lb-2-x-ac', 6] as const;
const LARGE = ['Large Laser', 'large-laser', 5] as const;
const MEDIUM = ['Medium Laser', 'medium-laser', 1] as const;
const GAUSS = ['Gauss Rifle', 'gauss-rifle', 15] as const;
const LRM = ['LRM 10', 'lrm-10', 5] as const;

function guns(
  location: L,
  ...weapons: readonly (readonly [string, string, number])[]
): IMiniatureMount[] {
  return weapons.map(([name, equipmentId, weight]) => ({
    instanceId: location + ':' + equipmentId,
    name,
    equipmentId,
    location,
    weight,
  }));
}

const collisions = (
  table: GalleryTable,
  level: MountLevel,
  loadout: readonly IMiniatureMount[],
) =>
  createGalleryVerifier([], table, level)
    .checkLoadout(loadout)
    .filter((issue) => issue.startsWith('collision:'));

const seated = (
  table: GalleryTable,
  level: MountLevel,
  loadout: readonly IMiniatureMount[],
) =>
  assembleCustomMount({
    assetId: table.chassisId,
    level,
    table,
    bodySurfaces: [],
    loadout,
  }).placements.map((p) => [p.hardpointId, p.style]);

// Two parallel bores on a tilted arm. `high` sits just above `low`, close
// enough that a generated gun's raised sight reaches the gun over it.
const frame = {
  origin: [-13, 8, 32],
  scale: 1.6,
  forward: [0, 0.8, 0.6],
  up: [0, -0.6, 0.8],
} as const;
function bore(id: string, size: number, raise: number): ISeatHardpoint {
  return {
    id,
    group: G.Upper,
    location: L.RIGHT_ARM,
    section: SectionId.RIGHT_FOREARM,
    facing: HardpointFacing.FRONT,
    anchor: {
      kind: HardpointAnchorKind.SEAT,
      seatId: id,
      rest: { ...frame, origin: applyFrame(frame, [0, 0, raise]) },
    },
    barrelFit: { width: size, height: size, front: HEEL_INSET + 1 },
  };
}
function tableOf(...hardpoints: ISeatHardpoint[]): GalleryTable {
  return {
    version: 1,
    chassisId: 'tied',
    configuration: MechConfiguration.BIPED,
    source: ChassisSource.GALLERY_CANDIDATE,
    joints: [],
    sections: [SectionId.RIGHT_FOREARM, SectionId.RIGHT_TORSO],
    hardpoints,
  };
}
/** The gallery's raised-housing step on the collisions its rows really have. */
function refit(
  table: GalleryTable,
  rows: readonly (readonly IMiniatureMount[])[],
  level: MountLevel,
): GalleryTable {
  const changes = raisedHousingChanges(
    {
      table,
      issues: rows.map((row) => collisions(table, level, row)),
      moved: [],
      sectionIssues: [],
    },
    rows,
    level,
  );
  return {
    ...table,
    hardpoints: table.hardpoints.map((s) => changes.get(s) ?? s),
  };
}

const arm = L.RIGHT_ARM;
// The torso laser is on another seat, so it must not join the arm's list.
const stock = [
  [...guns(arm, AC5, AC2), ...guns(L.RIGHT_TORSO, MEDIUM)],
  guns(arm, LARGE, LBX),
];
// A variant with one gun on the arm: the bore rule has nothing to swap it with.
const lone = guns(arm, GAUSS);
const swap = guns(arm, LARGE, MEDIUM);
const chest: ISeatHardpoint = {
  ...bore('chest', 0.9, 12),
  location: L.RIGHT_TORSO,
  section: SectionId.RIGHT_TORSO,
};
const tied = tableOf(bore('main', 2, 0), bore('side', 0.9, 1.48), chest);
// Two of its guns share a bore, so the bore rule moves none of them.
const crowded = guns(arm, GAUSS, MEDIUM, AC2);
const styles = (table: GalleryTable) =>
  table.hardpoints[0].barrelFit?.housingStyles;

describe('gun housings on a tied pair of bores', () => {
  it.each(LEVELS)(
    'narrows the %s main bore for every gun of the variants that fill both bores',
    (level) => {
      // Whichever gun of the second variant takes the side bore, a swapped
      // loadout could put it in the main one.
      expect(
        seated(tied, level, stock[1])
          .map(([id]) => id)
          .sort(),
      ).toEqual(['main', 'side']);
      expect(collisions(tied, level, swap)).toHaveLength(1);
      // The gallery also passes its own rows. A rear weapon with no rear seat
      // falls back to the front, so such a row can fill both bores. Its guns
      // are not a stock variant's, so none of them may join the list.
      const mixed = exerciseLoadout(tied.configuration, [arm])
        .filter((mount) => mount.location === arm)
        .map((mount) => {
          const [name, equipmentId, weight] = mount.isRearMounted
            ? MEDIUM
            : LRM;
          return { ...mount, name, equipmentId, weight };
        });
      expect(seated(tied, level, mixed)).toHaveLength(2);
      const fitted = refit(tied, [mixed, ...stock], level);
      expect(styles(fitted)).toEqual([
        'autocannon.lb-x.s1.r2',
        'autocannon.s1.r2',
        'autocannon.s1.r5',
        'laser.s3',
      ]);
      expect(fitted.hardpoints[1]).toBe(tied.hardpoints[1]);
      for (const row of [...stock, swap])
        expect(collisions(fitted, level, row)).toEqual([]);
    },
  );

  it.each(LEVELS)(
    'leaves a lone %s gun its size, as no swap can move it',
    (level) => {
      const fitted = refit(tied, [...stock, lone], level);
      const barrel = fitted.hardpoints[0].barrelFit!;
      expect(styles(fitted)).not.toContain('gauss.s2');
      expect(fittedBarrelSize(barrel, 'gauss.s2').width).toBe(barrel.width);
      // It does reach the upper gun, so counting it would have narrowed it.
      expect(collisions(fitted, level, guns(arm, GAUSS, MEDIUM))).toHaveLength(
        1,
      );
    },
  );

  it.each(LEVELS)('leaves %s guns that share a bore their size', (level) => {
    const seats = seated(tied, level, crowded).map(([id]) => id);
    expect(seats).toHaveLength(3);
    expect(new Set(seats)).toEqual(new Set(['main', 'side']));
    expect(styles(refit(tied, [...stock, crowded], level))).not.toContain(
      'gauss.s2',
    );
  });

  it('narrows only the gun it sees when neither bore is clearly larger', () => {
    const even = tableOf(bore('main', 2, 0), bore('side', 1.8, 1.902));
    const fitted = refit(even, stock, MountLevel.Studio);
    expect(styles(fitted)).toEqual(['autocannon.s1.r5', 'laser.s3']);
  });

  itWithModels(
    'leaves room for a large and a medium laser on each JagerMech arm',
    async () => {
      const { jobs, recipes, directory } = readGalleryJobs(
        [],
        ['jagermech-jm6-s', 'jagermech-jm6-dd', 'jagermech-jm6-h'],
      );
      const { record } = await prepareBody(jobs[0], recipes, directory, false);
      for (const level of LEVELS) {
        const { table } = record.levels[level];
        for (const [location, seat] of [
          [L.LEFT_ARM, 'la-front'],
          [L.RIGHT_ARM, 'ra-front'],
        ] as const) {
          const loadout = guns(location, LARGE, MEDIUM);
          expect(seated(table, level, loadout)).toEqual([
            [seat, 'laser.s3'],
            [seat + '-2', 'laser.s2'],
          ]);
          expect(collisions(table, level, loadout)).toEqual([]);
        }
      }
    },
    180_000,
  );
});
