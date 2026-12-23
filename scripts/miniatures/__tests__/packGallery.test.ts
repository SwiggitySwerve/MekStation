/**
 * Finished gallery bodies become pack files, and the game's own loader draws
 * every stock and custom build from them.
 */
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';

import type { IBodyRequest } from '@/components/gameplay/battleMiniatures/requests';
import type { IMountManifest } from '@/components/gameplay/miniatureAssets/pack';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { decodeBody } from '@/components/gameplay/miniatureAssets/decode';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  MountLevel,
  sculpt,
  surfaces,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { IDENTITY_FRAME } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  ChassisSource,
  HardpointAnchorKind,
  HardpointFacing,
  type IChassisHardpointTable,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  SECTION_TREE,
  SectionId,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup,
  MechPartMaterial,
} from '@/components/gameplay/tabletop/mechKitParts';
import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import { verifyGalleryResult } from '../gallery/results';
import { readGalleryRoster } from '../gallery/rosters';
import {
  encodeGalleryBody,
  galleryBodyProblems,
  packGallery,
  packGalleryBody,
  undrawnGuns,
  withGalleryBodies,
} from '../packGallery';
import { readGlbCopyright, readVerifiedAsset } from '../readAsset';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);
jest.mock('../gallery/results', () => {
  const actual =
    jest.requireActual<typeof import('../gallery/results')>(
      '../gallery/results',
    );
  return {
    ...actual,
    verifyGalleryResult: jest.fn(actual.verifyGalleryResult),
  };
});
jest.mock('../gallery/rosters', () => {
  const actual =
    jest.requireActual<typeof import('../gallery/rosters')>(
      '../gallery/rosters',
    );
  return { ...actual, readGalleryRoster: jest.fn(actual.readGalleryRoster) };
});
jest.mock('../readAsset', () => {
  const actual =
    jest.requireActual<typeof import('../readAsset')>('../readAsset');
  return {
    readGlbCopyright: jest.fn(actual.readGlbCopyright),
    readVerifiedAsset: jest.fn(actual.readVerifiedAsset),
  };
});

const tmp = mkdtempSync(join(tmpdir(), 'mek-pack-gallery-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

const good = { removals: true, custom: true, registration: true };
const row = (stockId: string, more: object = {}) =>
  ({
    stockId,
    weapons: [],
    warnings: [],
    unresolved: [],
    studio: [],
    board: [],
    hanging: { studio: [], board: [] },
    clear: true,
    ...more,
  }) as unknown as Parameters<
    typeof galleryBodyProblems
  >[0]['variants'][number];

describe('which bodies may go in', () => {
  const problems = (variants: ReturnType<typeof row>[], checks = good) =>
    galleryBodyProblems({ checks, variants }, new Set(['own-print']));

  it('takes a body on which every version is clear', () => {
    expect(problems([row('a'), row('b')])).toEqual([]);
  });
  it('names the version with a gun without a place', () => {
    const gap = { clear: false, board: ['missing:mount:Left Arm:lrm-20:0'] };
    expect(problems([row('a'), row('b', gap)])).toEqual([
      'b: missing:mount:Left Arm:lrm-20:0',
    ]);
  });
  it('gives the reason a roster itself is not clear', () => {
    const lost = {
      clear: false,
      unresolved: ['lrm-20-1'],
      warnings: ['category-style:ppc-2'],
    };
    expect(problems([row('a', lost)])).toEqual([
      'a: unresolved:lrm-20-1, category-style:ppc-2',
    ]);
  });
  it('refuses a fitting which only the gallery draws, unless the print stays', () => {
    expect(problems([row('a', { sword: {} })])).toEqual([
      'a has a fitting only the gallery draws: sword',
    ]);
    expect(problems([row('own-print', { heldTool: 'x' })])).toEqual([]);
  });
  it('refuses a body whose custom builds failed', () => {
    expect(problems([row('a')], { ...good, custom: false })).toEqual([
      'failed check: custom',
    ]);
  });
});

/** One seat in the left torso only. */
const table: IChassisHardpointTable = {
  version: 1,
  chassisId: 'made-up',
  configuration: MechConfiguration.BIPED,
  source: ChassisSource.GALLERY_CANDIDATE,
  sections: SECTION_TREE.map((s) => s.id),
  joints: [],
  hardpoints: [
    {
      id: 'lt-front',
      location: MechLocation.LEFT_TORSO,
      section: SectionId.LEFT_TORSO,
      group: MechPartGroup.Upper,
      facing: HardpointFacing.FRONT,
      anchor: {
        kind: HardpointAnchorKind.SEAT,
        seatId: 'lt-front',
        rest: { ...IDENTITY_FRAME, origin: [-5, 4, 36], scale: 1 },
      },
    },
  ],
};
/** Two surfaces with the same paint in one group, as a closed hole leaves. */
const mesh = (level: MountLevel) => {
  const block = (group: MechPartGroup, z: number) =>
    surfaces(
      sculpt(level, (f) => {
        f.block('b', MechPartMaterial.Armor, [0, 0, z], [16, 8, 9], 0.4, 0.1);
      }),
      group,
    );
  return [
    ...block(MechPartGroup.Lower, 10),
    ...block(MechPartGroup.Upper, 36),
    ...block(MechPartGroup.Upper, 48),
  ];
};
const input = {
  baseId: 'made-up',
  credit: 'A model by an artist.',
  surfaces: {
    board: mesh(MountLevel.Board),
    studio: mesh(MountLevel.Studio),
  },
  tables: { board: table, studio: table },
};

describe('the files of a body', () => {
  it('names each gun the finished files would leave off', () => {
    const packed = encodeGalleryBody(input);
    expect(packed.body).toMatchObject({
      id: 'made-up-bare',
      baseId: 'made-up',
      points: true,
    });
    const gun = (instanceId: string, location: MechLocation) => ({
      instanceId,
      location,
      equipmentId: 'medium-laser',
      name: 'Medium Laser',
      isRearMounted: false,
    });
    const seated = gun('one', MechLocation.LEFT_TORSO);
    expect(undrawnGuns(packed, [seated], 75)).toEqual([]);
    expect(
      undrawnGuns(packed, [seated, gun('two', MechLocation.RIGHT_TORSO)], 75),
    ).toEqual(['board:two', 'studio:two']);
  });
  it('puts the points of each level into the file of that level', async () => {
    const [seat] = table.hardpoints;
    const finer: IChassisHardpointTable = {
      ...table,
      hardpoints: [
        {
          ...seat,
          anchor: {
            kind: HardpointAnchorKind.SEAT,
            seatId: 'lt-front',
            rest: { ...IDENTITY_FRAME, origin: [-5, 4, 37], scale: 1 },
          },
        },
      ],
    };
    const level = (name: MountLevel, points: IChassisHardpointTable) => ({
      table: points,
      surfaceHash: surfaceDigest(input.surfaces[name]),
    });
    const job = {
      body: { tonnage: 75, models: [{ id: 'made-up' }] },
    } as unknown as Parameters<typeof packGalleryBody>[0];
    const result = {
      record: {
        modelId: 'made-up',
        checks: good,
        variants: [row('a')],
        levels: {
          board: level(MountLevel.Board, table),
          studio: level(MountLevel.Studio, finer),
        },
      },
      surfaces: input.surfaces,
    } as unknown as Parameters<typeof packGalleryBody>[1];
    jest.mocked(verifyGalleryResult).mockImplementationOnce(() => undefined);
    jest.mocked(readVerifiedAsset).mockReturnValueOnce(Buffer.alloc(0));
    jest.mocked(readGlbCopyright).mockReturnValueOnce(input.credit);
    jest
      .mocked(readGalleryRoster)
      .mockResolvedValueOnce({ loadout: [], warnings: [], unresolved: [] });
    const files = new Map<string, Buffer>();
    const packed = await packGalleryBody(job, result, tmp, (name, data) => {
      files.set(name, data as Buffer);
    });
    if (!('body' in packed)) throw Error(packed.problems.join(', '));
    const points = (name: MountLevel) =>
      decodeBody(files.get('made-up-bare.' + name + '.glb')!, {
        id: packed.body.id,
        level: name,
        sourceHash: packed.body[name].surfaceHash,
      }).points;
    expect(points(MountLevel.Board)).toEqual(table);
    expect(points(MountLevel.Studio)).toEqual(finer);
  });
  it('refuses the points of another print', () => {
    expect(() => encodeGalleryBody({ ...input, baseId: 'other' })).toThrow(
      /Wrong connection points/,
    );
  });
  it('adds to the installed manifest and replaces an earlier entry', () => {
    const { body } = encodeGalleryBody(input);
    const old = { ...body, board: { ...body.board, bytes: 1 } };
    const other = { ...body, id: 'other-bare', baseId: 'other' };
    const models = [{ id: 'kept' }] as unknown as IMountManifest['models'];
    expect(
      withGalleryBodies({ version: 2, models, mountBodies: [old, other] }, [
        body,
      ]),
    ).toEqual({ version: 2, models, mountBodies: [other, body] });
    expect(withGalleryBodies({ version: 1, models }, [body]).version).toBe(2);
  });
  it('never writes into the installed models', async () => {
    await expect(
      packGallery('public/miniature-mounts', ['orion-on1-k']),
    ).rejects.toThrow(/outside public/);
  });
});

describe('the Orion', () => {
  const service = getNodeCanonicalUnitService();
  const options = { family: 'battlemechs' as const, strict: true };
  const print = 'orion-on1-k';

  /** The game's modules as a page loads them with the staged pack. */
  function game(staged: string) {
    const urls: string[] = [];
    global.fetch = (async (url: string) => {
      const path = url.split('?')[0];
      const own = join(staged, basename(path));
      const file = existsSync(own) ? own : join('public', path);
      urls.push(basename(path));
      return {
        ok: existsSync(file),
        arrayBuffer: async () => new Uint8Array(readFileSync(file)).buffer,
      };
    }) as unknown as typeof fetch;
    const manifest = JSON.parse(
      readFileSync(join(staged, 'manifest.json'), 'utf8'),
    ) as unknown;
    let modules!: {
      load: typeof import('@/components/gameplay/battleMiniatures/loadBattleParts').loadBattleParts;
      assemble: jest.Mock;
      rejected: readonly unknown[];
    };
    jest.isolateModules(() => {
      jest.doMock(
        '../../../public/miniature-mounts/manifest.json',
        () => manifest,
      );
      jest.doMock('@/services/units/CanonicalUnitService', () => ({
        ...jest.requireActual<
          typeof import('@/services/units/CanonicalUnitService')
        >('@/services/units/CanonicalUnitService'),
        getCanonicalUnitService: () => ({
          getIndex: async () => service.getIndexSync(options),
          getById: async (id: string) => service.getByIdSync(id, options),
          hasFamily: async () => true,
          invalidateUnit: () => undefined,
        }),
      }));
      jest.doMock(
        '@/components/gameplay/miniatureAssets/assembleCustomMount',
        () => {
          const actual = jest.requireActual<
            typeof import('@/components/gameplay/miniatureAssets/assembleCustomMount')
          >('@/components/gameplay/miniatureAssets/assembleCustomMount');
          return {
            ...actual,
            assembleCustomMount: jest.fn(actual.assembleCustomMount),
          };
        },
      );
      modules = {
        load: require('@/components/gameplay/battleMiniatures/loadBattleParts')
          .loadBattleParts,
        assemble:
          require('@/components/gameplay/miniatureAssets/assembleCustomMount')
            .assembleCustomMount,
        rejected:
          require('@/components/gameplay/miniatureAssets/catalog').rejectedAssemblies(),
      };
    });
    /** What the map shows: the drawn model, and the point of each gun. */
    async function show(request: IBodyRequest) {
      modules.assemble.mockClear();
      const parts = await modules.load(request, new AbortController().signal);
      const [drawn] = modules.assemble.mock.results;
      return {
        asset: (parts?.[0] as { assetId?: string } | undefined)?.assetId,
        guns: drawn?.value.placements.map(
          (p: { hardpointId: string; style: string }) =>
            p.hardpointId + ' ' + p.style,
        ),
        leftOff: drawn?.value.leftOff,
      };
    }
    return { show, urls, rejected: modules.rejected };
  }
  const stock = (id: string): IBodyRequest => ({
    reference: id,
    tonnage: 75,
    weapons: adaptUnitFromData(service.getByIdSync(id, options)!, options)
      .weapons,
  });

  itWithModels(
    'shows every stock version and a custom one from the packed files',
    async () => {
      const staged = join(tmp, 'orion');
      expect(await packGallery(staged, [print])).toEqual({
        packed: [print + '-bare'],
        refused: [],
      });
      const { show, urls, rejected } = game(staged);
      expect(rejected).toEqual([]);

      expect(await show(stock('orion-on1-m'))).toEqual({
        asset: print + '-bare',
        guns: expect.arrayContaining([
          'la-side missile.lrm.s3.r20',
          'la-front laser.s2',
          'ra-front laser.s2',
          'rt-front autocannon.lb-x.s2.r10',
        ]),
        leftOff: [],
      });
      const { modelBody } = jest.requireActual<
        typeof import('@/components/gameplay/miniatureAssets/catalog')
      >('@/components/gameplay/miniatureAssets/catalog');
      const versions = modelBody(print)!.variantIds;
      expect(versions.length).toBeGreaterThan(20);
      for (const id of versions) {
        const { asset, leftOff } = await show(stock(id));
        // The artist made the ON1-K itself, so its print stays.
        expect([id, asset, leftOff]).toEqual(
          id === print ? [id, print, undefined] : [id, print + '-bare', []],
        );
      }

      const custom = await show({
        reference: 'mine',
        custom: {
          chassis: 'Orion',
          tonnage: 75,
          configuration: 'Biped',
          equipment: [
            { id: 'gauss-rifle', location: 'RIGHT_TORSO' },
            { id: 'ppc', location: 'LEFT_ARM' },
            { id: 'lrm-20', location: 'LEFT_ARM' },
            { id: 'lrm-15', location: 'RIGHT_ARM' },
            { id: 'lrm-15', location: 'RIGHT_ARM' },
          ],
        } as NonNullable<IBodyRequest['custom']>,
      });
      expect(custom.asset).toBe(print + '-bare');
      expect(custom.leftOff).toEqual([]);
      expect(custom.guns).toHaveLength(5);
      // One file served them all.
      expect(urls.filter((name) => name.endsWith('.glb'))).toEqual([
        print + '-bare.board.glb',
        print + '.board.glb',
      ]);
    },
    180_000,
  );
});
