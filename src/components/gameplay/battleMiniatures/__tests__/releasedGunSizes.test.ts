/**
 * Which drawing the battle view shows for the three released bodies (Panther,
 * Wasp, Catapult C1), intact, after the left arm is lost and as a custom
 * build. Only a drawing assembled on a bare body uses the gun size table.
 * Today's mount pack (version 1) has no bare bodies, so no released mech is
 * assembled: intact and damaged show the same file. A version 2 pack with
 * bodies, as these tests build one, changes the file under a stock mech the
 * moment it loses a section; whoever installs one has to decide that first.
 * Only the three file reads are stood in for; every choice is the real one.
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/tactical-map-interface/spec.md
 */
import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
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

/** The bare bodies of the pretend version 2 pack; unset for today's pack. */
let mockPack: IMountCatalog | undefined;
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
jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      jest
        .requireActual<typeof import('node:fs')>('node:fs')
        .readFileSync('public/data/equipment/official/' + file, 'utf8'),
    ),
}));
jest.mock('@/services/units/CanonicalUnitService', () => {
  const node = () =>
    jest
      .requireActual<
        typeof import('@/services/units/NodeCanonicalUnitService')
      >('@/services/units/NodeCanonicalUnitService')
      .getNodeCanonicalUnitService();
  return {
    ...jest.requireActual<
      typeof import('@/services/units/CanonicalUnitService')
    >('@/services/units/CanonicalUnitService'),
    getCanonicalUnitService: () => ({
      getById: async (id: string, options: { family: 'battlemechs' }) =>
        node().getByIdSync(id, options) ?? null,
      hasFamily: async () => true,
      invalidateUnit: () => undefined,
    }),
  };
});

const designs = [
  ['panther-pnt-9r', 'trial-panther-new-kit', 'panther-alley-cat-1', 'Panther'],
  ['wasp-wsp-3a', 'trial-wasp-3a', 'wasp-wsp-1l', 'Wasp'],
  ['catapult-cplt-c1', 'trial-c1-lrm', 'catapult-cplt-c1', 'Catapult'],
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
const options = { family: 'battlemechs' as const, strict: true };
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

function stock(reference: string, appearance?: string): IBodyRequest {
  const unit = getNodeCanonicalUnitService().getByIdSync(reference, options)!;
  return {
    reference,
    appearance,
    tonnage: unit.tonnage,
    weapons: adaptUnitFromData(unit, options).weapons,
  };
}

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

describe.each(designs)('%s', (reference, mount, base, chassis) => {
  const lost = (request: IBodyRequest) => ({
    ...request,
    sectionLoss: true as const,
  });

  it('shows one file intact and damaged with the version 1 pack', async () => {
    // The mount the player chose, or the device switch filled in.
    const chosen = stock(reference, mount);
    expect(await draw(chosen)).toEqual(shows('whole', mount));
    expect(await draw(lost(chosen))).toEqual(shows('cut', mount));
    // Automatic: the gallery print.
    const automatic = stock(reference);
    expect(await draw(automatic)).toEqual(shows('whole', base));
    expect(await draw(lost(automatic))).toEqual(shows('cut', base));
  });

  it('draws the print for a custom build with the version 1 pack', async () => {
    const build = custom(reference, chassis);
    expect(await draw(build)).toEqual(shows('cut', base));
    expect(await draw(lost(build))).toEqual(shows('cut', base));
  });

  it('swaps a stock mech to an assembly on damage with a version 2 pack', async () => {
    mockPack = versionTwo;
    for (const [appearance, intact] of [
      [mount, mount],
      [undefined, base],
    ] as const) {
      const request = stock(reference, appearance);
      expect(await draw(request)).toEqual(shows('whole', intact));
      expect(await draw(lost(request))).toEqual(
        shows('assembled', bareId(base)),
      );
    }
  });

  it('assembles a custom build intact and damaged with a version 2 pack', async () => {
    mockPack = versionTwo;
    const build = custom(reference, chassis);
    expect(await draw(build)).toEqual(shows('assembled', bareId(base)));
    expect(await draw(lost(build))).toEqual(shows('assembled', bareId(base)));
  });
});

// The other two bodies with a seat table. They have a print but no mount.
// Only the file is compared: the cuts of these prints take the stand-in
// triangle off with the arm.
it.each(['catapult-cplt-c3', 'catapult-cplt-k3'])(
  'reads the print of %s intact and damaged with the version 1 pack',
  async (id) => {
    const request = stock(id);
    const { reads } = await draw({ ...request, sectionLoss: true });
    expect(await draw(request)).toEqual(shows('whole', id));
    expect(reads).toEqual(['cut ' + id]);
  },
);

it('covers every body with a seat table', () => {
  expect(
    tables
      .map((table) => table.chassisId)
      .filter((id) => !designs.some(([, , base]) => base === id)),
  ).toEqual(['catapult-cplt-c3', 'catapult-cplt-k3']);
});
