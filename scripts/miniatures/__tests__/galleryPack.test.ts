/**
 * Finished gallery bodies become pack files, and the game's own loader draws
 * custom designs and damaged armed prints from them.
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
import { fittedBody } from '@/components/gameplay/miniatureSwaps/fittedBody';
import {
  MechPartGroup,
  MechPartMaterial,
} from '@/components/gameplay/tabletop/mechKitParts';
import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import { StockGapKind } from '../gallery/fittingIssues';
import {
  galleryBodyProblems,
  listedHandWeapons,
  removalNotes,
} from '../gallery/packRules';
import { verifyGalleryResult } from '../gallery/results';
import reviewedPrints from '../gallery/reviewedPrints.json';
import { readGalleryRoster } from '../gallery/rosters';
import { stockMounts } from '../mounts/checks';
import {
  encodeGalleryBody,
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
    galleryBodyProblems(
      { checks, variants, review: [] },
      new Set(['own-print']),
    );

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

describe('a print which a person looked at', () => {
  const notes = [
    'strip-paired:2/3',
    'board:source-outlet:Right Torso:unmatched',
  ];
  const problems = (review: string[], checks = { removals: false }) =>
    galleryBodyProblems(
      { checks: { ...good, ...checks }, review, variants: [row('a')] },
      new Set(),
      { notes },
    );

  it('takes the failed removal check with exactly the reviewed notes', () => {
    expect(problems([...notes].reverse())).toEqual([]);
  });
  it('refuses a note nobody has reviewed, and names it', () => {
    expect(problems([...notes, 'strip-incompatible:1'])).toEqual([
      'failed check: removals',
      'note not reviewed: strip-incompatible:1',
    ]);
  });
  it('refuses a reviewed note which is gone, and names it', () => {
    expect(problems(notes.slice(1))).toEqual([
      'failed check: removals',
      'reviewed note gone: strip-paired:2/3',
    ]);
  });
  it('refuses a failed removal check without notes when nobody looked', () => {
    expect(
      galleryBodyProblems(
        {
          checks: { ...good, removals: false },
          review: [],
          variants: [row('a')],
        },
        new Set(),
      ),
    ).toEqual(['failed check: removals']);
  });
  it('reads the warnings of the cuts, which the review list leaves out', () => {
    const levels = {
      board: { warnings: ['source-outlet:x', 'strip-open-boundary:Left Arm'] },
      studio: { warnings: ['source-outlet:x'] },
    };
    expect(
      removalNotes({
        review: ['board:source-outlet:x', 'studio:source-outlet:x'],
        levels,
      } as never),
    ).toEqual([
      'board:source-outlet:x',
      'studio:source-outlet:x',
      'board:strip-open-boundary:Left Arm',
    ]);
  });
  it('never passes the custom or registration check', () => {
    expect(
      problems(notes, {
        removals: false,
        custom: false,
        registration: false,
      } as never),
    ).toEqual(['failed check: custom', 'failed check: registration']);
  });
});

/** A hand weapon has no model, so the list of gaps withholds it. */
describe('a hand weapon without a model', () => {
  const mace = {
    instanceId: 'mace-1',
    equipmentId: 'mace',
    name: 'Mace',
    location: MechLocation.LEFT_ARM,
  };
  const gap = (kind: StockGapKind) => ({
    body: 'made-up',
    variant: 'a',
    gun: 'Mace',
    location: MechLocation.LEFT_ARM as string,
    kind,
  });
  const lacking = row('a', {
    clear: false,
    warnings: ['missing-style:mace-1', 'jet:Left Leg x1'],
  });
  function outcome(
    version: ReturnType<typeof row>,
    kind: StockGapKind | undefined,
  ) {
    const items = listedHandWeapons(version, [mace], kind ? [gap(kind)] : []);
    const problems = galleryBodyProblems(
      { checks: good, review: [], variants: [version] },
      new Set(),
      { leftOff: new Map([['a', items]]) },
    );
    return { items: items.map((m) => m.name), problems };
  }

  it('is left off when the list withholds it', () => {
    expect(outcome(lacking, StockGapKind.Withheld)).toEqual({
      items: ['Mace'],
      problems: [],
    });
  });
  it('keeps the body out when the list does not name it', () => {
    expect(outcome(lacking, undefined).problems).toEqual([
      'a: missing-style:mace-1, jet:Left Leg x1',
    ]);
  });
  it('keeps the body out when the list calls it missing', () => {
    expect(outcome(lacking, StockGapKind.Missing).problems).toHaveLength(1);
  });
  it('counts only for its own version, name and location, and no gun', () => {
    const listed = gap(StockGapKind.Withheld);
    const items = (over: object, mount = mace) =>
      listedHandWeapons(lacking, [mount], [{ ...listed, ...over }]).length;
    expect(items({})).toBe(1);
    expect(items({ variant: 'b' })).toBe(0);
    expect(items({ gun: 'Hatchet' })).toBe(0);
    expect(items({ location: MechLocation.RIGHT_ARM })).toBe(0);
    const laser = {
      ...mace,
      equipmentId: 'medium-laser',
      name: 'Medium Laser',
    };
    expect(items({ gun: laser.name }, laser)).toBe(0);
  });
  it('keeps the body out for any other fault of the version', () => {
    for (const fault of [
      { board: ['missing:other'] },
      { unresolved: ['ppc-1'] },
      { warnings: ['missing-style:mace-1', 'category-style:ppc-1'] },
      { warnings: ['missing-style:mace-1', 'missing-style:sword-1'] },
    ])
      expect(
        outcome(
          row('a', { clear: false, warnings: lacking.warnings, ...fault }),
          StockGapKind.Withheld,
        ).problems,
      ).toHaveLength(1);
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
      warnings: [],
    });
    const job = {
      body: { tonnage: 75, models: [{ id: 'made-up' }] },
    } as unknown as Parameters<typeof packGalleryBody>[0];
    const result = {
      record: {
        modelId: 'made-up',
        checks: good,
        review: [],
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
  describe('with the Mace of the MAD-3H, which the list withholds', () => {
    async function pack(
      stockId: string,
      more: readonly { instanceId: string; location: MechLocation }[] = [],
      {
        modelId = 'marauder-neutral',
        referenceId = 'marauder-mad-3r',
        warnings = [] as readonly string[],
        ...record
      } = {},
    ) {
      const points = { ...table, chassisId: modelId };
      const mace = (await stockMounts('marauder-mad-3h')).find(
        (m) => m.name === 'Mace',
      )!;
      const level = (name: MountLevel) => ({
        table: points,
        surfaceHash: surfaceDigest(input.surfaces[name]),
        warnings: name === MountLevel.Board ? warnings : [],
      });
      const job = {
        body: {
          referenceId,
          tonnage: 75,
          models: [{ id: modelId }],
        },
      } as unknown as Parameters<typeof packGalleryBody>[0];
      const result = {
        record: {
          modelId,
          checks: good,
          review: [] as string[],
          ...record,
          variants: [
            row(stockId, {
              clear: false,
              warnings: ['missing-style:' + mace.instanceId],
            }),
          ],
          levels: {
            board: level(MountLevel.Board),
            studio: level(MountLevel.Studio),
          },
        },
        surfaces: input.surfaces,
      } as unknown as Parameters<typeof packGalleryBody>[1];
      jest.mocked(verifyGalleryResult).mockImplementationOnce(() => undefined);
      jest.mocked(readVerifiedAsset).mockReturnValueOnce(Buffer.alloc(0));
      jest.mocked(readGlbCopyright).mockReturnValueOnce(input.credit);
      const loadout = [
        mace,
        ...more.map((gun) => ({
          ...gun,
          equipmentId: 'medium-laser',
          name: 'Medium Laser',
          isRearMounted: false,
        })),
      ];
      jest
        .mocked(readGalleryRoster)
        .mockResolvedValue({ loadout, warnings: [], unresolved: [] });
      try {
        return await packGalleryBody(job, result, tmp, () => undefined);
      } finally {
        restoreReaders();
      }
    }
    /** A refusal returns early and would leave one-call stubs behind. */
    function restoreReaders() {
      const results =
        jest.requireActual<typeof import('../gallery/results')>(
          '../gallery/results',
        );
      const rosters =
        jest.requireActual<typeof import('../gallery/rosters')>(
          '../gallery/rosters',
        );
      const assets =
        jest.requireActual<typeof import('../readAsset')>('../readAsset');
      jest
        .mocked(verifyGalleryResult)
        .mockReset()
        .mockImplementation(results.verifyGalleryResult);
      jest
        .mocked(readGalleryRoster)
        .mockReset()
        .mockImplementation(rosters.readGalleryRoster);
      jest
        .mocked(readVerifiedAsset)
        .mockReset()
        .mockImplementation(assets.readVerifiedAsset);
      jest
        .mocked(readGlbCopyright)
        .mockReset()
        .mockImplementation(assets.readGlbCopyright);
    }

    it('packs the body and names what it leaves off', async () => {
      expect(await pack('marauder-mad-3h')).toMatchObject({
        body: { id: 'marauder-neutral-bare' },
        leftOff: ['left off: Mace (MAD-3H, Left Arm)'],
      });
    });
    it('still refuses a gun the finished files would leave off', async () => {
      expect(
        await pack('marauder-mad-3h', [
          { instanceId: 'two', location: MechLocation.RIGHT_TORSO },
        ]),
      ).toEqual({
        problems: [
          'marauder-mad-3h lacks board:two',
          'marauder-mad-3h lacks studio:two',
        ],
      });
    });
    it('refuses the same item on a body the list does not name', async () => {
      const other = { modelId: 'other', referenceId: 'other' };
      expect(await pack('marauder-mad-3h', [], other)).toEqual({
        problems: [expect.stringMatching(/^marauder-mad-3h: missing-style:/)],
      });
    });

    const reviewed = {
      checks: { ...good, removals: false },
      review: reviewedPrints['marauder-mad-3r'].notes,
      sourceHash: reviewedPrints['marauder-mad-3r'].sourceHash,
    };
    it('takes a reviewed print with exactly its notes', async () => {
      expect(await pack('marauder-mad-3h', [], reviewed)).toHaveProperty(
        'body',
      );
    });
    it('refuses it with a new warning of a cut at one level', async () => {
      const warnings = ['strip-open-boundary:Left Arm:front'];
      expect(
        await pack('marauder-mad-3h', [], { ...reviewed, warnings }),
      ).toEqual({
        problems: [
          'failed check: removals',
          'note not reviewed: board:strip-open-boundary:Left Arm:front',
        ],
      });
    });
    it('refuses another file and a print nobody looked at', async () => {
      const refused = {
        problems: [
          'failed check: removals',
          'note not reviewed: ' + reviewed.review[0],
        ],
      };
      expect(
        await pack('marauder-mad-3h', [], { ...reviewed, sourceHash: 'new' }),
      ).toEqual(refused);
      expect(
        await pack('marauder-mad-3h', [], {
          ...reviewed,
          referenceId: 'other',
        }),
      ).toEqual(refused);
    });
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
    // Separate weapon models take priority on the installed Orion. Stage only
    // this chassis without those points to exercise the packed print fallback.
    expect(fittedBody(print)?.asset.id).toBe('orion-original');
    jest.isolateModules(() => {
      jest.doMock('@/components/gameplay/miniatureSwaps/armedBodies.json', () =>
        jest
          .requireActual<string[]>(
            '@/components/gameplay/miniatureSwaps/armedBodies.json',
          )
          .filter((id) => id !== 'orion-original'),
      );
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
    'arms a custom design and every damaged print choice from one packed file',
    async () => {
      const staged = join(tmp, 'orion');
      expect(await packGallery(staged, [print])).toEqual({
        packed: [print + '-bare'],
        refused: [],
      });
      const { show, urls, rejected } = game(staged);
      expect(rejected).toEqual([]);
      const models = () => urls.filter((name) => name.endsWith('.glb'));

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
      expect(models()).toEqual([print + '-bare.board.glb']);

      // After a section loss the game takes the packed body of the chosen
      // print, with the unit's own guns, before it would cut the print itself.
      const damaged = (id: string) =>
        show({ ...stock(id), appearance: print, sectionLoss: true });
      expect(await damaged('orion-on1-m')).toEqual({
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
      const plain = (asset: string) => ({
        asset,
        guns: undefined,
        leftOff: undefined,
      });
      for (const id of versions) {
        // Without a choice a stock version is unarmed, whatever is packed.
        expect([id, await show(stock(id))]).toEqual([
          id,
          plain('orion-original'),
        ]);
        expect([id, await show({ ...stock(id), appearance: print })]).toEqual([
          id,
          plain(print),
        ]);
        const { asset, leftOff } = await damaged(id);
        expect([id, asset, leftOff]).toEqual([id, print + '-bare', []]);
      }
      // All of them share one bare file, and each print loads once.
      expect(models()).toEqual([
        print + '-bare.board.glb',
        'orion-original.board.glb',
        print + '.board.glb',
      ]);
    },
    180_000,
  );
});
