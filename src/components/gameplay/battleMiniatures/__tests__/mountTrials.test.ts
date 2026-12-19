/**
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/render-battle-miniatures/specs/tactical-map-interface/spec.md
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { EquipmentCategory } from '@/types/equipment/EquipmentCategory';
import { FiringArc } from '@/types/gameplay';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import type { IMiniatureAsset, IMountTrial } from '../../miniatureAssets/pack';
import type { IMiniatureMount } from '../../miniatureWorkshop/loadout/types';
import type { IBodyRequest } from '../requests';

import manifest from '../../../../../public/miniature-mounts/manifest.json';
import { itWithModels } from '../../miniatureAssets/__tests__/modelFiles.test-support';
import {
  modelBody,
  modelCredit,
  stockModel,
} from '../../miniatureAssets/catalog';
import { createModelLoader, loadModel } from '../../miniatureAssets/load';
import { assetUrl } from '../../miniatureAssets/pack';
import { loadStockMounts } from '../../miniatureWorkshop/stockLoadout';
import { loadBattleParts } from '../loadBattleParts';
import {
  depictedFittingsShown,
  mountSignature,
  mountTrialRoster,
} from '../mountTrialRoster';
import { createBodyResolver, resolveBody } from '../resolveBody';

jest.mock('../resolveBody', () => ({
  ...jest.requireActual('../resolveBody'),
  resolveBody: jest.fn(),
}));
// Stock facing comes from the real unit loader on the real records.
jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      jest
        .requireActual<typeof import('node:fs')>('node:fs')
        .readFileSync(
          jest
            .requireActual<typeof import('node:path')>('node:path')
            .join(process.cwd(), 'public/data/equipment/official', file),
          'utf8',
        ),
    ),
}));
jest.mock('@/services/units/CanonicalUnitService', () => {
  const actual = jest.requireActual<
    typeof import('@/services/units/CanonicalUnitService')
  >('@/services/units/CanonicalUnitService');
  // Resolved on first use: the Node service imports this module itself.
  const node = () =>
    jest
      .requireActual<
        typeof import('@/services/units/NodeCanonicalUnitService')
      >('@/services/units/NodeCanonicalUnitService')
      .getNodeCanonicalUnitService();
  return {
    ...actual,
    getCanonicalUnitService: () => ({
      getById: async (id: string, options: { family: 'battlemechs' }) =>
        node().getByIdSync(id, options) ?? null,
      hasFamily: async () => true,
      invalidateUnit: () => undefined,
    }),
  };
});
jest.mock('../../miniatureWorkshop/stockLoadout', () => {
  const actual = jest.requireActual<
    typeof import('../../miniatureWorkshop/stockLoadout')
  >('../../miniatureWorkshop/stockLoadout');
  return { ...actual, loadStockMounts: jest.fn(actual.loadStockMounts) };
});
jest.mock('../../miniatureAssets/load', () => {
  const actual = jest.requireActual<
    typeof import('../../miniatureAssets/load')
  >('../../miniatureAssets/load');
  return { ...actual, loadModel: jest.fn(actual.loadModel) };
});
/** Approved depictions added to a mount's record by a test. */
const mockDepicted = new Map<string, IMountTrial['depicted']>();
jest.mock('../../miniatureAssets/catalog', () => {
  const actual = jest.requireActual<
    typeof import('../../miniatureAssets/catalog')
  >('../../miniatureAssets/catalog');
  return {
    ...actual,
    stockModel: (...args: Parameters<typeof actual.stockModel>) => {
      const asset = actual.stockModel(...args);
      if (!asset?.mountTrial || !mockDepicted.has(asset.id)) return asset;
      const depicted = mockDepicted.get(asset.id);
      return { ...asset, mountTrial: { ...asset.mountTrial, depicted } };
    },
  };
});

const examples = [
  ['panther-pnt-9r', 'trial-panther-new-kit', 'panther-alley-cat-1'],
  ['panther-pnt-8z', 'trial-panther-8z', 'panther-alley-cat-1'],
  ['panther-pnt-10k', 'trial-panther-10k', 'panther-alley-cat-1'],
  ['wasp-wsp-1', 'trial-wasp-new-kit', 'wasp-wsp-1l'],
  ['wasp-wsp-3a', 'trial-wasp-3a', 'wasp-wsp-1l'],
  ['wasp-wsp-3s', 'trial-wasp-3s', 'wasp-wsp-1l'],
  ['wasp-wsp-1l', 'trial-wasp-srm', 'wasp-wsp-1l'],
  ['catapult-cplt-c1', 'trial-c1-lrm', 'catapult-cplt-c1'],
  [
    'catapult-cplt-c1-jenny-butterbee',
    'trial-c1-butterbee',
    'catapult-cplt-c1',
  ],
] as const;
const service = getNodeCanonicalUnitService();
const options = { family: 'battlemechs' as const, strict: true };
const signal = new AbortController().signal;
const originalFetch = global.fetch;
const get = jest.fn().mockImplementation(async (url: string) => {
  const bytes = readFileSync(join('public', url.split('?')[0]));
  return { ok: true, arrayBuffer: async () => new Uint8Array(bytes).buffer };
});
const realResolver = createBodyResolver({
  load: async () => service.getIndexSync(options),
}).resolveBody;
const load = jest.mocked(loadModel);
const mountFetches = () =>
  get.mock.calls.filter(([url]) =>
    String(url).startsWith('/miniature-mounts/'),
  );
const mountLoads = () => load.mock.calls.filter(([asset]) => asset.mountTrial);
const assetIds = (parts: Awaited<ReturnType<typeof loadBattleParts>>) =>
  new Set(parts?.map((part) => part.assetId));

beforeAll(() => {
  jest.mocked(resolveBody).mockImplementation(realResolver);
  global.fetch = get;
});
beforeEach(() => {
  mockDepicted.clear();
  get.mockClear();
  load.mockClear();
});
afterAll(() => {
  global.fetch = originalFetch;
});

function request(reference: string, appearance?: string) {
  const stock = service.getByIdSync(reference, options)!;
  return {
    reference,
    appearance,
    tonnage: stock.tonnage,
    weapons: adaptUnitFromData(stock, options).weapons,
  } satisfies IBodyRequest;
}

/** What Automatic draws for the same request: no stored choice at all. */
async function automatic(source: IBodyRequest) {
  return loadBattleParts({ ...source, appearance: undefined }, signal);
}

describe('signature v2', () => {
  it('reproduces the stored roster hash of every installed mount from its stock record', async () => {
    // Not a count pin, which breaks at every install: every named example
    // must be installed, so the loop below can never run over nothing.
    expect(
      manifest.models.map(({ id, mountTrial }) => [
        mountTrial.stockId,
        id,
        mountTrial.baseId,
      ]),
    ).toEqual(expect.arrayContaining(examples.map((row) => [...row])));
    for (const { mountTrial } of manifest.models) {
      const { stockId, rosterHash } = mountTrial;
      const stock = await loadStockMounts(stockId);
      const { weapons } = request(stockId);
      expect(weapons.every((row) => row.mountingArc === undefined)).toBe(true);
      expect(mountSignature(weapons, stock, stockId)).toBe(rosterHash);
      expect(mountSignature([...weapons].reverse(), stock, stockId)).toBe(
        rosterHash,
      );
    }
  });

  it('resolves the Atlas AS7-D center torso lasers to the rear from its stock record', async () => {
    const { weapons } = request('atlas-as7-d');
    const stock = await loadStockMounts('atlas-as7-d');
    const rear = weapons.filter((row) => row.location === 'CENTER_TORSO');
    expect(rear).toHaveLength(2);
    const explicit = weapons.map((row) => ({
      ...row,
      mountingArc: rear.includes(row) ? FiringArc.Rear : FiringArc.Front,
    }));
    const signature = mountSignature(weapons, stock, 'atlas-as7-d');
    expect(signature).toBeDefined();
    expect(signature).toBe(mountSignature(explicit, [], 'atlas-as7-d'));
    expect(signature).not.toBe(mountTrialRoster(weapons));
    expect(signature).not.toBe(
      mountSignature(
        weapons.map((row) => ({ ...row, mountingArc: FiringArc.Front })),
        [],
      ),
    );
  });

  const laser = (isRearMounted?: boolean): IMiniatureMount => ({
    instanceId: 'stock-' + String(isRearMounted),
    equipmentId: 'medium-laser',
    name: 'Medium Laser',
    location: MechLocation.CENTER_TORSO,
    isRearMounted,
  });
  const row = { id: 'one', name: 'Medium Laser', location: 'CENTER_TORSO' };

  it('leaves a mixed, unknown, ammunition-only or unmatched facing unresolved', () => {
    expect(mountSignature([row], [laser(true)])).toBe(
      mountSignature([{ ...row, mountingArc: FiringArc.Rear }], []),
    );
    expect(mountSignature([row], [laser(false)])).toBe(mountTrialRoster([row]));
    for (const stock of [
      [laser(true), laser(false)],
      [laser(undefined)],
      [laser(false), laser(undefined)],
      [],
      [{ ...laser(false), location: MechLocation.LEFT_ARM }],
      [{ ...laser(false), category: EquipmentCategory.AMMUNITION }],
    ]) {
      expect(mountSignature([row], stock)).toBeUndefined();
    }
  });

  it('keeps an explicit arc as given, ignores order and refuses an invalid roster', () => {
    const other = { id: 'two', name: 'Small Laser', location: 'HEAD' };
    const stock = [
      laser(false),
      { ...laser(false), name: 'Small Laser', location: MechLocation.HEAD },
    ];
    const forward = mountSignature([row, other], stock);
    expect(forward).toBe(mountSignature([other, row], stock));
    expect(
      mountSignature([{ ...row, mountingArc: FiringArc.Rear }, other], stock),
    ).not.toBe(forward);
    for (const rows of [
      undefined,
      [],
      [row, { ...other, id: 'one' }],
      [row, { ...other, name: '' }],
      [row, { ...other, location: 'unknown' }],
      [row, { ...other, location: undefined }],
    ]) {
      expect(mountSignature(rows, stock)).toBeUndefined();
    }
  });
});

describe('depicted fittings', () => {
  const tag = { location: MechLocation.HEAD, slotIndex: 3, name: 'ISTAG' };
  const jets = [0, 1].map((slotIndex) => ({
    location: MechLocation.LEFT_LEG,
    slotIndex,
    name: 'Jump Jet',
  }));
  const depicted = [{ family: 'sensor', name: 'ISTAG', location: 'Head' }];

  it('requires every depicted item among the shown fittings, as often as depicted', () => {
    expect(depictedFittingsShown(undefined, undefined)).toBe(true);
    expect(depictedFittingsShown([], undefined)).toBe(true);
    expect(depictedFittingsShown(depicted, [tag, ...jets])).toBe(true);
    expect(
      depictedFittingsShown(
        [{ family: 'sensor', name: 'istag', location: 'HEAD' }],
        [tag],
      ),
    ).toBe(true);
    expect(depictedFittingsShown(depicted, undefined)).toBe(false);
    expect(depictedFittingsShown(depicted, jets)).toBe(false);
    expect(depictedFittingsShown([...depicted, ...depicted], [tag])).toBe(
      false,
    );
    expect(
      depictedFittingsShown([...depicted, ...depicted], [tag, { ...tag }]),
    ).toBe(true);
    expect(
      depictedFittingsShown(
        [{ ...depicted[0], location: 'Center Torso' }],
        [tag],
      ),
    ).toBe(false);
    expect(
      depictedFittingsShown([{ ...depicted[0], location: 'nowhere' }], [tag]),
    ).toBe(false);
  });

  it('counts items, not critical slots, and never throws on a malformed list', () => {
    const hatchet = (location: MechLocation, slots: readonly number[]) =>
      slots.map((slotIndex) => ({ location, slotIndex, name: 'Hatchet' }));
    const oneHatchet = hatchet(MechLocation.RIGHT_ARM, [4, 5, 6]);
    const drawn = { family: 'melee', name: 'Hatchet', location: 'Right Arm' };
    expect(depictedFittingsShown([drawn], oneHatchet)).toBe(true);
    expect(depictedFittingsShown([drawn, drawn], oneHatchet)).toBe(false);
    expect(
      depictedFittingsShown(
        [drawn, drawn],
        [...oneHatchet, ...hatchet(MechLocation.RIGHT_ARM, [8, 9, 10])],
      ),
    ).toBe(true);
    for (const malformed of [
      drawn,
      null,
      'Hatchet',
      7,
      [null],
      ['Hatchet'],
      [{ ...drawn, name: 5 }],
      [{ ...drawn, location: 5 }],
    ]) {
      const value = malformed as unknown as IMountTrial['depicted'];
      expect(() => depictedFittingsShown(value, oneHatchet)).not.toThrow();
      expect(depictedFittingsShown(value, oneHatchet)).toBe(false);
    }
  });

  itWithModels.each<[string, unknown]>([
    ['a single object', depicted[0]],
    ['null', null],
    ['a list holding null', [null]],
    ['a numeric name', [{ ...depicted[0], name: 5 }]],
    [
      'an item that throws when read',
      [
        {
          ...depicted[0],
          get name(): string {
            throw Error('unreadable');
          },
        },
      ],
    ],
  ])(
    'draws what Automatic draws when the depicted list is %s',
    async (_, malformed) => {
      mockDepicted.set(
        'trial-wasp-3s',
        malformed as unknown as IMountTrial['depicted'],
      );
      const source = request('wasp-wsp-3s', 'trial-wasp-3s');
      const parts = await loadBattleParts(
        { ...source, fittings: [...jets, tag] },
        signal,
      );
      expect(assetIds(parts)).toEqual(new Set(['wasp-wsp-1l']));
      expect(mountLoads()).toEqual([]);
      expect(mountFetches()).toEqual([]);
    },
  );

  itWithModels(
    'loads a mount that depicts TAG only when the viewer was shown the TAG',
    async () => {
      mockDepicted.set('trial-wasp-3s', depicted);
      const source = request('wasp-wsp-3s', 'trial-wasp-3s');
      const shown = await loadBattleParts(
        { ...source, fittings: [...jets, tag] },
        signal,
      );
      expect(assetIds(shown)).toEqual(new Set(['trial-wasp-3s']));
      for (const fittings of [undefined, jets]) {
        load.mockClear();
        const parts = await loadBattleParts({ ...source, fittings }, signal);
        expect(assetIds(parts)).toEqual(
          assetIds(await automatic({ ...source, fittings })),
        );
        expect(assetIds(parts)).toEqual(new Set(['wasp-wsp-1l']));
        expect(mountLoads()).toEqual([]);
      }
    },
  );
});

itWithModels(
  'accepts omitted and explicit forward facing, and draws Automatic for any other arc without touching the mount',
  async () => {
    const source = request('panther-pnt-9r', 'trial-panther-new-kit');
    const expected = stockModel(source.reference, source.appearance)!
      .mountTrial!.rosterHash;
    const stock = await loadStockMounts(source.reference);
    for (const mountingArc of [undefined, FiringArc.Front]) {
      const rows = source.weapons.map((weapon) => ({ ...weapon, mountingArc }));
      expect(mountSignature(rows, stock, source.reference)).toBe(expected);
    }
    const print = assetIds(await automatic(source));
    expect(print).toEqual(new Set(['panther-alley-cat-1']));
    get.mockClear();
    load.mockClear();
    for (const arc of [FiringArc.Left, FiringArc.Right, FiringArc.Rear, null]) {
      const weapons = source.weapons.map((weapon) => ({ ...weapon }));
      // A malformed serialized row may contain an explicit null.
      Reflect.set(weapons[0], 'mountingArc', arc);
      const parts = await loadBattleParts({ ...source, weapons }, signal);
      expect(assetIds(parts)).toEqual(print);
    }
    expect(mountFetches()).toEqual([]);
    expect(mountLoads()).toEqual([]);
  },
);

itWithModels(
  'draws Automatic when the stock record that supplies omitted facing is unavailable',
  async () => {
    const source = request('wasp-wsp-3s', 'trial-wasp-3s');
    jest.mocked(loadStockMounts).mockRejectedValueOnce(new Error('offline'));
    const parts = await loadBattleParts(source, signal);
    expect(assetIds(parts)).toEqual(new Set(['wasp-wsp-1l']));
    expect(mountLoads()).toEqual([]);
  },
);

itWithModels(
  'draws Automatic and offers a retry when the accepted mount file cannot load',
  async () => {
    const source = request('catapult-cplt-c1', 'trial-c1-lrm');
    const actual = jest.requireActual<
      typeof import('../../miniatureAssets/load')
    >('../../miniatureAssets/load').loadModel;
    load.mockImplementation(async (asset: IMiniatureAsset, ...rest) => {
      if (asset.mountTrial) throw Error('Unavailable miniature ' + asset.id);
      return actual(asset, ...rest);
    });
    try {
      const unavailable = jest.fn();
      const parts = await loadBattleParts(source, signal, unavailable);
      expect(mountLoads()).toHaveLength(1);
      expect(unavailable).toHaveBeenCalledTimes(1);
      expect(assetIds(parts)).toEqual(new Set(['catapult-cplt-c1']));
    } finally {
      load.mockImplementation(actual);
    }
  },
);

itWithModels.each([MechConfiguration.QUAD, MechConfiguration.LAM])(
  'never binds a mount to a %s request, even when a body resolves',
  async (configuration) => {
    const source = request('wasp-wsp-3s', 'trial-wasp-3s');
    const match = await realResolver(source.reference, source.tonnage);
    jest.mocked(resolveBody).mockResolvedValue(match);
    try {
      const parts = await loadBattleParts({ ...source, configuration }, signal);
      expect(assetIds(parts)).toEqual(new Set(['wasp-wsp-1l']));
      expect(mountLoads()).toEqual([]);
      // A request without a configuration must still land on a biped frame.
      jest.mocked(resolveBody).mockResolvedValue({
        ...match!,
        recipe: { ...match!.recipe, stance: 'spider' },
      });
      const quadFrame = await loadBattleParts(source, signal);
      expect(assetIds(quadFrame)).toEqual(new Set(['wasp-wsp-1l']));
      expect(mountLoads()).toEqual([]);
    } finally {
      jest.mocked(resolveBody).mockImplementation(realResolver);
    }
  },
);

itWithModels.each(examples)(
  'shows the approved arm assembly for %s only on explicit selection and full disclosure',
  async (id, choice, base) => {
    const automaticModel = stockModel(id)!;
    expect(automaticModel.id).toBe(base);
    expect(stockModel(id, 'fitted')).toBeUndefined();
    const selected = stockModel(id, choice)!;
    expect(selected.id).toBe(choice);
    expect(selected.designId).toBeUndefined();
    expect(selected.sourceHash).toBe(automaticModel.sourceHash);
    expect(modelCredit(selected)).toEqual(modelCredit(automaticModel));
    expect(stockModel(id, choice, 95)).toBeUndefined();
    expect(stockModel(id, choice, undefined, 'unknown')).toBeUndefined();
    for (const sibling of modelBody(id)!.variantIds) {
      if (sibling !== id)
        expect(stockModel(sibling, choice)).toBe(stockModel(sibling));
    }
    const loader = createModelLoader(get);
    const studio = await loader(selected, 'studio', signal);
    expect(studio?.[0].assetId).toBe(choice);
    expect(assetUrl(selected, 'thumbnail')).toMatch(
      /^\/miniature-mounts\/trial-.*\.webp\?v=/,
    );
    const source = request(id, choice);
    const parts = await loadBattleParts(
      { ...source, weapons: [...source.weapons].reverse() },
      signal,
    );
    expect(parts?.length).toBeGreaterThan(0);
    expect(parts?.every((p) => p.assetId === choice && !('mount' in p))).toBe(
      true,
    );
    expect(stockModel(id)).toBe(automaticModel);
  },
);

itWithModels(
  'draws what Automatic draws for a partial, duplicated, moved, rear-facing or renamed roster even after the exact mesh is cached',
  async () => {
    const source = request('wasp-wsp-3s', 'trial-wasp-3s');
    const [one, two] = source.weapons;
    expect((await loadBattleParts(source, signal))?.[0].assetId).toBe(
      source.appearance,
    );
    get.mockClear();
    load.mockClear();
    for (const weapons of [
      [one],
      [one, one],
      [one, two, one],
      [one, { ...two, location: 'Left Arm' }],
      [one, { ...two, name: 'Medium Laser' }],
      [one, { ...two, id: 'unrelated' }],
      [one, { ...two, mountingArc: FiringArc.Rear }],
    ]) {
      const parts = await loadBattleParts({ ...source, weapons }, signal);
      expect(assetIds(parts)).toEqual(new Set(['wasp-wsp-1l']));
      expect(assetIds(parts)).toEqual(
        assetIds(await automatic({ ...source, weapons })),
      );
    }
    // Without the print's disclosure Automatic keeps the procedural body.
    for (const weapons of [undefined, []]) {
      const parts = await loadBattleParts({ ...source, weapons }, signal);
      expect(parts?.length).toBeGreaterThan(0);
      expect(parts?.some((p) => !!p.assetId)).toBe(false);
    }
    expect(mountFetches()).toEqual([]);
    expect(mountLoads()).toEqual([]);
  },
);
