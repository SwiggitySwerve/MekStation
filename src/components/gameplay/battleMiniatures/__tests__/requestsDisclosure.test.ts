/**
 * A stored weapon-mount choice never discloses more than Automatic: it can
 * only change which print draws for a request whose rows Automatic could
 * already use, and never applies to a custom design.
 * @spec openspec/changes/render-battle-miniatures/specs/tactical-map-interface/spec.md
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { IGameUnit } from '@/types/gameplay';

import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import {
  Facing,
  GameSide,
  TokenUnitType,
  type IMechToken,
} from '@/types/gameplay';

import { itWithModels } from '../../miniatureAssets/__tests__/modelFiles.test-support';
import { loadModel } from '../../miniatureAssets/load';
import { loadBattleParts } from '../loadBattleParts';
import { displayModels, type IBattleRoster } from '../requests';
import {
  createBodyResolver,
  resolveBody,
  resolveCustomBody,
} from '../resolveBody';

jest.mock('../resolveBody', () => ({
  ...jest.requireActual('../resolveBody'),
  resolveBody: jest.fn(),
  resolveCustomBody: jest.fn(),
}));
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
jest.mock('../../miniatureAssets/load', () => {
  const actual = jest.requireActual<
    typeof import('../../miniatureAssets/load')
  >('../../miniatureAssets/load');
  return { ...actual, loadModel: jest.fn(actual.loadModel) };
});

const design = 'wasp-wsp-3s';
const mount = 'trial-wasp-3s';
const print = 'wasp-wsp-1l';
const service = getNodeCanonicalUnitService();
const options = { family: 'battlemechs' as const, strict: true };
const stock = service.getByIdSync(design, options)!;
const rows = adaptUnitFromData(stock, options).weapons.map(
  ({ id, name, location, mountingArc }) => ({
    id,
    name,
    location,
    mountingArc,
  }),
);
const choices = new Map([[design, mount]]);
const signal = new AbortController().signal;
const originalFetch = global.fetch;
const get = jest.fn().mockImplementation(async (url: string) => {
  const bytes = readFileSync(join('public', url.split('?')[0]));
  return { ok: true, arrayBuffer: async () => new Uint8Array(bytes).buffer };
});
const mountLoads = () =>
  jest.mocked(loadModel).mock.calls.filter(([asset]) => asset.mountTrial);
const assetIds = (parts: Awaited<ReturnType<typeof loadBattleParts>>) =>
  new Set(parts?.map((part) => part.assetId));

const enemy: IMechToken = {
  unitType: TokenUnitType.Mech,
  unitId: 'enemy',
  side: GameSide.Opponent,
  name: 'Wasp',
  designation: 'E',
  position: { q: 2, r: 1 },
  facing: Facing.North,
  isDestroyed: false,
  isSelected: false,
  isValidTarget: false,
};
const own: IMechToken = {
  ...enemy,
  unitId: 'own',
  side: GameSide.Player,
  designation: 'P',
};
const unit = (token: IMechToken) => ({
  id: token.unitId,
  side: token.side,
  unitRef: design,
  tonnage: stock.tonnage,
});
const board: IBattleRoster = {
  units: [unit(enemy), unit(own)],
  playerSide: GameSide.Player,
  fogOfWar: false,
  weapons: { enemy: rows, own: rows },
};

beforeAll(() => {
  const resolvers = createBodyResolver({
    load: async () => service.getIndexSync(options),
  });
  jest.mocked(resolveBody).mockImplementation(resolvers.resolveBody);
  jest
    .mocked(resolveCustomBody)
    .mockImplementation(resolvers.resolveCustomBody);
  global.fetch = get;
});
beforeEach(() => jest.mocked(loadModel).mockClear());
afterAll(() => {
  global.fetch = originalFetch;
});

/** The same token through Automatic and through a stored mount choice. */
function pair(token: IMechToken, roster: IBattleRoster) {
  const [automatic] = displayModels([token], roster);
  const [chosen] = displayModels([token], roster, choices);
  return { automatic, chosen };
}

describe('an opponent on a full-information board', () => {
  itWithModels(
    'may show a mount only where the Automatic print could draw',
    async () => {
      const cases: readonly [string, IMechToken, IBattleRoster][] = [
        ['fog off, all rows', enemy, board],
        [
          'fog off, partial rows',
          enemy,
          { ...board, weapons: { enemy: rows.slice(1) } },
        ],
        ['fog off, no rows', enemy, { ...board, weapons: {} }],
        [
          'solo opponent',
          enemy,
          {
            ...board,
            solo: {
              playerIds: new Set(['own']),
              tonnageByUnit: new Map([['own', stock.tonnage]]),
            },
          },
        ],
      ];
      const drawn: Record<string, readonly (string | undefined)[]> = {};
      for (const [label, token, roster] of cases) {
        const { automatic, chosen } = pair(token, roster);
        expect(automatic && chosen).toBeTruthy();
        const { appearance, ...rest } = chosen.request;
        // The choice adds nothing but itself, and only beside disclosed rows.
        expect(rest).toEqual(automatic.request);
        expect(appearance).toBe(automatic.request.weapons ? mount : undefined);
        const plain = assetIds(
          await loadBattleParts(automatic.request, signal),
        );
        const picked = assetIds(await loadBattleParts(chosen.request, signal));
        drawn[label] = [[...plain][0], [...picked][0]];
        if (!plain.has(print)) expect(picked).toEqual(plain);
      }
      expect(drawn).toEqual({
        'fog off, all rows': [print, mount],
        'fog off, partial rows': [print, print],
        'fog off, no rows': [undefined, undefined],
        'solo opponent': [undefined, undefined],
      });
    },
  );

  it('gives neither a print nor a mount to an opponent under fog', () => {
    const fog = { ...board, fogOfWar: true };
    for (const fogStatus of ['visible', 'hidden', undefined] as const) {
      const { automatic, chosen } = pair({ ...enemy, fogStatus }, fog);
      expect(automatic).toBeUndefined();
      expect(chosen).toBeUndefined();
    }
  });
});

describe('a custom design with a stored mount choice', () => {
  const custom = {
    unitType: 'BattleMech',
    id: design,
    chassis: 'Wasp',
    model: 'Custom',
    tonnage: stock.tonnage,
    configuration: 'Biped',
    equipment: [],
  } as unknown as IGameUnit['customUnitDefinition'];
  const roster: IBattleRoster = {
    ...board,
    units: [{ ...unit(own), customUnitDefinition: custom }],
  };

  it('never carries the choice or its rows into the request', () => {
    const { automatic, chosen } = pair(own, roster);
    expect(chosen.request.custom).toBeDefined();
    expect(chosen.request).toEqual(automatic.request);
    expect(chosen.request).not.toHaveProperty('appearance');
    expect(chosen.request).not.toHaveProperty('weapons');
  });

  it('never loads a mount, even if a request names one beside a snapshot', async () => {
    const { chosen } = pair(own, roster);
    for (const request of [
      chosen.request,
      { ...chosen.request, appearance: mount, weapons: rows },
    ]) {
      const parts = await loadBattleParts(request, signal);
      expect(parts?.length).toBeGreaterThan(0);
      expect(assetIds(parts)).toEqual(new Set([undefined]));
    }
    expect(mountLoads()).toEqual([]);
    expect(get).not.toHaveBeenCalledWith(
      expect.stringMatching(/^\/miniature-mounts\//),
      expect.anything(),
    );
  });
});
