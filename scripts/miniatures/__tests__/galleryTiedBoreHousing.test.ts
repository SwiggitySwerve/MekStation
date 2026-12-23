/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ISeatHardpoint } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { IDENTITY_FRAME } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  HardpointAnchorKind,
  HardpointFacing,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { createGalleryVerifier } from '../gallery/verify';
import { createClearanceCheck } from '../gallery/verifyClearance';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const LARGE = ['Large Laser', 'large-laser', 5] as const;
const MEDIUM = ['Medium Laser', 'medium-laser', 1] as const;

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

describe('a large and a medium laser on one arm', () => {
  itWithModels(
    'each take their own connection point on the JagerMech, clear of each other',
    async () => {
      const { jobs, recipes, directory } = readGalleryJobs(
        [],
        ['jagermech-jm6-s', 'jagermech-jm6-dd', 'jagermech-jm6-h'],
      );
      const { record } = await prepareBody(jobs[0], recipes, directory, false);
      const { tonnage } = jobs[0].body;
      for (const level of LEVELS) {
        const { table } = record.levels[level];
        for (const [location, seat] of [
          [L.LEFT_ARM, 'la-front'],
          [L.RIGHT_ARM, 'ra-front'],
        ] as const) {
          const loadout = guns(location, LARGE, MEDIUM);
          const { placements } = assembleCustomMount({
            assetId: table.chassisId,
            level,
            table,
            bodySurfaces: [],
            loadout,
            tonnage,
          });
          expect(placements.map((p) => [p.hardpointId, p.style])).toEqual([
            [seat, 'laser.s3'],
            [seat + '-2', 'laser.s2'],
          ]);
          expect(
            createGalleryVerifier([], table, level, tonnage)
              .checkLoadout(loadout)
              .filter((issue) => issue.startsWith('collision:')),
          ).toEqual([]);
        }
      }
    },
    600_000,
  );
});

/** A seat whose printed barrel is thicker than a medium laser, with the cut
 * face stored: the laser there has a cover plate. */
const PLATED: ISeatHardpoint = {
  id: 'a',
  section: SectionId.RIGHT_FOREARM,
  location: L.RIGHT_ARM,
  facing: HardpointFacing.FRONT,
  group: G.Upper,
  anchor: {
    kind: HardpointAnchorKind.SEAT,
    seatId: 'a',
    rest: { ...IDENTITY_FRAME, origin: [4, 2, 30], scale: 2 },
  },
  barrelFit: { width: 3, height: 3, front: 3 },
  coverPlate: {
    points: [-3, 0.88, -3, 3, 0.88, -3, 3, 0.88, 3, -3, 0.88, 3],
    triangles: [0, 2, 1, 0, 3, 2],
  },
};

/** A bare seat beside it, whose laser reaches past the edge of the plate. */
function beside(y: number): ISeatHardpoint {
  const rest = { ...IDENTITY_FRAME, origin: [7.2, y, 30] as const, scale: 1 };
  return {
    ...PLATED,
    id: 'b',
    anchor: { ...PLATED.anchor, seatId: 'b', rest },
    barrelFit: undefined,
    coverPlate: undefined,
  };
}

/** A body far from both seats, so that only the plate is near the guns. */
const FAR: IMiniatureSurface[] = [G.Upper, G.Lower].map((group) => ({
  group,
  material: M.Armor,
  positions: Float32Array.from([90, 90, 90, 91, 90, 90, 90, 91, 90]),
  normals: Float32Array.from([0, 0, 1, 0, 0, 1, 0, 0, 1]),
  indices: Uint32Array.from([0, 1, 2]),
}));

describe.each(LEVELS)('the cover plate beside another seat on %s', (level) => {
  const contacts = (other: ISeatHardpoint, resolve = seatHardware) =>
    createClearanceCheck(FAR, level, { tonnage: 55 }, resolve)
      .check(
        [PLATED, other].map((seat) => ({ seat, styles: ['laser.s2'] })),
        [],
      )
      .filter((issue) => /^(collision|blocked):/.test(issue));

  it('is armour which a neighbouring gun may touch', () => {
    expect(contacts(beside(2))).toEqual([]);
  });

  it('still blocks a neighbouring muzzle which it stands in front of', () => {
    expect(contacts(beside(-6))).toEqual(['blocked:b[0]']);
  });

  it('still collides with a neighbouring support', () => {
    // The neighbour's laser mesh, offered as a support of its seat.
    const braced: typeof seatHardware = (...input) => {
      const built = seatHardware(...input);
      return input[0].id === 'b'
        ? { supports: built.weapons[0], weapons: [] }
        : built;
    };
    expect(contacts(beside(2), braced)).toContain(
      'collision:a[plate0]/b[plate0]',
    );
  });
});
