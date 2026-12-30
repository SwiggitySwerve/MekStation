/**
 * Automatic stock models use the shared armor before and after arm loss.
 * A version 2 mount pack can assemble a damaged print or its approved mount
 * on the matching prepared body. It must leave the shared armor alone.
 * Only file reads are simulated. The loader makes the actual selection.
 * @spec docs/miniature-weapon-mounts.md
 */
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';

import type { IMountCatalog } from '../../miniatureAssets/catalog';
import type { IMiniatureSurface } from '../../miniatureAssets/format';
import type {
  IMiniatureAsset,
  IMountBodyFiles,
} from '../../miniatureAssets/pack';
import type { IBodyRequest } from '../requests';

import manifest from '../../../../../public/miniature-mounts/manifest.json';
import { readMountManifest } from '../../miniatureAssets/catalog';
import { partsFromSurfaces } from '../../miniatureAssets/decode';
import tables from '../../miniatureHierarchy/data/preparedHardpoints.json';
import { omittedSectionsForLocations } from '../../miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '../../tabletop/mechKitParts';
import { loadBattleParts } from '../loadBattleParts';
import { omittedParts } from '../omittedParts';
import { stockRequest } from './mountRequest.test-support';

/** The bare bodies of the pretend version 2 pack; unset for today's pack. */
let mockPack: IMountCatalog | undefined;
/** An install without the separate weapon models. */
let mockNoWeapons = false;
/** Every model file the loader read, in order. */
const mockReads: string[] = [];
const mockSurface = (): IMiniatureSurface => ({
  group: G.Upper,
  material: M.Armor,
  positions: Float32Array.from([0, 0, 1, 1, 0, 1, 0, 1, 1]),
  normals: Float32Array.from([0, 0, 1, 0, 0, 1, 0, 0, 1]),
  indices: Uint32Array.from([0, 1, 2]),
});
jest.mock('../../miniatureAssets/load', () => ({
  loadModel: async (asset: IMiniatureAsset) => {
    mockReads.push('whole ' + asset.id);
    return partsFromSurfaces(asset.id, [mockSurface()]);
  },
  loadAssetSurfaces: async (asset: IMiniatureAsset) => {
    mockReads.push('cut ' + asset.id);
    return [mockSurface()];
  },
  loadBodySurfaces: async (body: IMountBodyFiles) => {
    mockReads.push('assembled ' + body.id);
    return [mockSurface()];
  },
  loadWeapon: async () => {
    if (mockNoWeapons) throw Error('gone');
    return [mockSurface()];
  },
}));
jest.mock('../../miniatureAssets/catalog', () => {
  const actual = jest.requireActual<
    typeof import('../../miniatureAssets/catalog')
  >('../../miniatureAssets/catalog');
  return {
    ...actual,
    mountBodyForBase: (baseId: string) =>
      mockPack
        ? Array.from(mockPack.bodiesById.values()).find(
            (body) => body.baseId === baseId,
          )
        : actual.mountBodyForBase(baseId),
  };
});
jest.mock('../resolveBody', () => {
  const actual =
    jest.requireActual<typeof import('../resolveBody')>('../resolveBody');
  return {
    ...actual,
    ...actual.createBodyResolver({
      load: async () =>
        jest
          .requireActual<
            typeof import('@/services/units/NodeCanonicalUnitService')
          >('@/services/units/NodeCanonicalUnitService')
          .getNodeCanonicalUnitService()
          .getIndexSync({ family: 'battlemechs', strict: true }),
    }),
  };
});
// Stock facing comes from the real unit loader on the real records.
jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest
    .requireActual<typeof import('./serviceMocks.test-support')>(
      './serviceMocks.test-support',
    )
    .equipmentFileReaderMock(),
);
jest.mock('@/services/units/CanonicalUnitService', () =>
  jest
    .requireActual<typeof import('./serviceMocks.test-support')>(
      './serviceMocks.test-support',
    )
    .canonicalUnitServiceMock(),
);

const designs = [
  [
    'panther-pnt-9r',
    'trial-panther-new-kit',
    'panther-alley-cat-1',
    'Panther',
    'panther-original',
  ],
  ['wasp-wsp-3a', 'trial-wasp-3a', 'wasp-wsp-1l', 'Wasp', 'wasp-original'],
  [
    'catapult-cplt-c1',
    'trial-c1-lrm',
    'catapult-cplt-c1',
    'Catapult',
    'catapult-original',
  ],
] as const;
const bareId = (baseId: string) => baseId + '-bare';
const digest = { sha256: '0'.repeat(64), bytes: 1 };
const level = { ...digest, surfaceHash: '0'.repeat(64) };
const versionTwo = readMountManifest({
  ...manifest,
  version: 2,
  mountBodies: designs.map(([, , baseId]) => ({
    id: bareId(baseId),
    baseId,
    board: level,
    studio: level,
    boardPieces: digest,
    studioPieces: digest,
  })),
});
const leftArm = omittedSectionsForLocations(['left_arm']);

/** The files read to draw `request`, and what is drawn once the arm is off. */
async function draw(request: IBodyRequest) {
  mockReads.length = 0;
  const parts = await loadBattleParts(request, new AbortController().signal);
  const drawn =
    parts && request.sectionLoss ? omittedParts(parts, leftArm) : parts;
  return {
    reads: [...mockReads],
    ids: Array.from(new Set(drawn?.map((part) => part.assetId))),
  };
}

const stock = (reference: string, appearance?: string) =>
  stockRequest(getNodeCanonicalUnitService(), reference, appearance);

function custom(reference: string, chassis: string): IBodyRequest {
  return {
    reference: 'custom-build',
    custom: {
      chassis,
      tonnage: stock(reference).tonnage!,
      configuration: 'Biped',
      equipment: [
        { id: 'medium-laser', location: 'Right Arm', isRearMounted: false },
      ],
    },
  };
}

const shows = (how: 'whole' | 'cut' | 'assembled', id: string) => ({
  reads: [how + ' ' + id],
  ids: [id],
});

afterEach(() => {
  mockPack = undefined;
  mockNoWeapons = false;
});

it("today's committed mount pack is version 1 and has no bare bodies", () => {
  expect(manifest.version).toBe(1);
  expect(manifest).not.toHaveProperty('mountBodies');
});

it('reads the pretend version 2 pack as a catalog with three bodies', () => {
  expect(versionTwo.rejected).toEqual([]);
  expect(versionTwo.bodiesById.size).toBe(3);
  expect(versionTwo.byDesign.size).toBe(manifest.models.length);
});

describe.each(designs)('%s', (reference, mount, base, chassis, armor) => {
  const lost = (request: IBodyRequest) => ({
    ...request,
    sectionLoss: true as const,
  });

  it('keeps the automatic armor intact and damaged with either mount pack', async () => {
    const request = stock(reference);
    for (const pack of [undefined, versionTwo]) {
      mockPack = pack;
      expect(await draw(request)).toEqual(shows('cut', armor));
      expect(await draw(lost(request))).toEqual(shows('cut', armor));
    }
  });

  it('keeps the selected print or mount after damage with the version 1 pack', async () => {
    for (const appearance of [base, mount]) {
      const request = stock(reference, appearance);
      expect(await draw(request)).toEqual(shows('whole', appearance));
      expect(await draw(lost(request))).toEqual(shows('cut', appearance));
    }
  });

  it('draws the shared armor for a custom build with either mount pack', async () => {
    const build = custom(reference, chassis);
    for (const pack of [undefined, versionTwo]) {
      mockPack = pack;
      expect(await draw(build)).toEqual(shows('cut', armor));
      expect(await draw(lost(build))).toEqual(shows('cut', armor));
    }
  });

  it('assembles a custom build with a version 2 pack when weapon models are missing', async () => {
    mockPack = versionTwo;
    mockNoWeapons = true;
    const build = custom(reference, chassis);
    const bare = bareId(base);
    for (const request of [build, lost(build)])
      expect(await draw(request)).toEqual({
        reads: ['cut ' + armor, 'assembled ' + bare],
        ids: [bare],
      });
  });

  it('assembles a selected print or mount on damage with a version 2 pack', async () => {
    mockPack = versionTwo;
    for (const appearance of [base, mount]) {
      const request = stock(reference, appearance);
      expect(await draw(request)).toEqual(shows('whole', appearance));
      expect(await draw(lost(request))).toEqual(
        shows('assembled', bareId(base)),
      );
    }
  });
});

// The other two bodies with a seat table. They have a print but no mount.
// Only the file is compared: the cuts of these prints take the stand-in
// triangle off with the arm.
it.each(['catapult-cplt-c3', 'catapult-cplt-k3'])(
  'uses shared armor for %s unless its own print was selected',
  async (id) => {
    // The shared armor is cut from the start: it joins its weapons there.
    for (const [appearance, how, expected] of [
      [undefined, 'cut', 'catapult-original'],
      [id, 'whole', id],
    ] as const) {
      const request = stock(id, appearance);
      const { reads } = await draw({ ...request, sectionLoss: true });
      expect(await draw(request)).toEqual(shows(how, expected));
      expect(reads).toEqual(['cut ' + expected]);
    }
  },
);

it('covers every body with a seat table', () => {
  expect(
    tables
      .map((table) => table.chassisId)
      .filter((id) => !designs.some(([, , base]) => base === id)),
  ).toEqual(['catapult-cplt-c3', 'catapult-cplt-k3']);
});
