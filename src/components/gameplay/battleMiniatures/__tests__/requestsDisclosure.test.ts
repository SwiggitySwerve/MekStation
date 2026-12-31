/**
 * A stored weapon-mount choice never discloses more than Automatic: it can
 * only change which print draws for a request whose rows Automatic could
 * already use, and never applies to a custom design.
 * @spec docs/miniature-weapon-mounts.md
 */

import type { IGameUnit } from '@/types/gameplay';

import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import {
  Facing,
  GameSide,
  TokenUnitType,
  type IMechToken,
} from '@/types/gameplay';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import { itWithModels } from '../../miniatureAssets/__tests__/modelFiles.test-support';
import { loadModel } from '../../miniatureAssets/load';
import { SectionId } from '../../miniatureHierarchy/sectionHierarchy';
import { loadBattleParts } from '../loadBattleParts';
import { mapEquipment } from '../mapEquipment';
import { displayModels, type IBattleRoster } from '../requests';
import {
  createBodyResolver,
  resolveBody,
  resolveCustomBody,
} from '../resolveBody';
import { publicFileFetch } from './serviceMocks.test-support';

jest.mock('../resolveBody', () => ({
  ...jest.requireActual('../resolveBody'),
  resolveBody: jest.fn(),
  resolveCustomBody: jest.fn(),
}));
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
jest.mock('../../miniatureAssets/load', () => {
  const actual = jest.requireActual<
    typeof import('../../miniatureAssets/load')
  >('../../miniatureAssets/load');
  return { ...actual, loadModel: jest.fn(actual.loadModel) };
});

const design = 'wasp-wsp-3s';
const mount = 'trial-wasp-3s';
const print = 'wasp-original';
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
const get = publicFileFetch();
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
    expect(chosen.own).toBe(true);
    expect(chosen.request.custom).toBeDefined();
    expect(chosen.request).toEqual(automatic.request);
    expect(chosen.request).not.toHaveProperty('appearance');
    expect(chosen.request).not.toHaveProperty('weapons');
  });

  it('withholds the custom model when its viewer changes sides', () => {
    const swapped = { ...roster, playerSide: GameSide.Opponent };
    expect(displayModels([own], swapped, choices)).toEqual([]);
  });

  it('never loads a mount, even if a request names one beside a snapshot', async () => {
    const { chosen } = pair(own, roster);
    for (const request of [
      chosen.request,
      { ...chosen.request, appearance: mount, weapons: rows },
    ]) {
      const parts = await loadBattleParts(request, signal);
      // Uses gallery base print when installed, or undefined when unavailable —
      // never a mount trial and never a procedural sculpture.
      if (parts !== undefined) {
        expect(assetIds(parts)).toEqual(new Set([print]));
      }
    }
    expect(mountLoads()).toEqual([]);
    expect(get).not.toHaveBeenCalledWith(
      expect.stringMatching(/^\/miniature-mounts\//),
      expect.anything(),
    );
  });
});

describe('disclosed section loss gating', () => {
  it('withholds section loss for an enemy under fog of war', () => {
    const fogRoster: IBattleRoster = {
      ...board,
      fogOfWar: true,
      destroyedLocations: { enemy: ['left_arm'] },
    };
    for (const fogStatus of [
      'visible',
      'hidden',
      'lastKnown',
      undefined,
    ] as const) {
      expect(displayModels([{ ...enemy, fogStatus }], fogRoster)).toEqual([]);
    }
  });

  it('withholds section loss for a solo opponent while disclosing it for own units', () => {
    const soloRoster: IBattleRoster = {
      ...board,
      solo: {
        playerIds: new Set(['own']),
        tonnageByUnit: new Map([['own', stock.tonnage]]),
      },
      destroyedLocations: { enemy: ['left_arm'], own: ['left_arm'] },
    };
    const [enemyModel] = displayModels([enemy], soloRoster);
    expect(enemyModel).toBeDefined();
    expect(enemyModel!.request.sectionLoss).toBeUndefined();
    expect(enemyModel!.omitted).toEqual([]);

    const [ownModel] = displayModels([own], soloRoster);
    expect(ownModel).toBeDefined();
    expect(ownModel!.request.sectionLoss).toBe(true);
    expect(ownModel!.omitted).toEqual([
      SectionId.LEFT_UPPER_ARM,
      SectionId.LEFT_FOREARM,
      SectionId.LEFT_HAND,
    ]);
  });

  it('withholds construction facts and damage for a solo opponent', () => {
    const [model] = displayModels([{ ...enemy, isQuad: true }], {
      ...board,
      units: [{ ...unit(enemy), isQuad: true, conversionMode: 'mek' }],
      solo: { playerIds: new Set(['own']), tonnageByUnit: new Map() },
      destroyedLocations: { enemy: ['left_arm'] },
    });
    expect(model.request.configuration).toBe(MechConfiguration.QUAD);
    expect(model.request.weapons).toBeUndefined();
    expect(model.omitted).toEqual([]);
    expect(model.key).not.toContain('conversionMode');
    const [tripod] = displayModels([enemy], {
      ...board,
      units: [{ ...unit(enemy), isTripod: true }],
      solo: { playerIds: new Set(['own']), tonnageByUnit: new Map() },
      destroyedLocations: { enemy: ['center_leg'] },
    });
    expect(tripod.request.configuration).toBeUndefined();
    expect(tripod.omitted).toEqual([]);
  });

  it('uses the disclosed layout when a token omits its quad flag and refuses a contradiction', () => {
    const roster = {
      ...board,
      units: [{ ...unit(own), isQuad: true, conversionMode: 0 }],
    };
    const [quadVee] = displayModels([own], roster);
    expect(quadVee.request.configuration).toBe(MechConfiguration.QUADVEE);
    expect(quadVee.request).not.toHaveProperty('conversionMode');
    expect(displayModels([{ ...own, isQuad: false }], roster)).toEqual([]);
  });

  it('rejects conflicting layouts and retains arm loss on a walking LAM', () => {
    const token = { ...own, isLAM: true };
    expect(displayModels([{ ...token, isQuad: true }], board)).toEqual([]);
    expect(
      displayModels([token], {
        ...board,
        units: [{ ...unit(own), isTripod: true }],
      }),
    ).toEqual([]);
    const [model] = displayModels([token], {
      ...board,
      destroyedLocations: { own: ['left_arm'] },
    });
    expect(model.request.configuration).toBe(MechConfiguration.LAM);
    expect(model.omitted).toEqual([
      SectionId.LEFT_UPPER_ARM,
      SectionId.LEFT_FOREARM,
      SectionId.LEFT_HAND,
    ]);
  });

  it('omits nothing when only center_torso is destroyed (wreck handling applies)', () => {
    const [model] = displayModels([own], {
      ...board,
      destroyedLocations: { own: ['center_torso'] },
    });
    expect(model).toBeDefined();
    expect(model!.request.sectionLoss).toBeUndefined();
    expect(model!.omitted).toEqual([]);
  });

  it('sets sectionLoss once on first loss and keeps the load key stable across subsequent hits', () => {
    const [intact] = displayModels([own], board);
    const [armLost] = displayModels([own], {
      ...board,
      destroyedLocations: { own: ['left_arm'] },
    });
    const [armAndLegLost] = displayModels([own], {
      ...board,
      destroyedLocations: { own: ['left_arm', 'right_leg'] },
    });

    expect(intact!.request.sectionLoss).toBeUndefined();
    expect(intact!.omitted).toEqual([]);
    expect(armLost!.request.sectionLoss).toBe(true);
    expect(armLost!.key).not.toBe(intact!.key);
    expect(armLost!.key).not.toContain('left-upper-arm');
    expect(armAndLegLost!.request.sectionLoss).toBe(true);
    expect(armAndLegLost!.key).toBe(armLost!.key);
    expect(armAndLegLost!.omitted).toEqual([
      SectionId.LEFT_UPPER_ARM,
      SectionId.LEFT_FOREARM,
      SectionId.LEFT_HAND,
      SectionId.RIGHT_THIGH,
      SectionId.RIGHT_SHIN,
      SectionId.RIGHT_FOOT,
    ]);
  });

  it('mapEquipment populates destroyedLocations from session.currentState and scopes solo mode to playerIds', () => {
    const session = {
      config: { fogOfWar: false },
      units: [
        {
          id: 'own',
          side: GameSide.Player,
          unitRef: design,
          tonnage: stock.tonnage,
        },
        {
          id: 'enemy',
          side: GameSide.Opponent,
          unitRef: design,
          tonnage: stock.tonnage,
        },
      ],
      currentState: {
        units: {
          own: { side: GameSide.Player, destroyedLocations: ['left_arm'] },
          enemy: { side: GameSide.Opponent, destroyedLocations: ['right_leg'] },
        },
      },
    } as unknown as Parameters<typeof mapEquipment>[0];

    const unitWeapons = {
      own: rows,
      enemy: rows,
    } as unknown as Parameters<typeof mapEquipment>[2];
    const standalone = mapEquipment(
      session,
      GameSide.Player,
      unitWeapons,
      undefined,
    );
    expect(standalone.miniatureRoster?.destroyedLocations).toEqual({
      own: ['left_arm'],
      enemy: ['right_leg'],
    });

    const solo = mapEquipment(session, GameSide.Player, unitWeapons, {
      mode: 'campaign',
      tonnageByUnit: new Map([['own', stock.tonnage]]),
    });
    expect(solo.miniatureRoster?.destroyedLocations).toEqual({
      own: ['left_arm'],
    });

    const hosted = mapEquipment(session, GameSide.Player, unitWeapons, {
      mode: 'hosted',
      tonnageByUnit: new Map(),
    });
    expect(hosted.miniatureRoster).toBeNull();
  });
});
